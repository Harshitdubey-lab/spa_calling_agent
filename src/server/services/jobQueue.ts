import {
  CalendarSyncStatus,
  DeliveryStatus,
  JobStatus,
  Prisma,
} from "@prisma/client";
import { getEnv } from "../config/env";
import { getPrisma } from "../db/prisma";
import { getProviders } from "../providers/registry";
import { safeLog } from "../security/redact";

export type JobType = "SEND_NOTIFICATION" | "SYNC_CALENDAR" | "OUTBOUND_CALL";

export async function enqueueJob(params: {
  spaId: string;
  type: JobType;
  payload: Record<string, unknown>;
  idempotencyKey: string;
  runAt?: Date;
  maxAttempts?: number;
}) {
  const prisma = getPrisma();
  return prisma.jobQueue.upsert({
    where: { idempotencyKey: params.idempotencyKey },
    update: {},
    create: {
      spaId: params.spaId,
      type: params.type,
      payload: params.payload as Prisma.InputJsonValue,
      idempotencyKey: params.idempotencyKey,
      runAt: params.runAt || new Date(),
      maxAttempts: params.maxAttempts ?? 5,
    },
  });
}

async function handleNotificationJob(notificationId: string): Promise<void> {
  const prisma = getPrisma();
  const env = getEnv();
  const providers = getProviders();

  const notif = await prisma.notification.findUnique({
    where: { id: notificationId },
  });
  if (!notif) return;

  // Duplicate-delivery prevention
  if (notif.status === DeliveryStatus.SENT) {
    return;
  }

  await prisma.notification.update({
    where: { id: notif.id },
    data: {
      status: DeliveryStatus.PROCESSING,
      attempts: { increment: 1 },
    },
  });

  if (notif.channel === "EMAIL") {
    const res = await providers.email.sendEmail({
      spaId: notif.spaId,
      to: notif.recipient,
      from: env.EMAIL_FROM,
      subject: notif.subject || "Spa AI Receptionist Update",
      text: notif.body,
      idempotencyKey: notif.idempotencyKey,
    });

    if (!res.success) {
      await prisma.notification.update({
        where: { id: notif.id },
        data: {
          status: DeliveryStatus.FAILED,
          lastError: res.error || "Email delivery failed",
          nextRetryAt: new Date(Date.now() + 60 * 1000),
        },
      });
      throw new Error(res.error || "Email delivery failed");
    }

    await prisma.notification.update({
      where: { id: notif.id },
      data: {
        status: DeliveryStatus.SENT,
        sentAt: new Date(),
        lastError: null,
      },
    });
  } else if (notif.channel === "WHATSAPP") {
    const res = await providers.whatsapp.sendTextMessage({
      to: notif.recipient,
      body: notif.body,
    });
    if (!res.success) {
      await prisma.notification.update({
        where: { id: notif.id },
        data: {
          status: DeliveryStatus.FAILED,
          lastError: res.error || "WhatsApp delivery failed",
          nextRetryAt: new Date(Date.now() + 60 * 1000),
        },
      });
      throw new Error(res.error || "WhatsApp delivery failed");
    }
    await prisma.notification.update({
      where: { id: notif.id },
      data: {
        status: DeliveryStatus.SENT,
        sentAt: new Date(),
        lastError: null,
      },
    });
  }
}

async function handleCalendarSyncJob(bookingId: string): Promise<void> {
  const prisma = getPrisma();
  const booking = await prisma.booking.findUnique({
    where: { id: bookingId },
    include: { spa: true, customer: true, service: true, package: true, staff: true, room: true },
  });
  if (!booking) return;
  if (booking.calendarSyncStatus === CalendarSyncStatus.SYNCED) return;

  const title = booking.service?.name || booking.package?.name || "Spa Booking";
  const res = await getProviders().calendar.createEvent({
    spaId: booking.spaId,
    summary: `${title} - ${booking.customer.name}`,
    description: `Booking ID: ${booking.id}\nTherapist: ${booking.staff.name}\nRoom: ${booking.room.name}`,
    startTime: booking.startTime,
    endTime: booking.endTime,
    timezone: booking.spa.timezone,
    attendeeEmail: booking.customer.email || undefined,
  });

  if (!res.success || !res.eventId) {
    await prisma.booking.update({
      where: { id: booking.id },
      data: {
        calendarSyncStatus: CalendarSyncStatus.FAILED,
        calendarSyncError: res.error || "Calendar retry failed",
      },
    });
    throw new Error(res.error || "Calendar retry failed");
  }

  await prisma.booking.update({
    where: { id: booking.id },
    data: {
      calendarEventId: res.eventId,
      calendarSyncStatus: CalendarSyncStatus.SYNCED,
      calendarSyncError: null,
    },
  });
}

export async function processPendingJobs(limit = 10): Promise<{
  processed: number;
  succeeded: number;
  failed: number;
}> {
  const prisma = getPrisma();
  const now = new Date();
  const candidates = await prisma.jobQueue.findMany({
    where: {
      status: { in: [JobStatus.PENDING, JobStatus.FAILED] },
      runAt: { lte: now },
    },
    orderBy: { runAt: "asc" },
    take: limit,
  });

  let processed = 0;
  let succeeded = 0;
  let failed = 0;

  for (const job of candidates) {
    if (job.attempts >= job.maxAttempts) continue;

    // Optimistically claim the job
    const claimed = await prisma.jobQueue.updateMany({
      where: {
        id: job.id,
        status: { in: [JobStatus.PENDING, JobStatus.FAILED] },
      },
      data: {
        status: JobStatus.PROCESSING,
        lockedAt: new Date(),
        attempts: { increment: 1 },
      },
    });
    if (claimed.count === 0) continue;

    processed += 1;
    const payload = (job.payload || {}) as Record<string, unknown>;

    try {
      if (job.type === "SEND_NOTIFICATION" && typeof payload.notificationId === "string") {
        await handleNotificationJob(payload.notificationId);
      } else if (job.type === "SYNC_CALENDAR" && typeof payload.bookingId === "string") {
        await handleCalendarSyncJob(payload.bookingId);
      }

      await prisma.jobQueue.update({
        where: { id: job.id },
        data: {
          status: JobStatus.COMPLETED,
          completedAt: new Date(),
          lastError: null,
        },
      });
      succeeded += 1;
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      const nextAttemptNum = job.attempts + 1;
      const backoffMs = Math.min(30 * 60 * 1000, Math.pow(2, nextAttemptNum) * 1000);
      await prisma.jobQueue.update({
        where: { id: job.id },
        data: {
          status: JobStatus.FAILED,
          lastError: msg,
          runAt: new Date(Date.now() + backoffMs),
        },
      });
      failed += 1;
      safeLog("warn", "Background job failed; scheduled retry", {
        jobId: job.id,
        type: job.type,
        attempt: nextAttemptNum,
        error: msg,
      });
    }
  }

  return { processed, succeeded, failed };
}

let workerTimer: NodeJS.Timeout | null = null;

export function startBackgroundJobWorker(intervalMs = 5000): void {
  if (workerTimer) return;
  workerTimer = setInterval(() => {
    processPendingJobs(10).catch((err) => {
      safeLog("error", "Background job worker loop error", {
        error: err instanceof Error ? err.message : String(err),
      });
    });
  }, intervalMs);
  workerTimer.unref();
}

export function stopBackgroundJobWorker(): void {
  if (workerTimer) {
    clearInterval(workerTimer);
    workerTimer = null;
  }
}
