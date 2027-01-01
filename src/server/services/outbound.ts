import { OutboundPurpose, OutboundStatus } from "@prisma/client";
import { getEnv } from "../config/env";
import { getPrisma } from "../db/prisma";
import { getProviders } from "../providers/registry";
import { writeAuditLog } from "../security/audit";
import { getZonedParts } from "./availability";

function parseTimeMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
}

export function isWithinQuietHours(params: {
  now: Date;
  timezone: string;
  quietStart: string; // e.g. "21:00"
  quietEnd: string;   // e.g. "09:00"
}): boolean {
  const parts = getZonedParts(params.now, params.timezone);
  const currentMins = parts.hour * 60 + parts.minute;
  const startMins = parseTimeMinutes(params.quietStart);
  const endMins = parseTimeMinutes(params.quietEnd);

  if (startMins > endMins) {
    // Overnight quiet window e.g. 21:00 .. 09:00
    return currentMins >= startMins || currentMins < endMins;
  }
  return currentMins >= startMins && currentMins < endMins;
}

export async function scheduleOutboundItem(params: {
  spaId: string;
  customerId: string;
  bookingId?: string;
  purpose: OutboundPurpose;
  scheduledFor: Date;
  notes?: string;
}) {
  const prisma = getPrisma();
  const customer = await prisma.customer.findFirst({
    where: { id: params.customerId, spaId: params.spaId },
  });
  if (!customer) throw new Error("Customer not found");

  if (customer.optedOut) {
    throw new Error("Customer has opted out of outbound calls");
  }
  if (!customer.outboundConsent) {
    throw new Error("Customer has not granted outbound calling consent");
  }

  return prisma.outboundCampaignItem.create({
    data: {
      spaId: params.spaId,
      customerId: params.customerId,
      bookingId: params.bookingId || null,
      purpose: params.purpose,
      scheduledFor: params.scheduledFor,
      status: OutboundStatus.PENDING_APPROVAL,
      notes: params.notes || null,
    },
  });
}

export async function approveAndExecuteOutboundItem(params: {
  spaId: string;
  itemId: string;
  approvedById: string;
  now?: Date;
}) {
  const prisma = getPrisma();
  const env = getEnv();
  const now = params.now || new Date();

  const item = await prisma.outboundCampaignItem.findFirst({
    where: { id: params.itemId, spaId: params.spaId },
    include: { spa: true, customer: true },
  });

  if (!item) throw new Error("Outbound item not found");

  if (!env.OUTBOUND_CALLS_ENABLED && !item.spa.outboundEnabled) {
    throw new Error(
      "Outbound calling is disabled by default. Enable it in Spa settings or OUTBOUND_CALLS_ENABLED=true."
    );
  }

  if (item.customer.optedOut || !item.customer.outboundConsent) {
    await prisma.outboundCampaignItem.update({
      where: { id: item.id },
      data: { status: OutboundStatus.OPTED_OUT },
    });
    throw new Error("Customer opted out or lacks outbound consent");
  }

  if (
    isWithinQuietHours({
      now,
      timezone: item.spa.timezone,
      quietStart: item.spa.outboundQuietHoursStart,
      quietEnd: item.spa.outboundQuietHoursEnd,
    })
  ) {
    await prisma.outboundCampaignItem.update({
      where: { id: item.id },
      data: { status: OutboundStatus.SKIPPED_QUIET_HOURS },
    });
    throw new Error("Blocked by local quiet hours policy");
  }

  const baseUrl = env.PUBLIC_BASE_URL.replace(/\/$/, "");
  const callRes = await getProviders().telephony.initiateOutboundCall({
    to: item.customer.phone,
    from: env.TWILIO_PHONE_NUMBER || item.spa.phone,
    twimlUrl: `${baseUrl}/api/voice/incoming?spaId=${encodeURIComponent(item.spaId)}&outboundItemId=${encodeURIComponent(item.id)}`,
    statusCallbackUrl: `${baseUrl}/api/voice/status`,
  });

  const updated = await prisma.outboundCampaignItem.update({
    where: { id: item.id },
    data: {
      approvedById: params.approvedById,
      status: callRes.success
        ? OutboundStatus.DIALING
        : OutboundStatus.APPROVED,
      callId: callRes.callSid || null,
    },
  });

  await writeAuditLog({
    spaId: params.spaId,
    actorUserId: params.approvedById,
    actorType: "ADMIN",
    action: "OUTBOUND_CALL_APPROVED",
    resourceType: "OutboundCampaignItem",
    resourceId: item.id,
    details: { purpose: item.purpose, mode: callRes.mode, success: callRes.success },
  });

  return updated;
}
