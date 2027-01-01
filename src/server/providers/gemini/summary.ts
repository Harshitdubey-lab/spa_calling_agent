import { HandoffStatus } from "@prisma/client";
import { getEnv } from "../../config/env";
import { safeLog } from "../../security/redact";
import type { GeneratedCallSummary, TranscriptEntry } from "../openai/summary";
import { isGeminiQuotaError } from "./live";

export async function generateGeminiCallSummary(params: {
  baseline: GeneratedCallSummary;
  transcript: TranscriptEntry[];
  bookings: Array<{
    status: string;
    startTime: Date;
    priceQuoted: number;
    currency: string;
    service?: { name: string } | null;
    package?: { name: string } | null;
  }>;
  handoffStatus: HandoffStatus;
}): Promise<GeneratedCallSummary> {
  const env = getEnv();
  if (!env.GEMINI_API_KEY || params.transcript.length === 0) {
    return params.baseline;
  }

  try {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(env.GEMINI_SUMMARY_MODEL)}:generateContent?key=${encodeURIComponent(env.GEMINI_API_KEY)}`;
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        generationConfig: {
          temperature: 0.1,
          responseMimeType: "application/json",
        },
        systemInstruction: {
          parts: [
            {
              text: 'Summarize this spa receptionist phone call strictly from the provided transcript and verified database events. Never invent prices, dates, or names. Use "unknown" for unknown string fields. Avoid storing sensitive medical diagnoses. Return JSON with keys: customerName, language, mainQuery, servicesDiscussed (string[]), bookingStatus, appointmentTime, priceQuoted, complaint, callbackRequired (boolean), recommendedAction, shortSummary.',
            },
          ],
        },
        contents: [
          {
            role: "user",
            parts: [
              {
                text: JSON.stringify({
                  baseline: params.baseline,
                  transcript: params.transcript,
                  verifiedBookings: params.bookings.map((b) => ({
                    status: b.status,
                    startTime: b.startTime.toISOString(),
                    price: `${b.currency} ${b.priceQuoted}`,
                    service: b.service?.name || b.package?.name || "unknown",
                  })),
                }),
              },
            ],
          },
        ],
      }),
    });

    if (!res.ok) {
      if (isGeminiQuotaError(res.status)) {
        safeLog("warn", "Gemini free-tier quota reached during summary generation; falling back to deterministic summary");
      }
      return params.baseline;
    }

    const json = (await res.json()) as {
      candidates?: Array<{
        content?: { parts?: Array<{ text?: string }> };
      }>;
    };
    const rawText = json.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!rawText) return params.baseline;

    const parsed = JSON.parse(rawText) as Partial<GeneratedCallSummary>;
    const b = params.baseline;

    return {
      callerPhone: b.callerPhone,
      customerName: parsed.customerName || b.customerName,
      language: parsed.language || b.language,
      mainQuery: parsed.mainQuery || b.mainQuery,
      servicesDiscussed: Array.isArray(parsed.servicesDiscussed)
        ? parsed.servicesDiscussed
        : b.servicesDiscussed,
      bookingStatus:
        b.bookingStatus !== "none"
          ? b.bookingStatus
          : parsed.bookingStatus || b.bookingStatus,
      appointmentTime:
        b.appointmentTime !== "unknown"
          ? b.appointmentTime
          : parsed.appointmentTime || b.appointmentTime,
      priceQuoted:
        b.priceQuoted !== "unknown"
          ? b.priceQuoted
          : parsed.priceQuoted || b.priceQuoted,
      complaint: parsed.complaint || b.complaint,
      callbackRequired:
        typeof parsed.callbackRequired === "boolean"
          ? parsed.callbackRequired || b.callbackRequired
          : b.callbackRequired,
      recommendedAction: parsed.recommendedAction || b.recommendedAction,
      handoffStatus: params.handoffStatus,
      shortSummary: parsed.shortSummary || b.shortSummary,
    };
  } catch (error) {
    safeLog("warn", "Gemini summary generation failed; using deterministic summary", {
      error: error instanceof Error ? error.message : String(error),
    });
    return params.baseline;
  }
}
