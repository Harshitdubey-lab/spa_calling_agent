import type { Spa } from "@prisma/client";
import { getEnv } from "../../config/env";
import { REALTIME_TOOL_DEFINITIONS } from "../../services/callTools";
import { buildReceptionistSystemPrompt } from "../../services/receptionistPrompt";

function toGeminiSchema(schema: Record<string, unknown>): Record<string, unknown> {
  const typeMap: Record<string, string> = {
    object: "OBJECT",
    string: "STRING",
    boolean: "BOOLEAN",
    number: "NUMBER",
    integer: "INTEGER",
    array: "ARRAY",
  };
  const out: Record<string, unknown> = {};
  if (typeof schema.type === "string") {
    out.type = typeMap[schema.type.toLowerCase()] || schema.type.toUpperCase();
  }
  if (typeof schema.description === "string") {
    out.description = schema.description;
  }
  if (Array.isArray(schema.enum)) {
    out.enum = schema.enum;
  }
  if (Array.isArray(schema.required)) {
    out.required = schema.required;
  }
  if (schema.properties && typeof schema.properties === "object") {
    const props: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(
      schema.properties as Record<string, Record<string, unknown>>
    )) {
      props[k] = toGeminiSchema(v);
    }
    out.properties = props;
  }
  return out;
}

export function isGeminiQuotaError(statusOrMsg: number | string): boolean {
  if (statusOrMsg === 429 || statusOrMsg === 1013) return true;
  const s = String(statusOrMsg).toLowerCase();
  return (
    s.includes("resource_exhausted") ||
    s.includes("quota") ||
    s.includes("rate limit") ||
    s.includes("429")
  );
}

export function getGeminiLiveWsUrl(): string {
  const env = getEnv();
  return `wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent?key=${encodeURIComponent(env.GEMINI_API_KEY)}`;
}

export function buildGeminiLiveSetupMessage(spa: Spa) {
  const env = getEnv();
  const modelName = env.GEMINI_LIVE_MODEL.startsWith("models/")
    ? env.GEMINI_LIVE_MODEL
    : `models/${env.GEMINI_LIVE_MODEL}`;

  const voiceMap: Record<string, string> = {
    coral: "Aoede",
    alloy: "Puck",
    sage: "Kore",
    shimmer: "Aoede",
    verse: "Charon",
  };

  return {
    setup: {
      model: modelName,
      generationConfig: {
        responseModalities: ["AUDIO"],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: {
              voiceName: voiceMap[spa.agentVoice] || "Aoede",
            },
          },
        },
      },
      inputAudioTranscription: {},
      outputAudioTranscription: {},
      systemInstruction: {
        parts: [{ text: buildReceptionistSystemPrompt(spa) }],
      },
      tools: [
        {
          functionDeclarations: REALTIME_TOOL_DEFINITIONS.map((t) => ({
            name: t.name,
            description: t.description,
            parameters: toGeminiSchema(
              t.parameters as unknown as Record<string, unknown>
            ),
          })),
        },
      ],
    },
  };
}
