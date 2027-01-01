import { Router } from "express";
import { CallStatus, HandoffStatus, TaskPriority, TaskStatus } from "@prisma/client";
import { getEnv, resolveActiveAiEngine } from "../config/env";
import { getPrisma } from "../db/prisma";
import { runGeminiSimulatedTurn } from "../providers/gemini/chatSimulator";
import { runSimulatedTurn } from "../providers/openai/mock";
import { requireTwilioWebhookSignature } from "../security/twilioSignature";
import { safeLog } from "../security/redact";
import {
  appendTranscriptTurn,
  finalizeCallAndNotify,
  startOrGetCall,
} from "../services/callLifecycle";

const router = Router();

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

export function formatForTwilioSay(text: string): string {
  return text
    .replace(/\*\*(.*?)\*\*/g, "$1")
    .replace(/\*(.*?)\*/g, "$1")
    .replace(/[`#_~]/g, "")
    .replace(/₹\s*/g, "Rupees ")
    .replace(/\bINR\s*/g, "Rupees ")
    .replace(/\s*\n+\s*/g, ". ")
    .replace(/\s{2,}/g, " ")
    .trim();
}

function resolveGatherLanguage(spaLanguage?: string | null): string {
  const env = getEnv();
  if (spaLanguage === "hindi") return "hi-IN";
  if (spaLanguage === "english") return "en-IN";
  return env.TWILIO_GATHER_LANGUAGE || "en-IN";
}

const SPA_SPEECH_HINTS =
  "Swedish massage, Ayurvedic therapy, Abhyanga, Hydra Glow facial, body scrub, couples massage, booking, appointment, price, timing, kal, aaj, baje, confirm, cancel, reschedule";

function buildGatherTwiml(params: {
  actionUrl: string;
  sayText: string;
  language: string;
  repromptUrl: string;
}): string {
  const spokenText = formatForTwilioSay(params.sayText);
  return `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Gather input="speech" action="${escapeXml(params.actionUrl)}" method="POST" language="${escapeXml(params.language)}" speechTimeout="auto" hints="${escapeXml(SPA_SPEECH_HINTS)}">
    <Say voice="Polly.Aditi">${escapeXml(spokenText)}</Say>
  </Gather>
  <Say voice="Polly.Aditi">I did not hear anything. Let me ask again.</Say>
  <Redirect method="POST">${escapeXml(params.repromptUrl)}</Redirect>
</Response>`;
}

async function resolveSpaForVoiceWebhook(req: {
  query: Record<string, unknown>;
  body: Record<string, unknown>;
}) {
  const prisma = getPrisma();
  const spaId =
    typeof req.query.spaId === "string" ? req.query.spaId : undefined;
  if (spaId) {
    const byId = await prisma.spa.findUnique({ where: { id: spaId } });
    if (byId) return byId;
  }
  const toNumber =
    typeof req.body.To === "string" ? req.body.To.trim() : undefined;
  if (toNumber) {
    const byPhone = await prisma.spa.findFirst({
      where: { phone: toNumber },
    });
    if (byPhone) return byPhone;
  }
  return prisma.spa.findFirst();
}

router.post(
  "/incoming",
  requireTwilioWebhookSignature,
  async (req, res) => {
    try {
      const env = getEnv();
      const spa = await resolveSpaForVoiceWebhook({
        query: req.query as Record<string, unknown>,
        body: (req.body || {}) as Record<string, unknown>,
      });

      if (!spa) {
        res
          .type("text/xml")
          .send(
            '<?xml version="1.0" encoding="UTF-8"?><Response><Say voice="Polly.Aditi">Sorry, no spa configuration was found.</Say><Hangup/></Response>'
          );
        return;
      }

      const callSid = String(req.body?.CallSid || `CA_${Date.now()}`);
      const isOutbound =
        req.query.direction === "outbound" ||
        String(req.body?.Direction || "").toLowerCase().includes("outbound");
      const callerPhone =
        (typeof req.query.to === "string" && req.query.to) ||
        (isOutbound && req.body?.To ? String(req.body.To) : undefined) ||
        (req.body?.From ? String(req.body.From) : undefined);

      const call = await startOrGetCall({
        spaId: spa.id,
        callSid,
        callerPhone,
        direction: isOutbound ? "OUTBOUND" : "INBOUND",
      });

      const baseUrl = env.PUBLIC_BASE_URL.replace(/\/$/, "");

      // Twilio Trial testing mode: TwiML <Gather input="speech"> + <Say> -> Gemini text API
      if (env.TWILIO_VOICE_MODE === "gather") {
        const isReprompt = req.query.reprompt === "1";
        const outboundGreeting = `Namaste! Main ${spa.name} se aapki AI receptionist bol rahi hoon. Main services, prices aur appointment booking mein aapki madad kar sakti hoon. Aapko kis cheez mein help chahiye?`;
        const greetingText = isReprompt
          ? "Please tell me how I can help you with our spa services, prices, or appointments."
          : isOutbound
            ? outboundGreeting
            : spa.preferredGreeting;

        if (!isReprompt) {
          await appendTranscriptTurn(call.id, {
            role: "assistant",
            text: greetingText,
            timestamp: new Date().toISOString(),
          });
        }

        const gatherAction = `${baseUrl}/api/voice/gather?spaId=${encodeURIComponent(spa.id)}&callId=${encodeURIComponent(call.id)}`;
        const repromptUrl = `${baseUrl}/api/voice/incoming?reprompt=1&spaId=${encodeURIComponent(spa.id)}`;
        const gatherLang = resolveGatherLanguage(spa.agentLanguage);

        res.type("text/xml").send(
          buildGatherTwiml({
            actionUrl: gatherAction,
            sayText: greetingText,
            language: gatherLang,
            repromptUrl,
          })
        );
        return;
      }

      // Optional bidirectional Media Streams mode
      const base = new URL(env.PUBLIC_BASE_URL);
      const wsProto = base.protocol === "https:" ? "wss:" : "ws:";
      const streamUrl = `${wsProto}//${base.host}/api/voice/stream`;

      const recordingNotice = spa.rawAudioRecordingEnabled
        ? `<Say voice="Polly.Aditi">Please note this call may be recorded or transcribed for quality and booking assistance.</Say>`
        : "";

      const twiml = `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  ${recordingNotice}
  <Connect>
    <Stream url="${escapeXml(streamUrl)}">
      <Parameter name="spaId" value="${escapeXml(spa.id)}" />
      <Parameter name="callSid" value="${escapeXml(callSid)}" />
      <Parameter name="callerPhone" value="${escapeXml(callerPhone || "")}" />
    </Stream>
  </Connect>
</Response>`;

      res.type("text/xml").send(twiml);
    } catch (error) {
      safeLog("error", "Error handling /api/voice/incoming", {
        error: error instanceof Error ? error.message : String(error),
      });
      res
        .type("text/xml")
        .send(
          '<?xml version="1.0" encoding="UTF-8"?><Response><Say voice="Polly.Aditi">We are experiencing technical difficulties. Please try again shortly.</Say><Hangup/></Response>'
        );
    }
  }
);

