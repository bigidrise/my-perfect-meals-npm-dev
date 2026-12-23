import pg from "pg";
import { sandboxDatabase, verifySandboxDatabase } from "./target.mjs";

const probe = await verifySandboxDatabase();
await probe.end();

const connect = pg.Client.prototype.connect;
pg.Client.prototype.connect = function (...args) {
  const p = this.connectionParameters;
  if (p.host !== "127.0.0.1" || Number(p.port) !== 55432 || p.database !== sandboxDatabase) {
    throw new Error("BILLING_SANDBOX_GUARD: refused a PostgreSQL connection outside mpm_billing_sandbox_isolated");
  }
  return connect.apply(this, args);
};

if (!process.env.STRIPE_SECRET_KEY?.startsWith("sk_test_") && !process.env.STRIPE_SECRET_KEY?.startsWith("rk_test_")) {
  throw new Error("BILLING_SANDBOX_GUARD: refused non-test Stripe key in sandbox process");
}

console.log("[billing-sandbox] PostgreSQL allowlist (mpm_billing_sandbox_isolated) & Stripe TEST-key guard installed.");
