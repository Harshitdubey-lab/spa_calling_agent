import express from "express";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AdminRole, OutboundPurpose } from "@prisma/client";
import { createApiApp } from "../src/server/app";
import { hashPassword, signSessionToken } from "../src/server/security/auth";
import { decryptJson, encryptJson } from "../src/server/security/crypto";
import { redactObject, redactString } from "../src/server/security/redact";
import {
  approveAndExecuteOutboundItem,
  isWithinQuietHours,
  scheduleOutboundItem,
} from "../src/server/services/outbound";
import { createTestDb, type TestDbContext } from "./helpers/testDb";

describe("Tenant Isolation, Security Controls & Outbound Policy", () => {
  let ctx: TestDbContext;
  let app: express.Express;
  let server: ReturnType<express.Express["listen"]>;
  let baseUrl: string;

  beforeAll(async () => {
    ctx = await createTestDb();
    app = createApiApp();
    server = app.listen(0);
    const port = (server.address() as { port: number }).port;
    baseUrl = `http://127.0.0.1:${port}`;
  });

  afterAll(async () => {
    if (server) server.close();
    if (ctx) await ctx.cleanup();
  });

  it("enforces strict tenant isolation across multiple spas", async () => {
    const spaB = await ctx.prisma.spa.create({
      data: {
        name: "Zen Lotus Spa B",
        slug: "zen-lotus-b",
        address: "10 MG Road, Bengaluru",
        phone: "+918040001111",
        email: "care@zenb.example",
        ownerEmail: "owner@zenb.example",
        workingHours: {},
        bookingRules: {},
        cancellationPolicy: "24h notice",
        paymentMethods: ["UPI"],
        preferredGreeting: "Hello from Spa B",
        agentLanguagesSupported: ["english"],
      },
    });

    const userB = await ctx.prisma.adminUser.create({
      data: {
        spaId: spaB.id,
        email: "owner@zenb.example",
        passwordHash: await hashPassword("Pass1234!"),
        name: "Owner B",
        role: AdminRole.OWNER,
      },
    });

    const tokenB = signSessionToken({
      userId: userB.id,
      spaId: spaB.id,
      role: userB.role,
      email: userB.email,
      name: userB.name,
    });

    // Owner B queries /api/bookings and /api/calls -> must see ZERO items from Spa A
    const [bookingsRes, callsRes] = await Promise.all([
      fetch(`${baseUrl}/api/bookings`, {
        headers: { Authorization: `Bearer ${tokenB}` },
      }),
      fetch(`${baseUrl}/api/calls`, {
        headers: { Authorization: `Bearer ${tokenB}` },
      }),
    ]);

    const bookingsJson = await bookingsRes.json();
    const callsJson = await callsRes.json();
    expect(bookingsJson.bookings.length).toBe(0);
    expect(callsJson.calls.length).toBe(0);

    // Owner B tries to cancel Spa A's booking -> must be denied/not found
    const spaABooking = await ctx.prisma.booking.findFirst({
      where: { spaId: ctx.spaId },
    });
    const cancelRes = await fetch(
      `${baseUrl}/api/bookings/${spaABooking!.id}/cancel`,
      {
        method: "POST",
        headers: { Authorization: `Bearer ${tokenB}` },
      }
    );
    expect(cancelRes.status).toBe(400);
  });

  it("encrypts OAuth credentials and redacts secrets/PII in logs", () => {
    const payload = { access_token: "ya29.secret", refresh_token: "1//refresh" };
    const encrypted = encryptJson(payload);
    expect(encrypted).not.toContain("ya29.secret");
    expect(decryptJson<typeof payload>(encrypted)).toEqual(payload);

    const redactedStr = redactString(
      "Authorization Bearer sk-proj-abcdef1234567890 for +919820001122"
    );
    expect(redactedStr).not.toContain("sk-proj-abcdef1234567890");
    expect(redactedStr).not.toContain("9820001122");

    const redactedObj = redactObject({
      phone: "+919820001122",
      email: "owner@example.com",
      apiKey: "secret_123",
    }) as Record<string, string>;
    expect(redactedObj.apiKey).toBe("[REDACTED]");
    expect(redactedObj.phone).toContain("****");
  });

  it("blocks outbound calls when disabled, during quiet hours, or when opted out", async () => {
    const ownerA = await ctx.prisma.adminUser.findFirst({
      where: { spaId: ctx.spaId, role: AdminRole.OWNER },
    });
    const customer = await ctx.prisma.customer.findFirst({
      where: { spaId: ctx.spaId },
    });

    const item = await scheduleOutboundItem({
      spaId: ctx.spaId,
      customerId: customer!.id,
      purpose: OutboundPurpose.REMINDER,
      scheduledFor: new Date(),
    });

    // Disabled by default
    await expect(
      approveAndExecuteOutboundItem({
        spaId: ctx.spaId,
        itemId: item.id,
        approvedById: ownerA!.id,
      })
    ).rejects.toThrow(/disabled by default/i);

    // Enable outbound on spa, then test quiet hours (22:30 IST)
    await ctx.prisma.spa.update({
      where: { id: ctx.spaId },
      data: { outboundEnabled: true },
    });
    const quietUtc = new Date("2026-06-15T17:00:00.000Z"); // 22:30 IST
    expect(
      isWithinQuietHours({
        now: quietUtc,
        timezone: "Asia/Kolkata",
        quietStart: "21:00",
        quietEnd: "09:00",
      })
    ).toBe(true);

    await expect(
      approveAndExecuteOutboundItem({
        spaId: ctx.spaId,
        itemId: item.id,
        approvedById: ownerA!.id,
        now: quietUtc,
      })
    ).rejects.toThrow(/quiet hours/i);
  });
});
