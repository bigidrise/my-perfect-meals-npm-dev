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
  periodStart: number;
  nextRenewalAt: number;
  billingCycleAnchor: number;
  subscriptionId: string;
  previousPriceId: string;
  targetPriceId: string;
  priorLatestInvoiceId: string | null;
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

function invoiceIdOf(latest: string | Stripe.Invoice | null | undefined): string | null {
  if (!latest) return null;
  return typeof latest === "string" ? latest : latest.id;
}

function invoiceCustomerId(invoice: Stripe.Invoice): string | null {
  const c = invoice.customer;
  if (!c) return null;
  return typeof c === "string" ? c : c.id;
}

function invoiceLinePriceId(line: Stripe.InvoiceLineItem): string | null {
  const pricingPrice = (line as any).pricing?.price_details?.price;
  if (typeof pricingPrice === "string" && pricingPrice) return pricingPrice;
  if (pricingPrice && typeof pricingPrice === "object" && typeof pricingPrice.id === "string") {
    return pricingPrice.id;
  }
  const legacyPrice = (line as any).price;
  if (typeof legacyPrice === "string" && legacyPrice) return legacyPrice;
  if (legacyPrice && typeof legacyPrice === "object" && typeof legacyPrice.id === "string") {
    return legacyPrice.id;
  }
  return null;
}

function isInvoiceLineProration(line: Stripe.InvoiceLineItem): boolean {
  return (
    line.parent?.subscription_item_details?.proration === true ||
    (line as any).proration === true
  );
}

/**
 * Collects all line items from a Stripe Invoice (including pagination when
 * `lines.has_more === true`). Fails closed if pagination evidence is incomplete
 * rather than silently substituting zero.
 */
async function collectAllInvoiceLines(
  stripe: Stripe,
  invoice: Stripe.Invoice,
): Promise<Stripe.InvoiceLineItem[]> {
  const initial = invoice.lines?.data ?? [];
  if (!invoice.lines?.has_more) {
    return initial;
  }
  const invoiceId = invoice.id;
  const listLinesFn = (stripe.invoices as any)?.listLines;
  if (!invoiceId || typeof listLinesFn !== "function") {
    throw new BillingSafetyError(
      "BILLING_PREVIEW_INCOMPLETE",
      "Billing preview evidence was incomplete. Billing review is required.",
      409,
    );
  }
  const all = [...initial];
  let startingAfter = all[all.length - 1]?.id;
  let pages = 0;
  while (startingAfter && pages < 20) {
    pages += 1;
    const page = await listLinesFn.call(stripe.invoices, invoiceId, {
      limit: 100,
      starting_after: startingAfter,
    });
    const batch: Stripe.InvoiceLineItem[] = page?.data ?? [];
    all.push(...batch);
    if (!page?.has_more || batch.length === 0) {
      return all;
    }
    startingAfter = batch[batch.length - 1]?.id;
  }
  throw new BillingSafetyError(
    "BILLING_PREVIEW_INCOMPLETE",
    "Billing preview line items exceeded safe verification bounds.",
    409,
  );
}

