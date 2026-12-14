import { randomUUID } from "node:crypto";
import type { Pool } from "pg";
import type Stripe from "stripe";
import {
  assertPersonalCheckoutPlan,
  BillingSafetyError,
  subjectKey,
  subscriptionSubject,
  terminalSubscriptionStates,
} from "./subjects";
import { subscriptionInventory } from "./inventory";

export interface PlanChangeInput {
  stripe: Stripe;
  pool: Pool;
  ownerUserId: string;
  customerId: string;
  subscriptionId: string;
  managedPrices: ReadonlyMap<string, string>;
}

export type PlanChangeType = "upgrade" | "downgrade";

export interface PersonalPlanChangeQuote {
  changeType: PlanChangeType;
  prorationDate: number;
  prorationBehavior: "always_invoice" | "create_prorations";
  amountDueNow: number;
  creditToNextInvoice: number;
  currency: string;
  previousMonthlyAmount: number;
  monthlyAmount: number;
  nextRenewalAt: number;
  billingCycleAnchor: number;
  subscriptionId: string;
  previousPriceId: string;
  targetPriceId: string;
  disclosure: string;
  disclosureEs: string;
}

/**
 * Resolves the subscription ID from a Stripe Invoice across both Stripe SDK 19.3.0
 * (API 2025-03-31.basil+ / 2025-10-29.clover `invoice.parent.subscription_details.subscription`)
 * and legacy `invoice.subscription` payloads.
 */
export function extractInvoiceSubscriptionId(invoice: Stripe.Invoice | null | undefined): string | null {
  if (!invoice) return null;
  const parentSub = invoice.parent?.subscription_details?.subscription;
  if (typeof parentSub === "string" && parentSub) return parentSub;
  if (parentSub && typeof parentSub === "object" && typeof parentSub.id === "string") {
    return parentSub.id;
  }
  const legacySub = (invoice as any).subscription;
  if (typeof legacySub === "string" && legacySub) return legacySub;
  if (legacySub && typeof legacySub === "object" && typeof legacySub.id === "string") {
    return legacySub.id;
  }
  for (const line of invoice.lines?.data ?? []) {
    const lineSub = line.parent?.subscription_item_details?.subscription;
    if (typeof lineSub === "string" && lineSub) return lineSub;
  }
  return null;
}

function formatCents(cents: number, currency: string, locale: string): string {
  return new Intl.NumberFormat(locale, {
    style: "currency",
    currency: currency.toUpperCase(),
  }).format(cents / 100);
}

function formatUnixDate(unixSeconds: number, locale: string): string {
  return new Date(unixSeconds * 1000).toLocaleDateString(locale, {
    year: "numeric",
    month: "long",
    day: "numeric",
    timeZone: "UTC",
  });
}

async function providerAuthority(stripe: Stripe) {
  const [account, balance] = await Promise.all([
    stripe.accounts.retrieve(),
    stripe.balance.retrieve(),
  ]);
  const deployed =
    process.env.REPLIT_DEPLOYMENT === "1" || process.env.REPLIT_DEPLOYMENT === "true";
  if (balance.livemode && !deployed) {
    throw new BillingSafetyError(
      "BILLING_LIVE_RUNTIME_REQUIRED",
      "Only the released Production runtime may change live billing.",
      503,
    );
  }
  return { accountId: account.id, livemode: balance.livemode };
}

