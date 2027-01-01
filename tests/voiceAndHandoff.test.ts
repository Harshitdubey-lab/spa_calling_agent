import crypto from "node:crypto";
import express from "express";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { CallStatus, HandoffStatus } from "@prisma/client";
import { createApiApp } from "../src/server/app";
import { resetEnvCache } from "../src/server/config/env";
import { MockEmailProvider } from "../src/server/providers/email/mock";
import { runSimulatedTurn } from "../src/server/providers/openai/mock";
import { overrideProvidersForTesting } from "../src/server/providers/registry";
import { MockTelephonyProvider } from "../src/server/providers/twilio/mock";
import {
  requireTwilioWebhookSignature,
  validateTwilioWsUpgrade,
} from "../src/server/security/twilioSignature";
import {
  appendTranscriptTurn,
  finalizeCallAndNotify,
  startOrGetCall,
} from "../src/server/services/callLifecycle";
import { initiateHumanHandoff } from "../src/server/services/handoff";
import { createTestDb, type TestDbContext } from "./helpers/testDb";

function computeTwilioSig(
  authToken: string,
  url: string,
  params: Record<string, string>
): string {
  const sortedKeys = Object.keys(params).sort();
  let data = url;
  for (const key of sortedKeys) {
    data += key + params[key];
  }
  return crypto.createHmac("sha1", authToken).update(data).digest("base64");
}