router.post(
  "/gather",
  requireTwilioWebhookSignature,
  async (req, res) => {
    try {
      const env = getEnv();
      const prisma = getPrisma();
      const callSid = String(req.body?.CallSid || "");
      const speechResult = String(req.body?.SpeechResult || "").trim();
      const emptyCount = Number.parseInt(
        String(req.query.emptyCount || "0"),
        10
      );

      const spa = await resolveSpaForVoiceWebhook({
        query: req.query as Record<string, unknown>,
        body: (req.body || {}) as Record<string, unknown>,
      });
      if (!spa) {
        res
          .type("text/xml")
          .send(
            '<?xml version="1.0" encoding="UTF-8"?><Response><Say voice="Polly.Aditi">Spa configuration not found. Goodbye.</Say><Hangup/></Response>'
          );
        return;
      }

      const call =
        (callSid
          ? await prisma.call.findUnique({ where: { callSid } })
          : null) ||
        (typeof req.query.callId === "string"
          ? await prisma.call.findUnique({ where: { id: req.query.callId } })
          : null) ||
        (await startOrGetCall({
          spaId: spa.id,
          callSid: callSid || `CA_GATHER_${Date.now()}`,
          callerPhone: req.body?.From ? String(req.body.From) : undefined,
        }));

      const baseUrl = env.PUBLIC_BASE_URL.replace(/\/$/, "");
      const gatherLang = resolveGatherLanguage(spa.agentLanguage);

      if (!speechResult) {
        if (emptyCount >= 1) {
          await finalizeCallAndNotify({
            callId: call.id,
            status: CallStatus.COMPLETED,
            processNotificationsImmediately: true,
          });
          res
            .type("text/xml")
            .send(
              '<?xml version="1.0" encoding="UTF-8"?><Response><Say voice="Polly.Aditi">Thank you for calling. Please call back whenever you need assistance. Namaste.</Say><Hangup/></Response>'
            );
          return;
        }

        const nextAction = `${baseUrl}/api/voice/gather?spaId=${encodeURIComponent(spa.id)}&callId=${encodeURIComponent(call.id)}&emptyCount=${emptyCount + 1}`;
        const repromptUrl = `${baseUrl}/api/voice/incoming?reprompt=1&spaId=${encodeURIComponent(spa.id)}`;
        res.type("text/xml").send(
          buildGatherTwiml({
            actionUrl: nextAction,
            sayText:
              "Sorry, I could not hear that clearly. Could you please repeat your question?",
            language: gatherLang,
            repromptUrl,
          })
        );
        return;
      }

      // Load existing conversation history for this CallSid before appending current turn
      const history = Array.isArray(call.transcript)
        ? (call.transcript as Array<{ role: string; text: string }>)
        : [];

      await appendTranscriptTurn(call.id, {
        role: "user",
        text: speechResult,
        timestamp: new Date().toISOString(),
      });

      const aiEngine = resolveActiveAiEngine(env);
      const turnResult =
        aiEngine === "gemini"
          ? await runGeminiSimulatedTurn({
              spa,
              callId: call.id,
              callSid: call.callSid,
              callerPhone: call.callerPhone || undefined,
              userMessage: speechResult,
              history,
            })
          : await runSimulatedTurn({
              spaId: spa.id,
              callId: call.id,
              callSid: call.callSid,
              callerPhone: call.callerPhone || undefined,
              userMessage: speechResult,
              history,
            });

      await appendTranscriptTurn(call.id, {
        role: "assistant",
        text: turnResult.reply,
        timestamp: new Date().toISOString(),
      });

      await prisma.call.update({
        where: { id: call.id },
        data: { language: turnResult.language },
      });

      // End call politely if caller indicates they are done
      const callerClosing =
        /^(bye|goodbye|thank you|thanks|no thanks|nothing else|alvida|shukriya|dhanyawad|bas itna hi)\b/i.test(
          speechResult
        );

      if (callerClosing) {
        await finalizeCallAndNotify({
          callId: call.id,
          status: CallStatus.COMPLETED,
          language: turnResult.language,
          processNotificationsImmediately: true,
        });
        res
          .type("text/xml")
          .send(
            `<?xml version="1.0" encoding="UTF-8"?><Response><Say voice="Polly.Aditi">${escapeXml(formatForTwilioSay(turnResult.reply))}</Say><Hangup/></Response>`
          );
        return;
      }

      const nextAction = `${baseUrl}/api/voice/gather?spaId=${encodeURIComponent(spa.id)}&callId=${encodeURIComponent(call.id)}`;
      const repromptUrl = `${baseUrl}/api/voice/incoming?reprompt=1&spaId=${encodeURIComponent(spa.id)}`;
      const replyLang =
        turnResult.language === "hindi" ? "hi-IN" : gatherLang;

      res.type("text/xml").send(
        buildGatherTwiml({
          actionUrl: nextAction,
          sayText: turnResult.reply,
          language: replyLang,
          repromptUrl,
        })
      );
    } catch (error) {
      safeLog("error", "Error handling /api/voice/gather", {
        error: error instanceof Error ? error.message : String(error),
      });
      res
        .type("text/xml")
        .send(
          '<?xml version="1.0" encoding="UTF-8"?><Response><Say voice="Polly.Aditi">Sorry, I ran into a temporary issue. Please call back shortly or leave a message.</Say><Hangup/></Response>'
        );
    }
  }
);

