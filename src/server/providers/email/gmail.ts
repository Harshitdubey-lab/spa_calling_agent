import { google } from "googleapis";
import { getAuthorizedGoogleClient } from "../calendar/google";
import type { EmailProvider, EmailSendResult } from "../types";

export function encodeBase64Url(input: string): string {
  return Buffer.from(input, "utf8")
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

export function createGmailRawMessage(params: {
  to: string;
  from: string;
  subject: string;
  text: string;
}): string {
  const encodedSubject = `=?utf-8?B?${Buffer.from(params.subject, "utf8").toString("base64")}?=`;
  const lines = [
    ...(params.from && params.from !== "me" ? [`From: ${params.from}`] : []),
    `To: ${params.to}`,
    `Subject: ${encodedSubject}`,
    "MIME-Version: 1.0",
    'Content-Type: text/plain; charset="UTF-8"',
    "Content-Transfer-Encoding: 7bit",
    "",
    params.text,
  ];
  return encodeBase64Url(lines.join("\r\n"));
}

export class GmailOAuthEmailProvider implements EmailProvider {
  readonly mode = "LIVE" as const;

  async sendEmail(params: {
    spaId?: string;
    to: string;
    from: string;
    subject: string;
    text: string;
    html?: string;
    idempotencyKey?: string;
  }): Promise<EmailSendResult> {
    if (!params.spaId) {
      return {
        success: false,
        mode: "LIVE",
        error: "spaId is required to resolve Gmail OAuth tokens",
      };
    }

    try {
      const { oauth2Client } = await getAuthorizedGoogleClient(params.spaId);
      const gmail = google.gmail({ version: "v1", auth: oauth2Client });
      const raw = createGmailRawMessage({
        to: params.to,
        from: params.from,
        subject: params.subject,
        text: params.text,
      });

      const res = await gmail.users.messages.send({
        userId: "me",
        requestBody: { raw },
      });

      return {
        success: true,
        mode: "LIVE",
        messageId: res.data.id || undefined,
      };
    } catch (error) {
      return {
        success: false,
        mode: "LIVE",
        error:
          error instanceof Error ? error.message : "Gmail API OAuth send failed",
      };
    }
  }
}
