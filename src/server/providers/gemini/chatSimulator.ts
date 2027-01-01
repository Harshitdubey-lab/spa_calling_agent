import type { Spa } from "@prisma/client";
import { getEnv } from "../../config/env";
import { executeCallTool, REALTIME_TOOL_DEFINITIONS } from "../../services/callTools";
import { safeLog } from "../../security/redact";
import { buildReceptionistSystemPrompt } from "../../services/receptionistPrompt";
import { runSimulatedTurn, type SimulatedTurnResult } from "../openai/mock";
import { isGeminiQuotaError } from "./live";

function mapToolDeclarationsForRest() {
  const typeMap: Record<string, string> = {
    object: "OBJECT",
    string: "STRING",
    boolean: "BOOLEAN",
    number: "NUMBER",
    integer: "INTEGER",
    array: "ARRAY",
  };
  const conv = (s: Record<string, unknown>): Record<string, unknown> => {
    const out: Record<string, unknown> = {};
    if (typeof s.type === "string") {
      out.type = typeMap[s.type.toLowerCase()] || s.type.toUpperCase();
    }
    if (typeof s.description === "string") out.description = s.description;
    if (Array.isArray(s.enum)) out.enum = s.enum;
    if (Array.isArray(s.required)) out.required = s.required;
    if (s.properties && typeof s.properties === "object") {
      const props: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(
        s.properties as Record<string, Record<string, unknown>>
      )) {
        props[k] = conv(v);
      }
      out.properties = props;
    }
    return out;
  };
  return REALTIME_TOOL_DEFINITIONS.map((t) => ({
    name: t.name,
    description: t.description,
    parameters: conv(t.parameters as unknown as Record<string, unknown>),
  }));
}

export async function runGeminiSimulatedTurn(params: {
  spa: Spa;
  callId: string;
  callSid: string;
  callerPhone?: string;
  userMessage: string;
  history: Array<{ role: string; text: string }>;
}): Promise<SimulatedTurnResult> {
  const env = getEnv();
  if (!env.GEMINI_API_KEY) {
    return runSimulatedTurn({
      spaId: params.spa.id,
      callId: params.callId,
      callSid: params.callSid,
      callerPhone: params.callerPhone,
      userMessage: params.userMessage,
      history: params.history,
    });
  }

  const contents: Array<Record<string, unknown>> = [];
  for (const h of params.history.slice(-10)) {
    if (h.role === "user" || h.role === "assistant") {
      contents.push({
        role: h.role === "assistant" ? "model" : "user",
        parts: [{ text: h.text }],
      });
    }
  }
  contents.push({
    role: "user",
    parts: [{ text: params.userMessage }],
  });

  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(env.GEMINI_SUMMARY_MODEL)}:generateContent?key=${encodeURIComponent(env.GEMINI_API_KEY)}`;
  const toolCalls: Array<{ name: string; result: Record<string, unknown> }> = [];
  let bookingCreated: Record<string, unknown> | undefined;

  try {
    for (let step = 0; step < 4; step++) {
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          systemInstruction: {
            parts: [{ text: buildReceptionistSystemPrompt(params.spa) }],
          },
          tools: [{ functionDeclarations: mapToolDeclarationsForRest() }],
          contents,
        }),
      });

      if (!res.ok) {
        if (isGeminiQuotaError(res.status)) {
          const mockFallback = await runSimulatedTurn({
            spaId: params.spa.id,
            callId: params.callId,
            callSid: params.callSid,
            callerPhone: params.callerPhone,
            userMessage: params.userMessage,
            history: params.history,
          });
          return {
            ...mockFallback,
            reply: `[Gemini Free-Tier Quota Notice — using local mock assistant] ${mockFallback.reply}`,
          };
        }
        throw new Error(`Gemini API HTTP ${res.status}`);
      }

      const json = (await res.json()) as {
        candidates?: Array<{
          content?: {
            parts?: Array<{
              text?: string;
              functionCall?: { name: string; args?: Record<string, unknown> };
            }>;
          };
        }>;
      };

      const parts = json.candidates?.[0]?.content?.parts || [];
      const fnCalls = parts.filter((p) => p.functionCall);

      if (fnCalls.length === 0) {
        const reply = parts
          .map((p) => p.text || "")
          .join("")
          .trim();
        if (!reply) break;

        const lang = /[\u0900-\u097F]/.test(reply)
          ? "hindi"
          : /\b(aap|hain|hai|hoon|kya|kar|mein)\b/i.test(reply)
            ? "hinglish"
            : "english";

        return {
          reply,
          language: lang,
          toolCalls,
          handoffTriggered: toolCalls.some(
            (t) => t.name === "transfer_to_staff" && Boolean(t.result.transferred)
          ),
          bookingCreated,
        };
      }

      contents.push({
        role: "model",
        parts,
      });

      const responseParts: Array<Record<string, unknown>> = [];
      for (const callPart of fnCalls) {
        const fn = callPart.functionCall!;
        const result = await executeCallTool(fn.name, fn.args || {}, {
          spaId: params.spa.id,
          callId: params.callId,
          callSid: params.callSid,
          callerPhone: params.callerPhone,
        });
        toolCalls.push({ name: fn.name, result });
        if (fn.name === "create_booking" && result.success) {
          bookingCreated = result;
        }
        responseParts.push({
          functionResponse: {
            name: fn.name,
            response: { output: result },
          },
        });
      }

      contents.push({
        role: "user",
        parts: responseParts,
      });
    }
  } catch (error) {
    safeLog("warn", "Gemini simulator turn fell back to deterministic engine", {
      error: error instanceof Error ? error.message : String(error),
    });
  }

  return runSimulatedTurn({
    spaId: params.spa.id,
    callId: params.callId,
    callSid: params.callSid,
    callerPhone: params.callerPhone,
    userMessage: params.userMessage,
    history: params.history,
  });
}