async function currentSubscription(
  input: PlanChangeInput,
  authority: Awaited<ReturnType<typeof providerAuthority>>,
  options: { allowCancelAtPeriodEnd?: boolean } = {},
) {
  const key = subjectKey({ kind: "personal", ownerUserId: input.ownerUserId });
  const inventory = await subscriptionInventory(input.stripe);
  const matches = inventory.filter((sub) => {
    if (sub.livemode !== authority.livemode) {
      throw new BillingSafetyError("BILLING_MODE_CONFLICT", "Provider mode requires review.", 503);
    }
    const classified = subscriptionSubject(sub, input.managedPrices);
    if (classified.ambiguous && sub.metadata?.userId === input.ownerUserId) {
      throw new BillingSafetyError(
        "BILLING_IDENTITY_REVIEW_REQUIRED",
        "Existing billing needs identity review.",
      );
    }
    return (
      classified.subject &&
      subjectKey(classified.subject) === key &&
      !terminalSubscriptionStates.has(sub.status)
    );
  });
  const sub = matches[0];
  const cancelBlocked = !options.allowCancelAtPeriodEnd && Boolean(sub?.cancel_at_period_end || sub?.cancel_at);
  if (
    matches.length !== 1 ||
    !sub ||
    sub.id !== input.subscriptionId ||
    (typeof sub.customer === "string" ? sub.customer : sub.customer.id) !== input.customerId ||
    sub.status !== "active" ||
    cancelBlocked ||
    sub.pending_update ||
    sub.schedule ||
    sub.items.data.length !== 1
  ) {
    throw new BillingSafetyError(
      "BILLING_PLAN_CHANGE_REVIEW_REQUIRED",
      "Plan changes require one verified continuing Personal/Family subscription.",
    );
  }
  return sub;
}

async function resolveLatestInvoice(
  stripe: Stripe,
  subscription: Stripe.Subscription,
): Promise<Stripe.Invoice | null> {
  const latest = subscription.latest_invoice;
  if (!latest) return null;
  if (typeof latest === "string") {
    return stripe.invoices.retrieve(latest);
  }
  return latest;
}

/**
 * Prevents issuing prorated downgrade credits for unpaid, open, draft, void,
 * or zero-paid billing periods.
 */
async function assertCurrentPeriodPaidForDowngrade(
  stripe: Stripe,
  subscription: Stripe.Subscription,
): Promise<void> {
  const latestInvoice = await resolveLatestInvoice(stripe, subscription);
  if (!latestInvoice || latestInvoice.status !== "paid" || (latestInvoice.amount_paid ?? 0) <= 0) {
    throw new BillingSafetyError(
      "BILLING_UNPAID_PERIOD_CREDIT_BLOCKED",
      "Downgrade credits are only available after the current billing period has been paid.",
      409,
    );
  }
}

function extractPreviewAmounts(
  previewInvoice: Stripe.Invoice,
  changeType: PlanChangeType,
): { amountDueNow: number; creditToNextInvoice: number } {
  if (changeType === "upgrade") {
    const rawDue =
      typeof previewInvoice.amount_due === "number"
        ? previewInvoice.amount_due
        : typeof previewInvoice.total === "number"
          ? previewInvoice.total
          : 0;
    return {
      amountDueNow: Math.max(0, rawDue),
      creditToNextInvoice: 0,
    };
  }

  // For downgrades with proration_behavior: "create_prorations", Stripe returns
  // proration credit/debit line items on the preview invoice (negative amounts are credits).
  let netProration = 0;
  let foundProrationLine = false;
  for (const line of previewInvoice.lines?.data ?? []) {
    const isProration =
      line.parent?.subscription_item_details?.proration === true ||
      (line as any).proration === true;
    if (isProration && typeof line.amount === "number") {
      foundProrationLine = true;
      netProration += line.amount;
    }
  }

  let creditToNextInvoice = 0;
  if (foundProrationLine && netProration < 0) {
    creditToNextInvoice = Math.abs(netProration);
  } else if (typeof previewInvoice.total === "number" && previewInvoice.total < 0) {
    creditToNextInvoice = Math.abs(previewInvoice.total);
  }

  return {
    amountDueNow: 0,
    creditToNextInvoice,
  };
}