function lineNetAmountWithDiscountsAndTax(line: Stripe.InvoiceLineItem): number {
  const base = typeof line.amount === "number" ? line.amount : 0;
  const discountSum = ((line as any).discount_amounts ?? []).reduce(
    (acc: number, d: any) => acc + (typeof d?.amount === "number" ? d.amount : 0),
    0,
  );
  // Stripe's line.amount is pre-discount; discount_amounts are positive for positive lines
  // and negative for credit/proration lines. Subtracting discountSum yields net pre-tax.
  const taxSum = (
    ((line as any).taxes ?? (line as any).tax_amounts ?? []) as Array<any>
  ).reduce(
    (acc: number, t: any) =>
      t?.taxability_reason === "not_collecting" || t?.inclusive === true
        ? acc
        : acc + (typeof t?.amount === "number" ? t.amount : 0),
    0,
  );
  return base - discountSum + taxSum;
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
 * Verifies payment evidence for the applicable subscription item and current
 * billing period before allowing a downgrade credit.
 * - Blocks credits if any open/uncollectible invoice exists for the subscription.
 * - Verifies paid invoice evidence for the current billing period and subscription
 *   item (accounting for previous plan changes, legitimate discounts, and applied
 *   customer credits), blocking unpaid or $0-value periods.
 * - Prevents duplicate downgrade credits for the same subscription, prior price,
 *   and billing period.
 */
async function assertCurrentPeriodPaidForDowngrade(
  stripe: Stripe,
  pool: Pool,
  subscription: Stripe.Subscription,
  input: {
    ownerUserId: string;
    customerId: string;
    accountId: string;
    livemode: boolean;
    previousPriceId: string;
    periodStart: number;
    periodEnd: number;
  },
): Promise<{ verifiedPaidPeriodValue: number }> {
  const item = subscription.items.data[0];

  // 1. Collect candidate invoices for this subscription (prefer invoices.list when available).
  let subInvoices: Stripe.Invoice[] = [];
  const listFn = (stripe.invoices as any)?.list;
  if (typeof listFn === "function") {
    const listed = await listFn.call(stripe.invoices, {
      subscription: subscription.id,
      customer: input.customerId,
      limit: 25,
    });
    if (Array.isArray(listed?.data)) {
      subInvoices = listed.data;
    }
  }
  if (subInvoices.length === 0) {
    const latest = await resolveLatestInvoice(stripe, subscription);
    if (latest) subInvoices = [latest];
  }

  // 2. Any open or uncollectible invoice on this subscription blocks downgrade credits.
  const hasUnpaidInvoice = subInvoices.some(
    (inv) =>
      (inv.status === "open" || inv.status === "uncollectible") &&
      (inv.amount_remaining ?? inv.amount_due ?? inv.total ?? 0) > 0,
  );
  if (hasUnpaidInvoice) {
    throw new BillingSafetyError(
      "BILLING_UNPAID_PERIOD_CREDIT_BLOCKED",
      "Downgrade credits are only available after all current billing period invoices are paid.",
      409,
    );
  }

  // 3. Verify positive paid value (cash paid or verified prior credit balance applied)
  // for this subscription & current billing period.
  let verifiedPaidPeriodValue = 0;
  for (const inv of subInvoices) {
    if (inv.status !== "paid") continue;
    if (typeof inv.livemode === "boolean" && inv.livemode !== input.livemode) continue;
    const invCustomer = invoiceCustomerId(inv);
    if (invCustomer && invCustomer !== input.customerId) continue;
    const invSub = extractInvoiceSubscriptionId(inv);
    if (invSub && invSub !== subscription.id) continue;

    const lines = await collectAllInvoiceLines(stripe, inv);
    const hasLineMetadata = lines.length > 0;
    const matchesCurrentPeriod =
      !hasLineMetadata ||
      lines.some((line) => {
        const lineSubItem = line.parent?.subscription_item_details?.subscription_item;
        const linePrice = invoiceLinePriceId(line);
        const itemMatches =
          (!lineSubItem || lineSubItem === item.id) &&
          (!linePrice || linePrice === input.previousPriceId || isInvoiceLineProration(line));
        const pStart = line.period?.start;
        const pEnd = line.period?.end;
        const periodMatches =
          typeof pStart !== "number" ||
          typeof pEnd !== "number" ||
          (pEnd > input.periodStart && pStart < input.periodEnd);
        return itemMatches && periodMatches;
      });

    if (!matchesCurrentPeriod) continue;

    const cashPaid = Math.max(0, inv.amount_paid ?? 0);
    // Legitimate prior credit balance applied to settle a positive invoice total counts
    // as paid value for this period, whereas a 100%-free $0 total does not.
    const creditApplied =
      (inv.total ?? 0) > 0 && (inv.starting_balance ?? 0) < 0
        ? Math.min(inv.total ?? 0, Math.abs(inv.starting_balance ?? 0))
        : 0;
    verifiedPaidPeriodValue += cashPaid + creditApplied;
  }

  if (verifiedPaidPeriodValue <= 0) {
    throw new BillingSafetyError(
      "BILLING_UNPAID_PERIOD_CREDIT_BLOCKED",
      "Downgrade credits are only available after the current billing period has been paid.",
      409,
    );
  }

  // 4. Prevent duplicate downgrade credits for the exact same subscription, prior price, and period.
  const dupCheck = await pool.query(
    `SELECT operation_id, quote FROM billing_plan_change_operations
     WHERE owner_user_id=$1 AND subscription_id=$2 AND account_id=$3 AND livemode=$4
       AND state='applied' AND previous_price_id=$5`,
    [input.ownerUserId, subscription.id, input.accountId, input.livemode, input.previousPriceId],
  );
  for (const row of dupCheck.rows ?? []) {
    const prevQuote = row.quote as Partial<PersonalPlanChangeQuote> | undefined;
    if (
      prevQuote?.changeType === "downgrade" &&
      prevQuote?.nextRenewalAt === input.periodEnd &&
      (prevQuote?.creditToNextInvoice ?? 0) > 0
    ) {
      throw new BillingSafetyError(
        "BILLING_DUPLICATE_CREDIT_BLOCKED",
        "A downgrade credit has already been issued for this billing period.",
        409,
      );
    }
  }

  return { verifiedPaidPeriodValue };
}

async function extractPreviewAmounts(
  stripe: Stripe,
  previewInvoice: Stripe.Invoice,
  changeType: PlanChangeType,
  expectedCurrency: string,
): Promise<{ amountDueNow: number; creditToNextInvoice: number }> {
  if (
    previewInvoice.currency &&
    previewInvoice.currency.toLowerCase() !== expectedCurrency.toLowerCase()
  ) {
    throw new BillingSafetyError(
      "BILLING_PREVIEW_INCOMPLETE",
      "Preview currency did not match the subscription currency.",
      409,
    );
  }

  const lines = await collectAllInvoiceLines(stripe, previewInvoice);

  if (changeType === "upgrade") {
    if (typeof previewInvoice.amount_due !== "number") {
      throw new BillingSafetyError(
        "BILLING_PREVIEW_INCOMPLETE",
        "Stripe upgrade preview did not include an authoritative amount due.",
        409,
      );
    }
    return {
      amountDueNow: Math.max(0, previewInvoice.amount_due),
      creditToNextInvoice: 0,
    };
  }

  // For downgrades with proration_behavior: "create_prorations", validate complete
  // Stripe proration line evidence including tax and discount treatment.
  let netProration = 0;
  let foundProrationLine = false;
  for (const line of lines) {
    if (isInvoiceLineProration(line)) {
      if (typeof line.amount !== "number") {
        throw new BillingSafetyError(
          "BILLING_PREVIEW_INCOMPLETE",
          "Stripe downgrade preview contained an incomplete proration line.",
          409,
        );
      }
      foundProrationLine = true;
      netProration += lineNetAmountWithDiscountsAndTax(line);
    }
  }

  if (!foundProrationLine) {
    if (typeof previewInvoice.total === "number" && previewInvoice.total < 0) {
      return {
        amountDueNow: 0,
        creditToNextInvoice: Math.abs(previewInvoice.total),
      };
    }
    throw new BillingSafetyError(
      "BILLING_PREVIEW_INCOMPLETE",
      "Stripe downgrade preview did not include proration credit evidence.",
      409,
    );
  }

  return {
    amountDueNow: 0,
    creditToNextInvoice: netProration < 0 ? Math.abs(netProration) : 0,
  };
}

/**
 * Verifies the exact Stripe invoice created by this specific upgrade operation:
 * - Never accepts a previously paid invoice (`priorLatestInvoiceId`).
 * - Verifies subscription identity, customer identity, livemode, currency,
 *   paid status, target price + proration evidence, and authorized payment amount.
 * - Supports legitimate $0 upgrades from verified credits or discounts.
 */
async function verifyUpgradeInvoiceEvidence(params: {
  stripe: Stripe;
  afterSubscription: Stripe.Subscription;
  expectedCustomerId: string;
  expectedLivemode: boolean;
  quote: PersonalPlanChangeQuote;
  targetPriceId: string;
}): Promise<Stripe.Invoice> {
  const { stripe, afterSubscription, expectedCustomerId, expectedLivemode, quote, targetPriceId } =
    params;
  const latestInvoice = await resolveLatestInvoice(stripe, afterSubscription);
  if (!latestInvoice) {
    throw new BillingSafetyError(
      "BILLING_UPGRADE_PAYMENT_UNVERIFIED",
      "Upgrade payment invoice could not be retrieved. Upgraded access has not been granted.",
      409,
    );
  }

  // A previously paid invoice must NEVER satisfy verification for a new upgrade.
  if (quote.priorLatestInvoiceId && latestInvoice.id === quote.priorLatestInvoiceId) {
    throw new BillingSafetyError(
      "BILLING_UPGRADE_PAYMENT_UNVERIFIED",
      "No new upgrade invoice was created by Stripe. Upgraded access has not been granted.",
      409,
    );
  }

  const invSubId = extractInvoiceSubscriptionId(latestInvoice);
  const invCustomerId = invoiceCustomerId(latestInvoice);
  if (
    (invSubId && invSubId !== afterSubscription.id) ||
    (invCustomerId && invCustomerId !== expectedCustomerId) ||
    (typeof latestInvoice.livemode === "boolean" && latestInvoice.livemode !== expectedLivemode) ||
    (latestInvoice.currency &&
      latestInvoice.currency.toLowerCase() !== quote.currency.toLowerCase()) ||
    latestInvoice.status !== "paid" ||
    (latestInvoice.amount_remaining ?? 0) !== 0
  ) {
    throw new BillingSafetyError(
      "BILLING_UPGRADE_PAYMENT_UNVERIFIED",
      "Upgrade payment evidence did not match the authorized subscription upgrade.",
      409,
    );
  }

  // Verify proration + target price evidence when line items are present on the invoice.
  const lines = await collectAllInvoiceLines(stripe, latestInvoice);
  if (lines.length > 0) {
    const hasTargetProration = lines.some(
      (line) => isInvoiceLineProration(line) && invoiceLinePriceId(line) === targetPriceId,
    );
    if (!hasTargetProration) {
      throw new BillingSafetyError(
        "BILLING_UPGRADE_PAYMENT_UNVERIFIED",
        "Upgrade invoice did not contain verified proration evidence for the target plan.",
        409,
      );
    }
  }

  // Verify authorized payment amount vs legitimate $0 credit/discount upgrades.
  if (quote.amountDueNow > 0) {
    const paidAmount = latestInvoice.amount_paid ?? 0;
    const creditApplied =
      (latestInvoice.starting_balance ?? 0) < 0 ? Math.abs(latestInvoice.starting_balance ?? 0) : 0;
    if (paidAmount !== quote.amountDueNow && paidAmount + creditApplied < quote.amountDueNow) {
      throw new BillingSafetyError(
        "BILLING_UPGRADE_PAYMENT_UNVERIFIED",
        "Upgrade invoice payment amount did not match the authorized prorated charge.",
        409,
      );
    }
  } else {
    // Legitimate $0 upgrade resulting from verified credits or discounts.
    const hasVerifiedZeroSettlement =
      (latestInvoice.amount_due ?? 0) === 0 &&
      ((latestInvoice.total ?? 0) <= 0 ||
        ((latestInvoice as any).total_discount_amounts?.length ?? 0) > 0 ||
        (latestInvoice.starting_balance ?? 0) < 0 ||
        (latestInvoice.amount_paid ?? 0) === 0);
    if (!hasVerifiedZeroSettlement) {
      throw new BillingSafetyError(
        "BILLING_UPGRADE_PAYMENT_UNVERIFIED",
        "Zero-dollar upgrade settlement could not be verified.",
        409,
      );
    }
  }

  return latestInvoice;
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

  const nowUnix = Math.floor(Date.now() / 1000);
  const periodStart = before.current_period_start ?? nowUnix;
  const periodEnd = before.current_period_end;
  const prorationDate = Math.max(periodStart, Math.min(nowUnix, periodEnd - 1));
  const prorationBehavior: "always_invoice" | "create_prorations" =
    changeType === "upgrade" ? "always_invoice" : "create_prorations";

  if (changeType === "downgrade") {
    await assertCurrentPeriodPaidForDowngrade(input.stripe, input.pool, sub, {
      ownerUserId: input.ownerUserId,
      customerId: input.customerId,
      accountId: authority.accountId,
      livemode: authority.livemode,
      previousPriceId: priorPrice.id,
      periodStart,
      periodEnd,
    });
  }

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

  const { amountDueNow, creditToNextInvoice } = await extractPreviewAmounts(
    input.stripe,
    previewInvoice,
    changeType,
    price.currency,
  );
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
    periodStart,
    nextRenewalAt: periodEnd,
    billingCycleAnchor: sub.billing_cycle_anchor,
    subscriptionId: sub.id,
    previousPriceId: priorPrice.id,
    targetPriceId: price.id,
    priorLatestInvoiceId: invoiceIdOf(sub.latest_invoice),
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
      alreadyApplied: true,
      operationId: op.operation_id as string,
      verifiedAt: new Date(op.created_at),
      subscription: null as Stripe.Subscription | null,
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
    await assertCurrentPeriodPaidForDowngrade(input.stripe, input.pool, sub, {
      ownerUserId: input.ownerUserId,
      customerId: input.customerId,
      accountId: authority.accountId,
      livemode: authority.livemode,
      previousPriceId: op.previous_price_id,
      periodStart: before.current_period_start ?? quote.periodStart ?? 0,
      periodEnd: before.current_period_end,
    });
  }

  // Revalidate the Stripe preview quote immediately before mutation.
  // If financial terms changed since preview, expire this operation and require fresh consent.
  if (currentPrice !== op.target_price_id) {
    const freshPreview = await input.stripe.invoices.createPreview({
      customer: input.customerId,
      subscription: sub.id,
      subscription_details: {
        items: [{ id: before.id, price: op.target_price_id, quantity: 1 }],
        proration_behavior: isUpgrade ? "always_invoice" : "create_prorations",
        proration_date: quote.prorationDate,
        billing_cycle_anchor: "unchanged",
      },
    });
    const freshAmounts = await extractPreviewAmounts(
      input.stripe,
      freshPreview,
      quote.changeType,
      quote.currency,
    );
    if (
      freshAmounts.amountDueNow !== quote.amountDueNow ||
      freshAmounts.creditToNextInvoice !== quote.creditToNextInvoice
    ) {
      await input.pool.query(
        "UPDATE billing_plan_change_operations SET state='expired' WHERE operation_id=$1 AND state='pending'",
        [op.operation_id],
      );
      throw new BillingSafetyError(
        "BILLING_QUOTE_CHANGED",
        "The prorated amount changed since your preview. Review a fresh preview before confirming.",
        409,
      );
    }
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
        alreadyApplied: true,
        operationId: op.operation_id as string,
        verifiedAt: new Date(op.created_at),
        subscription: null as Stripe.Subscription | null,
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

  // Founder-approved policy: verify the exact upgrade invoice before granting upgraded access.
  if (isUpgrade) {
    try {
      await verifyUpgradeInvoiceEvidence({
        stripe: input.stripe,
        afterSubscription: after,
        expectedCustomerId: input.customerId,
        expectedLivemode: authority.livemode,
        quote,
        targetPriceId: op.target_price_id,
      });
    } catch (verifyErr) {
      await input.pool.query(
        "UPDATE billing_plan_change_operations SET state='review_required' WHERE operation_id=$1 AND state='applying'",
        [op.operation_id],
      );
      throw verifyErr;
    }
  }

  const verifiedAt = new Date();
  await input.pool.query(
    "UPDATE billing_plan_change_operations SET state='applied' WHERE operation_id=$1",
    [op.operation_id],
  );
  return {
    applied: true,
    alreadyApplied: false,
    operationId: op.operation_id as string,
    verifiedAt,
    subscription: after,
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
 * Coordinates with open/in-flight plan-change operations via the existing advisory lock
 * and operation table so cancellation never races with an active upgrade/downgrade.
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
  const key = subjectKey({ kind: "personal", ownerUserId: input.ownerUserId });

  // Coordinate against in-flight or unresolved plan-change operations before touching Stripe.
  const lockClient = await input.pool.connect();
  try {
    await lockClient.query("BEGIN");
    await lockClient.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [
      `mpm-plan-change:${authority.accountId}:${authority.livemode}:${key}`,
    ]);
    await lockClient.query(
      `UPDATE billing_plan_change_operations SET state='expired'
       WHERE subject_key=$1 AND account_id=$2 AND livemode=$3 AND state='pending' AND expires_at<now()`,
      [key, authority.accountId, authority.livemode],
    );
    const { rows: activeOps } = await lockClient.query(
      `SELECT operation_id, state FROM billing_plan_change_operations
       WHERE subject_key=$1 AND account_id=$2 AND livemode=$3
         AND state IN ('applying','review_required')`,
      [key, authority.accountId, authority.livemode],
    );
    if (activeOps.length > 0) {
      throw new BillingSafetyError(
        "BILLING_PLAN_CHANGE_PENDING",
        "Another billing operation is in progress or needs verification before cancellation can proceed.",
        409,
      );
    }
    await lockClient.query("COMMIT");
  } catch (err) {
    await lockClient.query("ROLLBACK");
    throw err;
  } finally {
    lockClient.release();
  }

  const sub = await currentSubscription(input, authority, { allowCancelAtPeriodEnd: true });
  const item = sub.items.data[0];

  if (sub.cancel_at_period_end) {
    return {
      canceledAtPeriodEnd: true,
      alreadyScheduled: true,
      subscription: sub,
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

  // Expire any stale pending plan-change previews now that cancellation is active.
  await input.pool.query(
    `UPDATE billing_plan_change_operations SET state='expired'
     WHERE subject_key=$1 AND account_id=$2 AND livemode=$3 AND state='pending'`,
    [key, authority.accountId, authority.livemode],
  );

  return {
    canceledAtPeriodEnd: true,
    alreadyScheduled: false,
    subscription: after,
    subscriptionId: sub.id,
    accessThroughAt: afterItem.current_period_end,
  };
}
