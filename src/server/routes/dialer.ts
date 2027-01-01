import { Router } from "express";
import { z } from "zod";
import { getPrisma } from "../db/prisma";
import { requireAuth, type AuthenticatedRequest } from "../security/auth";
import {
  getDialerStatusContext,
  hangupManualDialerCall,
  mapCallStatusToDialerStatus,
  startManualDialerCall,
} from "../services/manualDialer";

const router = Router();

router.get("/status", requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const status = await getDialerStatusContext(req.auth!.spaId);
    res.json(status);
  } catch (error) {
    res.status(500).json({
      error:
        error instanceof Error ? error.message : "Failed to load dialer status",
    });
  }
});

router.post("/call", requireAuth, async (req: AuthenticatedRequest, res) => {
  const parsed = z
    .object({
      phoneNumber: z.string().min(4),
    })
    .safeParse(req.body);

  if (!parsed.success) {
    res.status(400).json({ error: "Please enter a valid phone number." });
    return;
  }

  try {
    const result = await startManualDialerCall({
      spaId: req.auth!.spaId,
      userId: req.auth!.userId,
      toPhoneNumber: parsed.data.phoneNumber,
    });
    res.status(201).json(result);
  } catch (error) {
    res.status(400).json({
      error: error instanceof Error ? error.message : "Failed to place call",
    });
  }
});

router.post("/hangup", requireAuth, async (req: AuthenticatedRequest, res) => {
  const parsed = z.object({ callId: z.string().min(1) }).safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Missing callId" });
    return;
  }

  try {
    const result = await hangupManualDialerCall({
      spaId: req.auth!.spaId,
      userId: req.auth!.userId,
      callId: parsed.data.callId,
    });
    res.json(result);
  } catch (error) {
    res.status(400).json({
      error: error instanceof Error ? error.message : "Hangup failed",
    });
  }
});

router.get(
  "/calls/:callId",
  requireAuth,
  async (req: AuthenticatedRequest, res) => {
    const prisma = getPrisma();
    const call = await prisma.call.findFirst({
      where: { id: String(req.params.callId), spaId: req.auth!.spaId },
      include: {
        summary: true,
        notifications: {
          select: { id: true, channel: true, status: true, lastError: true },
        },
      },
    });
    if (!call) {
      res.status(404).json({ error: "Call not found" });
      return;
    }
    res.json({
      callId: call.id,
      callSid: call.callSid,
      toNumber: call.callerPhone,
      status: mapCallStatusToDialerStatus(call.status),
      rawStatus: call.status,
      transcript: call.transcript,
      summary: call.summary,
      notifications: call.notifications,
    });
  }
);

export default router;
