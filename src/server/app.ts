import express, { type NextFunction, type Request, type Response } from "express";
import { createRateLimiter } from "./security/rateLimit";
import { safeLog } from "./security/redact";
import authRoutes from "./routes/auth";
import availabilityRoutes from "./routes/availability";
import bookingsRoutes from "./routes/bookings";
import callsRoutes from "./routes/calls";
import dialerRoutes from "./routes/dialer";
import healthRoutes from "./routes/health";
import integrationsRoutes from "./routes/integrations";
import knowledgeRoutes from "./routes/knowledge";
import publicRoutes from "./routes/public";
import reportsRoutes from "./routes/reports";
import servicesRoutes from "./routes/services";
import spaRoutes from "./routes/spa";
import voiceRoutes from "./routes/voice";

export function createApiApp() {
  const app = express();
  app.set("trust proxy", 1);

  // Security headers
  app.use((_req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Frame-Options", "SAMEORIGIN");
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    next();
  });

  app.use(express.urlencoded({ extended: false, limit: "2mb" }));
  app.use(express.json({ limit: "2mb" }));

  const apiRateLimiter = createRateLimiter({
    windowMs: 60_000,
    maxRequests: 240,
    keyPrefix: "api",
  });
  app.use("/api", apiRateLimiter);

  app.use("/api/health", healthRoutes);
  app.use("/api/public", publicRoutes);
  app.use("/api/auth", authRoutes);
  app.use("/api/voice", voiceRoutes);
  app.use("/api/services", servicesRoutes);
  app.use("/api/availability", availabilityRoutes);
  app.use("/api/bookings", bookingsRoutes);
  app.use("/api/calls", callsRoutes);
  app.use("/api/dialer", dialerRoutes);
  app.use("/api/reports", reportsRoutes);
  app.use("/api/integrations", integrationsRoutes);
  app.use("/api/knowledge", knowledgeRoutes);
  app.use("/api/spa", spaRoutes);

  // Safe error handler (never leaks stack traces or secrets)
  app.use(
    (
      err: Error & { statusCode?: number },
      _req: Request,
      res: Response,
      _next: NextFunction
    ) => {
      const status = err.statusCode || 500;
      safeLog("error", "Unhandled API error", {
        status,
        message: err.message,
      });
      res.status(status).json({
        error: status >= 500 ? "Internal server error" : err.message,
      });
    }
  );

  return app;
}
