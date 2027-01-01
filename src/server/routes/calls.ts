import { Router } from "express";
import { getPrisma } from "../db/prisma";
import { requireAuth, type AuthenticatedRequest } from "../security/auth";

const router = Router();

router.get("/", requireAuth, async (req: AuthenticatedRequest, res) => {
  const prisma = getPrisma();
  const q = typeof req.query.q === "string" ? req.query.q.trim() : "";
  const status =
    typeof req.query.status === "string" ? req.query.status : undefined;
  const language =
    typeof req.query.language === "string" ? req.query.language : undefined;

  const calls = await prisma.call.findMany({
    where: {
      spaId: req.auth!.spaId,
      ...(status ? { status: status as never } : {}),
      ...(language ? { language } : {}),
      ...(q
        ? {
            OR: [
              { callerPhone: { contains: q, mode: "insensitive" } },
              { callSid: { contains: q, mode: "insensitive" } },
              {
                summary: {
                  is: {
                    OR: [
                      { customerName: { contains: q, mode: "insensitive" } },
                      { mainQuery: { contains: q, mode: "insensitive" } },
                      { shortSummary: { contains: q, mode: "insensitive" } },
                    ],
                  },
                },
              },
            ],
          }
        : {}),
    },
    include: {
      summary: true,
      notifications: {
        select: {
          id: true,
          channel: true,
          status: true,
          attempts: true,
          sentAt: true,
          lastError: true,
        },
      },
      callbackTasks: true,
    },
    orderBy: { startedAt: "desc" },
    take: 100,
  });

  res.json({ calls });
});

router.get("/:id", requireAuth, async (req: AuthenticatedRequest, res) => {
  const prisma = getPrisma();
  const call = await prisma.call.findFirst({
    where: { id: String(req.params.id), spaId: req.auth!.spaId },
    include: {
      summary: true,
      notifications: true,
      bookings: {
        include: { service: true, staff: true, room: true, customer: true },
      },
      callbackTasks: true,
    },
  });

  if (!call) {
    res.status(404).json({ error: "Call not found" });
    return;
  }

  res.json({ call });
});

export default router;
