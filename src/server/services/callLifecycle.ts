import {
  CallDirection,
  CallStatus,
  DeliveryStatus,
  NotificationChannel,
  Prisma,
} from "@prisma/client";
import { getEnv } from "../config/env";
import { getPrisma } from "../db/prisma";
import {
  generateCallSummary,
  type TranscriptEntry,
} from "../providers/openai/summary";
import { enqueueJob, processPendingJobs } from "./jobQueue";

export async function startOrGetCall(params: {
  spaId: string;
  callSid: string;
  callerPhone?: string;
  direction?: CallDirection;
  isSimulated?: boolean;
}) {
  const prisma = getPrisma();
  const existing = await prisma.call.findUnique({
    where: { callSid: params.callSid },
  });
  if (existing) return existing;

  const spa = await prisma.spa.findUnique({ where: { id: params.spaId } });

  return prisma.call.create({
    data: {
      spaId: params.spaId,
      callSid: params.callSid,
      callerPhone: params.callerPhone || null,
      direction: params.direction || CallDirection.INBOUND,
      status: CallStatus.IN_PROGRESS,
      language: spa?.agentLanguage || "hinglish",
      transcript: [] as Prisma.InputJsonValue,
      events: [
        {
          type: "call_started",
          timestamp: new Date().toISOString(),
        },
      ] as Prisma.InputJsonValue,
      isSimulated: Boolean(params.isSimulated),
    },
  });
}

export async function appendTranscriptTurn(
  callId: string,
  entry: TranscriptEntry
): Promise<void> {
  const prisma = getPrisma();
  const call = await prisma.call.findUnique({
    where: { id: callId },
    select: { transcript: true },
  });
  if (!call) return;
  const list = Array.isArray(call.transcript)
    ? (call.transcript as unknown as TranscriptEntry[])
    : [];
  list.push(entry);
  await prisma.call.update({
    where: { id: callId },
    data: {
      transcript: list as unknown as Prisma.InputJsonValue,
    },
  });
}

