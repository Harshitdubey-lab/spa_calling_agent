import { HandoffStatus, TaskPriority, TaskStatus } from "@prisma/client";
import { getEnv } from "../config/env";
import { getPrisma } from "../db/prisma";
import { getProviders } from "../providers/registry";
import { writeAuditLog } from "../security/audit";
import { safeLog } from "../security/redact";

export async function initiateHumanHandoff(params: {
  spaId: string;
  callId?: string;
  callSid?: string;
  callerPhone?: string;
  customerName?: string;
  reason: string;
  preferredCallbackTime?: string;
  urgent?: boolean;
}) {
  const prisma = getPrisma();
  const env = getEnv();
  const spa = await prisma.spa.findUnique({ where: { id: params.spaId } });
  if (!spa) throw new Error("Spa not found");

  const targetNumber = spa.escalationPhone || env.STAFF_TRANSFER_NUMBER;

  if (!targetNumber) {
    // No staff number configured -> cannot transfer; create callback task immediately
    const task = await prisma.callbackTask.create({
      data: {
        spaId: params.spaId,
        callId: params.callId || null,
        callerPhone: params.callerPhone || "unknown",
        customerName: params.customerName || null,
        reason: `Handoff requested (${params.reason}) - no staff escalation number configured`,
        preferredTime: params.preferredCallbackTime || "As soon as possible",
        priority: params.urgent ? TaskPriority.URGENT : TaskPriority.HIGH,
        status: TaskStatus.OPEN,
      },
    });

    if (params.callId) {
      await prisma.call.update({
        where: { id: params.callId },
        data: {
          handoffStatus: HandoffStatus.STAFF_UNAVAILABLE,
          handoffReason: params.reason,
        },
      });
    }

    return {
      transferred: false,
      handoffStatus: HandoffStatus.STAFF_UNAVAILABLE,
      callbackTaskId: task.id,
      message:
        "Staff transfer is currently unavailable because no escalation number is configured. A callback task has been created so our team can call you back.",
    };
  }

  const effectiveCallSid = params.callSid || "SIMULATED_CALL";
  const actionUrl = `${env.PUBLIC_BASE_URL.replace(/\/$/, "")}/api/voice/transfer?callId=${encodeURIComponent(params.callId || "")}&spaId=${encodeURIComponent(params.spaId)}`;

  const transferRes = await getProviders().telephony.transferCall({
    callSid: effectiveCallSid,
    targetNumber,
    actionUrl,
    callerId: spa.phone,
    announcement:
      "Please hold while I connect you to a member of our spa team.",
  });

  if (!transferRes.success) {
    safeLog("warn", "Staff call transfer failed; falling back to callback", {
      spaId: params.spaId,
      callId: params.callId,
      error: transferRes.error,
    });

    const task = await prisma.callbackTask.create({
      data: {
        spaId: params.spaId,
        callId: params.callId || null,
        callerPhone: params.callerPhone || "unknown",
        customerName: params.customerName || null,
        reason: `Transfer failed (${params.reason}): ${transferRes.error || "staff unavailable"}`,
        preferredTime: params.preferredCallbackTime || "As soon as possible",
        priority: params.urgent ? TaskPriority.URGENT : TaskPriority.HIGH,
        status: TaskStatus.OPEN,
      },
    });

    if (params.callId) {
      await prisma.call.update({
        where: { id: params.callId },
        data: {
          handoffStatus: HandoffStatus.FAILED,
          handoffReason: params.reason,
        },
      });
    }

    await writeAuditLog({
      spaId: params.spaId,
      actorType: "AI_AGENT",
      action: "HANDOFF_FAILED_CALLBACK_CREATED",
      resourceType: "CallbackTask",
      resourceId: task.id,
      details: { reason: params.reason, error: transferRes.error },
    });

    return {
      transferred: false,
      handoffStatus: HandoffStatus.FAILED,
      callbackTaskId: task.id,
      error: transferRes.error,
      message:
        "I was unable to connect you to our staff right now. Please share your preferred callback time and our team will call you back shortly.",
    };
  }

  if (params.callId) {
    await prisma.call.update({
      where: { id: params.callId },
      data: {
        handoffStatus: HandoffStatus.TRANSFERRED,
        handoffReason: params.reason,
      },
    });
  }

  await writeAuditLog({
    spaId: params.spaId,
    actorType: "AI_AGENT",
    action: "HANDOFF_INITIATED",
    resourceType: "Call",
    resourceId: params.callId || effectiveCallSid,
    details: { reason: params.reason, mode: transferRes.mode },
  });

  return {
    transferred: true,
    handoffStatus: HandoffStatus.TRANSFERRED,
    mode: transferRes.mode,
    message:
      "I am transferring your call to our spa staff now. Please stay on the line.",
  };
}
