import type { EmailProvider, EmailSendResult } from "../types";

export interface MockEmailRecord {
  id: string;
  to: string;
  from: string;
  subject: string;
  text: string;
  idempotencyKey?: string;
  sentAt: Date;
}

export class MockEmailProvider implements EmailProvider {
  readonly mode = "MOCK" as const;
  public failNextCount = 0;
  public alwaysFail = false;
  public sentEmails: MockEmailRecord[] = [];
  private sentKeys = new Set<string>();

  async sendEmail(params: {
    to: string;
    from: string;
    subject: string;
    text: string;
    html?: string;
    idempotencyKey?: string;
  }): Promise<EmailSendResult> {
    if (this.alwaysFail) {
      return {
        success: false,
        mode: "MOCK",
        error: "Mock email delivery failure (configured)",
      };
    }
    if (this.failNextCount > 0) {
      this.failNextCount -= 1;
      return {
        success: false,
        mode: "MOCK",
        error: "Simulated transient email failure",
      };
    }
    if (params.idempotencyKey && this.sentKeys.has(params.idempotencyKey)) {
      const existing = this.sentEmails.find(
        (e) => e.idempotencyKey === params.idempotencyKey
      );
      return {
        success: true,
        mode: "MOCK",
        messageId: existing?.id || "mock-deduped",
      };
    }

    const id = `mock-email-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    if (params.idempotencyKey) {
      this.sentKeys.add(params.idempotencyKey);
    }
    this.sentEmails.push({
      id,
      to: params.to,
      from: params.from,
      subject: params.subject,
      text: params.text,
      idempotencyKey: params.idempotencyKey,
      sentAt: new Date(),
    });
    return {
      success: true,
      mode: "MOCK",
      messageId: id,
    };
  }
}
