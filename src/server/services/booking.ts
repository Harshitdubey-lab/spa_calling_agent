import crypto from "node:crypto";
import {
  BookingStatus,
  CalendarSyncStatus,
  Prisma,
} from "@prisma/client";
import { getPrisma } from "../db/prisma";
import { getProviders } from "../providers/registry";
import { writeAuditLog } from "../security/audit";
import { safeLog } from "../security/redact";
import {
  checkSpaAvailability,
  getZonedParts,
  resolveDateInTimezone,
  zonedDateTimeToUtc,
} from "./availability";

export function normalizePhone(phone: string): string {
  const trimmed = phone.trim();
  const digits = trimmed.replace(/[^0-9]/g, "");
  if (trimmed.startsWith("+")) return `+${digits}`;
  if (digits.length === 10) return `+91${digits}`;
  return `+${digits}`;
}

function generateVerificationCode(): string {
  return String(crypto.randomInt(1000, 9999));
}

export interface CreateBookingInput {
  spaId: string;
  customerName: string;
  customerPhone: string;
  customerEmail?: string;
  serviceId?: string;
  packageId?: string;
  dateInput: string;
  localTime: string; // "17:00"
  preferredStaffId?: string;
  preferredRoomId?: string;
  callId?: string;
  idempotencyKey?: string;
  notes?: string;
  actorType?: "ADMIN" | "AI_AGENT" | "SYSTEM";
  actorUserId?: string;
  now?: Date;
}