function buildDisclosures(params: {
  changeType: PlanChangeType;
  amountDueNow: number;
  creditToNextInvoice: number;
  monthlyAmount: number;
  currency: string;
  nextRenewalAt: number;
}): { disclosure: string; disclosureEs: string } {
  const monthlyEn = formatCents(params.monthlyAmount, params.currency, "en-US");
  const monthlyEs = formatCents(params.monthlyAmount, params.currency, "es-US");
  const renewalEn = formatUnixDate(params.nextRenewalAt, "en-US");
  const renewalEs = formatUnixDate(params.nextRenewalAt, "es-US");

  if (params.changeType === "upgrade") {
    const chargeEn = formatCents(params.amountDueNow, params.currency, "en-US");
    const chargeEs = formatCents(params.amountDueNow, params.currency, "es-US");
    return {
      disclosure: `Your upgrade takes effect immediately after payment of ${chargeEn} for the prorated price difference. Your monthly renewal date stays ${renewalEn}, when the new ${monthlyEn}/month price applies. No duplicate subscription will be created.`,
      disclosureEs: `Tu actualización entra en vigor de inmediato tras el pago de ${chargeEs} por la diferencia prorrateada. Tu fecha de renovación mensual sigue siendo el ${renewalEs}, cuando se aplicará el nuevo precio de ${monthlyEs}/mes. No se creará una suscripción duplicada.`,
    };
  }

  const creditEn = formatCents(params.creditToNextInvoice, params.currency, "en-US");
  const creditEs = formatCents(params.creditToNextInvoice, params.currency, "es-US");
  return {
    disclosure: `Your downgrade takes effect immediately with no charge today. A prorated credit of ${creditEn} will be applied toward your next invoice on ${renewalEn}, when the new ${monthlyEn}/month price applies. Your monthly renewal date stays the same and no duplicate subscription will be created.`,
    disclosureEs: `Tu cambio a un plan menor entra en vigor de inmediato sin cobro hoy. Se aplicará un crédito prorrateado de ${creditEs} a tu próxima factura el ${renewalEs}, cuando aplicará el nuevo precio de ${monthlyEs}/mes. Tu fecha de renovación mensual se mantiene igual y no se creará una suscripción duplicada.`,
  };
}

function classifyStripePaymentError(error: any): BillingSafetyError | null {
  if (!error || typeof error !== "object") return null;
  const code = String(error.code ?? error.raw?.code ?? "");
  const declineCode = String(error.decline_code ?? error.raw?.decline_code ?? "");
  const type = String(error.type ?? error.raw?.type ?? "");
  const message = String(error.message ?? "");

  if (
    code === "authentication_required" ||
    code === "payment_intent_authentication_required" ||
    declineCode === "authentication_required" ||
    /authentication.*required|3d secure|requires_action/i.test(message)
  ) {
    return new BillingSafetyError(
      "BILLING_UPGRADE_AUTHENTICATION_REQUIRED",
      "Your bank requires additional payment authentication before this upgrade can be completed. Your current plan remains active.",
      402,
    );
  }

  if (
    type === "StripeCardError" ||
    code === "card_declined" ||
    code === "insufficient_funds" ||
    code === "expired_card" ||
    code === "incorrect_cvc" ||
    code === "payment_intent_payment_attempt_failed" ||
    code === "invoice_payment_intent_requires_action" ||
    /payment.*failed|card.*declined|incomplete/i.test(message)
  ) {
    return new BillingSafetyError(
      "BILLING_UPGRADE_PAYMENT_FAILED",
      "The upgrade payment could not be completed. Your current subscription and access remain unchanged.",
      402,
    );
  }

  return null;
}

