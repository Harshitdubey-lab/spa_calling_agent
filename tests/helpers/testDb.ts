import { PrismaClient } from "@prisma/client";
import { seedDatabase } from "../../prisma/seed";
import { resetEnvCache } from "../../src/server/config/env";
import {
  applyPrismaMigrationsToPglite,
  startEmbeddedPostgres,
  type EmbeddedPostgresHandle,
} from "../../src/server/db/pglite-server";
import { setPrismaForTesting } from "../../src/server/db/prisma";
import { resetProvidersForTesting } from "../../src/server/providers/registry";

export interface TestDbContext {
  prisma: PrismaClient;
  handle: EmbeddedPostgresHandle;
  spaId: string;
  cleanup: () => Promise<void>;
}

export async function createTestDb(): Promise<TestDbContext> {
  (process.env as Record<string, string>).NODE_ENV = "test";
  process.env.AI_PROVIDER = "mock";
  process.env.GEMINI_API_KEY = "";
  process.env.TWILIO_ACCOUNT_SID = "";
  process.env.TWILIO_AUTH_TOKEN = "";
  process.env.TWILIO_PHONE_NUMBER = "+917828866076";
  process.env.TWILIO_TRIAL_MODE = "true";
  process.env.TWILIO_TRIAL_VERIFIED_NUMBERS = "";
  process.env.ALLOW_PAID_CALLING = "false";
  process.env.GOOGLE_CLIENT_ID = "";
  process.env.GOOGLE_CLIENT_SECRET = "";
  process.env.WHATSAPP_ACCESS_TOKEN = "";
  resetEnvCache();
  resetProvidersForTesting();

  const handle = await startEmbeddedPostgres({ port: 0 });
  await applyPrismaMigrationsToPglite(handle.db);
  process.env.DATABASE_URL = handle.url;

  const prisma = new PrismaClient({
    datasources: { db: { url: handle.url } },
  });
  await prisma.$connect();
  setPrismaForTesting(prisma);

  const spa = await seedDatabase(prisma);

  return {
    prisma,
    handle,
    spaId: spa.id,
    cleanup: async () => {
      setPrismaForTesting(null);
      await prisma.$disconnect();
      await handle.stop();
      resetProvidersForTesting();
    },
  };
}
