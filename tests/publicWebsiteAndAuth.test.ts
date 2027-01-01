import express from "express";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { dispatchToExpress } from "../src/server/nextjsBridge";
import { createApiApp } from "../src/server/app";
import { createTestDb, type TestDbContext } from "./helpers/testDb";

describe("Public Spa Website APIs & Registration Flow", () => {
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

  it("returns public spa catalog without exposing secrets and supports public availability & guest booking", async () => {
    const spaRes = await fetch(`${baseUrl}/api/public/spa`);
    expect(spaRes.status).toBe(200);
    const spaData = await spaRes.json();
    expect(spaData.spa.name).toBe("Serenity Wellness & Ayurveda Spa");
    expect(spaData.services.length).toBeGreaterThanOrEqual(5);
    expect(spaData.spa.ownerEmail).toBeUndefined();

    const firstServiceId = spaData.services[0].id;
    const futureDate = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000)
      .toISOString()
      .slice(0, 10);

    const availRes = await fetch(
      `${baseUrl}/api/public/availability?date=${futureDate}&serviceId=${encodeURIComponent(firstServiceId)}`
    );
    expect(availRes.status).toBe(200);
    const availData = await availRes.json();
    expect(availData.slots.length).toBeGreaterThan(0);

    const chosenTime = availData.slots[0].localTime;
    const bookRes = await fetch(`${baseUrl}/api/public/bookings`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        customerName: "Ananya Guest",
        customerPhone: "+919820004455",
        serviceId: firstServiceId,
        date: futureDate,
        localTime: chosenTime,
      }),
    });
    expect(bookRes.status).toBe(201);
    const bookData = await bookRes.json();
    expect(bookData.booking.status).toBe("CONFIRMED");
    expect(bookData.booking.verificationCode).toMatch(/^\d{4}$/);
  });

  it("reports auth providers accurately and allows isolated tenant spa registration", async () => {
    const provRes = await fetch(`${baseUrl}/api/auth/providers`);
    expect(provRes.status).toBe(200);
    const prov = await provRes.json();
    expect(prov.googleEnabled).toBe(false);
    expect(prov.appleEnabled).toBe(false);

    const regRes = await fetch(`${baseUrl}/api/auth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "Maya Patel",
        spaName: "Lotus Botanical Retreat",
        email: "maya@lotusretreat.example",
        password: "StrongPassword123!",
      }),
    });
    expect(regRes.status).toBe(201);
    const regData = await regRes.json();
    expect(regData.user.role).toBe("OWNER");
    expect(regData.user.spaName).toBe("Lotus Botanical Retreat");
    expect(regData.user.spaId).not.toBe(ctx.spaId);
  });

  it("bridges Next.js App Router API requests cleanly for Vercel deployment", async () => {
    const req = new Request("http://localhost:3000/api/public/spa", {
      method: "GET",
    });
    const res = await dispatchToExpress(req);
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.spa.name).toBe("Serenity Wellness & Ayurveda Spa");
  });
});
