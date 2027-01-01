import "dotenv/config";
import { z } from "zod";

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().positive().default(3000),
  PUBLIC_BASE_URL: z.string().url().default("http://localhost:3000"),
  DATABASE_URL: z
    .string()
    .default("postgresql://postgres:postgres@localhost:5432/spa_voice_agent"),
  USE_EMBEDDED_POSTGRES: z
    .string()
    .optional()
    .transform((v) => v === "true"),

  // Cost-minimized AI Engine: Gemini Live free-tier primary, local mock fallback
  AI_PROVIDER: z.enum(["auto", "gemini", "mock"]).default("auto"),
  GEMINI_API_KEY: z.string().optional().transform((v) => (v || "").trim()),
  GEMINI_LIVE_MODEL: z
    .string()
    .default("gemini-2.5-flash-native-audio-preview-12-2025"),
  GEMINI_SUMMARY_MODEL: z.string().default("gemini-2.5-flash"),

  // Twilio Programmable Voice (Trial mode & paid-calling guardrails enabled by default)
  TWILIO_ACCOUNT_SID: z.string().optional().transform((v) => (v || "").trim()),
  TWILIO_AUTH_TOKEN: z.string().optional().transform((v) => (v || "").trim()),
  TWILIO_PHONE_NUMBER: z.string().optional().transform((v) => (v || "").trim()),
  TWILIO_VALIDATE_WEBHOOKS: z
    .string()
    .optional()
    .transform((v) => v !== "false"),
  TWILIO_VOICE_MODE: z.enum(["gather", "stream"]).default("gather"),
  TWILIO_GATHER_LANGUAGE: z.string().default("en-IN"),
  TWILIO_TRIAL_MODE: z
    .string()
    .optional()
    .transform((v) => v !== "false"),
  TWILIO_TRIAL_VERIFIED_NUMBERS: z
    .string()
    .optional()
    .transform((v) =>
      (v || "")
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean)
    ),
  ALLOW_PAID_CALLING: z
    .string()
    .optional()
    .transform((v) => v === "true"),

  // Google OAuth2 (Calendar API + Gmail API)
  GOOGLE_CLIENT_ID: z.string().optional().transform((v) => (v || "").trim()),
  GOOGLE_CLIENT_SECRET: z.string().optional().transform((v) => (v || "").trim()),
  GOOGLE_REDIRECT_URI: z
    .string()
    .default("http://localhost:3000/api/integrations/google/callback"),
  GOOGLE_CALENDAR_ID: z.string().default("primary"),

  EMAIL_FROM: z.string().default("me"),
  SPA_OWNER_EMAIL: z.string().default("owner@serenityspa.example"),

  STAFF_TRANSFER_NUMBER: z.string().optional().transform((v) => (v || "").trim()),

  SESSION_SECRET: z
    .string()
    .min(16)
    .default("dev-only-session-secret-change-me-in-production"),
  APP_ENCRYPTION_KEY: z
    .string()
    .default(
      "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef"
    ),

  // Optional WhatsApp Business Cloud API
  WHATSAPP_ACCESS_TOKEN: z.string().optional().transform((v) => (v || "").trim()),
  WHATSAPP_PHONE_NUMBER_ID: z.string().optional().transform((v) => (v || "").trim()),
  WHATSAPP_WEBHOOK_VERIFY_TOKEN: z.string().optional().transform((v) => (v || "").trim()),
  WHATSAPP_OWNER_NUMBER: z.string().optional().transform((v) => (v || "").trim()),

  // Outbound auto-campaigns remain disabled by default; Manual Dialer is explicitly user-triggered
  OUTBOUND_CALLS_ENABLED: z
    .string()
    .optional()
    .transform((v) => v === "true"),
  RAW_AUDIO_RECORDING_ENABLED: z
    .string()
    .optional()
    .transform((v) => v === "true"),
  DATA_RETENTION_DAYS: z.coerce.number().int().positive().default(90),
});

export type AppEnv = z.infer<typeof envSchema>;

let cachedEnv: AppEnv | null = null;

export function getEnv(): AppEnv {
  if (!cachedEnv) {
    cachedEnv = envSchema.parse(process.env);
  }
  return cachedEnv;
}

export function resetEnvCache(): void {
  cachedEnv = null;
}

export function resolveActiveAiEngine(env = getEnv()): "gemini" | "mock" {
  if (env.AI_PROVIDER === "mock") return "mock";
  if (env.GEMINI_API_KEY) return "gemini";
  return "mock";
}

export function getProviderModes(env = getEnv()) {
  const aiEngine = resolveActiveAiEngine(env);
  const geminiMock = aiEngine === "mock";
  const twilioMock = !env.TWILIO_ACCOUNT_SID || !env.TWILIO_AUTH_TOKEN;
  const googleOAuthMock =
    !env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET;
  const whatsappMock =
    !env.WHATSAPP_ACCESS_TOKEN || !env.WHATSAPP_PHONE_NUMBER_ID;

  return {
    aiEngine,
    gemini: geminiMock ? ("MOCK" as const) : ("LIVE" as const),
    twilio: twilioMock ? ("MOCK" as const) : ("LIVE" as const),
    twilioTrialMode: env.TWILIO_TRIAL_MODE,
    allowPaidCalling: env.ALLOW_PAID_CALLING,
    googleCalendar: googleOAuthMock ? ("MOCK" as const) : ("LIVE" as const),
    gmail: googleOAuthMock ? ("MOCK" as const) : ("LIVE" as const),
    whatsapp: whatsappMock ? ("MOCK" as const) : ("LIVE" as const),
    anyMock: geminiMock || twilioMock || googleOAuthMock || whatsappMock,
  };
}
