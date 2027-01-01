import { Router } from "express";
import { AdminRole } from "@prisma/client";
import { z } from "zod";
import { getEnv } from "../config/env";
import { getPrisma } from "../db/prisma";
import {
  hashPassword,
  requireAuth,
  SESSION_COOKIE_NAME,
  signSessionToken,
  verifyPassword,
  type AuthenticatedRequest,
} from "../security/auth";
import { writeAuditLog } from "../security/audit";
import { createRateLimiter } from "../security/rateLimit";

const router = Router();
const loginLimiter = createRateLimiter({
  windowMs: 60_000,
  maxRequests: 20,
  keyPrefix: "login",
});

router.get("/providers", (_req, res) => {
  const env = getEnv();
  res.json({
    googleEnabled: Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET),
    appleEnabled: false,
    registrationEnabled: true,
  });
});

router.post("/login", loginLimiter, async (req, res) => {
  const parsed = z
    .object({
      email: z.string().email(),
      password: z.string().min(6),
      rememberMe: z.boolean().optional().default(true),
    })
    .safeParse(req.body);

  if (!parsed.success) {
    res.status(400).json({ error: "Invalid email or password format" });
    return;
  }

  const prisma = getPrisma();
  const user = await prisma.adminUser.findUnique({
    where: { email: parsed.data.email.toLowerCase().trim() },
    include: { spa: { select: { id: true, name: true, slug: true } } },
  });

  if (!user || !user.isActive) {
    res.status(401).json({ error: "Invalid credentials" });
    return;
  }

  const ok = await verifyPassword(parsed.data.password, user.passwordHash);
  if (!ok) {
    res.status(401).json({ error: "Invalid credentials" });
    return;
  }

  const ttlMs = parsed.data.rememberMe
    ? 1000 * 60 * 60 * 24 * 30
    : 1000 * 60 * 60 * 12;

  const token = signSessionToken(
    {
      userId: user.id,
      spaId: user.spaId,
      role: user.role,
      email: user.email,
      name: user.name,
    },
    ttlMs
  );

  res.cookie(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    ...(parsed.data.rememberMe ? { maxAge: ttlMs } : {}),
    path: "/",
  });

  await writeAuditLog({
    spaId: user.spaId,
    actorUserId: user.id,
    actorType: "ADMIN",
    action: "ADMIN_LOGIN",
    resourceType: "AdminUser",
    resourceId: user.id,
    ipAddress: req.ip,
  });

  res.json({
    token,
    user: {
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
      spaId: user.spaId,
      spaName: user.spa.name,
    },
  });
});

router.post("/register", loginLimiter, async (req, res) => {
  const parsed = z
    .object({
      name: z.string().min(2).max(80),
      spaName: z.string().min(2).max(120),
      email: z.string().email(),
      password: z.string().min(8).max(100),
      phone: z.string().min(6).max(24).optional(),
    })
    .safeParse(req.body);

  if (!parsed.success) {
    res.status(400).json({
      error: "Please provide valid name, spa name, email, and password (8+ chars).",
    });
    return;
  }

  const prisma = getPrisma();
  const email = parsed.data.email.toLowerCase().trim();
  const existing = await prisma.adminUser.findUnique({ where: { email } });
  if (existing) {
    res.status(409).json({ error: "An account with this email already exists." });
    return;
  }

  const slugBase = parsed.data.spaName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 40) || "spa-retreat";
  const slug = `${slugBase}-${Date.now().toString(36).slice(-4)}`;
  const passwordHash = await hashPassword(parsed.data.password);

  const created = await prisma.$transaction(async (tx) => {
    const spa = await tx.spa.create({
      data: {
        name: parsed.data.spaName.trim(),
        slug,
        address: "Wellness Sanctuary Address (Update in Settings)",
        phone: parsed.data.phone?.trim() || "+910000000000",
        email,
        ownerEmail: email,
        workingHours: {
          mon: { open: "09:00", close: "21:00", closed: false },
          tue: { open: "09:00", close: "21:00", closed: false },
          wed: { open: "09:00", close: "21:00", closed: false },
          thu: { open: "09:00", close: "21:00", closed: false },
          fri: { open: "09:00", close: "21:00", closed: false },
          sat: { open: "09:00", close: "21:00", closed: false },
          sun: { open: "10:00", close: "20:00", closed: false },
        },
        bookingRules: {
          minAdvanceMinutes: 30,
          maxAdvanceDays: 60,
          bufferMinutes: 15,
        },
        cancellationPolicy:
          "Free cancellation up to 4 hours before your appointment.",
        paymentMethods: ["UPI", "Cash", "Card"],
        preferredGreeting: `Namaste! Welcome to ${parsed.data.spaName.trim()}. Main aapki AI receptionist hoon. How may I assist you today?`,
        agentLanguagesSupported: ["hindi", "english", "hinglish"],
      },
    });

    const user = await tx.adminUser.create({
      data: {
        spaId: spa.id,
        email,
        passwordHash,
        name: parsed.data.name.trim(),
        role: AdminRole.OWNER,
      },
    });

    return { spa, user };
  });

  const token = signSessionToken({
    userId: created.user.id,
    spaId: created.spa.id,
    role: created.user.role,
    email: created.user.email,
    name: created.user.name,
  });

  res.cookie(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    maxAge: 1000 * 60 * 60 * 24 * 7,
    path: "/",
  });

  res.status(201).json({
    token,
    user: {
      id: created.user.id,
      email: created.user.email,
      name: created.user.name,
      role: created.user.role,
      spaId: created.spa.id,
      spaName: created.spa.name,
    },
  });
});

router.post("/logout", (_req, res) => {
  res.clearCookie(SESSION_COOKIE_NAME, { path: "/" });
  res.json({ ok: true });
});

router.get("/me", requireAuth, async (req: AuthenticatedRequest, res) => {
  const prisma = getPrisma();
  const spa = await prisma.spa.findUnique({
    where: { id: req.auth!.spaId },
    select: { id: true, name: true, slug: true, timezone: true, currency: true },
  });
  res.json({
    user: req.auth,
    spa,
  });
});

export default router;
