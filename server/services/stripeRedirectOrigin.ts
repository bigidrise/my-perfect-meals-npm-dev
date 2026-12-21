/**
 * Resolves the authoritative browser redirect origin for Stripe Checkout
 * success/cancel URLs, Billing Portal return URLs, and personal Pro
 * continuation Setup Checkout return URLs.
 *
 * When running inside the isolated Billing Sandbox (`BILLING_SANDBOX_MODE=true`
 * and NOT a Replit Deployment), always return the verified `*.replit.dev`
 * sandbox origin so Stripe never redirects back to the regular app domain.
 * Normal Development and Production preserve exact existing precedence.
 */
export function resolveStripeRedirectOrigin(
  env: Record<string, string | undefined> = process.env,
  fallbackOrigin?: string | null,
): string {
  const deployed =
    env.REPLIT_DEPLOYMENT === "1" || env.REPLIT_DEPLOYMENT === "true";
  const sandboxActive = !deployed && env.BILLING_SANDBOX_MODE === "true";

  if (sandboxActive) {
    const sandboxOrigin =
      env.APP_ORIGIN?.trim() ||
      (env.REPLIT_DEV_DOMAIN?.trim()
        ? `https://${env.REPLIT_DEV_DOMAIN.trim()}`
        : null);
    if (
      sandboxOrigin &&
      /^https:\/\/[a-zA-Z0-9.-]+\.replit\.dev(?::\d+)?\/?$/.test(sandboxOrigin)
    ) {
      return sandboxOrigin.replace(/\/+$/, "");
    }
  }

  const standard =
    env.PUBLIC_APP_URL?.trim() ||
    env.APP_URL?.trim() ||
    (env.REPLIT_DEV_DOMAIN?.trim()
      ? `https://${env.REPLIT_DEV_DOMAIN.trim()}`
      : null) ||
    (env.RAILWAY_STATIC_URL?.trim()
      ? `https://${env.RAILWAY_STATIC_URL.trim()}`
      : null) ||
    fallbackOrigin?.trim() ||
    "http://localhost:5000";

  return standard.replace(/\/+$/, "");
}
