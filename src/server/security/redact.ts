const SENSITIVE_KEYS = new Set([
  "password",
  "passwordhash",
  "token",
  "accesstoken",
  "refreshtoken",
  "apikey",
  "secret",
  "authorization",
  "cookie",
  "x-twilio-signature",
  "session_secret",
  "app_encryption_key",
  "encryptedcredentials",
]);

export function maskPhone(phone?: string | null): string {
  if (!phone) return "unknown";
  const cleaned = phone.trim();
  if (cleaned.length <= 4) return "****";
  return `${cleaned.slice(0, 3)}****${cleaned.slice(-3)}`;
}

export function maskEmail(email?: string | null): string {
  if (!email || !email.includes("@")) return "unknown";
  const [local, domain] = email.split("@");
  const visible = local.slice(0, 2);
  return `${visible}***@${domain}`;
}

export function redactString(input: string): string {
  return input
    .replace(/(sk-[A-Za-z0-9_-]{10,})/g, "[REDACTED_OPENAI_KEY]")
    .replace(/(AQ\.[A-Za-z0-9_-]{15,})/g, "[REDACTED_GEMINI_KEY]")
    .replace(/(AIza[A-Za-z0-9_-]{15,})/g, "[REDACTED_GOOGLE_KEY]")
    .replace(/(AC[a-f0-9]{32})/gi, "[REDACTED_TWILIO_SID]")
    .replace(/(re_[A-Za-z0-9_]{10,})/g, "[REDACTED_RESEND_KEY]")
    .replace(/(Bearer\s+[A-Za-z0-9._-]+)/gi, "Bearer [REDACTED]")
    .replace(/\b(\+?\d{1,3}[\s-]?\d{6,12})\b/g, (m) => maskPhone(m));
}

export function redactObject(value: unknown, depth = 0): unknown {
  if (depth > 6) return "[TRUNCATED]";
  if (value === null || value === undefined) return value;
  if (typeof value === "string") return redactString(value);
  if (typeof value === "number" || typeof value === "boolean") return value;
  if (Array.isArray(value)) {
    return value.map((item) => redactObject(item, depth + 1));
  }
  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
      const lower = key.toLowerCase();
      if (SENSITIVE_KEYS.has(lower)) {
        out[key] = "[REDACTED]";
      } else if (lower.includes("phone")) {
        out[key] = typeof val === "string" ? maskPhone(val) : "[REDACTED]";
      } else if (lower.includes("email")) {
        out[key] = typeof val === "string" ? maskEmail(val) : "[REDACTED]";
      } else {
        out[key] = redactObject(val, depth + 1);
      }
    }
    return out;
  }
  return String(value);
}

export function safeLog(
  level: "info" | "warn" | "error",
  message: string,
  meta?: Record<string, unknown>
): void {
  const payload = {
    ts: new Date().toISOString(),
    level,
    message: redactString(message),
    ...(meta ? { meta: redactObject(meta) } : {}),
  };
  const line = JSON.stringify(payload);
  if (level === "error") {
    console.error(line);
  } else if (level === "warn") {
    console.warn(line);
  } else {
    console.info(line);
  }
}
