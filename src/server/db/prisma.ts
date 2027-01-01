import path from "node:path";
import { PrismaClient } from "@prisma/client";
import { getEnv } from "../config/env";
import { safeLog } from "../security/redact";
import type { EmbeddedPostgresHandle } from "./pglite-server";

let prismaInstance: PrismaClient | null = null;
let embeddedHandle: EmbeddedPostgresHandle | null = null;

export function getPrisma(): PrismaClient {
  if (!prismaInstance) {
    prismaInstance = new PrismaClient({
      log:
        process.env.NODE_ENV === "development"
          ? ["warn", "error"]
          : ["error"],
    });
  }
  return prismaInstance;
}

export function setPrismaForTesting(client: PrismaClient | null): void {
  prismaInstance = client;
}

export async function initializeDatabase(): Promise<PrismaClient> {
  const env = getEnv();
  if (env.USE_EMBEDDED_POSTGRES && !embeddedHandle) {
    const { applyPrismaMigrationsToPglite, startEmbeddedPostgres } =
      await import("./pglite-server");
    const dataDir = path.resolve(process.cwd(), ".pglite-data");
    embeddedHandle = await startEmbeddedPostgres({ dataDir, port: 54329 });
    await applyPrismaMigrationsToPglite(embeddedHandle.db);
    process.env.DATABASE_URL = embeddedHandle.url;
    safeLog("info", "Started embedded PGlite PostgreSQL server for local dev");
  }
  const prisma = getPrisma();
  await prisma.$connect();
  return prisma;
}

export async function closeDatabase(): Promise<void> {
  if (prismaInstance) {
    await prismaInstance.$disconnect();
    prismaInstance = null;
  }
  if (embeddedHandle) {
    await embeddedHandle.stop();
    embeddedHandle = null;
  }
}
