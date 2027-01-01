import crypto from "node:crypto";
import { Router } from "express";
import {
  AdminRole,
  IntegrationProvider,
  IntegrationStatus,
} from "@prisma/client";
import { getEnv, getProviderModes } from "../config/env";
import { getPrisma } from "../db/prisma";
import {
  createGoogleOAuthClient,
  getGoogleAuthUrl,
} from "../providers/calendar/google";
import {
  requireAuth,
  requireRole,
  type AuthenticatedRequest,
} from "../security/auth";
import { writeAuditLog } from "../security/audit";
import { encryptJson } from "../security/crypto";

const router = Router();
const oauthStates = new Map<string, { spaId: string; userId: string; exp: number }>();

router.get("/", requireAuth, async (req: AuthenticatedRequest, res) => {
  const prisma = getPrisma();
  const modes = getProviderModes(getEnv());
  const rows = await prisma.integration.findMany({
    where: { spaId: req.auth!.spaId },
    select: {
      id: true,
      provider: true,
      status: true,
      configJson: true,
      lastVerifiedAt: true,
      lastError: true,
      updatedAt: true,
    },
  });

  res.json({
    providerModes: modes,
    integrations: rows,
  });
});

router.get(
  "/google/connect",
  requireAuth,
  requireRole(AdminRole.OWNER, AdminRole.MANAGER),
  async (req: AuthenticatedRequest, res) => {
    const modes = getProviderModes(getEnv());
    if (modes.googleCalendar === "MOCK") {
      res.status(400).json({
        error:
          "Google OAuth credentials (GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET) are not configured. Running in mock calendar mode.",
        mockMode: true,
      });
      return;
    }

    const state = crypto.randomBytes(24).toString("hex");
    oauthStates.set(state, {
      spaId: req.auth!.spaId,
      userId: req.auth!.userId,
      exp: Date.now() + 10 * 60 * 1000,
    });

    const authUrl = getGoogleAuthUrl(state);
    if (req.query.redirect === "true") {
      res.redirect(authUrl);
      return;
    }
    res.json({ authUrl });
  }
);

router.get("/google/callback", async (req, res) => {
  const code = typeof req.query.code === "string" ? req.query.code : "";
  const state = typeof req.query.state === "string" ? req.query.state : "";

  const stateEntry = oauthStates.get(state);
  oauthStates.delete(state);

  if (!code || !stateEntry || stateEntry.exp < Date.now()) {
    res.status(400).json({ error: "Invalid or expired OAuth state" });
    return;
  }

  try {
    const oauth2Client = createGoogleOAuthClient();
    const { tokens } = await oauth2Client.getToken(code);

    const prisma = getPrisma();
    const env = getEnv();
    const encrypted = encryptJson({
      ...tokens,
      calendarId: env.GOOGLE_CALENDAR_ID || "primary",
    });

    await prisma.integration.upsert({
      where: {
        spaId_provider: {
          spaId: stateEntry.spaId,
          provider: IntegrationProvider.GOOGLE_CALENDAR,
        },
      },
      update: {
        status: IntegrationStatus.CONNECTED,
        encryptedCredentials: encrypted,
        lastVerifiedAt: new Date(),
        lastError: null,
        configJson: {
          calendarId: env.GOOGLE_CALENDAR_ID || "primary",
          gmailSendEnabled: true,
        },
      },
      create: {
        spaId: stateEntry.spaId,
        provider: IntegrationProvider.GOOGLE_CALENDAR,
        status: IntegrationStatus.CONNECTED,
        encryptedCredentials: encrypted,
        lastVerifiedAt: new Date(),
        configJson: {
          calendarId: env.GOOGLE_CALENDAR_ID || "primary",
          gmailSendEnabled: true,
        },
      },
    });

    await writeAuditLog({
      spaId: stateEntry.spaId,
      actorUserId: stateEntry.userId,
      actorType: "ADMIN",
      action: "GOOGLE_CALENDAR_CONNECTED",
      resourceType: "Integration",
      resourceId: "GOOGLE_CALENDAR",
    });

    res.redirect("/dashboard/integrations?google=connected");
  } catch (error) {
    res.status(500).json({
      error:
        error instanceof Error
          ? error.message
          : "Google OAuth callback failed",
    });
  }
});

export default router;