export async function previewPersonalPlanChange(
  input: PlanChangeInput & { targetPlanKey: string; targetPriceId: string },
) {
  assertPersonalCheckoutPlan(input.targetPlanKey);
  if (input.managedPrices.get(input.targetPriceId) !== input.targetPlanKey) {
    throw new BillingSafetyError("BILLING_PRICE_INVALID", "The selected plan is not configured.");
  }
  const authority = await providerAuthority(input.stripe);
  const sub = await currentSubscription(input, authority);
  const before = sub.items.data[0];
  const price = await input.stripe.prices.retrieve(input.targetPriceId);
  const priorPrice = before.price;
  if (
    !price.active ||
    !price.unit_amount ||
    !priorPrice.unit_amount ||
    price.currency !== priorPrice.currency ||
    price.recurring?.usage_type === "metered" ||
    priorPrice.recurring?.usage_type === "metered" ||
    price.recurring?.interval !== "month" ||
    price.recurring.interval_count !== 1 ||
    priorPrice.recurring?.interval !== "month" ||
    priorPrice.recurring.interval_count !== 1 ||
    before.quantity !== 1 ||
    price.id === priorPrice.id
  ) {
    throw new BillingSafetyError(
      "BILLING_PLAN_CHANGE_UNSUPPORTED",
      "This plan change requires billing review.",
    );
  }

  const changeType: PlanChangeType =
    price.unit_amount > priorPrice.unit_amount ? "upgrade" : "downgrade";

  if (changeType === "downgrade") {
    await assertCurrentPeriodPaidForDowngrade(input.stripe, sub);
  }

  const nowUnix = Math.floor(Date.now() / 1000);
  const periodStart = before.current_period_start ?? nowUnix;
  const periodEnd = before.current_period_end;
  const prorationDate = Math.max(periodStart, Math.min(nowUnix, periodEnd - 1));
  const prorationBehavior: "always_invoice" | "create_prorations" =
    changeType === "upgrade" ? "always_invoice" : "create_prorations";

  const previewInvoice = await input.stripe.invoices.createPreview({
    customer: input.customerId,
    subscription: sub.id,
    subscription_details: {
      items: [{ id: before.id, price: price.id, quantity: 1 }],
      proration_behavior: prorationBehavior,
      proration_date: prorationDate,
      billing_cycle_anchor: "unchanged",
    },
  });

  const { amountDueNow, creditToNextInvoice } = extractPreviewAmounts(previewInvoice, changeType);
  const { disclosure, disclosureEs } = buildDisclosures({
    changeType,
    amountDueNow,
    creditToNextInvoice,
    monthlyAmount: price.unit_amount,
    currency: price.currency,
    nextRenewalAt: periodEnd,
  });

  const quote: PersonalPlanChangeQuote = {
    changeType,
    prorationDate,
    prorationBehavior,
    amountDueNow,
    creditToNextInvoice,
    currency: price.currency,
    previousMonthlyAmount: priorPrice.unit_amount,
    monthlyAmount: price.unit_amount,
    nextRenewalAt: periodEnd,
    billingCycleAnchor: sub.billing_cycle_anchor,
    subscriptionId: sub.id,
    previousPriceId: priorPrice.id,
    targetPriceId: price.id,
    disclosure,
    disclosureEs,
  };

  const key = subjectKey({ kind: "personal", ownerUserId: input.ownerUserId });
  const client = await input.pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [
      `mpm-plan-change:${authority.accountId}:${authority.livemode}:${key}`,
    ]);
    await client.query(
      `UPDATE billing_plan_change_operations SET state='expired'
       WHERE subject_key=$1 AND account_id=$2 AND livemode=$3 AND state='pending' AND expires_at<now()`,
      [key, authority.accountId, authority.livemode],
    );
    await client.query(
      `INSERT INTO billing_plan_change_operations
       (operation_id,subject_key,owner_user_id,subscription_id,customer_id,previous_price_id,target_price_id,target_plan_key,quote,account_id,livemode,expires_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,now()+interval '15 minutes') ON CONFLICT DO NOTHING`,
      [
        randomUUID(),
        key,
        input.ownerUserId,
        sub.id,
        input.customerId,
        priorPrice.id,
        price.id,
        input.targetPlanKey,
        JSON.stringify(quote),
        authority.accountId,
        authority.livemode,
      ],
    );
    const { rows } = await client.query(
      `SELECT operation_id,target_price_id,quote,state,expires_at FROM billing_plan_change_operations
       WHERE subject_key=$1 AND account_id=$2 AND livemode=$3
       AND state IN ('pending','applying','review_required')`,
      [key, authority.accountId, authority.livemode],
    );
    const op = rows[0];
    if (!op || op.target_price_id !== price.id || op.state !== "pending") {
      throw new BillingSafetyError(
        "BILLING_PLAN_CHANGE_PENDING",
        "Another plan change needs verification.",
      );
    }
    await client.query("COMMIT");
    return { operationId: op.operation_id, ...op.quote, expiresAt: op.expires_at };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

