import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import type { NextFunction, Request, Response } from "express";
import type { AdminRole } from "@prisma/client";
import { getEnv } from "../config/env";
import { getPrisma } from "../db/prisma";

export const SESSION_COOKIE_NAME = "spa_admin_session";
const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 7; // 7 days

export interface SessionPayload {
  userId: string;
  spaId: string;
  role: AdminRole;
  email: string;
  name: string;
  exp: number;
}

export interface AuthenticatedRequest extends Request {
  auth?: SessionPayload;
}

export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, 10);
}

export async function verifyPassword(
  password: string,
  hash: string
): Promise<boolean> {
  return bcrypt.compare(password, hash);
}

export function signSessionToken(
  payload: Omit<SessionPayload, "exp">,
  ttlMs = SESSION_TTL_MS
): string {
  const fullPayload: SessionPayload = {
    ...payload,
    exp: Date.now() + ttlMs,
  };
  const body = Buffer.from(JSON.stringify(fullPayload)).toString("base64url");
  const sig = crypto
    .createHmac("sha256", getEnv().SESSION_SECRET)
    .update(body)
    .digest("base64url");
  return `${body}.${sig}`;
}

export function verifySessionToken(token?: string | null): SessionPayload | null {
  if (!token) return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [body, sig] = parts;
  const expectedSig = crypto
    .createHmac("sha256", getEnv().SESSION_SECRET)
    .update(body)
    .digest("base64url");
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length) return null;
  if (!crypto.timingSafeEqual(sigBuf, expBuf)) return null;
  try {
    const parsed = JSON.parse(
      Buffer.from(body, "base64url").toString("utf8")
    ) as SessionPayload;
    if (!parsed.exp || parsed.exp < Date.now()) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function extractTokenFromRequest(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith("Bearer ")) {
    return authHeader.slice(7).trim();
  }
  const cookieHeader = req.headers.cookie;
  if (!cookieHeader) return null;
  const cookies = cookieHeader.split(";").map((c) => c.trim());
  for (const cookie of cookies) {
    const eqIndex = cookie.indexOf("=");
    if (eqIndex === -1) continue;
    const key = cookie.slice(0, eqIndex);
    const val = cookie.slice(eqIndex + 1);
    if (key === SESSION_COOKIE_NAME) {
      return decodeURIComponent(val);
    }
  }
  return null;
}

export async function requireAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  const token = extractTokenFromRequest(req);
  const session = verifySessionToken(token);
  if (!session) {
    res.status(401).json({ error: "Authentication required" });
    return;
  }
  try {
    const prisma = getPrisma();
    const user = await prisma.adminUser.findFirst({
      where: { id: session.userId, spaId: session.spaId, isActive: true },
      select: { id: true, spaId: true, role: true, email: true, name: true },
    });
    if (!user) {
      res.status(401).json({ error: "Session user no longer active" });
      return;
    }
    req.auth = {
      userId: user.id,
      spaId: user.spaId,
      role: user.role,
      email: user.email,
      name: user.name,
      exp: session.exp,
    };
    next();
  } catch {
    res.status(500).json({ error: "Authentication verification failed" });
  }
}

export function requireRole(...allowedRoles: AdminRole[]) {
  return (
    req: AuthenticatedRequest,
    res: Response,
    next: NextFunction
  ): void => {
    if (!req.auth) {
      res.status(401).json({ error: "Authentication required" });
      return;
    }
    if (!allowedRoles.includes(req.auth.role)) {
      res.status(403).json({
        error: "Forbidden: insufficient role permissions",
      });
      return;
    }
    next();
  };
}

export function assertTenantAccess(
  auth: SessionPayload,
  targetSpaId?: string | null
): void {
  if (targetSpaId && targetSpaId !== auth.spaId) {
    const err = new Error("Forbidden: cross-tenant access denied") as Error & {
      statusCode?: number;
    };
    err.statusCode = 403;
    throw err;
  }
}
