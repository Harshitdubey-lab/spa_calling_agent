import { describe, expect, it } from "vitest";
import { getProviderModes, resetEnvCache, resolveActiveAiEngine } from "../src/server/config/env";
import { createGmailRawMessage, encodeBase64Url } from "../src/server/providers/email/gmail";
import {
  pcm16ToUlawByte,
  pcm24kBase64ToUlaw8kBase64,
  ulaw8kBase64ToPcm16kBase64,
  ulawByteToPcm16,
} from "../src/server/providers/gemini/audioCodec";
import {
  buildGeminiLiveSetupMessage,
  getGeminiLiveWsUrl,
  isGeminiQuotaError,
} from "../src/server/providers/gemini/live";
import { redactString } from "../src/server/security/redact";

describe("Gemini Live Provider, Gmail OAuth & Quota Handling", () => {
  it("converts 8kHz G.711 mu-law to 16kHz PCM16 and 24kHz PCM16 back to 8kHz mu-law", () => {
    for (const sample of [-12000, -1000, 0, 1000, 12000]) {
      const ulaw = pcm16ToUlawByte(sample);
      const decoded = ulawByteToPcm16(ulaw);
      expect(Math.abs(decoded - sample)).toBeLessThan(600);
    }

    const ulawIn = Buffer.alloc(160, 0xff);
    const pcm16kB64 = ulaw8kBase64ToPcm16kBase64(ulawIn.toString("base64"));
    expect(Buffer.from(pcm16kB64, "base64").length).toBe(640);

    const pcm24k = Buffer.alloc(960, 0);
    const ulawOutB64 = pcm24kBase64ToUlaw8kBase64(pcm24k.toString("base64"));
    expect(Buffer.from(ulawOutB64, "base64").length).toBe(160);
  });

  it("builds Gemini BidiGenerateContent setup payload and detects free-tier quota errors", () => {
    const prevKey = process.env.GEMINI_API_KEY;
    const prevProvider = process.env.AI_PROVIDER;

    try {
      process.env.GEMINI_API_KEY = "TEST_GEMINI_KEY_VALUE";
      process.env.AI_PROVIDER = "auto";
      resetEnvCache();

      expect(resolveActiveAiEngine()).toBe("gemini");
      const modes = getProviderModes();
      expect(modes.gemini).toBe("LIVE");
      expect(modes.aiEngine).toBe("gemini");
      expect(getGeminiLiveWsUrl()).toContain("BidiGenerateContent");

      expect(isGeminiQuotaError(429)).toBe(true);
      expect(isGeminiQuotaError("RESOURCE_EXHAUSTED: quota exceeded")).toBe(true);
      expect(isGeminiQuotaError("normal error")).toBe(false);

      const setup = buildGeminiLiveSetupMessage({
        id: "spa1",
        name: "Test Spa",
        slug: "test-spa",
        address: "123 Street",
        directions: null,
        parkingInfo: null,
        phone: "+911234567890",
        email: "a@b.com",
        ownerEmail: "o@b.com",
        timezone: "Asia/Kolkata",
        currency: "INR",
        workingHours: {},
        bookingRules: {},
        cancellationPolicy: "4h",
        paymentMethods: ["UPI"],
        escalationPhone: null,
        preferredGreeting: "Namaste!",
        agentLanguage: "hinglish",
        agentLanguagesSupported: ["hindi", "english", "hinglish"],
        agentVoice: "coral",
        agentSpeakingStyle: "Warm",
        customSystemPrompt: null,
        rawAudioRecordingEnabled: false,
        dataRetentionDays: 90,
        outboundEnabled: false,
        outboundQuietHoursStart: "21:00",
        outboundQuietHoursEnd: "09:00",
        createdAt: new Date(),
        updatedAt: new Date(),
      });

      expect(setup.setup.model).toContain("gemini-2.5-flash-native-audio");
      expect(setup.setup.generationConfig.responseModalities).toEqual(["AUDIO"]);
      expect(setup.setup.tools[0].functionDeclarations.length).toBe(11);
      expect(setup.setup.tools[0].functionDeclarations[0].parameters.type).toBe(
        "OBJECT"
      );

      expect(
        redactString("key=" + "AQ." + "FakeTestKeyForRedactionCheck1234567890")
      ).not.toContain("FakeTestKey");
    } finally {
      process.env.GEMINI_API_KEY = prevKey || "";
      process.env.AI_PROVIDER = prevProvider || "auto";
      resetEnvCache();
    }
  });

  it("formats Gmail API OAuth RFC2822 messages in base64url encoding", () => {
    const encoded = encodeBase64Url("Hello+Spa/Test=");
    expect(encoded).not.toContain("+");
    expect(encoded).not.toContain("/");
    expect(encoded).not.toContain("=");

    const raw = createGmailRawMessage({
      to: "owner@serenityspa.example",
      from: "me",
      subject: "Spa Call Summary - नमस्ते",
      text: "Appointment confirmed for tomorrow.",
    });
    const decoded = Buffer.from(
      raw.replace(/-/g, "+").replace(/_/g, "/"),
      "base64"
    ).toString("utf8");
    expect(decoded).toContain("To: owner@serenityspa.example");
    expect(decoded).toContain("Appointment confirmed for tomorrow.");
  });
});