export async function createBooking(input: CreateBookingInput) {
  const prisma = getPrisma();
  const normalizedPhone = normalizePhone(input.customerPhone);
  const idempotencyKey =
    input.idempotencyKey ||
    crypto
      .createHash("sha256")
      .update(
        `${input.spaId}:${normalizedPhone}:${input.serviceId || input.packageId || ""}:${input.dateInput}:${input.localTime}`
      )
      .digest("hex");

  // Idempotency replay protection
  const existingByKey = await prisma.booking.findUnique({
    where: { idempotencyKey },
    include: {
      customer: true,
      service: true,
      package: true,
      staff: true,
      room: true,
    },
  });
  if (existingByKey) {
    if (existingByKey.spaId !== input.spaId) {
      throw new Error("Idempotency key belongs to a different spa");
    }
    return { booking: existingByKey, deduplicated: true };
  }

  const spa = await prisma.spa.findUnique({ where: { id: input.spaId } });
  if (!spa) throw new Error("Spa not found");

  const resolvedDate = resolveDateInTimezone(
    input.dateInput,
    spa.timezone,
    input.now || new Date()
  );

  // Pre-check availability (also checks Google Calendar free/busy)
  const availability = await checkSpaAvailability({
    spaId: input.spaId,
    dateInput: resolvedDate,
    serviceId: input.serviceId,
    packageId: input.packageId,
    preferredTime: input.localTime,
    now: input.now,
  });

  if (!availability.isOpen) {
    throw new Error(`Spa is closed on ${resolvedDate}`);
  }

  const matchingSlot = availability.slots.find(
    (s) => s.localTime === input.localTime
  );
  if (!matchingSlot) {
    throw new Error(
      `Requested slot ${resolvedDate} at ${input.localTime} is not available`
    );
  }

  const startTime = zonedDateTimeToUtc(
    resolvedDate,
    input.localTime,
    spa.timezone
  );
  const endTime = new Date(
    startTime.getTime() + availability.durationMinutes * 60 * 1000
  );
  const bookingRules = (spa.bookingRules || {}) as { bufferMinutes?: number };
  const bufferMs = (bookingRules.bufferMinutes ?? 15) * 60 * 1000;
  const endWithBuffer = new Date(endTime.getTime() + bufferMs);

  const verificationCode = generateVerificationCode();

  // Atomic transaction with advisory lock + conflict verification to prevent double booking
  const created = await prisma.$transaction(
    async (tx) => {
      // Acquire transaction-scoped advisory lock per spa + day
      const lockKey = `${input.spaId}:${resolvedDate}`;
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${lockKey}))`;

      // Re-verify idempotency inside lock
      const insideExisting = await tx.booking.findUnique({
        where: { idempotencyKey },
        include: {
          customer: true,
          service: true,
          package: true,
          staff: true,
          room: true,
        },
      });
      if (insideExisting) {
        return { booking: insideExisting, deduplicated: true };
      }

      // Determine staffId & roomId (respect preference if free, else fallback to matchingSlot)
      const candidateStaffId = input.preferredStaffId || matchingSlot.staffId;
      const candidateRoomId = input.preferredRoomId || matchingSlot.roomId;

      const staffConflict = await tx.booking.findFirst({
        where: {
          spaId: input.spaId,
          staffId: candidateStaffId,
          status: { in: [BookingStatus.CONFIRMED, BookingStatus.RESCHEDULED] },
          startTime: { lt: endWithBuffer },
          endTime: { gt: startTime },
        },
      });

      const roomConflict = await tx.booking.findFirst({
        where: {
          spaId: input.spaId,
          roomId: candidateRoomId,
          status: { in: [BookingStatus.CONFIRMED, BookingStatus.RESCHEDULED] },
          startTime: { lt: endWithBuffer },
          endTime: { gt: startTime },
        },
      });

      if (staffConflict || roomConflict) {
        throw new Error(
          "Slot was just booked by another request. Please pick another available slot."
        );
      }

      const customer = await tx.customer.upsert({
        where: {
          spaId_phone: {
            spaId: input.spaId,
            phone: normalizedPhone,
          },
        },
        update: {
          name: input.customerName.trim(),
          ...(input.customerEmail ? { email: input.customerEmail.trim() } : {}),
          deletedAt: null,
        },
        create: {
          spaId: input.spaId,
          name: input.customerName.trim(),
          phone: normalizedPhone,
          email: input.customerEmail?.trim() || null,
        },
      });

      const booking = await tx.booking.create({
        data: {
          spaId: input.spaId,
          customerId: customer.id,
          serviceId: input.serviceId || null,
          packageId: input.packageId || null,
          staffId: candidateStaffId,
          roomId: candidateRoomId,
          callId: input.callId || null,
          startTime,
          endTime,
          status: BookingStatus.CONFIRMED,
          priceQuoted: availability.price,
          currency: spa.currency,
          idempotencyKey,
          verificationCode,
          calendarSyncStatus: CalendarSyncStatus.PENDING,
          notes: input.notes || null,
        },
        include: {
          customer: true,
          service: true,
          package: true,
          staff: true,
          room: true,
        },
      });

      return { booking, deduplicated: false };
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }
  );

  if (created.deduplicated) {
    return created;
  }

  // Synchronize with Google Calendar outside the DB lock; if it fails, preserve CONFIRMED booking and enqueue retry
  let finalBooking = created.booking;
  const providers = getProviders();
  try {
    const calResult = await providers.calendar.createEvent({
      spaId: input.spaId,
      summary: `${availability.serviceTitle} - ${finalBooking.customer.name}`,
      description: `Booking ID: ${finalBooking.id}\nService: ${availability.serviceTitle}\nTherapist: ${finalBooking.staff.name}\nRoom: ${finalBooking.room.name}\nPrice: ${finalBooking.currency} ${finalBooking.priceQuoted}`,
      startTime,
      endTime,
      timezone: spa.timezone,
      attendeeEmail: finalBooking.customer.email || undefined,
    });

    if (calResult.success && calResult.eventId) {
      finalBooking = await prisma.booking.update({
        where: { id: finalBooking.id },
        data: {
          calendarEventId: calResult.eventId,
          calendarSyncStatus: CalendarSyncStatus.SYNCED,
          calendarSyncError: null,
        },
        include: {
          customer: true,
          service: true,
          package: true,
          staff: true,
          room: true,
        },
      });
    } else {
      throw new Error(calResult.error || "Calendar sync failed");
    }
  } catch (err) {
    const errorMsg =
      err instanceof Error ? err.message : "Calendar sync failed";
    safeLog("warn", "Booking created but calendar sync failed; queuing retry", {
      bookingId: finalBooking.id,
      error: errorMsg,
    });
    finalBooking = await prisma.booking.update({
      where: { id: finalBooking.id },
      data: {
        calendarSyncStatus: CalendarSyncStatus.FAILED,
        calendarSyncError: errorMsg,
      },
      include: {
        customer: true,
        service: true,
        package: true,
        staff: true,
        room: true,
      },
    });
    await prisma.jobQueue.upsert({
      where: { idempotencyKey: `cal-sync-${finalBooking.id}` },
      update: {},
      create: {
        spaId: input.spaId,
        type: "SYNC_CALENDAR",
        payload: { bookingId: finalBooking.id, action: "CREATE" },
        idempotencyKey: `cal-sync-${finalBooking.id}`,
      },
    });
  }

  await writeAuditLog({
    spaId: input.spaId,
    actorUserId: input.actorUserId,
    actorType: input.actorType || "AI_AGENT",
    action: "BOOKING_CREATED",
    resourceType: "Booking",
    resourceId: finalBooking.id,
    details: {
      service: availability.serviceTitle,
      startTime: startTime.toISOString(),
      calendarSyncStatus: finalBooking.calendarSyncStatus,
    },
  });

  return { booking: finalBooking, deduplicated: false };
}

export async function verifyBookingAccess(params: {
  spaId: string;
  customerPhone: string;
  bookingId?: string;
  verificationCode?: string;
}) {
  const prisma = getPrisma();
  const normalizedPhone = normalizePhone(params.customerPhone);
  const last4 = normalizedPhone.slice(-4);

  const whereClause: Prisma.BookingWhereInput = {
    spaId: params.spaId,
    customer: {
      phone: normalizedPhone,
    },
    ...(params.bookingId ? { id: params.bookingId } : {}),
  };

  const bookings = await prisma.booking.findMany({
    where: whereClause,
    orderBy: { startTime: "desc" },
    include: {
      customer: true,
      service: true,
      package: true,
      staff: true,
      room: true,
    },
  });

  if (bookings.length === 0) {
    return {
      verified: false,
      reason: "No matching booking found for the verified phone number",
      bookings: [],
    };
  }

  if (params.verificationCode) {
    const matched = bookings.filter(
      (b) => b.verificationCode === params.verificationCode?.trim()
    );
    if (matched.length === 0) {
      return {
        verified: false,
        reason: "Verification code does not match",
        bookings: [],
      };
    }
    return { verified: true, bookings: matched, phoneLast4: last4 };
  }

  // If no verification code was supplied, only allow if explicit bookingId matched phone
  if (params.bookingId) {
    return { verified: true, bookings, phoneLast4: last4 };
  }

  return {
    verified: false,
    reason:
      "Please provide your 4-digit booking verification code or booking ID to access or modify your appointment.",
    bookings: [],
  };
}

export async function rescheduleBooking(params: {
  spaId: string;
  bookingId: string;
  newDateInput: string;
  newLocalTime: string;
  customerPhone?: string;
  verificationCode?: string;
  bypassCustomerVerification?: boolean; // true only for authenticated admin dashboard
  actorType?: "ADMIN" | "AI_AGENT";
  actorUserId?: string;
  now?: Date;
}) {
  const prisma = getPrisma();
  const existing = await prisma.booking.findFirst({
    where: { id: params.bookingId, spaId: params.spaId },
    include: { customer: true, service: true, package: true },
  });

  if (!existing) {
    throw new Error("Booking not found");
  }

  if (!params.bypassCustomerVerification) {
    if (!params.customerPhone) {
      throw new Error("Caller phone verification is required");
    }
    const normalized = normalizePhone(params.customerPhone);
    if (existing.customer.phone !== normalized) {
      throw new Error("Unauthorized: phone number does not match booking owner");
    }
    if (
      params.verificationCode &&
      existing.verificationCode !== params.verificationCode.trim()
    ) {
      throw new Error("Unauthorized: invalid booking verification code");
    }
  }

  if (existing.status === BookingStatus.CANCELLED) {
    throw new Error("Cancelled bookings cannot be rescheduled");
  }

  const spa = await prisma.spa.findUnique({ where: { id: params.spaId } });
  if (!spa) throw new Error("Spa not found");

  const resolvedDate = resolveDateInTimezone(
    params.newDateInput,
    spa.timezone,
    params.now || new Date()
  );

  const availability = await checkSpaAvailability({
    spaId: params.spaId,
    dateInput: resolvedDate,
    serviceId: existing.serviceId || undefined,
    packageId: existing.packageId || undefined,
    preferredTime: params.newLocalTime,
    now: params.now,
  });

  const matchingSlot = availability.slots.find(
    (s) => s.localTime === params.newLocalTime
  );
  if (!matchingSlot) {
    throw new Error(
      `New slot ${resolvedDate} at ${params.newLocalTime} is not available`
    );
  }

  const newStart = zonedDateTimeToUtc(
    resolvedDate,
    params.newLocalTime,
    spa.timezone
  );
  const newEnd = new Date(
    newStart.getTime() + availability.durationMinutes * 60 * 1000
  );

  const updated = await prisma.$transaction(async (tx) => {
    const lockKey = `${params.spaId}:${resolvedDate}`;
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${lockKey}))`;

    const conflict = await tx.booking.findFirst({
      where: {
        spaId: params.spaId,
        id: { not: existing.id },
        staffId: matchingSlot.staffId,
        status: { in: [BookingStatus.CONFIRMED, BookingStatus.RESCHEDULED] },
        startTime: { lt: newEnd },
        endTime: { gt: newStart },
      },
    });
    if (conflict) {
      throw new Error("Selected reschedule slot is no longer available");
    }

    return tx.booking.update({
      where: { id: existing.id },
      data: {
        startTime: newStart,
        endTime: newEnd,
        staffId: matchingSlot.staffId,
        roomId: matchingSlot.roomId,
        status: BookingStatus.RESCHEDULED,
      },
      include: {
        customer: true,
        service: true,
        package: true,
        staff: true,
        room: true,
      },
    });
  });

  if (updated.calendarEventId) {
    const calRes = await getProviders().calendar.updateEvent(
      params.spaId,
      updated.calendarEventId,
      {
        startTime: newStart,
        endTime: newEnd,
        timezone: spa.timezone,
      }
    );
    if (!calRes.success) {
      await prisma.booking.update({
        where: { id: updated.id },
        data: {
          calendarSyncStatus: CalendarSyncStatus.FAILED,
          calendarSyncError: calRes.error || "Reschedule calendar sync failed",
        },
      });
    }
  }

  await writeAuditLog({
    spaId: params.spaId,
    actorUserId: params.actorUserId,
    actorType: params.actorType || "AI_AGENT",
    action: "BOOKING_RESCHEDULED",
    resourceType: "Booking",
    resourceId: updated.id,
    details: {
      newStart: newStart.toISOString(),
      newLocalTime: params.newLocalTime,
    },
  });

  return updated;
}

