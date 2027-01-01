import { Router } from "express";
import { z } from "zod";
import { requireAuth, type AuthenticatedRequest } from "../security/auth";
import { checkSpaAvailability } from "../services/availability";

const router = Router();

router.get("/", requireAuth, async (req: AuthenticatedRequest, res) => {
  const parsed = z
    .object({
      date: z.string().min(1),
      serviceId: z.string().optional(),
      packageId: z.string().optional(),
      preferredTime: z.string().optional(),
    })
    .safeParse(req.query);

  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.flatten() });
    return;
  }

  try {
    const result = await checkSpaAvailability({
      spaId: req.auth!.spaId,
      dateInput: parsed.data.date,
      serviceId: parsed.data.serviceId,
      packageId: parsed.data.packageId,
      preferredTime: parsed.data.preferredTime,
    });
    res.json(result);
  } catch (error) {
    res.status(400).json({
      error:
        error instanceof Error ? error.message : "Failed to check availability",
    });
  }
});

export default router;
