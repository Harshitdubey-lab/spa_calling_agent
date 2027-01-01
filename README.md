# Spa AI Voice Receptionist (Cost-Minimized Gemini Live + Twilio Trial Edition)

A complete, production-ready AI Voice Receptionist and SaaS Operations Platform for Spa & Wellness businesses—built for **minimum cost** using the **Google Gemini Live API free-tier native audio model** (`gemini-2.5-flash-native-audio-preview-12-2025`), **Twilio Free Trial**, **Google Calendar + Gmail API OAuth**, a **Browser Microphone Demo** (zero telephony cost), and a **Manual AI Dialer**.

---

## Key Features

- **Google Gemini Live API Voice Agent (`WS /api/voice/stream`, `WS /api/voice/browser-demo`)**:
  - Replaces OpenAI Realtime with **Google Gemini Live API** (`BidiGenerateContent` v1beta).
  - Real-time G.711 µ-law (8 kHz) ↔ Linear PCM16 (16 kHz in / 24 kHz out) audio codec & resampler (`src/server/providers/gemini/audioCodec.ts`).
  - Native barge-in / interruption handling (`serverContent.interrupted` → Twilio `clear`), silence detection, tool calling, and graceful free-tier quota (`429` / `RESOURCE_EXHAUSTED`) handling without silently enabling paid billing.
  - Multilingual support: **Hindi**, **English**, and **Hinglish**.
- **Browser Microphone Demo (Works Without Twilio!)**:
  - Available at **Dashboard → Browser Mic Demo** (`/dashboard/browser-demo`).
  - Streams microphone audio directly from the browser via Web Audio API (`16 kHz PCM16`) over WebSocket to Gemini Live API and plays back `24 kHz PCM16` responses—no Twilio number or ngrok tunnel required.
  - Includes text fallback and full Local Mock Mode (`AI_PROVIDER=mock` or missing `GEMINI_API_KEY`).
- **Manual AI Voice Dialer (Trial-Safe & User-Triggered)**:
  - Available at **Dashboard → Manual Dialer** (`/dashboard/dialer`).
  - Calls **only** the single E.164 phone number you manually enter and only when you click **Call Now**. Never auto-dials other numbers.
  - **Trial Mode (`TWILIO_TRIAL_MODE=true`)**: Validates destination numbers against verified Twilio Caller IDs (`outgoingCallerIds` / `TWILIO_TRIAL_VERIFIED_NUMBERS`) and blocks unverified numbers.
  - **Paid Calling Guardrail (`ALLOW_PAID_CALLING=false`)**: Blocks non-trial paid outbound calls unless explicitly approved.
  - Live call statuses (`ringing`, `connected`, `completed`, `failed`), **Hang Up** button, post-call summary saved to the dashboard, and automatic owner email via **Gmail API OAuth**.
- **Gmail API OAuth + Google Calendar OAuth (`src/server/providers/email/gmail.ts`, `src/server/providers/calendar/google.ts`)**:
  - Single Google OAuth 2.0 connection (`calendar.events`, `calendar.readonly`, `gmail.send`) with AES-256-GCM encrypted token storage.
  - Sends post-call summaries through the connected Gmail account via a durable PostgreSQL job queue (`JobQueue`) with retries and duplicate prevention.
- **Transactional Appointment Engine & Verified Knowledge Base**:
  - Timezone-aware date resolution (`kal`, `tomorrow`, `today`), double-booking prevention (`SERIALIZABLE` + `pg_advisory_xact_lock`), idempotency keys, 4-digit customer verification codes, and CSV/TXT/PDF draft-review-publish knowledge workflow with prompt-injection sanitization.

---

## Quick Start (Zero-Cost Local Mock Mode)

1. **Install dependencies and generate Prisma client**:
   ```bash
   npm install
   npx prisma generate
   ```
2. **Copy `.env.example` to `.env`**:
   ```bash
   cp .env.example .env
   ```
   For zero-config local PostgreSQL without installing Postgres or Docker, set `USE_EMBEDDED_POSTGRES=true` in `.env`. To test without any external API keys, set `AI_PROVIDER=mock`.
3. **Run automated tests**:
   ```bash
   npm test
   ```
4. **Start locally**:
   ```bash
   npm run dev:local
   ```
   Open `http://localhost:3000/login` and sign in with:
   - **Owner:** `owner@serenityspa.example` / `OwnerPass123!`
   - **Manager:** `manager@serenityspa.example` / `ManagerPass123!`

---

## Step-by-Step Setup for Live Free-Tier Services

