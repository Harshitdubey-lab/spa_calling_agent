import { Router } from "express";
import { AdminRole } from "@prisma/client";
import { z } from "zod";
import { getPrisma } from "../db/prisma";
import {
  requireAuth,
  requireRole,
  type AuthenticatedRequest,
} from "../security/auth";
import { writeAuditLog } from "../security/audit";

const router = Router();

router.get("/", requireAuth, async (req: AuthenticatedRequest, res) => {
  const prisma = getPrisma();
  const spaId = req.auth!.spaId;
  const [services, packages, offers] = await Promise.all([
    prisma.service.findMany({
      where: { spaId },
      orderBy: [{ category: "asc" }, { name: "asc" }],
    }),
    prisma.package.findMany({
      where: { spaId },
      orderBy: { name: "asc" },
    }),
    prisma.offer.findMany({
      where: { spaId },
      orderBy: { validUntil: "desc" },
    }),
  ]);
  res.json({ services, packages, offers });
});

router.post(
  "/",
  requireAuth,
  requireRole(AdminRole.OWNER, AdminRole.MANAGER),
  async (req: AuthenticatedRequest, res) => {
    const parsed = z
      .object({
        name: z.string().min(2).max(120),
        category: z.string().min(2).max(60),
        description: z.string().min(4).max(1000),
        durationMinutes: z.number().int().min(10).max(480),
        price: z.number().int().min(0),
        currency: z.string().min(3).max(5).optional(),
        isActive: z.boolean().optional(),
      })
      .safeParse(req.body);

    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }

    const prisma = getPrisma();
    const spa = await prisma.spa.findUnique({
      where: { id: req.auth!.spaId },
      select: { currency: true },
    });

    const service = await prisma.service.create({
      data: {
        spaId: req.auth!.spaId,
        name: parsed.data.name.trim(),
        category: parsed.data.category.trim(),
        description: parsed.data.description.trim(),
        durationMinutes: parsed.data.durationMinutes,
        price: parsed.data.price,
        currency: parsed.data.currency || spa?.currency || "INR",
        isActive: parsed.data.isActive ?? true,
      },
    });

    await writeAuditLog({
      spaId: req.auth!.spaId,
      actorUserId: req.auth!.userId,
      actorType: "ADMIN",
      action: "SERVICE_CREATED",
      resourceType: "Service",
      resourceId: service.id,
    });

    res.status(201).json({ service });
  }
);

router.patch(
  "/:id",
  requireAuth,
  requireRole(AdminRole.OWNER, AdminRole.MANAGER),
  async (req: AuthenticatedRequest, res) => {
    const parsed = z
      .object({
        name: z.string().min(2).max(120).optional(),
        category: z.string().min(2).max(60).optional(),
        description: z.string().min(4).max(1000).optional(),
        durationMinutes: z.number().int().min(10).max(480).optional(),
        price: z.number().int().min(0).optional(),
        isActive: z.boolean().optional(),
      })
      .safeParse(req.body);

    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }

    const prisma = getPrisma();
    const existing = await prisma.service.findFirst({
      where: { id: String(req.params.id), spaId: req.auth!.spaId },
    });
    if (!existing) {
      res.status(404).json({ error: "Service not found" });
      return;
    }

    const service = await prisma.service.update({
      where: { id: existing.id },
      data: parsed.data,
    });

    res.json({ service });
  }
);

router.post(
  "/packages",
  requireAuth,
  requireRole(AdminRole.OWNER, AdminRole.MANAGER),
  async (req: AuthenticatedRequest, res) => {
    const parsed = z
      .object({
        name: z.string().min(2),
        description: z.string().min(4),
        serviceIds: z.array(z.string()).default([]),
        durationMinutes: z.number().int().min(15),
        price: z.number().int().min(0),
      })
      .safeParse(req.body);

    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }

    const prisma = getPrisma();
    const spa = await prisma.spa.findUnique({
      where: { id: req.auth!.spaId },
      select: { currency: true },
    });
    const pkg = await prisma.package.create({
      data: {
        spaId: req.auth!.spaId,
        name: parsed.data.name,
        description: parsed.data.description,
        serviceIds: parsed.data.serviceIds,
        durationMinutes: parsed.data.durationMinutes,
        price: parsed.data.price,
        currency: spa?.currency || "INR",
      },
    });
    res.status(201).json({ package: pkg });
  }
);

router.post(
  "/offers",
  requireAuth,
  requireRole(AdminRole.OWNER, AdminRole.MANAGER),
  async (req: AuthenticatedRequest, res) => {
    const parsed = z
      .object({
        title: z.string().min(2),
        description: z.string().min(4),
        discountPercent: z.number().int().min(1).max(100).optional(),
        discountFlat: z.number().int().min(1).optional(),
        promoCode: z.string().optional(),
        validFrom: z.string(),
        validUntil: z.string(),
      })
      .safeParse(req.body);

    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }

    const prisma = getPrisma();
    const offer = await prisma.offer.create({
      data: {
        spaId: req.auth!.spaId,
        title: parsed.data.title,
        description: parsed.data.description,
        discountPercent: parsed.data.discountPercent ?? null,
        discountFlat: parsed.data.discountFlat ?? null,
        promoCode: parsed.data.promoCode ?? null,
        validFrom: new Date(parsed.data.validFrom),
        validUntil: new Date(parsed.data.validUntil),
      },
    });
    res.status(201).json({ offer });
  }
);

export default router;
