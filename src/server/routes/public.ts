import { Router } from "express";
import { z } from "zod";
import { getPrisma } from "../db/prisma";
import { createRateLimiter } from "../security/rateLimit";
import { checkSpaAvailability } from "../services/availability";
import { createBooking } from "../services/booking";

const router = Router();

const publicBookingLimiter = createRateLimiter({
  windowMs: 60_000,
  maxRequests: 20,
  keyPrefix: "public-booking",
});

async function getPrimaryPublicSpa() {
  const prisma = getPrisma();
  const bySlug = await prisma.spa.findUnique({
    where: { slug: "serenity-ayurveda-spa" },
  });
  if (bySlug) return bySlug;
  return prisma.spa.findFirst({ orderBy: { createdAt: "asc" } });
}

router.get("/spa", async (_req, res) => {
  try {
    const prisma = getPrisma();
    const spa = await getPrimaryPublicSpa();
    if (!spa) {
      res.status(404).json({ error: "No spa configured" });
      return;
    }

    const now = new Date();
    const [services, packages, offers, staff, rooms] = await Promise.all([
      prisma.service.findMany({
        where: { spaId: spa.id, isActive: true },
        orderBy: [{ category: "asc" }, { name: "asc" }],
      }),
      prisma.package.findMany({
        where: { spaId: spa.id, isActive: true },
        orderBy: { price: "asc" },
      }),
      prisma.offer.findMany({
        where: {
          spaId: spa.id,
          isActive: true,
          validUntil: { gte: now },
        },
        orderBy: { validUntil: "asc" },
      }),
      prisma.staff.findMany({
        where: { spaId: spa.id, isActive: true },
        select: {
          id: true,
          name: true,
          roleTitle: true,
          skills: true,
        },
      }),
      prisma.room.findMany({
        where: { spaId: spa.id, isActive: true },
        select: {
          id: true,
          name: true,
          roomType: true,
          capacity: true,
        },
      }),
    ]);

    res.json({
      spa: {
        id: spa.id,
        name: spa.name,
        slug: spa.slug,
        address: spa.address,
        directions: spa.directions,
        parkingInfo: spa.parkingInfo,
        phone: spa.phone,
        email: spa.email,
        timezone: spa.timezone,
        currency: spa.currency,
        workingHours: spa.workingHours,
        cancellationPolicy: spa.cancellationPolicy,
        paymentMethods: spa.paymentMethods,
      },
      services,
      packages,
      offers,
      staff,
      rooms,
    });
  } catch {
    res.status(500).json({ error: "Failed to load spa information" });
  }
});

router.get("/availability", async (req, res) => {
  const parsed = z
    .object({
      date: z.string().min(1),
      serviceId: z.string().optional(),
      packageId: z.string().optional(),
    })
    .safeParse(req.query);

  if (!parsed.success) {
    res.status(400).json({ error: "Invalid availability parameters" });
    return;
  }

  try {
    const spa = await getPrimaryPublicSpa();
    if (!spa) {
      res.status(404).json({ error: "No spa configured" });
      return;
    }

    const result = await checkSpaAvailability({
      spaId: spa.id,
      dateInput: parsed.data.date,
      serviceId: parsed.data.serviceId,
      packageId: parsed.data.packageId,
    });

    res.json(result);
  } catch (error) {
    res.status(400).json({
      error:
        error instanceof Error
          ? error.message
          : "Unable to check availability",
    });
  }
});

router.post("/bookings", publicBookingLimiter, async (req, res) => {
  const parsed = z
    .object({
      customerName: z.string().min(2).max(100),
      customerPhone: z.string().min(6).max(20),
      customerEmail: z.string().email().optional().or(z.literal("")),
      serviceId: z.string().optional(),
      packageId: z.string().optional(),
      date: z.string().min(1),
      localTime: z.string().regex(/^\d{2}:\d{2}$/),
      notes: z.string().max(500).optional(),
      idempotencyKey: z.string().optional(),
    })
    .safeParse(req.body);

  if (!parsed.success) {
    res.status(400).json({ error: "Please check all guest booking fields." });
    return;
  }

  if (!parsed.data.serviceId && !parsed.data.packageId) {
    res
      .status(400)
      .json({ error: "Please select a spa treatment or package." });
    return;
  }

  try {
    const spa = await getPrimaryPublicSpa();
    if (!spa) {
      res.status(404).json({ error: "No spa configured" });
      return;
    }

    const result = await createBooking({
      spaId: spa.id,
      customerName: parsed.data.customerName,
      customerPhone: parsed.data.customerPhone,
      customerEmail: parsed.data.customerEmail || undefined,
      serviceId: parsed.data.serviceId,
      packageId: parsed.data.packageId,
      dateInput: parsed.data.date,
      localTime: parsed.data.localTime,
      notes: parsed.data.notes,
      idempotencyKey: parsed.data.idempotencyKey,
      actorType: "SYSTEM",
    });

    res.status(result.deduplicated ? 200 : 201).json({
      booking: {
        id: result.booking.id,
        status: result.booking.status,
        verificationCode: result.booking.verificationCode,
        startTime: result.booking.startTime,
        endTime: result.booking.endTime,
        priceQuoted: result.booking.priceQuoted,
        currency: result.booking.currency,
        serviceName:
          result.booking.service?.name || result.booking.package?.name,
        staffName: result.booking.staff.name,
        roomName: result.booking.room.name,
        calendarSyncStatus: result.booking.calendarSyncStatus,
      },
      deduplicated: result.deduplicated,
    });
  } catch (error) {
    res.status(400).json({
      error:
        error instanceof Error
          ? error.message
          : "Unable to complete booking. Please choose another time.",
    });
  }
});

export default router;
