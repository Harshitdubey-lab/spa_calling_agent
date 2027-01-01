import WebSocket from "ws";
import { CallStatus } from "@prisma/client";
import { getEnv, getProviderModes } from "../config/env";
import { getPrisma } from "../db/prisma";
import {
  pcm24kBase64ToUlaw8kBase64,
  ulaw8kBase64ToPcm16kBase64,
} from "../providers/gemini/audioCodec";
import {
  buildGeminiLiveSetupMessage,
  getGeminiLiveWsUrl,
  isGeminiQuotaError,
} from "../providers/gemini/live";
import { safeLog } from "../security/redact";
import {
  appendTranscriptTurn,
  finalizeCallAndNotify,
  startOrGetCall,
} from "./callLifecycle";
import { executeCallTool } from "./callTools";

interface TwilioStreamMessage {
  event: "connected" | "start" | "media" | "mark" | "stop";
  sequenceNumber?: string;
  streamSid?: string;
  start?: {
    streamSid: string;
    callSid: string;
    customParameters?: Record<string, string>;
  };
  media?: {
    track?: string;
    chunk?: string;
    timestamp?: string;
    payload: string;
  };
  mark?: {
    name: string;
  };
}

const SILENCE_PROMPT_MS = 18_000;
const SILENCE_HANGUP_MS = 45_000;

