import WebSocket from "ws";
import { CallDirection, CallStatus } from "@prisma/client";
import { getEnv, getProviderModes } from "../config/env";
import { getPrisma } from "../db/prisma";
import {
  buildGeminiLiveSetupMessage,
  getGeminiLiveWsUrl,
  isGeminiQuotaError,
} from "../providers/gemini/live";
import { runSimulatedTurn } from "../providers/openai/mock";
import { safeLog } from "../security/redact";
import {
  appendTranscriptTurn,
  finalizeCallAndNotify,
  startOrGetCall,
} from "./callLifecycle";
import { executeCallTool } from "./callTools";

interface BrowserClientMessage {
  type: "audio" | "text" | "end";
  data?: string; // base64 16kHz PCM16 for audio
  text?: string;
}

/**
 * Handles direct browser microphone <-> Gemini Live API (or local Mock fallback)
 * without requiring Twilio or a public tunnel.
 */
export async function handleBrowserDemoConnection(
  browserWs: WebSocket,
  params: { spaId: string }
): Promise<void> {
  const env = getEnv();
  const modes = getProviderModes(env);
  const prisma = getPrisma();

  const spa = await prisma.spa.findUnique({ where: { id: params.spaId } });
  if (!spa) {
    browserWs.send(
      JSON.stringify({ type: "error", message: "Spa configuration not found" })
    );
    browserWs.close();
    return;
  }

  const callSid = `BROWSER_DEMO_${Date.now()}`;
  const call = await startOrGetCall({
    spaId: spa.id,
    callSid,
    callerPhone: "Browser Microphone",
    direction: CallDirection.INBOUND,
    isSimulated: true,
  });

  let geminiWs: WebSocket | null = null;
  let closed = false;

  const sendToBrowser = (payload: Record<string, unknown>) => {
    if (browserWs.readyState === WebSocket.OPEN) {
      browserWs.send(JSON.stringify(payload));
    }
  };

  sendToBrowser({
    type: "session_ready",
    callId: call.id,
    aiEngine: modes.aiEngine,
    model: modes.aiEngine === "gemini" ? env.GEMINI_LIVE_MODEL : "local-mock",
  });

  const endSession = async () => {
    if (closed) return;
    closed = true;
    try {
      if (geminiWs && geminiWs.readyState === WebSocket.OPEN) {
        geminiWs.close();
      }
    } catch {
      // ignore
    }
    try {
      const finalized = await finalizeCallAndNotify({
        callId: call.id,
        status: CallStatus.COMPLETED,
        processNotificationsImmediately: true,
      });
      sendToBrowser({
        type: "summary",
        summary: finalized.summary,
      });
    } catch (err) {
      safeLog("error", "Browser demo finalize failed", {
        callId: call.id,
        error: err instanceof Error ? err.message : String(err),
      });
    }
    if (browserWs.readyState === WebSocket.OPEN) {
      browserWs.close();
    }
  };

  if (modes.aiEngine === "mock") {
    await appendTranscriptTurn(call.id, {
      role: "assistant",
      text: spa.preferredGreeting,
      timestamp: new Date().toISOString(),
    });
    sendToBrowser({
      type: "transcript",
      role: "assistant",
      text: spa.preferredGreeting,
    });
    sendToBrowser({
      type: "notice",
      message:
        "Running in Local Mock Mode (no Gemini API key). Type or use browser speech/text below.",
    });
  } else {
    geminiWs = new WebSocket(getGeminiLiveWsUrl());

    geminiWs.on("open", () => {
      geminiWs?.send(JSON.stringify(buildGeminiLiveSetupMessage(spa)));
    });

    geminiWs.on("message", async (raw) => {
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(raw.toString()) as Record<string, unknown>;
      } catch {
        return;
      }

      if ("setupComplete" in msg) {
        geminiWs?.send(
          JSON.stringify({
            clientContent: {
              turns: [
                {
                  role: "user",
                  parts: [
                    {
                      text: `A customer started a browser voice demo. Greet them warmly using: "${spa.preferredGreeting}"`,
                    },
                  ],
                },
              ],
              turnComplete: true,
            },
          })
        );
        return;
      }

      const serverContent = msg.serverContent as
        | {
            interrupted?: boolean;
            turnComplete?: boolean;
            inputTranscription?: { text?: string };
            outputTranscription?: { text?: string };
            modelTurn?: {
              parts?: Array<{
                text?: string;
                inlineData?: { mimeType?: string; data?: string };
              }>;
            };
          }
        | undefined;

      if (serverContent) {
        if (serverContent.interrupted) {
          sendToBrowser({ type: "interrupted" });
        }
        if (serverContent.inputTranscription?.text) {
          await appendTranscriptTurn(call.id, {
            role: "user",
            text: serverContent.inputTranscription.text,
            timestamp: new Date().toISOString(),
          });
          sendToBrowser({
            type: "transcript",
            role: "user",
            text: serverContent.inputTranscription.text,
          });
        }
        if (serverContent.outputTranscription?.text) {
          await appendTranscriptTurn(call.id, {
            role: "assistant",
            text: serverContent.outputTranscription.text,
            timestamp: new Date().toISOString(),
          });
          sendToBrowser({
            type: "transcript",
            role: "assistant",
            text: serverContent.outputTranscription.text,
          });
        }
        if (serverContent.modelTurn?.parts) {
          for (const part of serverContent.modelTurn.parts) {
            if (part.inlineData?.data) {
              // Forward raw 24kHz PCM16 directly to Web Audio API in browser
              sendToBrowser({ type: "audio", data: part.inlineData.data });
            } else if (part.text) {
              await appendTranscriptTurn(call.id, {
                role: "assistant",
                text: part.text,
                timestamp: new Date().toISOString(),
              });
              sendToBrowser({
                type: "transcript",
                role: "assistant",
                text: part.text,
              });
            }
          }
        }
        if (serverContent.turnComplete) {
          sendToBrowser({ type: "turn_complete" });
        }
      }

      const toolCall = msg.toolCall as
        | {
            functionCalls?: Array<{
              id: string;
              name: string;
              args?: Record<string, unknown>;
            }>;
          }
        | undefined;

      if (toolCall?.functionCalls?.length) {
        const functionResponses: Array<Record<string, unknown>> = [];
        for (const fc of toolCall.functionCalls) {
          const result = await executeCallTool(fc.name, fc.args || {}, {
            spaId: spa.id,
            callId: call.id,
            callSid,
            callerPhone: "Browser Microphone",
          });
          sendToBrowser({
            type: "tool",
            name: fc.name,
            result,
          });
          functionResponses.push({
            id: fc.id,
            name: fc.name,
            response: { output: result },
          });
        }
        geminiWs?.send(JSON.stringify({ toolResponse: { functionResponses } }));
      }
    });

    geminiWs.on("close", (code, reasonBuf) => {
      const reasonStr = reasonBuf.toString();
      if (!closed) {
        if (isGeminiQuotaError(code) || isGeminiQuotaError(reasonStr)) {
          sendToBrowser({
            type: "error",
            quotaExceeded: true,
            message:
              "Gemini free-tier quota or rate limit reached. Falling back safely without enabling paid billing.",
          });
        } else if (code !== 1000) {
          sendToBrowser({
            type: "notice",
            message: `Gemini Live session closed (code ${code}). You can continue in text fallback or end the demo.`,
          });
        }
      }
    });

    geminiWs.on("error", (err) => {
      sendToBrowser({
        type: "error",
        message: `Gemini Live connection failed: ${err.message}`,
      });
    });
  }

  browserWs.on("message", async (raw) => {
    let msg: BrowserClientMessage;
    try {
      msg = JSON.parse(raw.toString()) as BrowserClientMessage;
    } catch {
      return;
    }

    if (msg.type === "end") {
      await endSession();
      return;
    }

    if (msg.type === "audio" && msg.data) {
      if (geminiWs && geminiWs.readyState === WebSocket.OPEN) {
        geminiWs.send(
          JSON.stringify({
            realtimeInput: {
              mediaChunks: [
                {
                  mimeType: "audio/pcm;rate=16000",
                  data: msg.data,
                },
              ],
            },
          })
        );
      }
      return;
    }

    if (msg.type === "text" && msg.text) {
      await appendTranscriptTurn(call.id, {
        role: "user",
        text: msg.text,
        timestamp: new Date().toISOString(),
      });
      sendToBrowser({ type: "transcript", role: "user", text: msg.text });

      if (geminiWs && geminiWs.readyState === WebSocket.OPEN) {
        geminiWs.send(
          JSON.stringify({
            clientContent: {
              turns: [{ role: "user", parts: [{ text: msg.text }] }],
              turnComplete: true,
            },
          })
        );
      } else {
        const res = await runSimulatedTurn({
          spaId: spa.id,
          callId: call.id,
          callSid,
          callerPhone: "Browser Microphone",
          userMessage: msg.text,
        });
        await appendTranscriptTurn(call.id, {
          role: "assistant",
          text: res.reply,
          timestamp: new Date().toISOString(),
        });
        sendToBrowser({
          type: "transcript",
          role: "assistant",
          text: res.reply,
        });
      }
    }
  });

  browserWs.on("close", () => {
    endSession();
  });
}
