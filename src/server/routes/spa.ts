import { Router } from "express";
import { AdminRole, CallStatus, OutboundPurpose, TaskStatus } from "@prisma/client";
import { z } from "zod";
import { getEnv, resolveActiveAiEngine } from "../config/env";
import { getPrisma } from "../db/prisma";
import { runGeminiSimulatedTurn } from "../providers/gemini/chatSimulator";
import { runSimulatedTurn } from "../providers/openai/mock";
import {
  requireAuth,
  requireRole,
  type AuthenticatedRequest,
} from "../security/auth";
import { writeAuditLog } from "../security/audit";
import {
  appendTranscriptTurn,
  finalizeCallAndNotify,
  startOrGetCall,
} from "../services/callLifecycle";
import {
  approveAndExecuteOutboundItem,
  scheduleOutboundItem,
} from "../services/outbound";
import { getOverviewMetrics } from "../services/reports";

const router = Router();

router.get("/overview", requireAuth, async (req: AuthenticatedRequest, res) => {
  const overview = await getOverviewMetrics(req.auth!.spaId);
  res.json({ overview });
});

router.get("/profile", requireAuth, async (req: AuthenticatedRequest, res) => {
  const prisma = getPrisma();
  const [spa, staff, rooms] = await Promise.all([
    prisma.spa.findUnique({ where: { id: req.auth!.spaId } }),
    prisma.staff.findMany({
      where: { spaId: req.auth!.spaId },
      include: { availabilities: true },
      orderBy: { name: "asc" },
    }),
    prisma.room.findMany({
      where: { spaId: req.auth!.spaId },
      orderBy: { name: "asc" },
    }),
  ]);
  res.json({ spa, staff, rooms });
});

router.patch(
  "/profile",
  requireAuth,
  requireRole(AdminRole.OWNER, AdminRole.MANAGER),
  async (req: AuthenticatedRequest, res) => {
    const parsed = z
      .object({
        name: z.string().min(2).optional(),
        address: z.string().min(4).optional(),
        directions: z.string().optional(),
        parkingInfo: z.string().optional(),
        phone: z.string().min(6).optional(),
        email: z.string().email().optional(),
        ownerEmail: z.string().email().optional(),
        timezone: z.string().min(2).optional(),
        currency: z.string().min(3).optional(),
        workingHours: z.record(z.any()).optional(),
        bookingRules: z.record(z.any()).optional(),
        cancellationPolicy: z.string().optional(),
        paymentMethods: z.array(z.string()).optional(),
        escalationPhone: z.string().optional(),
        preferredGreeting: z.string().optional(),
        agentLanguage: z.string().optional(),
        agentLanguagesSupported: z.array(z.string()).optional(),
        agentVoice: z.string().optional(),
        agentSpeakingStyle: z.string().optional(),
        customSystemPrompt: z.string().optional(),
        rawAudioRecordingEnabled: z.boolean().optional(),
        dataRetentionDays: z.number().int().min(7).max(3650).optional(),
        outboundEnabled: z.boolean().optional(),
        outboundQuietHoursStart: z.string().optional(),
        outboundQuietHoursEnd: z.string().optional(),
      })
      .safeParse(req.body);

    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }

    const prisma = getPrisma();
    const updated = await prisma.spa.update({
      where: { id: req.auth!.spaId },
      data: parsed.data as never,
    });

    await writeAuditLog({
      spaId: req.auth!.spaId,
      actorUserId: req.auth!.userId,
      actorType: "ADMIN",
      action: "SPA_SETTINGS_UPDATED",
      resourceType: "Spa",
      resourceId: req.auth!.spaId,
    });

    res.json({ spa: updated });
  }
);

