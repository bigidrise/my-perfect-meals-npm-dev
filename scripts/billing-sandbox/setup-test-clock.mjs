/**
 * Creates a Stripe Test Clock + two strictly partitioned Test Mode customers
 * (one Organization customer, one Personal customer) attached to that same clock,
 * and expires ONLY the disposable sandbox organization's complimentary pilot in
 * `mpm_billing_sandbox_isolated` so the existing $44.99 Stripe Checkout flow is
 * exposed without altering Production pilot policy or creating any DB subscription.
 *
 * Usage:
 *   node scripts/billing-sandbox/setup-test-clock.mjs <businessId>
 */
import fs from "node:fs";
import { resolve } from "node:path";
import Stripe from "stripe";
import { assertSandboxStripeKeys, verifySandboxDatabase } from "./target.mjs";

const secretKey = process.env.STRIPE_SANDBOX_SECRET_KEY?.trim() || "";
const publishableKey = process.env.STRIPE_SANDBOX_PUBLISHABLE_KEY?.trim() || "";
assertSandboxStripeKeys(secretKey, publishableKey);

const targetBusinessId = process.argv[2]?.trim();
if (!targetBusinessId) {
  throw new Error("Usage: node scripts/billing-sandbox/setup-test-clock.mjs <businessId>");
}

const stripe = new Stripe(secretKey);
const testClockPath = resolve(".local/billing-sandbox/test-clock.json");
const client = await verifySandboxDatabase();

try {
  const { rows: bizRows } = await client.query(
    `SELECT id, name, owner_user_id, status, commercial_access_mode,
            commercial_access_started_at, commercial_access_ends_at,
            stripe_customer_id, stripe_subscription_id
       FROM businesses WHERE id = $1 LIMIT 1`,
    [targetBusinessId],
  );
  const biz = bizRows[0];
  if (!biz) {
    throw new Error(`Business ${targetBusinessId} not found in mpm_billing_sandbox_isolated.`);
  }
  if (biz.stripe_subscription_id) {
    throw new Error(`Business ${targetBusinessId} already has a Stripe subscription (${biz.stripe_subscription_id}).`);
  }

  const { rows: userRows } = await client.query(
    `SELECT id, email, first_name, last_name, stripe_customer_id, stripe_subscription_id
       FROM users WHERE id = $1 LIMIT 1`,
    [biz.owner_user_id],
  );
  const user = userRows[0];
  if (!user) {
    throw new Error(`Owner user ${biz.owner_user_id} not found in mpm_billing_sandbox_isolated.`);
  }

  const frozenTime = Math.floor(Date.now() / 1000);
  const clock = await stripe.testHelpers.testClocks.create({
    frozen_time: frozenTime,
    name: `MPM Sandbox Clock — ${biz.name}`,
  });

  // 1. Organization customer attached to Test Clock (strictly separate from Personal)
  const orgCustomer = await stripe.customers.create({
    test_clock: clock.id,
    email: user.email || undefined,
    name: `${biz.name} (Organization Sandbox)`,
    metadata: {
      billingPartition: "organization",
      businessId: biz.id,
      ownerUserId: user.id,
      sandboxTestClock: "true",
    },
  });

  // 2. Personal customer attached to the SAME Test Clock (strictly separate from Organization)
  const personalCustomer = await stripe.customers.create({
    test_clock: clock.id,
    email: user.email || undefined,
    name: `${[user.first_name, user.last_name].filter(Boolean).join(" ") || user.email} (Personal Sandbox)`,
    metadata: {
      billingPartition: "personal",
      userId: user.id,
      sandboxTestClock: "true",
    },
  });

  if (orgCustomer.id === personalCustomer.id) {
    throw new Error("Organization and Personal Stripe customers must remain strictly separate.");
  }

  // Expire ONLY this disposable organization's 30-day complimentary pilot in the isolated sandbox DB.
  // Do NOT write any paid subscription or org stripe_customer_id — real Stripe Checkout owns those.
  await client.query(
    `UPDATE businesses
        SET commercial_access_ends_at = now() - interval '1 minute',
            updated_at = now()
      WHERE id = $1`,
    [biz.id],
  );

  // Associate the separate Personal Test Clock customer with the sandbox user so the later
  // $29.99/mo Pro SetupIntent and subscription live on the same Test Clock.
  await client.query(
    `UPDATE users
        SET stripe_customer_id = $1
      WHERE id = $2`,
    [personalCustomer.id, user.id],
  );

  const payload = {
    testClockId: clock.id,
    frozenTime,
    frozenTimeIso: new Date(frozenTime * 1000).toISOString(),
    businessId: biz.id,
    businessName: biz.name,
    userId: user.id,
    userEmail: user.email,
    orgCustomerId: orgCustomer.id,
    personalCustomerId: personalCustomer.id,
    createdAt: new Date().toISOString(),
  };

  fs.mkdirSync(resolve(".local/billing-sandbox"), { recursive: true });
  fs.writeFileSync(testClockPath, JSON.stringify(payload, null, 2));
  console.log(JSON.stringify(payload, null, 2));
} finally {
  await client.end();
}
