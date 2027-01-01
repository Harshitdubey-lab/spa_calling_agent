import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { CallStatus } from "@prisma/client";
import { resetEnvCache } from "../src/server/config/env";
import { MockEmailProvider } from "../src/server/providers/email/mock";
import { overrideProvidersForTesting } from "../src/server/providers/registry";
import { MockTelephonyProvider } from "../src/server/providers/twilio/mock";
import {
  hangupManualDialerCall,
  mapCallStatusToDialerStatus,
  startManualDialerCall,
  validateE164PhoneNumber,
} from "../src/server/services/manualDialer";
import { createTestDb, type TestDbContext } from "./helpers/testDb";

describe("Manual Dialer (Trial Guardrails, Validation, Hangup & Email Summary)", () => {
  let ctx: TestDbContext;
  let ownerId: string;

  beforeAll(async () => {
    ctx = await createTestDb();
    const owner = await ctx.prisma.adminUser.findFirst({
      where: { spaId: ctx.spaId },
    });
    ownerId = owner!.id;
  });

  afterAll(async () => {
    if (ctx) await ctx.cleanup();
  });

  it("validates phone numbers strictly with country codes", () => {
    expect(validateE164PhoneNumber("9876543210").valid).toBe(false);
    expect(validateE164PhoneNumber("+0123456").valid).toBe(false);
    expect(validateE164PhoneNumber("+91 98765-43210")).toEqual({
      valid: true,
      normalized: "+919876543210",
    });
  });

  it("allows only verified destination numbers in trial mode and blocks unapproved paid calling", async () => {
    const mockTel = new MockTelephonyProvider();
    mockTel.trialAccount = true;
    mockTel.verifiedCallerIds = ["+919820001122"];
    overrideProvidersForTesting({ telephony: mockTel });

    // Unverified number must be rejected in trial mode
    await expect(
      startManualDialerCall({
        spaId: ctx.spaId,
        userId: ownerId,
        toPhoneNumber: "+919999988888",
      })
    ).rejects.toThrow(/verified destination numbers/i);

    expect(mockTel.outboundHistory.length).toBe(0);

    // Non-trial account with ALLOW_PAID_CALLING=false must be blocked
    mockTel.trialAccount = false;
    process.env.TWILIO_TRIAL_MODE = "false";
    process.env.ALLOW_PAID_CALLING = "false";
    resetEnvCache();

    await expect(
      startManualDialerCall({
        spaId: ctx.spaId,
        userId: ownerId,
        toPhoneNumber: "+919999988888",
      })
    ).rejects.toThrow(/paid calling is disabled/i);

    process.env.TWILIO_TRIAL_MODE = "true";
    resetEnvCache();
  });

  it("dials only the entered verified number, maps call statuses, hangs up, and emails summary", async () => {
    const mockTel = new MockTelephonyProvider();
    mockTel.trialAccount = true;
    mockTel.verifiedCallerIds = ["+919820001122"];
    const mockEmail = new MockEmailProvider();
    overrideProvidersForTesting({ telephony: mockTel, email: mockEmail });

    const started = await startManualDialerCall({
      spaId: ctx.spaId,
      userId: ownerId,
      toPhoneNumber: "+919820001122",
    });

    expect(started.status).toBe("ringing");
    expect(mockTel.outboundHistory.length).toBe(1);
    expect(mockTel.outboundHistory[0].to).toBe("+919820001122");

    expect(mapCallStatusToDialerStatus(CallStatus.INITIATED)).toBe("ringing");
    expect(mapCallStatusToDialerStatus(CallStatus.IN_PROGRESS)).toBe("connected");
    expect(mapCallStatusToDialerStatus(CallStatus.COMPLETED)).toBe("completed");
    expect(mapCallStatusToDialerStatus(CallStatus.FAILED)).toBe("failed");

    const hungUp = await hangupManualDialerCall({
      spaId: ctx.spaId,
      userId: ownerId,
      callId: started.callId,
    });

    expect(hungUp.status).toBe("completed");
    expect(mockTel.hungUpCallSids).toContain(started.callSid);
    expect(hungUp.summary.shortSummary).toBeTruthy();
    expect(mockEmail.sentEmails.length).toBe(1);
    expect(mockEmail.sentEmails[0].to).toBe("owner@serenityspa.example");
  });
});