router.post("/status", requireTwilioWebhookSignature, async (req, res) => {
  try {
    const prisma = getPrisma();
    const callSid = String(req.body?.CallSid || "");
    const callStatus = String(req.body?.CallStatus || "").toLowerCase();
    const duration = req.body?.CallDuration
      ? Number.parseInt(String(req.body.CallDuration), 10)
      : undefined;

    if (!callSid) {
      res.status(400).json({ error: "Missing CallSid" });
      return;
    }

    const call = await prisma.call.findUnique({ where: { callSid } });
    if (!call) {
      res.json({ ok: true, ignored: "Call not tracked" });
      return;
    }

    if (
      callStatus === "queued" ||
      callStatus === "initiated" ||
      callStatus === "ringing"
    ) {
      await prisma.call.update({
        where: { id: call.id },
        data: { status: CallStatus.INITIATED },
      });
    } else if (callStatus === "in-progress" || callStatus === "answered") {
      await prisma.call.update({
        where: { id: call.id },
        data: { status: CallStatus.IN_PROGRESS },
      });
    } else if (
      ["completed", "busy", "failed", "no-answer", "canceled"].includes(
        callStatus
      )
    ) {
      const mappedStatus =
        callStatus === "no-answer" || callStatus === "busy"
          ? CallStatus.NO_ANSWER
          : callStatus === "failed"
            ? CallStatus.FAILED
            : CallStatus.COMPLETED;

      await finalizeCallAndNotify({
        callId: call.id,
        status: mappedStatus,
        durationSeconds: Number.isFinite(duration) ? duration : undefined,
        processNotificationsImmediately: true,
      });
    }

    res.json({ ok: true });
  } catch (error) {
    safeLog("error", "Error in /api/voice/status", {
      error: error instanceof Error ? error.message : String(error),
    });
    res.status(500).json({ error: "Failed to process status callback" });
  }
});