export async function confirmPersonalPlanChange(
  input: PlanChangeInput & {
    operationId: string;
    acceptedDisclosure: boolean;
  },
) {
  if (!input.acceptedDisclosure || !/^[a-f0-9-]{36}$/i.test(input.operationId)) {
    throw new BillingSafetyError(
      "BILLING_CONSENT_REQUIRED",
      "Confirm the disclosed plan change first.",
      400,
    );
  }
  const authority = await providerAuthority(input.stripe);
  const { rows } = await input.pool.query(
    `SELECT * FROM billing_plan_change_operations WHERE operation_id=$1 AND owner_user_id=$2
     AND subscription_id=$3 AND customer_id=$4 AND account_id=$5 AND livemode=$6`,
    [
      input.operationId,
      input.ownerUserId,
      input.subscriptionId,
      input.customerId,
      authority.accountId,
      authority.livemode,
    ],
  );
  const op = rows[0];
  if (!op) {
    throw new BillingSafetyError(
      "BILLING_PLAN_CHANGE_INVALID",
      "This plan-change confirmation is invalid.",
    );
  }
  const quote = op.quote as PersonalPlanChangeQuote;
  if (op.state === "applied") {
    return {
      applied: true,
      subscriptionId: input.subscriptionId,
      targetPlanKey: op.target_plan_key as string,
      changeType: quote.changeType,
      amountDueNow: quote.amountDueNow,
      creditToNextInvoice: quote.creditToNextInvoice,
      monthlyAmount: quote.monthlyAmount,
      currency: quote.currency,
      nextRenewalAt: quote.nextRenewalAt,
    };
  }
  if (
    op.state === "review_required" ||
    op.state === "expired" ||
    (op.state === "pending" && new Date(op.expires_at).getTime() <= Date.now()) ||
    Date.now() - new Date(op.created_at).getTime() >= 23 * 60 * 60 * 1000
  ) {
    throw new BillingSafetyError(
      "BILLING_PLAN_CHANGE_EXPIRED",
      "The plan-change confirmation needs review or a new preview.",
    );
  }
  const sub = await currentSubscription(input, authority);
  const before = sub.items.data[0];
  if (
    before.current_period_end !== quote.nextRenewalAt ||
    sub.billing_cycle_anchor !== quote.billingCycleAnchor ||
    (quote.subscriptionId && quote.subscriptionId !== sub.id) ||
    (quote.targetPriceId && quote.targetPriceId !== op.target_price_id)
  ) {
    throw new BillingSafetyError(
      "BILLING_RENEWAL_CHANGED",
      "The subscription renewed or changed. Review a fresh plan-change preview.",
    );
  }
  if (
    typeof quote.prorationDate !== "number" ||
    quote.prorationDate < (before.current_period_start ?? 0) ||
    quote.prorationDate >= before.current_period_end
  ) {
    throw new BillingSafetyError(
      "BILLING_PREVIEW_STALE",
      "The preview proration date is outside the current billing period. Review a fresh preview.",
    );
  }

  const currentPrice = before.price.id;
  if (currentPrice !== op.previous_price_id && currentPrice !== op.target_price_id) {
    throw new BillingSafetyError(
      "BILLING_PLAN_CHANGED",
      "The subscription changed; billing review is required.",
    );
  }
  if (
    currentPrice === op.target_price_id &&
    sub.metadata?.mpmPlanChangeOperation !== op.operation_id
  ) {
    throw new BillingSafetyError(
      "BILLING_PLAN_CHANGED",
      "The requested change cannot be attributed safely.",
    );
  }

  const isUpgrade = quote.changeType === "upgrade";
  if (!isUpgrade && currentPrice !== op.target_price_id) {
    await assertCurrentPeriodPaidForDowngrade(input.stripe, sub);
  }

  const claimed = await input.pool.query(
    `UPDATE billing_plan_change_operations SET state='applying'
     WHERE operation_id=$1 AND ((state='pending' AND expires_at>now()) OR state='applying')
     AND created_at>now()-interval '23 hours' RETURNING operation_id`,
    [op.operation_id],
  );
  if (claimed.rowCount !== 1) {
    const latest = await input.pool.query(
      "SELECT state FROM billing_plan_change_operations WHERE operation_id=$1",
      [op.operation_id],
    );
    if (latest.rows[0]?.state === "applied") {
      return {
        applied: true,
        subscriptionId: sub.id,
        targetPlanKey: op.target_plan_key as string,
        changeType: quote.changeType,
        amountDueNow: quote.amountDueNow,
        creditToNextInvoice: quote.creditToNextInvoice,
        monthlyAmount: quote.monthlyAmount,
        currency: quote.currency,
        nextRenewalAt: quote.nextRenewalAt,
      };
    }
    throw new BillingSafetyError("BILLING_PLAN_CHANGE_EXPIRED", "Review a fresh plan-change preview.");
  }

  if (currentPrice !== op.target_price_id) {
    try {
      await input.stripe.subscriptions.update(
        sub.id,
        {
          items: [{ id: before.id, price: op.target_price_id, quantity: 1 }],
          proration_behavior: isUpgrade ? "always_invoice" : "create_prorations",
          proration_date: quote.prorationDate,
          billing_cycle_anchor: "unchanged",
          payment_behavior: "error_if_incomplete",
          metadata: {
            ...sub.metadata,
            sku: op.target_plan_key,
            mpmPlanChangeOperation: op.operation_id,
          },
        },
        { idempotencyKey: `mpm-plan-change:${authority.accountId}:${op.operation_id}` },
      );
    } catch (providerErr: any) {
      const classifiedPaymentError = classifyStripePaymentError(providerErr);
      if (classifiedPaymentError) {
        // Verify Stripe kept the subscription intact on the previous paid price.
        try {
          const intact = await input.stripe.subscriptions.retrieve(sub.id);
          const intactPrice = intact.items.data[0]?.price.id;
          if (
            intact.id === sub.id &&
            intact.status === "active" &&
            !intact.pending_update &&
            intactPrice === op.previous_price_id
          ) {
            await input.pool.query(
              "UPDATE billing_plan_change_operations SET state='expired' WHERE operation_id=$1 AND state='applying'",
              [op.operation_id],
            );
            throw classifiedPaymentError;
          }
        } catch (verifyErr) {
          if (verifyErr === classifiedPaymentError) throw verifyErr;
        }
        await input.pool.query(
          "UPDATE billing_plan_change_operations SET state='review_required' WHERE operation_id=$1 AND state='applying'",
          [op.operation_id],
        );
        throw new BillingSafetyError(
          "BILLING_PLAN_CHANGE_UNVERIFIED",
          "The plan change needs provider verification. Do not check out again.",
        );
      }
      throw providerErr;
    }
  }

  const after = await input.stripe.subscriptions.retrieve(sub.id);
  const afterItem = after.items.data[0];
  if (
    after.id !== sub.id ||
    after.status !== "active" ||
    after.pending_update ||
    afterItem?.price.id !== op.target_price_id ||
    after.metadata?.mpmPlanChangeOperation !== op.operation_id ||
    afterItem?.current_period_end !== quote.nextRenewalAt ||
    after.billing_cycle_anchor !== quote.billingCycleAnchor ||
    after.livemode !== authority.livemode ||
    (typeof after.customer === "string" ? after.customer : after.customer.id) !== input.customerId
  ) {
    await input.pool.query(
      "UPDATE billing_plan_change_operations SET state='review_required' WHERE operation_id=$1 AND state='applying'",
      [op.operation_id],
    );
    throw new BillingSafetyError(
      "BILLING_PLAN_CHANGE_UNVERIFIED",
      "The plan change needs provider verification. Do not check out again.",
    );
  }

  // Founder-approved policy: verify successful upgrade payment before granting upgraded access.
  if (isUpgrade) {
    const latestInvoice = await resolveLatestInvoice(input.stripe, after);
    if (!latestInvoice || latestInvoice.status !== "paid") {
      await input.pool.query(
        "UPDATE billing_plan_change_operations SET state='review_required' WHERE operation_id=$1 AND state='applying'",
        [op.operation_id],
      );
      throw new BillingSafetyError(
        "BILLING_UPGRADE_PAYMENT_UNVERIFIED",
        "Upgrade payment has not been verified yet. Upgraded access has not been granted.",
        409,
      );
    }
  }

  await input.pool.query(
    "UPDATE billing_plan_change_operations SET state='applied' WHERE operation_id=$1",
    [op.operation_id],
  );
  return {
    applied: true,
    subscriptionId: sub.id,
    targetPlanKey: op.target_plan_key as string,
    changeType: quote.changeType,
    amountDueNow: quote.amountDueNow,
    creditToNextInvoice: quote.creditToNextInvoice,
    monthlyAmount: quote.monthlyAmount,
    currency: quote.currency,
    nextRenewalAt: quote.nextRenewalAt,
  };
}

