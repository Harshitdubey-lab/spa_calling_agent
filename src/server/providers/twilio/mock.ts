import { getEnv } from "../../config/env";
import type {
  OutboundCallResult,
  TelephonyProvider,
  TransferResult,
} from "../types";

export class MockTelephonyProvider implements TelephonyProvider {
  readonly mode = "MOCK" as const;
  public shouldFailTransfer = false;
  public shouldFailOutbound = false;
  public trialAccount = true;
  public verifiedCallerIds: string[] = [];
  public transferHistory: Array<{
    callSid: string;
    targetNumber: string;
    actionUrl: string;
  }> = [];
  public outboundHistory: Array<{
    callSid: string;
    to: string;
    from: string;
  }> = [];
  public hungUpCallSids: string[] = [];

  async transferCall(params: {
    callSid: string;
    targetNumber: string;
    actionUrl: string;
  }): Promise<TransferResult> {
    this.transferHistory.push({
      callSid: params.callSid,
      targetNumber: params.targetNumber,
      actionUrl: params.actionUrl,
    });

    if (this.shouldFailTransfer || !params.targetNumber) {
      return {
        success: false,
        mode: "MOCK",
        callSid: params.callSid,
        targetNumber: params.targetNumber,
        error: "Mock transfer failed: staff line did not answer or unavailable",
      };
    }

    return {
      success: true,
      mode: "MOCK",
      callSid: params.callSid,
      targetNumber: params.targetNumber,
    };
  }

  async initiateOutboundCall(params: {
    to: string;
    from: string;
    twimlUrl: string;
    statusCallbackUrl: string;
  }): Promise<OutboundCallResult> {
    if (this.shouldFailOutbound) {
      return {
        success: false,
        mode: "MOCK",
        error: "Mock outbound call rejected",
      };
    }
    const callSid = `CA_MOCK_OUT_${Date.now()}`;
    this.outboundHistory.push({
      callSid,
      to: params.to,
      from: params.from,
    });
    return {
      success: true,
      mode: "MOCK",
      callSid,
      status: "ringing",
    };
  }

  async hangupCall(callSid: string): Promise<{ success: boolean; error?: string }> {
    this.hungUpCallSids.push(callSid);
    return { success: true };
  }

  async listVerifiedCallerIds(): Promise<string[]> {
    const configured = getEnv().TWILIO_TRIAL_VERIFIED_NUMBERS;
    return Array.from(new Set([...this.verifiedCallerIds, ...configured]));
  }

  async isTrialAccount(): Promise<boolean> {
    return this.trialAccount;
  }
}