export async function handleTwilioMediaStreamConnection(
  twilioWs: WebSocket,
  initialParams: { spaId?: string; callSid?: string; callerPhone?: string }
): Promise<void> {
  const env = getEnv();
  const modes = getProviderModes(env);
  const prisma = getPrisma();

  let spaId = initialParams.spaId || "";
  let callSid = initialParams.callSid || `CA_WS_${Date.now()}`;
  let callerPhone = initialParams.callerPhone || undefined;
  let streamSid = "";
  let callRecordId = "";
  let geminiWs: WebSocket | null = null;
  let closed = false;
  let responseActive = false;
  let silenceTimer: NodeJS.Timeout | null = null;
  let hangupTimer: NodeJS.Timeout | null = null;

  const resetSilenceTimers = () => {
    if (silenceTimer) clearTimeout(silenceTimer);
    if (hangupTimer) clearTimeout(hangupTimer);
    if (closed) return;

    silenceTimer = setTimeout(() => {
      if (geminiWs && geminiWs.readyState === WebSocket.OPEN && !responseActive) {
        geminiWs.send(
          JSON.stringify({
            clientContent: {
              turns: [
                {
                  role: "user",
                  parts: [
                    {
                      text: "[System notice: The caller has been silent. Politely ask if they are still on the line.]",
                    },
                  ],
                },
              ],
              turnComplete: true,
            },
          })
        );
      }
    }, SILENCE_PROMPT_MS);

    hangupTimer = setTimeout(() => {
      safeLog("info", "Closing call stream due to extended caller silence", {
        callSid,
      });
      cleanup("SILENCE_TIMEOUT");
    }, SILENCE_HANGUP_MS);
  };

  const cleanup = async (reason: string) => {
    if (closed) return;
    closed = true;
    if (silenceTimer) clearTimeout(silenceTimer);
    if (hangupTimer) clearTimeout(hangupTimer);

    try {
      if (geminiWs && geminiWs.readyState === WebSocket.OPEN) {
        geminiWs.close();
      }
    } catch {
      // ignore
    }

    try {
      if (twilioWs.readyState === WebSocket.OPEN) {
        twilioWs.close();
      }
    } catch {
      // ignore
    }

    if (callRecordId) {
      try {
        await finalizeCallAndNotify({
          callId: callRecordId,
          status:
            reason === "ERROR" ? CallStatus.FAILED : CallStatus.COMPLETED,
          processNotificationsImmediately: true,
        });
      } catch (err) {
        safeLog("error", "Failed to finalize call during stream cleanup", {
          callId: callRecordId,
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }
  };

  const connectGemini = async () => {
    if (!spaId) {
      const firstSpa = await prisma.spa.findFirst();
      if (!firstSpa) {
        await cleanup("NO_SPA_CONFIGURED");
        return;
      }
      spaId = firstSpa.id;
    }

    const spa = await prisma.spa.findUnique({ where: { id: spaId } });
    if (!spa) {
      await cleanup("SPA_NOT_FOUND");
      return;
    }

    const call = await startOrGetCall({
      spaId: spa.id,
      callSid,
      callerPhone,
    });
    callRecordId = call.id;

    await prisma.call.update({
      where: { id: call.id },
      data: { status: CallStatus.IN_PROGRESS },
    });

    if (modes.aiEngine === "mock") {
      safeLog("info", "Twilio Media Stream connected in AI MOCK mode", {
        callSid,
        spaId: spa.id,
      });
      await appendTranscriptTurn(call.id, {
        role: "assistant",
        text: spa.preferredGreeting,
        timestamp: new Date().toISOString(),
      });
      return;
    }

    geminiWs = new WebSocket(getGeminiLiveWsUrl());

    geminiWs.on("open", () => {
      safeLog("info", "Connected to Gemini Live API WebSocket", {
        callSid,
        model: env.GEMINI_LIVE_MODEL,
      });
      geminiWs?.send(JSON.stringify(buildGeminiLiveSetupMessage(spa)));
      resetSilenceTimers();
    });

    geminiWs.on("message", async (rawData) => {
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(rawData.toString()) as Record<string, unknown>;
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
                      text: `A caller has just connected. Greet them warmly using: "${spa.preferredGreeting}"`,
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
          responseActive = false;
          if (streamSid && twilioWs.readyState === WebSocket.OPEN) {
            twilioWs.send(JSON.stringify({ event: "clear", streamSid }));
          }
          resetSilenceTimers();
        }

        if (serverContent.inputTranscription?.text && callRecordId) {
          await appendTranscriptTurn(callRecordId, {
            role: "user",
            text: serverContent.inputTranscription.text,
            timestamp: new Date().toISOString(),
          });
        }

        if (serverContent.outputTranscription?.text && callRecordId) {
          await appendTranscriptTurn(callRecordId, {
            role: "assistant",
            text: serverContent.outputTranscription.text,
            timestamp: new Date().toISOString(),
          });
        }

        if (serverContent.modelTurn?.parts) {
          responseActive = true;
          for (const part of serverContent.modelTurn.parts) {
            if (
              part.inlineData?.data &&
              streamSid &&
              twilioWs.readyState === WebSocket.OPEN
            ) {
              const ulawPayload = pcm24kBase64ToUlaw8kBase64(
                part.inlineData.data
              );
              if (ulawPayload) {
                twilioWs.send(
                  JSON.stringify({
                    event: "media",
                    streamSid,
                    media: { payload: ulawPayload },
                  })
                );
              }
            } else if (part.text && callRecordId) {
              await appendTranscriptTurn(callRecordId, {
                role: "assistant",
                text: part.text,
                timestamp: new Date().toISOString(),
              });
            }
          }
        }

        if (serverContent.turnComplete) {
          responseActive = false;
          resetSilenceTimers();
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
            spaId,
            callId: callRecordId,
            callSid,
            callerPhone,
          });
          if (callRecordId) {
            await appendTranscriptTurn(callRecordId, {
              role: "tool",
              text: `${fc.name} -> ${JSON.stringify(result).slice(0, 300)}`,
              timestamp: new Date().toISOString(),
            });
          }
          functionResponses.push({
            id: fc.id,
            name: fc.name,
            response: { output: result },
          });
        }
        geminiWs?.send(JSON.stringify({ toolResponse: { functionResponses } }));
      }
    });

    geminiWs.on("close", async (code, reasonBuf) => {
      const reasonStr = reasonBuf.toString();
      if (!closed) {
        if (isGeminiQuotaError(code) || isGeminiQuotaError(reasonStr)) {
          safeLog("warn", "Gemini Live free-tier quota exceeded; closing gracefully without paid fallback", {
            callSid,
            code,
          });
          if (callRecordId) {
            await appendTranscriptTurn(callRecordId, {
              role: "assistant",
              text: "[System Notice] Gemini free-tier quota limit reached during live call. Please try again shortly or request a staff callback.",
              timestamp: new Date().toISOString(),
            });
          }
        } else {
          safeLog("warn", "Gemini Live WebSocket closed", { callSid, code });
        }
        await cleanup("GEMINI_DISCONNECTED");
      }
    });

    geminiWs.on("error", (err) => {
      safeLog("error", "Gemini Live WebSocket error", {
        callSid,
        error: err.message,
      });
      cleanup("ERROR");
    });
  };

  twilioWs.on("message", async (raw) => {
    let msg: TwilioStreamMessage;
    try {
      msg = JSON.parse(raw.toString()) as TwilioStreamMessage;
    } catch {
      return;
    }

    if (msg.event === "start" && msg.start) {
      streamSid = msg.start.streamSid;
      callSid = msg.start.callSid || callSid;
      if (msg.start.customParameters?.spaId) {
        spaId = msg.start.customParameters.spaId;
      }
      if (msg.start.customParameters?.callerPhone) {
        callerPhone = msg.start.customParameters.callerPhone;
      }
      await connectGemini();
      if (callRecordId) {
        await prisma.call.update({
          where: { id: callRecordId },
          data: { streamSid },
        });
      }
    } else if (msg.event === "media" && msg.media?.payload) {
      if (geminiWs && geminiWs.readyState === WebSocket.OPEN) {
        const pcm16k = ulaw8kBase64ToPcm16kBase64(msg.media.payload);
        if (pcm16k) {
          geminiWs.send(
            JSON.stringify({
              realtimeInput: {
                mediaChunks: [
                  {
                    mimeType: "audio/pcm;rate=16000",
                    data: pcm16k,
                  },
                ],
              },
            })
          );
        }
      }
    } else if (msg.event === "stop") {
      await cleanup("TWILIO_STOP");
    }
  });

  twilioWs.on("close", () => {
    cleanup("TWILIO_WS_CLOSED");
  });

  twilioWs.on("error", () => {
    cleanup("ERROR");
  });
}