/**
 * Cancels a verified Personal/Family subscription at period end (`cancel_at_period_end: true`).
 * Stops future renewal charges while preserving paid access through the current paid period,
 * and preserves the customer account, saved information, and historical data.
 */
export async function cancelPersonalSubscriptionAtPeriodEnd(
  input: PlanChangeInput & { acceptedCancellation: boolean },
) {
  if (!input.acceptedCancellation) {
    throw new BillingSafetyError(
      "BILLING_CONSENT_REQUIRED",
      "Confirm cancellation before stopping future renewal charges.",
      400,
    );
  }
  const authority = await providerAuthority(input.stripe);
  const sub = await currentSubscription(input, authority, { allowCancelAtPeriodEnd: true });
  const item = sub.items.data[0];

  if (sub.cancel_at_period_end) {
    return {
      canceledAtPeriodEnd: true,
      alreadyScheduled: true,
      subscriptionId: sub.id,
      accessThroughAt: item.current_period_end,
    };
  }

  await input.stripe.subscriptions.update(
    sub.id,
    {
      cancel_at_period_end: true,
      metadata: {
        ...sub.metadata,
        mpmCancelAtPeriodEndRequestedBy: input.ownerUserId,
      },
    },
    {
      idempotencyKey: `mpm-personal-cancel-pe:${authority.accountId}:${sub.id}:${item.current_period_end}`,
    },
  );

  const after = await input.stripe.subscriptions.retrieve(sub.id);
  const afterItem = after.items.data[0];
  if (
    after.id !== sub.id ||
    after.status !== "active" ||
    after.cancel_at_period_end !== true ||
    afterItem?.current_period_end !== item.current_period_end ||
    after.livemode !== authority.livemode ||
    (typeof after.customer === "string" ? after.customer : after.customer.id) !== input.customerId
  ) {
    throw new BillingSafetyError(
      "BILLING_CANCEL_UNVERIFIED",
      "Cancellation could not be verified with the billing provider. Please review billing settings.",
      409,
    );
  }

  return {
    canceledAtPeriodEnd: true,
    alreadyScheduled: false,
    subscriptionId: sub.id,
    accessThroughAt: afterItem.current_period_end,
  };
}