router.post(
  "/transfer",
  requireTwilioWebhookSignature,
  async (req, res) => {
    try {
      const prisma = getPrisma();
      const dialCallStatus = String(
        req.body?.DialCallStatus || ""
      ).toLowerCase();
      const callSid = String(req.body?.CallSid || "");
      const callIdParam =
        typeof req.query.callId === "string" ? req.query.callId : undefined;

      const call = callIdParam
        ? await prisma.call.findUnique({ where: { id: callIdParam } })
        : callSid
          ? await prisma.call.findUnique({ where: { callSid } })
          : null;

      if (dialCallStatus === "completed" || dialCallStatus === "answered") {
        if (call) {
          await prisma.call.update({
            where: { id: call.id },
            data: {
              handoffStatus: HandoffStatus.TRANSFERRED,
              status: CallStatus.TRANSFERRED,
            },
          });
        }
        res
          .type("text/xml")
          .send('<?xml version="1.0" encoding="UTF-8"?><Response><Hangup/></Response>');
        return;
      }

      if (call) {
        await prisma.call.update({
          where: { id: call.id },
          data: {
            handoffStatus: HandoffStatus.STAFF_UNAVAILABLE,
          },
        });
        await prisma.callbackTask.create({
          data: {
            spaId: call.spaId,
            callId: call.id,
            callerPhone: call.callerPhone || "unknown",
            reason: `Staff transfer ${dialCallStatus || "unanswered"} - callback needed`,
            priority: TaskPriority.HIGH,
            status: TaskStatus.OPEN,
          },
        });
      }

      res
        .type("text/xml")
        .send(
          '<?xml version="1.0" encoding="UTF-8"?><Response><Say voice="Polly.Aditi">Sorry, our spa staff could not answer right now. We have logged a priority callback task and our team will call you back shortly.</Say><Hangup/></Response>'
        );
    } catch (error) {
      safeLog("error", "Error in /api/voice/transfer", {
        error: error instanceof Error ? error.message : String(error),
      });
      res
        .type("text/xml")
        .send('<?xml version="1.0" encoding="UTF-8"?><Response><Hangup/></Response>');
    }
  }
);

export default router;
