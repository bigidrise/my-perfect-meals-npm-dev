import pg from "pg";
import { resolve } from "node:path";

export const isolatedDirectory = resolve(".local/shopping-isolated/postgres");
export const sandboxDatabase = "mpm_billing_sandbox_isolated";
export const sandboxDbUrl = `postgresql://runner@127.0.0.1:55432/${sandboxDatabase}`;
export const sandboxConfigPath = resolve(".local/billing-sandbox/config.json");

export function assertSandboxStripeKeys(secretKey, publishableKey) {
  if (!secretKey || !(secretKey.startsWith("sk_test_") || secretKey.startsWith("rk_test_"))) {
    throw new Error(
      "BILLING_SANDBOX_GUARD: STRIPE_SANDBOX_SECRET_KEY must be a Stripe Test Mode key (sk_test_... or rk_test_...). Refusing live or missing key.",
    );
  }
  if (!publishableKey || !publishableKey.startsWith("pk_test_")) {
    throw new Error(
      "BILLING_SANDBOX_GUARD: STRIPE_SANDBOX_PUBLISHABLE_KEY must be a Stripe Test Mode publishable key (pk_test_...). Refusing live or missing key.",
    );
  }
}

export function sandboxEnvironment(extra = {}) {
  if (process.env.REPLIT_DEPLOYMENT === "1" || process.env.REPLIT_DEPLOYMENT === "true") {
    throw new Error("Billing sandbox cannot run in a published deployment.");
  }
  return {
    ...process.env,
    ...extra,
    DATABASE_URL: sandboxDbUrl,
    PGHOST: "127.0.0.1",
    PGPORT: "55432",
    PGDATABASE: sandboxDatabase,
    PGUSER: "runner",
    PGPASSWORD: "",
  };
}

export async function verifySandboxDatabase() {
  const client = new pg.Client({
    host: "127.0.0.1",
    port: 55432,
    user: "runner",
    database: sandboxDatabase,
    connectionTimeoutMillis: 3000,
  });
  try {
    await client.connect();
    const { rows } = await client.query(`SELECT current_database() AS database,
      current_setting('data_directory') AS directory, host(inet_server_addr()) AS address`);
    if (
      rows[0].database !== sandboxDatabase ||
      rows[0].directory !== isolatedDirectory ||
      rows[0].address !== "127.0.0.1"
    ) {
      throw new Error("Billing sandbox isolation identity verification failed.");
    }
    return client;
  } catch (error) {
    await client.end().catch(() => undefined);
    throw error;
  }
}
