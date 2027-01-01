import http from "node:http";
import express from "express";
import next from "next";
import { WebSocketServer } from "ws";
import { getEnv, getProviderModes } from "./config/env";
import { closeDatabase, getPrisma, initializeDatabase } from "./db/prisma";
import { seedDatabase } from "./db/seed";
import {
  extractTokenFromRequest,
  verifySessionToken,
} from "./security/auth";
import { safeLog } from "./security/redact";
import { validateTwilioWsUpgrade } from "./security/twilioSignature";
import { createApiApp } from "./app";
import { handleBrowserDemoConnection } from "./services/browserVoiceDemo";
import { startBackgroundJobWorker, stopBackgroundJobWorker } from "./services/jobQueue";
import { handleTwilioMediaStreamConnection } from "./services/voiceBridge";

async function main() {
  const env = getEnv();
  const dev = env.NODE_ENV !== "production";

  await initializeDatabase();

  // Auto-seed in embedded local mode if no spa exists yet
  if (env.USE_EMBEDDED_POSTGRES) {
    const prisma = getPrisma();
    const count = await prisma.spa.count();
    if (count === 0) {
      await seedDatabase(prisma);
      safeLog("info", "Seeded initial Spa AI Voice Receptionist demo data");
    }
  }

  const nextApp = next({ dev });
  const nextHandler = nextApp.getRequestHandler();
  await nextApp.prepare();

  const apiApp = createApiApp();
  const rootApp = express();
  rootApp.use(apiApp);
  rootApp.use((req, res) => nextHandler(req, res));

  const server = http.createServer(rootApp);
  const wss = new WebSocketServer({ noServer: true });
  const nextUpgradeHandler = nextApp.getUpgradeHandler();

  server.on("upgrade", (req, socket, head) => {
    const urlPath = (req.url || "/").split("?")[0];

    if (urlPath === "/api/voice/stream") {
      const verification = validateTwilioWsUpgrade(req);
      if (!verification.valid) {
        safeLog("warn", "Rejected unauthorized Twilio WS upgrade", {
          reason: verification.reason,
        });
        socket.write("HTTP/1.1 401 Unauthorized\r\n\r\n");
        socket.destroy();
        return;
      }

      wss.handleUpgrade(req, socket, head, (ws) => {
        const parsed = new URL(req.url || "/api/voice/stream", "http://localhost");
        handleTwilioMediaStreamConnection(ws, {
          spaId: parsed.searchParams.get("spaId") || undefined,
          callSid: parsed.searchParams.get("callSid") || undefined,
          callerPhone: parsed.searchParams.get("callerPhone") || undefined,
        }).catch((err) => {
          safeLog("error", "WebSocket media stream handler failed", {
            error: err instanceof Error ? err.message : String(err),
          });
        });
      });
      return;
    }

    if (urlPath === "/api/voice/browser-demo") {
      const token = extractTokenFromRequest(req as never);
      const session = verifySessionToken(token);
      if (!session) {
        socket.write("HTTP/1.1 401 Unauthorized\r\n\r\n");
        socket.destroy();
        return;
      }

      wss.handleUpgrade(req, socket, head, (ws) => {
        handleBrowserDemoConnection(ws, { spaId: session.spaId }).catch((err) => {
          safeLog("error", "Browser demo WS handler failed", {
            error: err instanceof Error ? err.message : String(err),
          });
        });
      });
      return;
    }

    if (dev && nextUpgradeHandler) {
      nextUpgradeHandler(req, socket, head);
      return;
    }

    socket.destroy();
  });

  startBackgroundJobWorker(5000);

  server.listen(env.PORT, () => {
    const modes = getProviderModes(env);
    safeLog("info", `Spa AI Voice Receptionist listening on port ${env.PORT}`, {
      publicBaseUrl: env.PUBLIC_BASE_URL,
      providerModes: modes,
    });
  });

  const shutdown = async () => {
    stopBackgroundJobWorker();
    server.close();
    await closeDatabase();
    process.exit(0);
  };

  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

main().catch((err) => {
  console.error("Fatal startup error:", err);
  process.exit(1);
});
