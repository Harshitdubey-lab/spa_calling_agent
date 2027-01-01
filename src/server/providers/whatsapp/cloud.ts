import { getEnv } from "../../config/env";
import type { WhatsAppProvider, WhatsAppSendResult } from "../types";

export class CloudWhatsAppProvider implements WhatsAppProvider {
  readonly mode = "LIVE" as const;

  async sendTextMessage(params: {
    to: string;
    body: string;
  }): Promise<WhatsAppSendResult> {
    const env = getEnv();
    try {
      const normalizedTo = params.to.replace(/[^0-9]/g, "");
      const res = await fetch(
        `https://graph.facebook.com/v21.0/${env.WHATSAPP_PHONE_NUMBER_ID}/messages`,
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${env.WHATSAPP_ACCESS_TOKEN}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            messaging_product: "whatsapp",
            to: normalizedTo,
            type: "text",
            text: { body: params.body },
          }),
        }
      );

      if (!res.ok) {
        const text = await res.text();
        return {
          success: false,
          mode: "LIVE",
          error: `WhatsApp API error ${res.status}: ${text}`,
        };
      }

      const json = (await res.json()) as {
        messages?: Array<{ id?: string }>;
      };
      return {
        success: true,
        mode: "LIVE",
        messageId: json.messages?.[0]?.id,
      };
    } catch (error) {
      return {
        success: false,
        mode: "LIVE",
        error:
          error instanceof Error ? error.message : "WhatsApp request failed",
      };
    }
  }
}
