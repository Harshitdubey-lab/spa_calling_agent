import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { BookingStatus, CalendarSyncStatus } from "@prisma/client";
import { MockCalendarProvider } from "../src/server/providers/calendar/mock";
import { overrideProvidersForTesting } from "../src/server/providers/registry";
import {
  getZonedParts,
  resolveDateInTimezone,
  zonedDateTimeToUtc,
} from "../src/server/services/availability";
import {
  cancelBooking,
  createBooking,
  rescheduleBooking,
  verifyBookingAccess,
} from "../src/server/services/booking";
import { processPendingJobs } from "../src/server/services/jobQueue";
import { createTestDb, type TestDbContext } from "./helpers/testDb";

describe("Booking Engine, Concurrency, Timezone & Authorization", () => {
  let ctx: TestDbContext;
  let serviceId: string;
  let targetDate: string;

  beforeAll(async () => {
    ctx = await createTestDb();
    const svc = await ctx.prisma.service.findFirst({
      where: { spaId: ctx.spaId, name: "Swedish Full Body Massage" },
    });
    serviceId = svc!.id;
    const tomorrow = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000);
    targetDate = tomorrow.toISOString().slice(0, 10);
  });

  afterAll(async () => {
    if (ctx) await ctx.cleanup();
  });

  it("resolves dates and wall-clock times accurately in the spa timezone", () => {
    // 2026-06-15T18:45:00Z is 2026-06-16T00:15:00 in Asia/Kolkata (+05:30)
    const refUtc = new Date("2026-06-15T18:45:00.000Z");
    const resolvedTodayIst = resolveDateInTimezone("today", "Asia/Kolkata", refUtc);
    const resolvedKalIst = resolveDateInTimezone("kal", "Asia/Kolkata", refUtc);
    expect(resolvedTodayIst).toBe("2026-06-16");
    expect(resolvedKalIst).toBe("2026-06-17");

    // In America/New_York (-04:00), it's still 2026-06-15 14:45
    const resolvedTodayNyc = resolveDateInTimezone("today", "America/New_York", refUtc);
    expect(resolvedTodayNyc).toBe("2026-06-15");

    const utcFromIst = zonedDateTimeToUtc("2026-06-17", "17:00", "Asia/Kolkata");
    const parts = getZonedParts(utcFromIst, "Asia/Kolkata");
    expect(parts.dateStr).toBe("2026-06-17");
    expect(parts.timeStr).toBe("17:00");
  });

  it("creates booking with idempotency key and avoids duplicate rows", async () => {
    const first = await createBooking({
      spaId: ctx.spaId,
      customerName: "Aarav Singh",
      customerPhone: "+919811112233",
      serviceId,
      dateInput: targetDate,
      localTime: "15:00",
      idempotencyKey: "test-idem-booking-1",
    });
    expect(first.deduplicated).toBe(false);
    expect(first.booking.status).toBe(BookingStatus.CONFIRMED);
    expect(first.booking.calendarSyncStatus).toBe(CalendarSyncStatus.SYNCED);

    const replay = await createBooking({
      spaId: ctx.spaId,
      customerName: "Aarav Singh",
      customerPhone: "+919811112233",
      serviceId,
      dateInput: targetDate,
      localTime: "15:00",
      idempotencyKey: "test-idem-booking-1",
    });
    expect(replay.deduplicated).toBe(true);
    expect(replay.booking.id).toBe(first.booking.id);
  });

  it("prevents double-booking when concurrent requests target the same therapist/room", async () => {
    const staff = await ctx.prisma.staff.findFirst({ where: { spaId: ctx.spaId } });
    const room = await ctx.prisma.room.findFirst({ where: { spaId: ctx.spaId } });

    const results = await Promise.allSettled([
      createBooking({
        spaId: ctx.spaId,
        customerName: "Guest One",
        customerPhone: "+919811110001",
        serviceId,
        dateInput: targetDate,
        localTime: "17:00",
        preferredStaffId: staff!.id,
        preferredRoomId: room!.id,
        idempotencyKey: "race-1",
      }),
      createBooking({
        spaId: ctx.spaId,
        customerName: "Guest Two",
        customerPhone: "+919811110002",
        serviceId,
        dateInput: targetDate,
        localTime: "17:00",
        preferredStaffId: staff!.id,
        preferredRoomId: room!.id,
        idempotencyKey: "race-2",
      }),
    ]);

    const fulfilled = results.filter((r) => r.status === "fulfilled");
    const rejected = results.filter((r) => r.status === "rejected");
    expect(fulfilled.length).toBe(1);
    expect(rejected.length).toBe(1);
  });

  it("enforces identity verification before rescheduling or cancelling a booking", async () => {
    const created = await createBooking({
      spaId: ctx.spaId,
      customerName: "Neha Gupta",
      customerPhone: "+919811119988",
      serviceId,
      dateInput: targetDate,
      localTime: "12:00",
      idempotencyKey: "verify-auth-1",
    });

    // Wrong phone must fail verification
    const badAccess = await verifyBookingAccess({
      spaId: ctx.spaId,
      customerPhone: "+919800000000",
      bookingId: created.booking.id,
      verificationCode: created.booking.verificationCode,
    });
    expect(badAccess.verified).toBe(false);

    // Wrong verification code must reject cancellation
    await expect(
      cancelBooking({
        spaId: ctx.spaId,
        bookingId: created.booking.id,
        customerPhone: "+919811119988",
        verificationCode: "0000",
      })
    ).rejects.toThrow(/verification code/i);

    // Valid phone + code reschedules successfully
    const rescheduled = await rescheduleBooking({
      spaId: ctx.spaId,
      bookingId: created.booking.id,
      customerPhone: "+919811119988",
      verificationCode: created.booking.verificationCode,
      newDateInput: targetDate,
      newLocalTime: "13:00",
    });
    expect(rescheduled.status).toBe(BookingStatus.RESCHEDULED);

    // Valid phone + code cancels successfully
    const cancelled = await cancelBooking({
      spaId: ctx.spaId,
      bookingId: created.booking.id,
      customerPhone: "+919811119988",
      verificationCode: created.booking.verificationCode,
      reason: "Plans changed",
    });
    expect(cancelled.status).toBe(BookingStatus.CANCELLED);
  });

  it("preserves confirmed booking and retries when Google Calendar fails initially", async () => {
    const mockCal = new MockCalendarProvider();
    mockCal.shouldFail = true;
    overrideProvidersForTesting({ calendar: mockCal });

    const created = await createBooking({
      spaId: ctx.spaId,
      customerName: "Vikram Joshi",
      customerPhone: "+919811114455",
      serviceId,
      dateInput: targetDate,
      localTime: "18:00",
      idempotencyKey: "cal-retry-test",
    });

    expect(created.booking.status).toBe(BookingStatus.CONFIRMED);
    expect(created.booking.calendarSyncStatus).toBe(CalendarSyncStatus.FAILED);

    // Recover calendar and run durable job queue
    mockCal.shouldFail = false;
    const processed = await processPendingJobs(10);
    expect(processed.succeeded).toBeGreaterThanOrEqual(1);

    const refreshed = await ctx.prisma.booking.findUnique({
      where: { id: created.booking.id },
    });
    expect(refreshed?.calendarSyncStatus).toBe(CalendarSyncStatus.SYNCED);
    expect(refreshed?.calendarEventId).toBeTruthy();
  });
});
