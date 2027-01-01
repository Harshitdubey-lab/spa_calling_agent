import { CallDirection, CallStatus } from "@prisma/client";
import { getEnv, getProviderModes } from "../config/env";
import { getPrisma } from "../db/prisma";
import { getProviders } from "../providers/registry";
import { writeAuditLog } from "../security/audit";
import { finalizeCallAndNotify } from "./callLifecycle";

export type DialerUiStatus = "ringing" | "connected" | "completed" | "failed";

const E164_REGEX = /^\+[1-9]\d{6,14}$/;

export function validateE164PhoneNumber(raw: string): {
  valid: boolean;
  normalized: string;
  error?: string;
} {
  const cleaned = raw.replace(/[\s()-]/g, "").trim();
  if (!cleaned.startsWith("+")) {
    return {
      valid: false,
      normalized: cleaned,
      error:
        "Phone number must include a country code starting with '+' (e.g., +919876543210 or +14155551234).",
    };
  }
  if (!E164_REGEX.test(cleaned)) {
    return {
      valid: false,
      normalized: cleaned,
      error:
        "Invalid phone number format. Use E.164 format with country code (+ followed by 7 to 15 digits).",
    };
  }
  return { valid: true, normalized: cleaned };
}

export function mapCallStatusToDialerStatus(status: CallStatus): DialerUiStatus {
  switch (status) {
    case CallStatus.INITIATED:
      return "ringing";
    case CallStatus.IN_PROGRESS:
      return "connected";
    case CallStatus.COMPLETED:
    case CallStatus.TRANSFERRED:
      return "completed";
    case CallStatus.FAILED:
    case CallStatus.NO_ANSWER:
    default:
      return "failed";
  }
}

export async function getDialerStatusContext(spaId: string) {
  const env = getEnv();
  const modes = getProviderModes(env);
  const telephony = getProviders().telephony;
  const prisma = getPrisma();

  const [isTrial, verifiedNumbers, recentManualCalls, spa] = await Promise.all([
    telephony.isTrialAccount(),
    telephony.listVerifiedCallerIds(),
    prisma.call.findMany({
      where: { spaId, direction: CallDirection.OUTBOUND },
      include: {
        summary: true,
        notifications: {
          select: { id: true, channel: true, status: true, lastError: true },
        },
      },
      orderBy: { startedAt: "desc" },
      take: 10,
    }),
    prisma.spa.findUnique({
      where: { id: spaId },
      select: { phone: true, ownerEmail: true, name: true },
    }),
  ]);

  const fromNumberRaw = env.TWILIO_PHONE_NUMBER || spa?.phone || "";
  const fromValid = validateE164PhoneNumber(fromNumberRaw);

  return {
    telephonyMode: modes.twilio,
    aiEngine: modes.aiEngine,
    isTrialMode: isTrial || env.TWILIO_TRIAL_MODE,
    allowPaidCalling: env.ALLOW_PAID_CALLING,
    fromNumber: fromNumberRaw,
    fromNumberValid: fromValid.valid,
    fromNumberError: fromValid.valid ? null : fromValid.error,
    verifiedNumbers,
    ownerEmail: spa?.ownerEmail || env.SPA_OWNER_EMAIL,
    recentCalls: recentManualCalls.map((c) => ({
      id: c.id,
      callSid: c.callSid,
      toNumber: c.callerPhone,
      status: mapCallStatusToDialerStatus(c.status),
      rawStatus: c.status,
      startedAt: c.startedAt,
      endedAt: c.endedAt,
      durationSeconds: c.durationSeconds,
      summary: c.summary,
      notifications: c.notifications,
    })),
  };
}

