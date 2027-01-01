import { HandoffStatus } from "@prisma/client";
import { getEnv, resolveActiveAiEngine } from "../../config/env";
import { generateGeminiCallSummary } from "../gemini/summary";

export interface TranscriptEntry {
  role: "user" | "assistant" | "tool";
  text: string;
  timestamp: string;
}

export interface GeneratedCallSummary {
  callerPhone: string;
  customerName: string;
  language: string;
  mainQuery: string;
  servicesDiscussed: string[];
  bookingStatus: string;
  appointmentTime: string;
  priceQuoted: string;
  complaint: string;
  callbackRequired: boolean;
  recommendedAction: string;
  handoffStatus: HandoffStatus;
  shortSummary: string;
}

export function extractDeterministicSummary(params: {
  callerPhone?: string | null;
  customerName?: string | null;
  language?: string | null;
  transcript: TranscriptEntry[];
  bookings: Array<{
    status: string;
    startTime: Date;
    priceQuoted: number;
    currency: string;
    service?: { name: string } | null;
    package?: { name: string } | null;
  }>;
  knownServiceNames: string[];
  handoffStatus: HandoffStatus;
  hasOpenCallback: boolean;
}): GeneratedCallSummary {
  const userTurns = params.transcript
    .filter((t) => t.role === "user")
    .map((t) => t.text);
  const fullText = params.transcript.map((t) => t.text).join(" ");
  const lowerAll = fullText.toLowerCase();

  const servicesDiscussed = params.knownServiceNames.filter((name) =>
    lowerAll.includes(name.toLowerCase())
  );

  const confirmedBooking = params.bookings.find(
    (b) => b.status === "CONFIRMED" || b.status === "RESCHEDULED"
  );
  const latestBooking = confirmedBooking || params.bookings[0];

  if (latestBooking) {
    const svcName = latestBooking.service?.name || latestBooking.package?.name;
    if (svcName && !servicesDiscussed.includes(svcName)) {
      servicesDiscussed.push(svcName);
    }
  }

  const hasComplaint =
    /(complaint|rude|bad experience|disappointed|unhappy|shikayat|refund)/i.test(
      userTurns.join(" ")
    );

  const bookingStatus = latestBooking
    ? latestBooking.status.toLowerCase()
    : "none";

  const appointmentTime = latestBooking
    ? latestBooking.startTime.toISOString()
    : "unknown";

  const priceQuoted = latestBooking
    ? `${latestBooking.currency} ${latestBooking.priceQuoted}`
    : "unknown";

  const mainQuery =
    userTurns.length > 0 ? userTurns[0].slice(0, 180) : "unknown";

  const callbackRequired =
    params.hasOpenCallback ||
    params.handoffStatus === HandoffStatus.FAILED ||
    params.handoffStatus === HandoffStatus.STAFF_UNAVAILABLE ||
    hasComplaint;

  const recommendedAction = callbackRequired
    ? "Staff callback required to resolve customer request"
    : latestBooking
      ? "Prepare room and therapist for confirmed appointment"
      : "No immediate follow-up required";

  const customerName = params.customerName || "unknown";
  const callerPhone = params.callerPhone || "unknown";
  const language = params.language || "unknown";

  const shortSummary =
    userTurns.length === 0
      ? `Call from ${callerPhone} ended before substantive conversation. Handoff status: ${params.handoffStatus}.`
      : `Caller ${customerName} (${callerPhone}) inquired about: "${mainQuery}". Booking status: ${bookingStatus}. ${
          callbackRequired ? "Follow-up callback required." : "Handled by AI receptionist."
        }`;

  return {
    callerPhone,
    customerName,
    language,
    mainQuery,
    servicesDiscussed,
    bookingStatus,
    appointmentTime,
    priceQuoted,
    complaint: hasComplaint ? "Customer raised a service or policy concern" : "none",
    callbackRequired,
    recommendedAction,
    handoffStatus: params.handoffStatus,
    shortSummary,
  };
}

export async function generateCallSummary(params: {
  callerPhone?: string | null;
  customerName?: string | null;
  language?: string | null;
  transcript: TranscriptEntry[];
  bookings: Array<{
    status: string;
    startTime: Date;
    priceQuoted: number;
    currency: string;
    service?: { name: string } | null;
    package?: { name: string } | null;
  }>;
  knownServiceNames: string[];
  handoffStatus: HandoffStatus;
  hasOpenCallback: boolean;
}): Promise<GeneratedCallSummary> {
  const baseline = extractDeterministicSummary(params);
  const env = getEnv();
  const engine = resolveActiveAiEngine(env);

  if (params.transcript.length === 0 || engine === "mock") {
    return baseline;
  }

  return generateGeminiCallSummary({
    baseline,
    transcript: params.transcript,
    bookings: params.bookings,
    handoffStatus: params.handoffStatus,
  });
}
