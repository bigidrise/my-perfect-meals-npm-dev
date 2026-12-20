import fs from "node:fs";
import path from "node:path";
import Stripe from "stripe";
import { assertSandboxStripeKeys, sandboxConfigPath } from "./target.mjs";

const secretKey = process.env.STRIPE_SANDBOX_SECRET_KEY?.trim() || "";
const publishableKey = process.env.STRIPE_SANDBOX_PUBLISHABLE_KEY?.trim() || "";
assertSandboxStripeKeys(secretKey, publishableKey);

const devDomain = process.env.REPLIT_DEV_DOMAIN?.trim();
if (!devDomain || !devDomain.endsWith(".replit.dev")) {
  throw new Error("Verified Development REPLIT_DEV_DOMAIN is required to configure sandbox webhook.");
}

const stripe = new Stripe(secretKey);

const REQUIRED_PLANS = [
  {
    envKey: "STRIPE_CLINICAL_BUSINESS_MONTHLY_PRICE_ID",
    lookupKey: "clinical_business_monthly",
    productName: "MPM Sandbox — Organization Business Suite",
    unitAmount: 4499,
  },
  {
    envKey: "STRIPE_PRICE_PREMIUM",
    lookupKey: "mpm_premium",
    productName: "MPM Sandbox — Personal Pro",
    unitAmount: 2999,
  },
  {
    envKey: "STRIPE_PRICE_BASIC",
    lookupKey: "mpm_basic",
    productName: "MPM Sandbox — Personal Essential",
    unitAmount: 1999,
  },
  {
    envKey: "STRIPE_PRICE_ULTIMATE",
    lookupKey: "mpm_ultimate",
    productName: "MPM Sandbox — Personal Ultimate",
    unitAmount: 3999,
  },
];

async function ensurePrice(plan) {
  const existing = await stripe.prices.list({
    lookup_keys: [plan.lookupKey],
    active: true,
    limit: 5,
  });
  const matching = existing.data.find(
    (p) => p.unit_amount === plan.unitAmount && p.currency === "usd" && p.recurring?.interval === "month",
  );
  if (matching) {
    return matching.id;
  }

  const product = await stripe.products.create({
    name: plan.productName,
    metadata: { mpm_billing_sandbox: "true", lookup_key: plan.lookupKey },
  });
  const price = await stripe.prices.create({
    product: product.id,
    currency: "usd",
    unit_amount: plan.unitAmount,
    recurring: { interval: "month" },
    lookup_key: plan.lookupKey,
    transfer_lookup_key: true,
    metadata: { mpm_billing_sandbox: "true", lookup_key: plan.lookupKey },
  });
  return price.id;
}

const prices = {};
for (const plan of REQUIRED_PLANS) {
  prices[plan.envKey] = await ensurePrice(plan);
}

const sandboxPort = process.env.BILLING_SANDBOX_PORT?.trim() || "5000";
const webhookUrl =
  sandboxPort === "5000"
    ? `https://${devDomain}/api/stripe/webhook`
    : `https://${devDomain}:4200/api/stripe/webhook`;
let webhookSecret = process.env.STRIPE_SANDBOX_WEBHOOK_SECRET?.trim() || "";
let webhookEndpointId = null;

let priorConfig = {};
if (fs.existsSync(sandboxConfigPath)) {
  try {
    priorConfig = JSON.parse(fs.readFileSync(sandboxConfigPath, "utf8"));
  } catch {
    priorConfig = {};
  }
}

if (!webhookSecret && priorConfig.webhookUrl === webhookUrl && priorConfig.webhookSecret?.startsWith("whsec_")) {
  webhookSecret = priorConfig.webhookSecret;
  webhookEndpointId = priorConfig.webhookEndpointId || null;
}

if (!webhookSecret) {
  const endpoints = await stripe.webhookEndpoints.list({ limit: 50 });
  for (const ep of endpoints.data) {
    if (ep.url === webhookUrl) {
      // Remove stale endpoint so we receive a fresh signing secret
      await stripe.webhookEndpoints.del(ep.id);
    }
  }
  const created = await stripe.webhookEndpoints.create({
    url: webhookUrl,
    enabled_events: [
      "checkout.session.completed",
      "customer.subscription.created",
      "customer.subscription.updated",
      "customer.subscription.deleted",
      "invoice.paid",
      "invoice.payment_failed",
    ],
    metadata: { mpm_billing_sandbox: "true" },
  });
  webhookEndpointId = created.id;
  webhookSecret = created.secret || "";
}

fs.mkdirSync(path.dirname(sandboxConfigPath), { recursive: true });
fs.writeFileSync(
  sandboxConfigPath,
  JSON.stringify(
    {
      provisionedAt: new Date().toISOString(),
      webhookUrl,
      webhookEndpointId,
      webhookSecret,
      prices,
    },
    null,
    2,
  ),
  { mode: 0o600 },
);

console.log(
  JSON.stringify(
    {
      ok: true,
      webhookUrl,
      webhookEndpointId,
      webhookSecretConfigured: webhookSecret.startsWith("whsec_"),
      prices,
    },
    null,
    2,
  ),
);