describe("Webhook Security, Multilingual Simulated Calls & Handoff", () => {
  let ctx: TestDbContext;

  beforeAll(async () => {
    ctx = await createTestDb();
  });

  afterAll(async () => {
    if (ctx) await ctx.cleanup();
  });

  it("validates Twilio HTTP webhook and WebSocket upgrade signatures", async () => {
    process.env.TWILIO_ACCOUNT_SID = "TWILIO_TEST_SID_VALUE";
    process.env.TWILIO_AUTH_TOKEN = "test_twilio_auth_token_secret";
    process.env.PUBLIC_BASE_URL = "https://spa.example.com";
    process.env.TWILIO_VALIDATE_WEBHOOKS = "true";
    resetEnvCache();

    const app = express();
    app.use(express.urlencoded({ extended: false }));
    app.post("/api/voice/incoming", requireTwilioWebhookSignature, (_req, res) => {
      res.json({ ok: true });
    });

    const server = app.listen(0);
    const port = (server.address() as { port: number }).port;

    try {
      // Invalid signature rejected with 403
      const badRes = await fetch(`http://127.0.0.1:${port}/api/voice/incoming`, {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          "x-twilio-signature": "invalid-sig",
        },
        body: new URLSearchParams({ CallSid: "CA111", From: "+919800001111" }),
      });
      expect(badRes.status).toBe(403);

      // Valid signature accepted
      const bodyParams = { CallSid: "CA111", From: "+919800001111" };
      const validSig = computeTwilioSig(
        "test_twilio_auth_token_secret",
        "https://spa.example.com/api/voice/incoming",
        bodyParams
      );
      const goodRes = await fetch(`http://127.0.0.1:${port}/api/voice/incoming`, {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          "x-twilio-signature": validSig,
        },
        body: new URLSearchParams(bodyParams),
      });
      expect(goodRes.status).toBe(200);

      // WebSocket upgrade signature validation
      const wsSig = computeTwilioSig(
        "test_twilio_auth_token_secret",
        "wss://spa.example.com/api/voice/stream",
        {}
      );
      expect(
        validateTwilioWsUpgrade({
          url: "/api/voice/stream",
          headers: { "x-twilio-signature": wsSig },
        } as never).valid
      ).toBe(true);

      expect(
        validateTwilioWsUpgrade({
          url: "/api/voice/stream",
          headers: { "x-twilio-signature": "tampered" },
        } as never).valid
      ).toBe(false);
    } finally {
      server.close();
      process.env.TWILIO_ACCOUNT_SID = "";
      process.env.TWILIO_AUTH_TOKEN = "";
      resetEnvCache();
    }
  });

  it("handles full flow in Hinglish, English, and Hindi -> booking -> summary -> owner email", async () => {
    const mockEmail = new MockEmailProvider();
    overrideProvidersForTesting({ email: mockEmail });

    // Hinglish full booking flow
    const call = await startOrGetCall({
      spaId: ctx.spaId,
      callSid: "CA_SIM_HINGLISH_1",
      callerPhone: "+919876543210",
      isSimulated: true,
    });

    const msg1 = "Kal 5 baje full body massage book karna hai";
    await appendTranscriptTurn(call.id, {
      role: "user",
      text: msg1,
      timestamp: new Date().toISOString(),
    });
    const turn1 = await runSimulatedTurn({
      spaId: ctx.spaId,
      callId: call.id,
      callSid: call.callSid,
      callerPhone: "+919876543210",
      userMessage: msg1,
    });
    expect(turn1.language).toBe("hinglish");
    expect(turn1.reply).toContain("2200");
    await appendTranscriptTurn(call.id, {
      role: "assistant",
      text: turn1.reply,
      timestamp: new Date().toISOString(),
    });

    const msg2 =
      "Haan confirm kar do kal 5 baje, my name is Rahul Verma and phone +919876543210";
    await appendTranscriptTurn(call.id, {
      role: "user",
      text: msg2,
      timestamp: new Date().toISOString(),
    });
    const turn2 = await runSimulatedTurn({
      spaId: ctx.spaId,
      callId: call.id,
      callSid: call.callSid,
      callerPhone: "+919876543210",
      userMessage: msg2,
    });
    expect(turn2.bookingCreated?.success).toBe(true);
    await appendTranscriptTurn(call.id, {
      role: "assistant",
      text: turn2.reply,
      timestamp: new Date().toISOString(),
    });

    const finalized = await finalizeCallAndNotify({
      callId: call.id,
      status: CallStatus.COMPLETED,
      language: "hinglish",
      processNotificationsImmediately: true,
    });

    expect(finalized.summary.bookingStatus).toBe("confirmed");
    expect(finalized.summary.priceQuoted).toBe("INR 2200");
    expect(mockEmail.sentEmails.length).toBe(1);
    expect(mockEmail.sentEmails[0].text).toContain("INR 2200");

    // English inquiry flow
    const engTurn = await runSimulatedTurn({
      spaId: ctx.spaId,
      callId: call.id,
      callSid: "CA_SIM_ENG",
      userMessage: "What is the price of Hydra Glow Facial?",
    });
    expect(engTurn.language).toBe("english");
    expect(engTurn.reply).toContain("2500");

    // Hindi inquiry flow
    const hinTurn = await runSimulatedTurn({
      spaId: ctx.spaId,
      callId: call.id,
      callSid: "CA_SIM_HIN",
      userMessage: "क्या आपके पास पार्किंग उपलब्ध है?",
    });
    expect(hinTurn.language).toBe("hindi");
    expect(hinTurn.reply.toLowerCase()).toContain("parking");
  });

  it("does not pretend handoff succeeded when Twilio transfer fails and creates callback task", async () => {
    const mockTelephony = new MockTelephonyProvider();
    mockTelephony.shouldFailTransfer = true;
    overrideProvidersForTesting({ telephony: mockTelephony });

    const call = await startOrGetCall({
      spaId: ctx.spaId,
      callSid: "CA_HANDOFF_FAIL",
      callerPhone: "+919812345678",
    });

    const res = await initiateHumanHandoff({
      spaId: ctx.spaId,
      callId: call.id,
      callSid: call.callSid,
      callerPhone: "+919812345678",
      reason: "Customer requested refund exception",
      preferredCallbackTime: "Today 6 PM",
      urgent: true,
    });

    expect(res.transferred).toBe(false);
    expect(res.handoffStatus).toBe(HandoffStatus.FAILED);
    expect(res.callbackTaskId).toBeTruthy();

    const task = await ctx.prisma.callbackTask.findUnique({
      where: { id: res.callbackTaskId! },
    });
    expect(task).toBeTruthy();
    expect(task?.preferredTime).toBe("Today 6 PM");
  });

  it("handles Twilio Trial TwiML <Gather> + <Say> multi-turn conversation per CallSid and generates summary on call completion", async () => {
    const mockEmail = new MockEmailProvider();
    overrideProvidersForTesting({ email: mockEmail });

    process.env.TWILIO_VOICE_MODE = "gather";
    process.env.TWILIO_VALIDATE_WEBHOOKS = "false";
    resetEnvCache();

    const apiApp = createApiApp();
    const srv = apiApp.listen(0);
    const port = (srv.address() as { port: number }).port;
    const callSid = "CA_TRIAL_GATHER_001";

    try {
      // 1. Incoming/outbound call returns TwiML <Gather input="speech"> + <Say voice="Polly.Aditi">
      const incomingRes = await fetch(
        `http://127.0.0.1:${port}/api/voice/incoming?direction=outbound`,
        {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body: new URLSearchParams({ CallSid: callSid, To: "+919820001122" }),
        }
      );
      expect(incomingRes.status).toBe(200);
      const incomingXml = await incomingRes.text();
      expect(incomingXml).toContain("<Gather input=\"speech\"");
      expect(incomingXml).toContain("Polly.Aditi");
      expect(incomingXml).toContain("hints=");
      expect(incomingXml).toContain("/api/voice/gather");

      // Queued status callback maps cleanly without finalizing early
      const queuedRes = await fetch(`http://127.0.0.1:${port}/api/voice/status`, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ CallSid: callSid, CallStatus: "queued" }),
      });
      expect(queuedRes.status).toBe(200);

      // 2. First Gather turn: FAQ / price query in Hinglish
      const gather1Res = await fetch(`http://127.0.0.1:${port}/api/voice/gather`, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          CallSid: callSid,
          From: "+919820001122",
          SpeechResult: "Kal 3 baje Swedish massage book karna hai",
        }),
      });
      expect(gather1Res.status).toBe(200);
      const gather1Xml = await gather1Res.text();
      expect(gather1Xml).toContain("<Say voice=\"Polly.Aditi\">");
      expect(gather1Xml).toContain("2200");

      // 3. Second Gather turn: remembers CallSid conversation history & confirms booking!
      const gather2Res = await fetch(`http://127.0.0.1:${port}/api/voice/gather`, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          CallSid: callSid,
          From: "+919820001122",
          SpeechResult: "Haan confirm kar do kal 3 baje, my name is Priya Sharma and phone +919820001122",
        }),
      });
      expect(gather2Res.status).toBe(200);
      const gather2Xml = await gather2Res.text();
      expect(gather2Xml).toContain("confirm");

      // 4. Status callback completes call -> generates summary & emails owner
      const statusRes = await fetch(`http://127.0.0.1:${port}/api/voice/status`, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          CallSid: callSid,
          CallStatus: "completed",
          CallDuration: "75",
        }),
      });
      expect(statusRes.status).toBe(200);

      const savedCall = await ctx.prisma.call.findUnique({
        where: { callSid },
        include: { summary: true },
      });
      expect(savedCall?.status).toBe(CallStatus.COMPLETED);
      expect(Array.isArray(savedCall?.transcript)).toBe(true);
      expect((savedCall?.transcript as unknown[]).length).toBeGreaterThanOrEqual(5);
      expect(savedCall?.summary?.bookingStatus).toBe("confirmed");
      expect(mockEmail.sentEmails.length).toBe(1);
    } finally {
      srv.close();
      process.env.TWILIO_VALIDATE_WEBHOOKS = "true";
      resetEnvCache();
    }
  });
});
