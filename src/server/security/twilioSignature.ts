import type { IncomingMessage } from "node:http";
import type { NextFunction, Request, Response } from "express";
import twilio from "twilio";
import { getEnv, getProviderModes } from "../config/env";
import { safeLog } from "./redact";

export function buildPublicRequestUrl(req: {
  headers: IncomingMessage["headers"];
  originalUrl?: string;
  url?: string;
}): string {
  const env = getEnv();
  const base = new URL(env.PUBLIC_BASE_URL);
  const forwardedProto = req.headers["x-forwarded-proto"];
  const proto =
    typeof forwardedProto === "string"
      ? forwardedProto.split(",")[0].trim()
      : base.protocol.replace(":", "");
  const forwardedHost = req.headers["x-forwarded-host"] || req.headers.host;
  const host =
    typeof forwardedHost === "string" ? forwardedHost : base.host;
  const pathAndQuery = req.originalUrl || req.url || "/";
  return `${proto}://${host}${pathAndQuery}`;
}

export function validateTwilioSignature(params: {
  authToken: string;
  signature: string | undefined;
  url: string;
  bodyParams: Record<string, string>;
}): boolean {
  if (!params.signature) return false;
  return twilio.validateRequest(
    params.authToken,
    params.signature,
    params.url,
    params.bodyParams
  );
}

export function requireTwilioWebhookSignature(
  req: Request,
  res: Response,
  next: NextFunction
): void {
  const env = getEnv();
  const modes = getProviderModes(env);

  if (!env.TWILIO_VALIDATE_WEBHOOKS || modes.twilio === "MOCK") {
    next();
    return;
  }

  const signature = req.headers["x-twilio-signature"];
  const sigStr = Array.isArray(signature) ? signature[0] : signature;

  // Prefer PUBLIC_BASE_URL + path to handle reverse proxies/ngrok accurately
  const configuredBase = new URL(env.PUBLIC_BASE_URL);
  const primaryUrl = `${configuredBase.origin}${req.originalUrl}`;
  const fallbackUrl = buildPublicRequestUrl(req);

  const bodyParams: Record<string, string> = {};
  if (req.body && typeof req.body === "object") {
    for (const [k, v] of Object.entries(req.body as Record<string, unknown>)) {
      bodyParams[k] = v === undefined || v === null ? "" : String(v);
    }
  }

  const valid =
    validateTwilioSignature({
      authToken: env.TWILIO_AUTH_TOKEN,
      signature: sigStr,
      url: primaryUrl,
      bodyParams,
    }) ||
    validateTwilioSignature({
      authToken: env.TWILIO_AUTH_TOKEN,
      signature: sigStr,
      url: fallbackUrl,
      bodyParams,
    });

  if (!valid) {
    safeLog("warn", "Rejected invalid Twilio webhook signature", {
      path: req.originalUrl,
    });
    res.status(403).json({ error: "Invalid Twilio webhook signature" });
    return;
  }

  next();
}

export function validateTwilioWsUpgrade(req: IncomingMessage): {
  valid: boolean;
  reason?: string;
} {
  const env = getEnv();
  const modes = getProviderModes(env);

  if (!env.TWILIO_VALIDATE_WEBHOOKS || modes.twilio === "MOCK") {
    return { valid: true };
  }

  const signature = req.headers["x-twilio-signature"];
  const sigStr = Array.isArray(signature) ? signature[0] : signature;
  if (!sigStr) {
    return { valid: false, reason: "Missing x-twilio-signature header" };
  }

  const configuredBase = new URL(env.PUBLIC_BASE_URL);
  const reqUrl = new URL(req.url || "/", configuredBase.origin);
  const queryParams = Object.fromEntries(reqUrl.searchParams.entries());

  // Twilio signs WS upgrade URLs using https:// (or wss:// depending on proxy)
  const httpsBaseUrl = `https://${configuredBase.host}${reqUrl.pathname}${reqUrl.search}`;
  const wssBaseUrl = `wss://${configuredBase.host}${reqUrl.pathname}${reqUrl.search}`;
  const httpsNoQuery = `https://${configuredBase.host}${reqUrl.pathname}`;
  const wssNoQuery = `wss://${configuredBase.host}${reqUrl.pathname}`;

  const candidates: Array<{ url: string; params: Record<string, string> }> = [
    { url: httpsBaseUrl, params: {} },
    { url: wssBaseUrl, params: {} },
    { url: httpsNoQuery, params: queryParams },
    { url: wssNoQuery, params: queryParams },
  ];

  for (const candidate of candidates) {
    if (
      validateTwilioSignature({
        authToken: env.TWILIO_AUTH_TOKEN,
        signature: sigStr,
        url: candidate.url,
        bodyParams: candidate.params,
      })
    ) {
      return { valid: true };
    }
  }

  return { valid: false, reason: "Twilio WebSocket signature mismatch" };
}
