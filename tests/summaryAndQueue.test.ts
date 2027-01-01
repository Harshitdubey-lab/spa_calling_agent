import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DeliveryStatus } from "@prisma/client";
import { MockEmailProvider } from "../src/server/providers/email/mock";
import { overrideProvidersForTesting } from "../src/server/providers/registry";
import {
  appendTranscriptTurn,
  finalizeCallAndNotify,
  startOrGetCall,
} from "../src/server/services/callLifecycle";
import { processPendingJobs } from "../src/server/services/jobQueue";
import { createTestDb, type TestDbContext } from "./helpers/testDb";

describe("Call Summary Generation, Email Retries & Deduplication", () => {
  let ctx: TestDbContext;

  beforeAll(async () => {
    ctx = await createTestDb();
  });

  afterAll(async () => {
    if (ctx) await ctx.cleanup();
  });

  it("retries failed email notifications and prevents duplicate delivery", async () => {
    const mockEmail = new MockEmailProvider();
    mockEmail.failNextCount = 1;
    overrideProvidersForTesting({ email: mockEmail });

    const call = await startOrGetCall({
      spaId: ctx.spaId,
      callSid: "CA_RETRY_EMAIL_1",
      callerPhone: "+919899001122",
    });

    await appendTranscriptTurn(call.id, {
      role: "user",
      text: "I have a complaint about my massage room temperature yesterday.",
      timestamp: new Date().toISOString(),
    });

    const finalized = await finalizeCallAndNotify({
      callId: call.id,
      processNotificationsImmediately: true,
    });

    expect(finalized.summary.callbackRequired).toBe(true);
    expect(finalized.summary.complaint).not.toBe("none");

    // First attempt failed -> status should be FAILED
    const notifAfterFirst = await ctx.prisma.notification.findFirst({
      where: { callId: call.id, channel: "EMAIL" },
    });
    expect(notifAfterFirst?.status).toBe(DeliveryStatus.FAILED);
    expect(mockEmail.sentEmails.length).toBe(0);

    // Move job runAt to now to simulate backoff elapsed, then re-run worker
    await ctx.prisma.jobQueue.updateMany({
      where: { spaId: ctx.spaId, type: "SEND_NOTIFICATION" },
      data: { runAt: new Date(Date.now() - 1000) },
    });

    const secondRun = await processPendingJobs(10);
    expect(secondRun.succeeded).toBe(1);
    expect(mockEmail.sentEmails.length).toBe(1);

    // Re-calling finalizeCallAndNotify or processPendingJobs must NOT send a duplicate email
    await finalizeCallAndNotify({
      callId: call.id,
      processNotificationsImmediately: true,
    });
    await processPendingJobs(10);
    expect(mockEmail.sentEmails.length).toBe(1);
  });
});
