function isVerifiedIsolatedBillingSandbox(env: Record<string, string | undefined>): boolean {
  if (env.BILLING_SANDBOX_MODE !== "true") return false;
  if (env.REPLIT_DEPLOYMENT === "1" || env.REPLIT_DEPLOYMENT === "true") return false;
  const dbUrl = (env.DATABASE_URL || "").trim();
  const key = (env.STRIPE_SECRET_KEY || "").trim();
  const isLocalIsolatedSandboxDb =
    /^postgresql:\/\/[^@]+@(?:127\.0\.0\.1|localhost):55432\/mpm_billing_sandbox_isolated(?:\?|$)/.test(dbUrl);
  const isStripeTestKey = key.startsWith("sk_test_");
  return isLocalIsolatedSandboxDb && isStripeTestKey;
}

/**
 * Captured once per process. A billing-owner override cannot turn a Development
 * process into Production. Test is reserved for isolated, credential-free fixtures.
 * Only the verified local Billing Sandbox (`127.0.0.1:55432/mpm_billing_sandbox_isolated`
 * + `sk_test_...` + `BILLING_SANDBOX_MODE=true`) is permitted to exercise Stripe Test Mode.
 */
export function resolveStripeIsolation(env: Record<string, string | undefined>): boolean {
  if (isVerifiedIsolatedBillingSandbox(env)) return false;
  return env.NODE_ENV !== "production" && env.NODE_ENV !== "test";
}

const isolated = resolveStripeIsolation(process.env);
export function developmentStripeIsolated(): boolean { return isolated; }

export class DevelopmentStripeIsolationError extends Error {
  readonly code = "DEVELOPMENT_STRIPE_ISOLATION";
  readonly statusCode = 503;
  constructor() {
    super("Stripe and billing changes are disabled in the Development free-pilot runtime.");
  }
}

export function assertStripeOperationsAllowed(): void {
  if (isolated) throw new DevelopmentStripeIsolationError();
}
