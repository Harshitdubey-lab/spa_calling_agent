import twilio from "twilio";
import { getEnv } from "../../config/env";
import { safeLog } from "../../security/redact";
import type {
  OutboundCallResult,
  TelephonyProvider,
  TransferResult,
} from "../types";

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

export class TwilioTelephonyProvider implements TelephonyProvider {
  readonly mode = "LIVE" as const;

  private getClient() {
    const env = getEnv();
    return twilio(env.TWILIO_ACCOUNT_SID, env.TWILIO_AUTH_TOKEN);
  }

  async transferCall(params: {
    callSid: string;
    targetNumber: string;
    actionUrl: string;
    callerId?: string;
    announcement?: string;
  }): Promise<TransferResult> {
    try {
      const client = this.getClient();
      const sayLine = params.announcement
        ? `<Say>${escapeXml(params.announcement)}</Say>`
        : "";
      const callerIdAttr = params.callerId
        ? ` callerId="${escapeXml(params.callerId)}"`
        : "";
      const twiml = `<?xml version="1.0" encoding="UTF-8"?><Response>${sayLine}<Dial action="${escapeXml(params.actionUrl)}" method="POST" timeout="20"${callerIdAttr}><Number>${escapeXml(params.targetNumber)}</Number></Dial></Response>`;

      await client.calls(params.callSid).update({ twiml });
      return {
        success: true,
        mode: "LIVE",
        callSid: params.callSid,
        targetNumber: params.targetNumber,
      };
    } catch (error) {
      safeLog("error", "Twilio transferCall failed", {
        callSid: params.callSid,
        error: error instanceof Error ? error.message : String(error),
      });
      return {
        success: false,
        mode: "LIVE",
        callSid: params.callSid,
        targetNumber: params.targetNumber,
        error: error instanceof Error ? error.message : "Twilio transfer failed",
      };
    }
  }

  async initiateOutboundCall(params: {
    to: string;
    from: string;
    twimlUrl: string;
    statusCallbackUrl: string;
  }): Promise<OutboundCallResult> {
    try {
      const client = this.getClient();
      const call = await client.calls.create({
        to: params.to,
        from: params.from,
        url: params.twimlUrl,
        method: "POST",
        statusCallback: params.statusCallbackUrl,
        statusCallbackEvent: ["initiated", "ringing", "answered", "completed"],
        statusCallbackMethod: "POST",
      });
      return {
        success: true,
        mode: "LIVE",
        callSid: call.sid,
        status: call.status,
      };
    } catch (error) {
      safeLog("error", "Twilio initiateOutboundCall failed", {
        error: error instanceof Error ? error.message : String(error),
      });
      return {
        success: false,
        mode: "LIVE",
        error:
          error instanceof Error ? error.message : "Twilio outbound call failed",
      };
    }
  }

  async hangupCall(
    callSid: string
  ): Promise<{ success: boolean; error?: string }> {
    try {
      const client = this.getClient();
      await client.calls(callSid).update({ status: "completed" });
      return { success: true };
    } catch (error) {
      return {
        success: false,
        error:
          error instanceof Error ? error.message : "Failed to hang up call",
      };
    }
  }

  async listVerifiedCallerIds(): Promise<string[]> {
    const env = getEnv();
    try {
      const client = this.getClient();
      const records = await client.outgoingCallerIds.list({ limit: 50 });
      const fromTwilio = records.map((r) => r.phoneNumber).filter(Boolean);
      return Array.from(
        new Set([...fromTwilio, ...env.TWILIO_TRIAL_VERIFIED_NUMBERS])
      );
    } catch (error) {
      safeLog("warn", "Failed to list Twilio outgoingCallerIds", {
        error: error instanceof Error ? error.message : String(error),
      });
      return env.TWILIO_TRIAL_VERIFIED_NUMBERS;
    }
  }

  async isTrialAccount(): Promise<boolean> {
    const env = getEnv();
    try {
      const client = this.getClient();
      const account = await client.api.v2010
        .accounts(env.TWILIO_ACCOUNT_SID)
        .fetch();
      return String(account.type).toLowerCase() === "trial";
    } catch {
      return env.TWILIO_TRIAL_MODE;
    }
  }
}
