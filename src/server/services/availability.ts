import { BookingStatus } from "@prisma/client";
import { getPrisma } from "../db/prisma";
import { getProviders } from "../providers/registry";

export interface WorkingHoursDay {
  open: string;
  close: string;
  closed?: boolean;
}

export type WorkingHoursMap = Record<string, WorkingHoursDay>;

const WEEKDAY_KEYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];

/**
 * Returns local date components (YYYY, MM, DD, HH, mm, weekday 0-6) in an IANA timezone.
 */
export function getZonedParts(date: Date, timeZone: string) {
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
    weekday: "short",
  });
  const parts = formatter.formatToParts(date);
  const map: Record<string, string> = {};
  for (const p of parts) {
    map[p.type] = p.value;
  }
  const weekdayMap: Record<string, number> = {
    Sun: 0,
    Mon: 1,
    Tue: 2,
    Wed: 3,
    Thu: 4,
    Fri: 5,
    Sat: 6,
  };
  const hour = Number(map.hour === "24" ? "0" : map.hour);
  return {
    year: Number(map.year),
    month: Number(map.month),
    day: Number(map.day),
    hour,
    minute: Number(map.minute),
    second: Number(map.second),
    weekday: weekdayMap[map.weekday] ?? 0,
    dateStr: `${map.year}-${map.month}-${map.day}`,
    timeStr: `${String(hour).padStart(2, "0")}:${map.minute}`,
  };
}

/**
 * Converts a local wall-clock YYYY-MM-DD + HH:mm in `timeZone` into a UTC Date.
 */
export function zonedDateTimeToUtc(
  dateStr: string,
  timeStr: string,
  timeZone: string
): Date {
  const [y, m, d] = dateStr.split("-").map(Number);
  const [hh, mm] = timeStr.split(":").map(Number);
  if (
    !Number.isFinite(y) ||
    !Number.isFinite(m) ||
    !Number.isFinite(d) ||
    !Number.isFinite(hh) ||
    !Number.isFinite(mm)
  ) {
    throw new Error(`Invalid date/time: ${dateStr} ${timeStr}`);
  }

  // Initial UTC guess
  const utcGuess = new Date(Date.UTC(y, m - 1, d, hh, mm, 0, 0));
  const zoned = getZonedParts(utcGuess, timeZone);
  const zonedAsUtc = Date.UTC(
    zoned.year,
    zoned.month - 1,
    zoned.day,
    zoned.hour,
    zoned.minute,
    0,
    0
  );
  const targetAsUtc = Date.UTC(y, m - 1, d, hh, mm, 0, 0);
  const diffMs = targetAsUtc - zonedAsUtc;
  const adjusted = new Date(utcGuess.getTime() + diffMs);

  // Second pass handles DST boundaries accurately
  const verify = getZonedParts(adjusted, timeZone);
  const verifyAsUtc = Date.UTC(
    verify.year,
    verify.month - 1,
    verify.day,
    verify.hour,
    verify.minute,
    0,
    0
  );
  const secondDiff = targetAsUtc - verifyAsUtc;
  return new Date(adjusted.getTime() + secondDiff);
}

/**
 * Resolves natural-language relative date expressions ("today", "aaj", "tomorrow", "kal", "parso", or YYYY-MM-DD)
 * in the spa's configured timezone.
 */
export function resolveDateInTimezone(
  dateInput: string,
  timeZone: string,
  referenceNow = new Date()
): string {
  const trimmed = dateInput.trim().toLowerCase();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return trimmed;
  }

  const todayParts = getZonedParts(referenceNow, timeZone);
  const baseDateUtc = new Date(
    Date.UTC(todayParts.year, todayParts.month - 1, todayParts.day, 12, 0, 0)
  );

  if (trimmed === "today" || trimmed === "aaj") {
    return todayParts.dateStr;
  }
  if (trimmed === "tomorrow" || trimmed === "kal") {
    const tmr = new Date(baseDateUtc.getTime() + 24 * 60 * 60 * 1000);
    return tmr.toISOString().slice(0, 10);
  }
  if (
    trimmed === "day after tomorrow" ||
    trimmed === "parso" ||
    trimmed === "parson"
  ) {
    const parso = new Date(baseDateUtc.getTime() + 2 * 24 * 60 * 60 * 1000);
    return parso.toISOString().slice(0, 10);
  }

  const parsed = new Date(dateInput);
  if (!Number.isNaN(parsed.getTime())) {
    return getZonedParts(parsed, timeZone).dateStr;
  }

  throw new Error(`Unable to resolve date "${dateInput}"`);
}

function parseMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
}

function formatMinutes(total: number): string {
  const h = Math.floor(total / 60);
  const m = total % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

function overlaps(aStart: Date, aEnd: Date, bStart: Date, bEnd: Date): boolean {
  return aStart < bEnd && aEnd > bStart;
}

export interface AvailableSlot {
  startTimeIso: string;
  endTimeIso: string;
  localTime: string;
  staffId: string;
  staffName: string;
  roomId: string;
  roomName: string;
}

export async function checkSpaAvailability(params: {
  spaId: string;
  dateInput: string;
  serviceId?: string;
  packageId?: string;
  preferredTime?: string; // "17:00"
  now?: Date;
}) {
  const prisma = getPrisma();
  const spa = await prisma.spa.findUnique({ where: { id: params.spaId } });
  if (!spa) throw new Error("Spa not found");

  const now = params.now || new Date();
  const resolvedDate = resolveDateInTimezone(params.dateInput, spa.timezone, now);

  let durationMinutes = 60;
  let requiredSkillName: string | null = null;
  let serviceOrPackagePrice = 0;
  let serviceTitle = "Spa Treatment";

  if (params.serviceId) {
    const svc = await prisma.service.findFirst({
      where: { id: params.serviceId, spaId: params.spaId, isActive: true },
    });
    if (!svc) throw new Error("Requested service not found or inactive");
    durationMinutes = svc.durationMinutes;
    requiredSkillName = svc.name;
    serviceOrPackagePrice = svc.price;
    serviceTitle = svc.name;
  } else if (params.packageId) {
    const pkg = await prisma.package.findFirst({
      where: { id: params.packageId, spaId: params.spaId, isActive: true },
    });
    if (!pkg) throw new Error("Requested package not found or inactive");
    durationMinutes = pkg.durationMinutes;
    serviceOrPackagePrice = pkg.price;
    serviceTitle = pkg.name;
  }

  const dayAnchor = zonedDateTimeToUtc(resolvedDate, "12:00", spa.timezone);
  const weekday = getZonedParts(dayAnchor, spa.timezone).weekday;
  const weekdayKey = WEEKDAY_KEYS[weekday];

  const workingHours = (spa.workingHours || {}) as unknown as WorkingHoursMap;
  const dayHours = workingHours[weekdayKey];

  if (!dayHours || dayHours.closed) {
    return {
      resolvedDate,
      timezone: spa.timezone,
      serviceTitle,
      durationMinutes,
      price: serviceOrPackagePrice,
      currency: spa.currency,
      isOpen: false,
      slots: [] as AvailableSlot[],
      message: `Spa is closed on ${resolvedDate}.`,
    };
  }

  const bookingRules = (spa.bookingRules || {}) as {
    minAdvanceMinutes?: number;
    maxAdvanceDays?: number;
    bufferMinutes?: number;
  };
  const minAdvanceMs = (bookingRules.minAdvanceMinutes ?? 30) * 60 * 1000;
  const maxAdvanceDays = bookingRules.maxAdvanceDays ?? 60;
  const bufferMinutes = bookingRules.bufferMinutes ?? 15;

  const dayStartUtc = zonedDateTimeToUtc(resolvedDate, dayHours.open, spa.timezone);
  const dayEndUtc = zonedDateTimeToUtc(resolvedDate, dayHours.close, spa.timezone);

  if (
    dayStartUtc.getTime() - now.getTime() >
    maxAdvanceDays * 24 * 60 * 60 * 1000
  ) {
    return {
      resolvedDate,
      timezone: spa.timezone,
      serviceTitle,
      durationMinutes,
      price: serviceOrPackagePrice,
      currency: spa.currency,
      isOpen: true,
      slots: [] as AvailableSlot[],
      message: `Bookings can only be made up to ${maxAdvanceDays} days in advance.`,
    };
  }

  const [staffList, rooms, existingBookings, calendarBusy] = await Promise.all([
    prisma.staff.findMany({
      where: { spaId: params.spaId, isActive: true },
      include: {
        availabilities: {
          where: { dayOfWeek: weekday },
        },
      },
    }),
    prisma.room.findMany({
      where: { spaId: params.spaId, isActive: true },
    }),
    prisma.booking.findMany({
      where: {
        spaId: params.spaId,
        status: { in: [BookingStatus.CONFIRMED, BookingStatus.RESCHEDULED] },
        startTime: { lt: dayEndUtc },
        endTime: { gt: dayStartUtc },
      },
    }),
    getProviders().calendar.getBusySlots({
      spaId: params.spaId,
      timeMin: dayStartUtc,
      timeMax: dayEndUtc,
      timezone: spa.timezone,
    }),
  ]);

  const qualifiedStaff = staffList.filter((st) => {
    const avail = st.availabilities[0];
    if (!avail || !avail.isAvailable) return false;
    if (!requiredSkillName) return true;
    const skills = Array.isArray(st.skills) ? (st.skills as string[]) : [];
    return skills.some(
      (s) => s.toLowerCase() === requiredSkillName!.toLowerCase()
    );
  });

  const openMins = parseMinutes(dayHours.open);
  const closeMins = parseMinutes(dayHours.close);
  const slots: AvailableSlot[] = [];

  for (
    let startMin = openMins;
    startMin + durationMinutes <= closeMins;
    startMin += 30
  ) {
    const localTime = formatMinutes(startMin);
    const slotStart = zonedDateTimeToUtc(resolvedDate, localTime, spa.timezone);
    const slotEnd = new Date(slotStart.getTime() + durationMinutes * 60 * 1000);
    const slotEndWithBuffer = new Date(
      slotEnd.getTime() + bufferMinutes * 60 * 1000
    );

    if (slotStart.getTime() < now.getTime() + minAdvanceMs) {
      continue;
    }

    // Check external calendar busy blocks
    if (
      calendarBusy.some((busy) => overlaps(slotStart, slotEnd, busy.start, busy.end))
    ) {
      continue;
    }

    // Find an available qualified therapist
    const freeStaff = qualifiedStaff.find((st) => {
      const avail = st.availabilities[0];
      const stStartMin = parseMinutes(avail.startTime);
      const stEndMin = parseMinutes(avail.endTime);
      if (startMin < stStartMin || startMin + durationMinutes > stEndMin) {
        return false;
      }
      const busyWithBooking = existingBookings.some(
        (b) =>
          b.staffId === st.id &&
          overlaps(slotStart, slotEndWithBuffer, b.startTime, b.endTime)
      );
      return !busyWithBooking;
    });

    if (!freeStaff) continue;

    // Find an available room
    const freeRoom = rooms.find((rm) => {
      const busyRoom = existingBookings.some(
        (b) =>
          b.roomId === rm.id &&
          overlaps(slotStart, slotEndWithBuffer, b.startTime, b.endTime)
      );
      return !busyRoom;
    });

    if (!freeRoom) continue;

    slots.push({
      startTimeIso: slotStart.toISOString(),
      endTimeIso: slotEnd.toISOString(),
      localTime,
      staffId: freeStaff.id,
      staffName: freeStaff.name,
      roomId: freeRoom.id,
      roomName: freeRoom.name,
    });
  }

  let requestedSlotMatch: AvailableSlot | null = null;
  if (params.preferredTime) {
    requestedSlotMatch =
      slots.find((s) => s.localTime === params.preferredTime) || null;
  }

  return {
    resolvedDate,
    timezone: spa.timezone,
    serviceTitle,
    durationMinutes,
    price: serviceOrPackagePrice,
    currency: spa.currency,
    isOpen: true,
    requestedSlotAvailable: params.preferredTime
      ? Boolean(requestedSlotMatch)
      : undefined,
    requestedSlot: requestedSlotMatch,
    slots,
  };
}
