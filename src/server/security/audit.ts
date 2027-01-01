import { Prisma } from "@prisma/client";
import { getPrisma } from "../db/prisma";
import { redactObject } from "./redact";

export async function writeAuditLog(input: {
  spaId: string;
  actorUserId?: string | null;
  actorType: "ADMIN" | "AI_AGENT" | "SYSTEM" | "WEBHOOK";
  action: string;
  resourceType: string;
  resourceId?: string | null;
  details?: Record<string, unknown>;
  ipAddress?: string | null;
}): Promise<void> {
  try {
    const prisma = getPrisma();
    await prisma.auditLog.create({
      data: {
        spaId: input.spaId,
        actorUserId: input.actorUserId ?? null,
        actorType: input.actorType,
        action: input.action,
        resourceType: input.resourceType,
        resourceId: input.resourceId ?? null,
        details: input.details
          ? (redactObject(input.details) as Prisma.InputJsonValue)
          : undefined,
        ipAddress: input.ipAddress ?? null,
      },
    });
  } catch {
    // Never crash core flow if audit log write fails
  }
}