export async function startManualDialerCall(params: {
  spaId: string;
  userId: string;
  toPhoneNumber: string;
}) {
  const env = getEnv();
  const prisma = getPrisma();
  const providers = getProviders();

  // 1. Validate destination phone number with country code
  const destCheck = validateE164PhoneNumber(params.toPhoneNumber);
  if (!destCheck.valid) {
    throw new Error(destCheck.error);
  }
  const targetNumber = destCheck.normalized;

  const spa = await prisma.spa.findUnique({ where: { id: params.spaId } });
  if (!spa) throw new Error("Spa not found");

  // 2. Validate caller ID / Twilio From number
  const fromRaw = env.TWILIO_PHONE_NUMBER || spa.phone;
  const fromCheck = validateE164PhoneNumber(fromRaw);
  if (!fromCheck.valid) {
    throw new Error(
      `Configured TWILIO_PHONE_NUMBER ("${fromRaw || "empty"}") is missing a country code (+...). Update TWILIO_PHONE_NUMBER in .env with E.164 format (e.g. +1... or +91...).`
    );
  }

  // 3. Enforce Trial Mode / Paid Calling Approval guardrails
  const accountIsTrial = await providers.telephony.isTrialAccount();
  const effectiveTrialMode = accountIsTrial || env.TWILIO_TRIAL_MODE;

  if (!effectiveTrialMode && !env.ALLOW_PAID_CALLING) {
    throw new Error(
      "Paid calling is disabled by default (ALLOW_PAID_CALLING=false). Approve paid calling in .env only when you intend to place paid calls."
    );
  }

  if (effectiveTrialMode) {
    const verifiedNumbers = await providers.telephony.listVerifiedCallerIds();
    const isVerified = verifiedNumbers.some(
      (num) => validateE164PhoneNumber(num).normalized === targetNumber
    );
    if (!isVerified) {
      throw new Error(
        `Trial mode only allows verified destination numbers. ${targetNumber} is not verified on your Twilio Trial account. Verify it in Twilio Console -> Verified Caller IDs or add it to TWILIO_TRIAL_VERIFIED_NUMBERS.`
      );
    }
  }

  // 4. Warn if PUBLIC_BASE_URL is localhost when Twilio is LIVE (Twilio cannot reach localhost without a tunnel)
  const baseUrl = env.PUBLIC_BASE_URL.replace(/\/$/, "");
  if (
    providers.telephony.mode === "LIVE" &&
    /^https?:\/\/(localhost|127\.0\.0\.1)(:|\/|$)/i.test(baseUrl)
  ) {
    throw new Error(
      "PUBLIC_BASE_URL is set to localhost. Twilio cannot stream live audio to localhost—start an HTTPS tunnel (e.g. ngrok http 3000) and set PUBLIC_BASE_URL in .env, or use the Browser Microphone Demo without Twilio."
    );
  }

  const twimlUrl = `${baseUrl}/api/voice/incoming?spaId=${encodeURIComponent(params.spaId)}&direction=outbound&to=${encodeURIComponent(targetNumber)}`;
  const statusCallbackUrl = `${baseUrl}/api/voice/status`;

  const callRes = await providers.telephony.initiateOutboundCall({
    to: targetNumber,
    from: fromCheck.normalized,
    twimlUrl,
    statusCallbackUrl,
  });

  if (!callRes.success || !callRes.callSid) {
    throw new Error(
      callRes.error || "Twilio could not initiate the call to this number."
    );
  }

  const call = await prisma.call.create({
    data: {
      spaId: params.spaId,
      callSid: callRes.callSid,
      callerPhone: targetNumber,
      direction: CallDirection.OUTBOUND,
      status: CallStatus.INITIATED,
      language: spa.agentLanguage,
      transcript: [],
      events: [
        {
          type: "manual_dialer_initiated",
          to: targetNumber,
          mode: callRes.mode,
          timestamp: new Date().toISOString(),
        },
      ],
      isSimulated: callRes.mode === "MOCK",
    },
  });

  await writeAuditLog({
    spaId: params.spaId,
    actorUserId: params.userId,
    actorType: "ADMIN",
    action: "MANUAL_DIALER_CALL_STARTED",
    resourceType: "Call",
    resourceId: call.id,
    details: { mode: callRes.mode, trialMode: effectiveTrialMode },
  });

  return {
    callId: call.id,
    callSid: call.callSid,
    toNumber: targetNumber,
    status: "ringing" as DialerUiStatus,
    mode: callRes.mode,
  };
}

export async function hangupManualDialerCall(params: {
  spaId: string;
  userId: string;
  callId: string;
}) {
  const prisma = getPrisma();
  const providers = getProviders();

  const call = await prisma.call.findFirst({
    where: { id: params.callId, spaId: params.spaId },
  });
  if (!call) throw new Error("Call not found");

  if (
    call.status === CallStatus.INITIATED ||
    call.status === CallStatus.IN_PROGRESS
  ) {
    const hangupRes = await providers.telephony.hangupCall(call.callSid);
    if (!hangupRes.success) {
      throw new Error(hangupRes.error || "Failed to hang up active call");
    }
  }

  const finalized = await finalizeCallAndNotify({
    callId: call.id,
    status: CallStatus.COMPLETED,
    processNotificationsImmediately: true,
  });

  await writeAuditLog({
    spaId: params.spaId,
    actorUserId: params.userId,
    actorType: "ADMIN",
    action: "MANUAL_DIALER_HANGUP",
    resourceType: "Call",
    resourceId: call.id,
  });

  return {
    callId: finalized.call.id,
    callSid: finalized.call.callSid,
    status: "completed" as DialerUiStatus,
    summary: finalized.summary,
  };
}
