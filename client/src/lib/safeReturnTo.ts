/**
 * Safe internal return-destination utilities for authentication handoffs.
 *
 * Canonical query parameter: `returnTo` (with legacy `redirect` read as fallback).
 * Rejects external URLs, protocol-relative URLs, non-path values, and auth-loop
 * routes so authentication handoffs cannot cause open redirects or loops.
 */

const POST_ONBOARDING_RETURN_KEY = "mpm.postOnboardingReturnTo";

const AUTH_LOOP_PREFIXES = [
  "/auth",
  "/login",
  "/signup",
  "/logout",
  "/signout",
  "/forgot-password",
  "/reset-password",
];

const BUSINESS_INTENT_PREFIXES = [
  "/business-center",
  "/business/setup",
  "/business-dashboard",
  "/creator-studio",
  "/academy",
];

/**
 * Exact pages that notification taps open. Plain /dashboard is not listed: it is
 * already where sign-in lands, so only the message inbox needs remembering.
 */
const NOTIFICATION_PATHS = ["/weekly", "/weekly-meal-board", "/my-biometrics", "/pro/clients"];

/**
 * Pages a signed-out visitor is returned to after signing in. This only keeps
 * the address; sign-in, role and subscription guards still apply on arrival.
 */
export function isReturnableDestination(path: string): boolean {
  const [pathname, query = ""] = path.split("#")[0].split("?");
  if (pathname === "/dashboard") return new URLSearchParams(query).get("open") === "messages";
  return isBusinessIntentPath(path) || NOTIFICATION_PATHS.includes(pathname);
}

export function sanitizeReturnTo(raw: string | null | undefined): string | null {
  if (!raw || typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  // Must be a single-slash internal path; reject protocol-relative (//), backslashes,
  // schemes (https://, javascript:), or control characters.
  if (!trimmed.startsWith("/") || trimmed.startsWith("//")) return null;
  if (trimmed.includes("\\") || /[\u0000-\u001F\u007F]/.test(trimmed)) return null;
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed)) return null;

  let pathname: string;
  try {
    const parsed = new URL(trimmed, "https://internal.local");
    if (parsed.origin !== "https://internal.local") return null;
    pathname = parsed.pathname;
  } catch {
    return null;
  }

  // Prevent redirect loops back into auth screens.
  if (
    AUTH_LOOP_PREFIXES.some(
      (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
    )
  ) {
    return null;
  }

  return trimmed;
}

/**
 * Resolves the safe return destination from URL search params.
 * Prefers canonical `returnTo`, falling back to `redirect` for compatibility.
 */
export function resolveAuthReturnTo(search: string): string | null {
  const params = new URLSearchParams(search);
  return (
    sanitizeReturnTo(params.get("returnTo")) ??
    sanitizeReturnTo(params.get("redirect"))
  );
}

export function buildAuthUrl(options: {
  mode: "login" | "signup";
  returnTo?: string | null;
  role?: "trainer" | "physician" | "business";
  source?: string | null;
}): string {
  const params = new URLSearchParams();
  if (options.role) params.set("role", options.role);
  params.set("mode", options.mode);
  const safeReturnTo = sanitizeReturnTo(options.returnTo);
  if (safeReturnTo) params.set("returnTo", safeReturnTo);
  if (options.source) params.set("source", options.source);
  return `/auth?${params.toString()}`;
}

export function isBusinessIntentPath(path: string): boolean {
  const pathname = path.split(/[?#]/, 1)[0];
  return BUSINESS_INTENT_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
}

// Only the dedicated chef invitation route may use this handoff.
export function isChefKitchenJoinPath(path: string): boolean {
  const safe = sanitizeReturnTo(path);
  if (!safe) return false;

  const pathname = safe.split(/[?#]/, 1)[0];

  return /^\/join\/kitchen\/[a-z0-9_-]{2,80}$/.test(pathname);
}

export function savePostOnboardingReturnTo(path: string | null | undefined): void {
  const safe = sanitizeReturnTo(path);
  if (!safe || (
      !isBusinessIntentPath(safe) &&
      !isChefKitchenJoinPath(safe)
  )) return;
  try {
    sessionStorage.setItem(POST_ONBOARDING_RETURN_KEY, safe);
  } catch {
    // Non-fatal in restricted storage contexts
  }
}

export function consumePostOnboardingReturnTo(): string | null {
  try {
    const stored = sessionStorage.getItem(POST_ONBOARDING_RETURN_KEY);
    sessionStorage.removeItem(POST_ONBOARDING_RETURN_KEY);
    return sanitizeReturnTo(stored);
  } catch {
    return null;
  }
}