export async function finalizeCallAndNotify(params: {
  callId: string;
  status?: CallStatus;
  durationSeconds?: number;
  language?: string;
  processNotificationsImmediately?: boolean;
}) {
  const prisma = getPrisma();
  const env = getEnv();

  const call = await prisma.call.findUnique({
    where: { id: params.callId },
    include: {
      spa: true,
      customer: true,
      bookings: {
        include: { service: true, package: true },
      },
      callbackTasks: true,
      summary: true,
    },
  });

  if (!call) throw new Error("Call not found");

  const endedAt = call.endedAt || new Date();
  const durationSeconds =
    params.durationSeconds ??
    call.durationSeconds ??
    Math.max(
      1,
      Math.round((endedAt.getTime() - call.startedAt.getTime()) / 1000)
    );

  const updatedCall = await prisma.call.update({
    where: { id: call.id },
    data: {
      status: params.status || (call.status === CallStatus.TRANSFERRED ? CallStatus.TRANSFERRED : CallStatus.COMPLETED),
      endedAt,
      durationSeconds,
      ...(params.language ? { language: params.language } : {}),
    },
  });

  // Avoid duplicate summary generation if already generated
  if (call.summary) {
    return { call: updatedCall, summary: call.summary };
  }

  const services = await prisma.service.findMany({
    where: { spaId: call.spaId, isActive: true },
    select: { name: true },
  });

  const transcript = Array.isArray(call.transcript)
    ? (call.transcript as unknown as TranscriptEntry[])
    : [];

  const linkedCustomerName =
    call.customer?.name ||
    call.bookings[0]?.customerId
      ? (
          await prisma.customer.findUnique({
            where: {
              id: call.customer?.id || call.bookings[0].customerId,
            },
            select: { name: true },
          })
        )?.name
      : null;

  const generated = await generateCallSummary({
    callerPhone: call.callerPhone,
    customerName: linkedCustomerName,
    language: params.language || call.language,
    transcript,
    bookings: call.bookings,
    knownServiceNames: services.map((s) => s.name),
    handoffStatus: call.handoffStatus,
    hasOpenCallback: call.callbackTasks.length > 0,
  });

  const summary = await prisma.callSummary.create({
    data: {
      spaId: call.spaId,
      callId: call.id,
      callerPhone: generated.callerPhone,
      customerName: generated.customerName,
      callDate: call.startedAt,
      durationSeconds,
      language: generated.language,
      mainQuery: generated.mainQuery,
      servicesDiscussed: generated.servicesDiscussed as Prisma.InputJsonValue,
      bookingStatus: generated.bookingStatus,
      appointmentTime: generated.appointmentTime,
      priceQuoted: generated.priceQuoted,
      complaint: generated.complaint,
      callbackRequired: generated.callbackRequired,
      recommendedAction: generated.recommendedAction,
      handoffStatus: generated.handoffStatus,
      shortSummary: generated.shortSummary,
      structuredData: generated as unknown as Prisma.InputJsonValue,
    },
  });

  const ownerEmail = call.spa.ownerEmail || env.SPA_OWNER_EMAIL;
  const emailIdempotencyKey = `call-summary-email-${call.id}`;

  const emailText = [
    `Spa: ${call.spa.name}`,
    `Call ID: ${call.id}`,
    `Customer: ${summary.customerName}`,
    `Caller Phone: ${summary.callerPhone}`,
    `Date/Time: ${summary.callDate.toISOString()}`,
    `Duration: ${summary.durationSeconds}s`,
    `Language: ${summary.language}`,
    `Main Query: ${summary.mainQuery}`,
    `Services Discussed: ${generated.servicesDiscussed.join(", ") || "none"}`,
    `Booking Status: ${summary.bookingStatus}`,
    `Appointment: ${summary.appointmentTime}`,
    `Price Quoted: ${summary.priceQuoted}`,
    `Complaint: ${summary.complaint}`,
    `Handoff Status: ${summary.handoffStatus}`,
    `Callback Required: ${summary.callbackRequired ? "Yes" : "No"}`,
    `Recommended Action: ${summary.recommendedAction}`,
    "",
    `Summary: ${summary.shortSummary}`,
  ].join("\n");

  const emailNotif = await prisma.notification.upsert({
    where: { idempotencyKey: emailIdempotencyKey },
    update: {},
    create: {
      spaId: call.spaId,
      callId: call.id,
      channel: NotificationChannel.EMAIL,
      recipient: ownerEmail,
      subject: `[${call.spa.name}] Call Summary - ${summary.customerName} (${summary.bookingStatus})`,
      body: emailText,
      status: DeliveryStatus.PENDING,
      idempotencyKey: emailIdempotencyKey,
    },
  });

  await enqueueJob({
    spaId: call.spaId,
    type: "SEND_NOTIFICATION",
    payload: { notificationId: emailNotif.id },
    idempotencyKey: `job-${emailIdempotencyKey}`,
  });

  // Optional WhatsApp summary if configured
  const whatsappRecipient = env.WHATSAPP_OWNER_NUMBER || call.spa.escalationPhone;
  if (env.WHATSAPP_ACCESS_TOKEN && whatsappRecipient) {
    const waKey = `call-summary-wa-${call.id}`;
    const waNotif = await prisma.notification.upsert({
      where: { idempotencyKey: waKey },
      update: {},
      create: {
        spaId: call.spaId,
        callId: call.id,
        channel: NotificationChannel.WHATSAPP,
        recipient: whatsappRecipient,
        body: `[${call.spa.name}] Call Summary: ${summary.customerName} | Query: ${summary.mainQuery} | Outcome: ${summary.bookingStatus} | Follow-up: ${summary.callbackRequired ? "Yes" : "No"}`,
        status: DeliveryStatus.PENDING,
        idempotencyKey: waKey,
      },
    });
    await enqueueJob({
      spaId: call.spaId,
      type: "SEND_NOTIFICATION",
      payload: { notificationId: waNotif.id },
      idempotencyKey: `job-${waKey}`,
    });
  }

  if (params.processNotificationsImmediately) {
    await processPendingJobs(10);
  }

  return { call: updatedCall, summary };
}
