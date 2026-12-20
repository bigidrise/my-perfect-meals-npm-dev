/**
 * Inspects the isolated billing sandbox database + Stripe Test Mode state, and optionally
 * executes a verified Test Mode expiration (cancelling the test organization subscription
 * in Stripe Test Mode so `customer.subscription.deleted` fires naturally, or invoking
 * `reconcileDueOrganizationProTransitions` if the webhook was delayed) and reports
 * actual provider transaction IDs, payment timing, subscription states, and entitlements
 * with ZERO secrets exposed.
 *
 * Usage:
 *   node scripts/billing-sandbox/inspect-and-expire.mjs inspect
 *   node scripts/billing-sandbox/inspect-and-expire.mjs advance-clock <businessId>
 *   node scripts/billing-sandbox/inspect-and-expire.mjs expire <businessId>
 */
import fs from "node:fs";
import { resolve } from "node:path";
import Stripe from "stripe";
import { assertSandboxStripeKeys, verifySandboxDatabase } from "./target.mjs";

const secretKey = process.env.STRIPE_SANDBOX_SECRET_KEY?.trim() || "";
const publishableKey = process.env.STRIPE_SANDBOX_PUBLISHABLE_KEY?.trim() || "";
assertSandboxStripeKeys(secretKey, publishableKey);

const stripe = new Stripe(secretKey);
const [, , action = "inspect", targetBusinessId] = process.argv;

const client = await verifySandboxDatabase();
try {
  if (action === "advance-clock") {
    if (!targetBusinessId) {
      throw new Error("Usage: node scripts/billing-sandbox/inspect-and-expire.mjs advance-clock <businessId>");
    }
    const testClockPath = resolve(".local/billing-sandbox/test-clock.json");
    if (!fs.existsSync(testClockPath)) {
      throw new Error("Missing .local/billing-sandbox/test-clock.json — run setup-test-clock.mjs first.");
    }
    const testClockCfg = JSON.parse(fs.readFileSync(testClockPath, "utf8"));
    const { rows } = await client.query(
      `SELECT id, name, owner_user_id, status, stripe_customer_id, stripe_subscription_id
         FROM businesses WHERE id = $1 LIMIT 1`,
      [targetBusinessId],
    );
    const biz = rows[0];
    if (!biz?.stripe_subscription_id) {
      throw new Error(`Business ${targetBusinessId} not found or has no Stripe subscription.`);
    }
    const sub = await stripe.subscriptions.retrieve(biz.stripe_subscription_id);
    const periodEnd = sub.current_period_end ?? sub.items?.data?.[0]?.current_period_end;
    if (!periodEnd) {
      throw new Error(`Could not determine current_period_end for subscription ${sub.id}.`);
    }
    const targetFrozenTime = periodEnd + 3600; // +1 hour past end of billing period
    await stripe.testHelpers.testClocks.advance(testClockCfg.testClockId, {
      frozen_time: targetFrozenTime,
    });
    let clock = await stripe.testHelpers.testClocks.retrieve(testClockCfg.testClockId);
    for (let i = 0; i < 60 && clock.status === "advancing"; i++) {
      await new Promise((r) => setTimeout(r, 1500));
      clock = await stripe.testHelpers.testClocks.retrieve(testClockCfg.testClockId);
    }
    const updatedSub = await stripe.subscriptions.retrieve(biz.stripe_subscription_id);
    console.log(
      JSON.stringify(
        {
          action: "stripe_test_clock_advanced",
          testClockId: clock.id,
          clockStatus: clock.status,
          simulatedNowIso: new Date(clock.frozen_time * 1000).toISOString(),
          businessId: biz.id,
          orgSubscriptionId: updatedSub.id,
          orgSubscriptionStatus: updatedSub.status,
          endedAtIso: updatedSub.ended_at ? new Date(updatedSub.ended_at * 1000).toISOString() : null,
        },
        null,
        2,
      ),
    );
  } else if (action === "expire") {
    if (!targetBusinessId) {
      throw new Error("Usage: node scripts/billing-sandbox/inspect-and-expire.mjs expire <businessId>");
    }
    const { rows } = await client.query(
      `SELECT id, name, owner_user_id, status, stripe_customer_id, stripe_subscription_id
         FROM businesses WHERE id = $1 LIMIT 1`,
      [targetBusinessId],
    );
    const biz = rows[0];
    if (!biz?.stripe_subscription_id) {
      throw new Error(`Business ${targetBusinessId} not found or has no Stripe subscription.`);
    }
    const cancelled = await stripe.subscriptions.cancel(biz.stripe_subscription_id, {
      invoice_now: false,
      prorate: false,
    });
    console.log(
      JSON.stringify(
        {
          action: "stripe_test_subscription_cancelled",
          businessId: biz.id,
          stripeSubscriptionId: cancelled.id,
          status: cancelled.status,
          canceledAt: cancelled.canceled_at ? new Date(cancelled.canceled_at * 1000).toISOString() : null,
        },
        null,
        2,
      ),
    );
  }

  const usersRes = await client.query(
    `SELECT id, email, plan_lookup_key, personal_plan_lookup_key, stripe_customer_id, stripe_subscription_id
       FROM users ORDER BY created_at DESC LIMIT 10`,
  );
  const bizRes = await client.query(
    `SELECT id, name, owner_user_id, status, commercial_access_mode, stripe_customer_id, stripe_subscription_id
       FROM businesses ORDER BY created_at DESC LIMIT 10`,
  );
  const transRes = await client.query(
    `SELECT id, user_id, business_id, source_org_subscription_id, personal_stripe_customer_id,
            target_plan_key, recurring_price_cents, transition_mode, effective_at, status,
            stripe_setup_intent_id, authorized_payment_method_id, executed_stripe_subscription_id,
            failure_code, customer_notice_code, consent_accepted_at, consent_version
       FROM organization_membership_transitions ORDER BY created_at DESC LIMIT 10`,
  );
  const snapRes = await client.query(
    `SELECT service_type, business_id, stripe_subscription_id, stripe_status, cancel_at_period_end,
            current_period_end, plan_lookup_key
       FROM stripe_service_subscription_snapshots ORDER BY updated_at DESC LIMIT 10`,
  );

  console.log(
    JSON.stringify(
      {
        users: usersRes.rows,
        businesses: bizRes.rows,
        transitions: transRes.rows,
        snapshots: snapRes.rows,
      },
      null,
      2,
    ),
  );
} finally {
  await client.end();
}