router.post(
  "/staff",
  requireAuth,
  requireRole(AdminRole.OWNER, AdminRole.MANAGER),
  async (req: AuthenticatedRequest, res) => {
    const parsed = z
      .object({
        name: z.string().min(2),
        roleTitle: z.string().min(2),
        phone: z.string().optional(),
        skills: z.array(z.string()).default([]),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const prisma = getPrisma();
    const staff = await prisma.staff.create({
      data: {
        spaId: req.auth!.spaId,
        name: parsed.data.name,
        roleTitle: parsed.data.roleTitle,
        phone: parsed.data.phone || null,
        skills: parsed.data.skills,
      },
    });
    for (let day = 0; day <= 6; day++) {
      await prisma.staffAvailability.create({
        data: {
          spaId: req.auth!.spaId,
          staffId: staff.id,
          dayOfWeek: day,
          startTime: "09:00",
          endTime: "21:00",
          isAvailable: true,
        },
      });
    }
    res.status(201).json({ staff });
  }
);

router.get("/callbacks", requireAuth, async (req: AuthenticatedRequest, res) => {
  const prisma = getPrisma();
  const callbacks = await prisma.callbackTask.findMany({
    where: { spaId: req.auth!.spaId },
    orderBy: [{ status: "asc" }, { createdAt: "desc" }],
  });
  res.json({ callbacks });
});

router.patch(
  "/callbacks/:id",
  requireAuth,
  async (req: AuthenticatedRequest, res) => {
    const parsed = z
      .object({
        status: z.enum(["OPEN", "IN_PROGRESS", "COMPLETED", "CANCELLED"]),
        notes: z.string().optional(),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }

    const prisma = getPrisma();
    const existing = await prisma.callbackTask.findFirst({
      where: { id: String(req.params.id), spaId: req.auth!.spaId },
    });
    if (!existing) {
      res.status(404).json({ error: "Callback task not found" });
      return;
    }
    const updated = await prisma.callbackTask.update({
      where: { id: existing.id },
      data: {
        status: parsed.data.status as TaskStatus,
        ...(parsed.data.notes !== undefined ? { notes: parsed.data.notes } : {}),
      },
    });
    res.json({ callback: updated });
  }
);

// Outbound module (disabled by default, requires staff approval + consent + quiet hours)
router.get("/outbound", requireAuth, async (req: AuthenticatedRequest, res) => {
  const prisma = getPrisma();
  const [items, customers] = await Promise.all([
    prisma.outboundCampaignItem.findMany({
      where: { spaId: req.auth!.spaId },
      include: { customer: true, booking: true },
      orderBy: { scheduledFor: "desc" },
    }),
    prisma.customer.findMany({
      where: { spaId: req.auth!.spaId, deletedAt: null },
      select: { id: true, name: true, phone: true, outboundConsent: true, optedOut: true },
    }),
  ]);
  res.json({ items, customers });
});

router.post("/outbound", requireAuth, async (req: AuthenticatedRequest, res) => {
  const parsed = z
    .object({
      customerId: z.string().min(1),
      bookingId: z.string().optional(),
      purpose: z.enum(["REMINDER", "FOLLOWUP", "CALLBACK", "FEEDBACK"]),
      scheduledFor: z.string(),
      notes: z.string().optional(),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.flatten() });
    return;
  }
  try {
    const item = await scheduleOutboundItem({
      spaId: req.auth!.spaId,
      customerId: parsed.data.customerId,
      bookingId: parsed.data.bookingId,
      purpose: parsed.data.purpose as OutboundPurpose,
      scheduledFor: new Date(parsed.data.scheduledFor),
      notes: parsed.data.notes,
    });
    res.status(201).json({ item });
  } catch (error) {
    res.status(400).json({
      error: error instanceof Error ? error.message : "Failed to schedule outbound",
    });
  }
});

router.post(
  "/outbound/:id/approve",
  requireAuth,
  requireRole(AdminRole.OWNER, AdminRole.MANAGER),
  async (req: AuthenticatedRequest, res) => {
    try {
      const item = await approveAndExecuteOutboundItem({
        spaId: req.auth!.spaId,
        itemId: String(req.params.id),
        approvedById: req.auth!.userId,
      });
      res.json({ item });
    } catch (error) {
      res.status(400).json({
        error:
          error instanceof Error
            ? error.message
            : "Outbound approval failed",
      });
    }
  }
);

// Privacy: customer data deletion request
router.delete(
  "/customers/:id",
  requireAuth,
  requireRole(AdminRole.OWNER, AdminRole.MANAGER),
  async (req: AuthenticatedRequest, res) => {
    const prisma = getPrisma();
    const customer = await prisma.customer.findFirst({
      where: { id: String(req.params.id), spaId: req.auth!.spaId },
    });
    if (!customer) {
      res.status(404).json({ error: "Customer not found" });
      return;
    }

    await prisma.customer.update({
      where: { id: customer.id },
      data: {
        name: "Deleted Customer",
        phone: `deleted-${customer.id.slice(-8)}`,
        email: null,
        notes: null,
        optedOut: true,
        outboundConsent: false,
        deletedAt: new Date(),
      },
    });

    await writeAuditLog({
      spaId: req.auth!.spaId,
      actorUserId: req.auth!.userId,
      actorType: "ADMIN",
      action: "CUSTOMER_DATA_DELETED",
      resourceType: "Customer",
      resourceId: customer.id,
    });

    res.json({ ok: true });
  }
);

// Local simulated voice call mode (dashboard test conversation + testing)
router.post(
  "/simulator/turn",
  requireAuth,
  async (req: AuthenticatedRequest, res) => {
    const parsed = z
      .object({
        callId: z.string().optional(),
        callerPhone: z.string().optional(),
        message: z.string().min(1),
      })
      .safeParse(req.body);

    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }

    const prisma = getPrisma();
    let call = parsed.data.callId
      ? await prisma.call.findFirst({
          where: { id: parsed.data.callId, spaId: req.auth!.spaId },
        })
      : null;

    if (!call) {
      const spa = await prisma.spa.findUnique({
        where: { id: req.auth!.spaId },
      });
      call = await startOrGetCall({
        spaId: req.auth!.spaId,
        callSid: `CA_SIM_${Date.now()}`,
        callerPhone: parsed.data.callerPhone || "+919800000000",
        isSimulated: true,
      });
      if (spa) {
        await appendTranscriptTurn(call.id, {
          role: "assistant",
          text: spa.preferredGreeting,
          timestamp: new Date().toISOString(),
        });
      }
    }

    const spa = await prisma.spa.findUnique({
      where: { id: req.auth!.spaId },
    });
    const history = Array.isArray(call.transcript)
      ? (call.transcript as Array<{ role: string; text: string }>)
      : [];

    await appendTranscriptTurn(call.id, {
      role: "user",
      text: parsed.data.message,
      timestamp: new Date().toISOString(),
    });

    const aiEngine = resolveActiveAiEngine(getEnv());
    const turnResult =
      aiEngine === "gemini" && spa
        ? await runGeminiSimulatedTurn({
            spa,
            callId: call.id,
            callSid: call.callSid,
            callerPhone: call.callerPhone || parsed.data.callerPhone,
            userMessage: parsed.data.message,
            history,
          })
        : await runSimulatedTurn({
            spaId: req.auth!.spaId,
            callId: call.id,
            callSid: call.callSid,
            callerPhone: call.callerPhone || parsed.data.callerPhone,
            userMessage: parsed.data.message,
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

    res.json({
      callId: call.id,
      callSid: call.callSid,
      ...turnResult,
    });
  }
);

router.post(
  "/simulator/end",
  requireAuth,
  async (req: AuthenticatedRequest, res) => {
    const parsed = z.object({ callId: z.string().min(1) }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }

    const prisma = getPrisma();
    const call = await prisma.call.findFirst({
      where: { id: parsed.data.callId, spaId: req.auth!.spaId },
    });
    if (!call) {
      res.status(404).json({ error: "Simulated call not found" });
      return;
    }

    const result = await finalizeCallAndNotify({
      callId: call.id,
      status: CallStatus.COMPLETED,
      processNotificationsImmediately: true,
    });

    res.json(result);
  }
);

export default router;