### 1. Google Gemini API (Free Tier)
1. Visit [Google AI Studio](https://aistudio.google.com/apikey) and create a Gemini API key.
2. Put it in `.env` as `GEMINI_API_KEY=...` (keep `GEMINI_LIVE_MODEL=gemini-2.5-flash-native-audio-preview-12-2025` and `GEMINI_SUMMARY_MODEL=gemini-2.5-flash`).
3. Test immediately in **Dashboard → Browser Mic Demo** without Twilio!

### 2. Google Calendar & Gmail API OAuth (Free)
1. In [Google Cloud Console](https://console.cloud.google.com/), create a project and enable **Google Calendar API** and **Gmail API**.
2. Configure OAuth Consent Screen (External → Testing → add your Gmail as a Test User) and add scopes:
   - `https://www.googleapis.com/auth/calendar.events`
   - `https://www.googleapis.com/auth/calendar.readonly`
   - `https://www.googleapis.com/auth/gmail.send`
3. Create an OAuth 2.0 Web Client ID with redirect URI:
   - `http://localhost:3000/api/integrations/google/callback`
4. Set `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` in `.env`, restart, and click **Dashboard → Integrations → Connect Google Calendar & Gmail OAuth**.

### 3. Twilio Free Trial (`<Gather>` + `<Say>`) Setup & Limitations
By default, `TWILIO_VOICE_MODE=gather` uses **only standard Twilio trial TwiML verbs** (`<Response>`, `<Gather input="speech">`, `<Say voice="Polly.Aditi">`, `<Redirect>`, `<Hangup>`) instead of Media Streams, sending recognized speech to **Gemini Text API (`gemini-2.5-flash`)** and maintaining conversation history per `CallSid`.

#### Verified Twilio Free Trial Limitations
1. **Verified Phone Numbers Only**: Both inbound test callers and outbound Manual Dialer destinations **must** be manually verified in **Twilio Console → Phone Numbers → Verified Caller IDs**. Unverified numbers are rejected on trial accounts.
2. **Trial Intro Disclaimer**: Twilio plays a short trial account message before your webhook's `<Gather>` / `<Say>` TwiML executes.
3. **10-Minute Call Cap & 5 Concurrent Calls**: Trial calls automatically disconnect at 10 minutes (Warning `13805`), with at most 5 concurrent calls.
4. **Trial Credit Pool**: Speech recognition (`<Gather input="speech">`), Polly TTS (`<Say>`), and call minutes draw from your trial credit/minute pool (no automatic paid upgrade because `TWILIO_TRIAL_MODE=true` and `ALLOW_PAID_CALLING=false`).

#### Webhook Setup Steps
1. Ensure `TWILIO_PHONE_NUMBER` in `.env` uses E.164 format with country code (`+...`). Keep `TWILIO_VOICE_MODE=gather`, `TWILIO_TRIAL_MODE=true`, and `ALLOW_PAID_CALLING=false`.
2. Expose port `3000` via an HTTPS tunnel (e.g. `ngrok http 3000`) and set `PUBLIC_BASE_URL=https://your-tunnel.ngrok-free.app` in `.env`.
3. In **Twilio Console → Phone Numbers → Active Numbers → Voice Configuration**:
   - **A call comes in (Webhook):** `POST https://your-tunnel.ngrok-free.app/api/voice/incoming`
   - **Call status changes:** `POST https://your-tunnel.ngrok-free.app/api/voice/status`
4. Call your Twilio number from a **Verified Caller ID** (or use **Dashboard → Manual Dialer** to call a verified number). Each `<Gather>` turn calls `POST /api/voice/gather`, preserves history per `CallSid`, and generates + emails the call summary when the call ends.

---

## Production Deployment (Docker + PostgreSQL)

```bash
docker compose up -d --build
docker compose exec app npm run prisma:seed
```
Set `PUBLIC_BASE_URL=https://your-domain.com` behind a TLS reverse proxy forwarding `X-Forwarded-Proto`, `X-Forwarded-Host`, and WebSocket `Upgrade` headers for `/api/voice/stream` and `/api/voice/browser-demo`.

---

## Deploying to Vercel (Free Serverless + TwiML `<Gather>`/`<Say>`)

Because `src/app/api/[[...route]]/route.ts` bridges Next.js API routes to the backend app, all REST, Auth, Booking, Manual Dialer, and Twilio `<Gather>`/`<Say>` endpoints run natively on Vercel:

1. Create a free PostgreSQL database on [Neon](https://neon.tech) or [Supabase](https://supabase.com) and run migrations + seed once:
   ```bash
   DATABASE_URL="postgresql://..." npx prisma migrate deploy
   DATABASE_URL="postgresql://..." npm run prisma:seed
   ```
2. Go to [Vercel New Project](https://vercel.com/new) and import `Harshitdubey-lab/spa_calling_agent`.
3. Add Environment Variables in Vercel (`DATABASE_URL`, `GEMINI_API_KEY`, `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_PHONE_NUMBER`, `TWILIO_VOICE_MODE=gather`, `TWILIO_TRIAL_MODE=true`, `ALLOW_PAID_CALLING=false`, `SESSION_SECRET`, `APP_ENCRYPTION_KEY`, and `PUBLIC_BASE_URL=https://your-app.vercel.app`).
4. Deploy to get your live `https://your-app.vercel.app` link and set Twilio Console webhooks to `https://your-app.vercel.app/api/voice/incoming` and `https://your-app.vercel.app/api/voice/status`. *(Note: WebSocket Media Streams & Browser Mic WS require the custom Node server / Docker; TwiML `<Gather>` + `<Say>` works directly on Vercel.)*
