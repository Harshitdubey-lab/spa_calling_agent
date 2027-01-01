import type { WhatsAppProvider, WhatsAppSendResult } from "../types";

export class MockWhatsAppProvider implements WhatsAppProvider {
  readonly mode = "MOCK" as const;
  public sentMessages: Array<{
    id: string;
    to: string;
    body: string;
    sentAt: Date;
  }> = [];

  async sendTextMessage(params: {
    to: string;
    body: string;
  }): Promise<WhatsAppSendResult> {
    const id = `mock-wa-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    this.sentMessages.push({
      id,
      to: params.to,
      body: params.body,
      sentAt: new Date(),
    });
    return {
      success: true,
      mode: "MOCK",
      messageId: id,
    };
  }
}
