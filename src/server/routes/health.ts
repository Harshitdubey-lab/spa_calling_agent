import { Router } from "express";
import { getEnv, getProviderModes } from "../config/env";
import { getPrisma } from "../db/prisma";

const router = Router();

router.get("/", async (_req, res) => {
  const modes = getProviderModes(getEnv());
  let dbOk = false;
  try {
    await getPrisma().$queryRaw`SELECT 1`;
    dbOk = true;
  } catch {
    dbOk = false;
  }

  res.status(dbOk ? 200 : 503).json({
    ok: dbOk,
    database: dbOk ? "connected" : "unavailable",
    providerModes: modes,
    timestamp: new Date().toISOString(),
  });
});

export default router;
