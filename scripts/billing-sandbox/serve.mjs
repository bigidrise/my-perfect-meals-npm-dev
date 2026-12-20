import fs from "node:fs";
import { resolve } from "node:path";
import { spawn } from "node:child_process";
import {
  assertSandboxStripeKeys,
  sandboxConfigPath,
  sandboxEnvironment,
  verifySandboxDatabase,
} from "./target.mjs";

const port = process.env.BILLING_SANDBOX_PORT?.trim() || "5000";
const sandboxDistPath = resolve(".local/billing-sandbox/client-dist");
if (!fs.existsSync(resolve(sandboxDistPath, "index.html"))) {
  throw new Error("Missing .local/billing-sandbox/client-dist/index.html — build the sandbox client bundle first.");
}
const devDomain = process.env.REPLIT_DEV_DOMAIN?.trim();
if (!devDomain || !devDomain.endsWith(".replit.dev")) {
  throw new Error("Billing sandbox preview requires a verified Development hostname.");
}
const browserOrigin = port === "5000" ? `https://${devDomain}` : `https://${devDomain}:4200`;

const secretKey = process.env.STRIPE_SANDBOX_SECRET_KEY?.trim() || "";
const publishableKey = process.env.STRIPE_SANDBOX_PUBLISHABLE_KEY?.trim() || "";
assertSandboxStripeKeys(secretKey, publishableKey);

if (!fs.existsSync(sandboxConfigPath)) {
  throw new Error("Missing .local/billing-sandbox/config.json — run provision-stripe-sandbox.mjs first.");
}
const sandboxConfig = JSON.parse(fs.readFileSync(sandboxConfigPath, "utf8"));
const webhookSecret = process.env.STRIPE_SANDBOX_WEBHOOK_SECRET?.trim() || sandboxConfig.webhookSecret || "";
if (!webhookSecret.startsWith("whsec_")) {
  throw new Error("Missing sandbox webhook signing secret (whsec_...).");
}

const testClockPath = resolve(".local/billing-sandbox/test-clock.json");
const testClockConfig = fs.existsSync(testClockPath)
  ? JSON.parse(fs.readFileSync(testClockPath, "utf8"))
  : null;

const client = await verifySandboxDatabase();
try {
  const { rows } = await client.query(`SELECT
    to_regclass('public.users') IS NOT NULL AND
    to_regclass('public.businesses') IS NOT NULL AND
    to_regclass('public.stripe_service_subscription_snapshots') IS NOT NULL AND
    to_regclass('public.organization_membership_transitions') IS NOT NULL AS ready`);
  if (!rows[0]?.ready) {
    throw new Error("Billing sandbox schema is not ready; refusing startup.");
  }
} finally {
  await client.end();
}

console.log(`[billing-sandbox] Verified isolated DB + Stripe TEST mode. Serving on ${browserOrigin} (local :${port}).`);

const child = spawn(
  process.execPath,
  [
    "--import",
    new URL("./guard.mjs", import.meta.url).href,
    "--import",
    "tsx",
    "server/devBootstrap.ts",
  ],
  {
    stdio: "inherit",
    env: sandboxEnvironment({
      NODE_ENV: "development",
      PORT: port,
      APP_ORIGIN: browserOrigin,
      PUBLIC_APP_URL: browserOrigin,
      APP_URL: browserOrigin,
      APP_SUCCESS_URL: `${browserOrigin}/settings/billing`,
      BILLING_SANDBOX_MODE: "true",
      BILLING_SANDBOX_STATIC_DIST: sandboxDistPath,
      DEVELOPMENT_SAFE_RESTART: "true",
      SKIP_DEVELOPMENT_ACCOUNT_MAINTENANCE: "true",
      IMAGE_DEVELOPMENT_ACTIVATION: "approved-flare",
      SERVICE_BILLING_SNAPSHOTS_ENABLED: "true",
      BILLING_ENFORCED: "true",
      STRIPE_SECRET_KEY: secretKey,
      VITE_STRIPE_PUBLISHABLE_KEY: publishableKey,
      STRIPE_WEBHOOK_SECRET: webhookSecret,
      ...(testClockConfig?.businessId && testClockConfig?.orgCustomerId
        ? {
            BILLING_SANDBOX_ORG_TEST_CLOCK_BUSINESS_ID: testClockConfig.businessId,
            BILLING_SANDBOX_ORG_TEST_CLOCK_CUSTOMER_ID: testClockConfig.orgCustomerId,
          }
        : {}),
      ...sandboxConfig.prices,
    }),
  },
);

for (const signal of ["SIGTERM", "SIGINT"]) {
  process.on(signal, () => child.kill(signal));
}
child.on("exit", (code) => {
  process.exitCode = code ?? 1;
});
