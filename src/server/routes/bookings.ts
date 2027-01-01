import { Router } from "express";
import { z } from "zod";
import { getPrisma } from "../db/prisma";
import { requireAuth, type AuthenticatedRequest } from "../security/auth";
import {
  cancelBooking,
  createBooking,
  rescheduleBooking,
} from "../services/booking";

const router = Router();

router.get("/", requireAuth, async (req: AuthenticatedRequest, res) => {
  const prisma = getPrisma();
  const status =
    typeof req.query.status === "string" ? req.query.status : undefined;
  const bookings = await prisma.booking.findMany({
    where: {
      spaId: req.auth!.spaId,
      ...(status ? { status: status as never } : {}),
    },
    include: {
      customer: { select: { id: true, name: true, phone: true, email: true } },
      service: { select: { id: true, name: true, durationMinutes: true } },
      package: { select: { id: true, name: true, durationMinutes: true } },
      staff: { select: { id: true, name: true } },
      room: { select: { id: true, name: true } },
    },
    orderBy: { startTime: "asc" },
  });
  res.json({ bookings });
});

router.post("/", requireAuth, async (req: AuthenticatedRequest, res) => {
  const parsed = z
    .object({
      customerName: z.string().min(2),
      customerPhone: z.string().min(6),
      customerEmail: z.string().email().optional(),
      serviceId: z.string().optional(),
      packageId: z.string().optional(),
      date: z.string().min(1),
      localTime: z.string().regex(/^\d{2}:\d{2}$/),
      preferredStaffId: z.string().optional(),
      preferredRoomId: z.string().optional(),
      notes: z.string().optional(),
      idempotencyKey: z.string().optional(),
    })
    .safeParse(req.body);

  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.flatten() });
    return;
  }

  try {
    const result = await createBooking({
      spaId: req.auth!.spaId,
      customerName: parsed.data.customerName,
      customerPhone: parsed.data.customerPhone,
      customerEmail: parsed.data.customerEmail,
      serviceId: parsed.data.serviceId,
      packageId: parsed.data.packageId,
      dateInput: parsed.data.date,
      localTime: parsed.data.localTime,
      preferredStaffId: parsed.data.preferredStaffId,
      preferredRoomId: parsed.data.preferredRoomId,
      notes: parsed.data.notes,
      idempotencyKey: parsed.data.idempotencyKey,
      actorType: "ADMIN",
      actorUserId: req.auth!.userId,
    });
    res.status(result.deduplicated ? 200 : 201).json(result);
  } catch (error) {
    res.status(400).json({
      error: error instanceof Error ? error.message : "Booking creation failed",
    });
  }
});

router.patch("/:id", requireAuth, async (req: AuthenticatedRequest, res) => {
  const parsed = z
    .object({
      date: z.string().min(1),
      localTime: z.string().regex(/^\d{2}:\d{2}$/),
    })
    .safeParse(req.body);

  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.flatten() });
    return;
  }

  try {
    const updated = await rescheduleBooking({
      spaId: req.auth!.spaId,
      bookingId: String(req.params.id),
      newDateInput: parsed.data.date,
      newLocalTime: parsed.data.localTime,
      bypassCustomerVerification: true,
      actorType: "ADMIN",
      actorUserId: req.auth!.userId,
    });
    res.json({ booking: updated });
  } catch (error) {
    res.status(400).json({
      error: error instanceof Error ? error.message : "Reschedule failed",
    });
  }
});

router.post(
  "/:id/cancel",
  requireAuth,
  async (req: AuthenticatedRequest, res) => {
    const parsed = z
      .object({
        reason: z.string().optional(),
      })
      .safeParse(req.body || {});

    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }

    try {
      const cancelled = await cancelBooking({
        spaId: req.auth!.spaId,
        bookingId: String(req.params.id),
        reason: parsed.data.reason,
        bypassCustomerVerification: true,
        actorType: "ADMIN",
        actorUserId: req.auth!.userId,
      });
      res.json({ booking: cancelled });
    } catch (error) {
      res.status(400).json({
        error: error instanceof Error ? error.message : "Cancellation failed",
      });
    }
  }
);

export default router;
