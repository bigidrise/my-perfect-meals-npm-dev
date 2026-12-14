import crypto from "crypto";
import type { Request, Response } from "express";

export const DEV_TEST_EMAIL_DOMAIN = "mpm-dev-test.invalid";
export const DEV_TEST_ORIGIN_COOKIE = "mpm_dev_test_origin";
const ORIGIN_MAX_AGE_MS = 12 * 60 * 60 * 1000; // 12 hours

/**
 * Strict fail-closed gate for internal Development testing infrastructure.
 * Production, staging deployments, and non-development runtimes always return false.
 */
export function isDevTestHarnessEnabled(): boolean {
  if (process.env.NODE_ENV !== "development") return false;
  if (process.env.REPLIT_DEPLOYMENT === "1" || process.env.REPLIT_DEPLOYMENT === "true") {
    return false;
  }
  return true;
}

/**
 * Returns true strictly for disposable test emails owned by the Development Test Harness.
 * Uses RFC 2606 `.invalid` TLD so it can never collide with real customer email addresses.
 */
export function isDisposableDevTestEmail(email: string | null | undefined): boolean {
  if (typeof email !== "string") return false;
  const normalized = email.trim().toLowerCase();
  return normalized.endsWith(`@${DEV_TEST_EMAIL_DOMAIN}`) && normalized.length > DEV_TEST_EMAIL_DOMAIN.length + 1;
}

/**
 * Builds a deterministic, RFC-2606-isolated disposable email address for a test journey.
 */
export function buildDisposableDevTestEmail(journeyId: string, roleTag: string): string {
  const safeJourney = journeyId.toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 12) || "journey";
  const safeRole = roleTag.toLowerCase().replace(/[^a-z0-9_-]/g, "").slice(0, 20) || "user";
  return `devtest.${safeJourney}.${safeRole}@${DEV_TEST_EMAIL_DOMAIN}`;
}

export function extractJourneyIdFromEmail(email: string | null | undefined): string | null {
  if (!isDisposableDevTestEmail(email)) return null;
  const local = String(email).trim().toLowerCase().split("@")[0] ?? "";
  const match = /^devtest\.([a-z0-9]+)\./.exec(local);
  return match ? match[1] : null;
}

function getSigningSecret(): string {
  return (
    process.env.SESSION_SECRET ||
    process.env.JWT_SECRET ||
    "mpm-dev-test-harness-local-ephemeral-secret"
  );
}

export interface DevTestOriginPayload {
  founderUserId: string;
  issuedAt: number;
  activeJourneyId?: string | null;
}

function signPayload(encoded: string): string {
  return crypto
    .createHmac("sha256", getSigningSecret())
    .update(`mpm-dev-test-origin:${encoded}`)
    .digest("base64url");
}

export function encodeDevTestOriginToken(payload: DevTestOriginPayload): string {
  const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sig = signPayload(encoded);
  return `${encoded}.${sig}`;
}

export function verifyDevTestOriginToken(token: string | null | undefined): DevTestOriginPayload | null {
  if (!isDevTestHarnessEnabled()) return null;
  if (typeof token !== "string" || !token.includes(".")) return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  if (!encoded || !sig) return null;

  const expected = signPayload(encoded);
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }

  try {
    const parsed = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8")) as DevTestOriginPayload;
    if (!parsed || typeof parsed.founderUserId !== "string" || typeof parsed.issuedAt !== "number") {
      return null;
    }
    if (Date.now() - parsed.issuedAt > ORIGIN_MAX_AGE_MS) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function readCookieFromHeader(cookieHeader: string | undefined, name: string): string | null {
  if (!cookieHeader) return null;
  const prefix = `${name}=`;
  for (const part of cookieHeader.split(";")) {
    const trimmed = part.trim();
    if (trimmed.startsWith(prefix)) {
      return decodeURIComponent(trimmed.slice(prefix.length));
    }
  }
  return null;
}

export function readDevTestOriginFromRequest(req: Request): DevTestOriginPayload | null {
  if (!isDevTestHarnessEnabled()) return null;
  const raw =
    (req as any).cookies?.[DEV_TEST_ORIGIN_COOKIE] ??
    readCookieFromHeader(req.headers.cookie, DEV_TEST_ORIGIN_COOKIE);
  return verifyDevTestOriginToken(raw);
}

export function setDevTestOriginCookie(res: Response, payload: DevTestOriginPayload): void {
  if (!isDevTestHarnessEnabled()) return;
  const token = encodeDevTestOriginToken(payload);
  res.cookie(DEV_TEST_ORIGIN_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: false,
    maxAge: ORIGIN_MAX_AGE_MS,
    path: "/",
  });
}

export function clearDevTestOriginCookie(res: Response): void {
  res.clearCookie(DEV_TEST_ORIGIN_COOKIE, { path: "/" });
}