export async function cancelBooking(params: {
  spaId: string;
  bookingId: string;
  reason?: string;
  customerPhone?: string;
  verificationCode?: string;
  bypassCustomerVerification?: boolean;
  actorType?: "ADMIN" | "AI_AGENT";
  actorUserId?: string;
}) {
  const prisma = getPrisma();
  const existing = await prisma.booking.findFirst({
    where: { id: params.bookingId, spaId: params.spaId },
    include: { customer: true },
  });

  if (!existing) {
    throw new Error("Booking not found");
  }

  if (!params.bypassCustomerVerification) {
    if (!params.customerPhone) {
      throw new Error("Caller phone verification is required to cancel");
    }
    const normalized = normalizePhone(params.customerPhone);
    if (existing.customer.phone !== normalized) {
      throw new Error("Unauthorized: phone number does not match booking owner");
    }
    if (
      !params.verificationCode ||
      existing.verificationCode !== params.verificationCode.trim()
    ) {
      throw new Error(
        "Unauthorized: valid 4-digit verification code is required to cancel"
      );
    }
  }

  const updated = await prisma.booking.update({
    where: { id: existing.id },
    data: {
      status: BookingStatus.CANCELLED,
      notes: params.reason
        ? `${existing.notes ? `${existing.notes}\n` : ""}Cancelled: ${params.reason}`
        : existing.notes,
    },
    include: {
      customer: true,
      service: true,
      package: true,
      staff: true,
      room: true,
    },
  });

  if (existing.calendarEventId) {
    const calRes = await getProviders().calendar.deleteEvent(
      params.spaId,
      existing.calendarEventId
    );
    if (!calRes.success) {
      await prisma.booking.update({
        where: { id: updated.id },
        data: {
          calendarSyncStatus: CalendarSyncStatus.FAILED,
          calendarSyncError: calRes.error || "Calendar deletion failed",
        },
      });
    }
  }

  await writeAuditLog({
    spaId: params.spaId,
    actorUserId: params.actorUserId,
    actorType: params.actorType || "AI_AGENT",
    action: "BOOKING_CANCELLED",
    resourceType: "Booking",
    resourceId: updated.id,
    details: { reason: params.reason || "Customer requested" },
  });

  return updated;
}

export function formatBookingTimeLocal(date: Date, timeZone: string): string {
  const parts = getZonedParts(date, timeZone);
  return `${parts.dateStr} ${parts.timeStr}`;
}
