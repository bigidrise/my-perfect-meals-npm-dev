import type Stripe from "stripe";
import type { CheckoutLookupKey } from "@shared/planFeatures";
import {
  HISTORICAL_STRIPE_PRICES,
  STRIPE_KEY_MODE,
  STRIPE_PRICE_IDS,
  type HistoricalStripePriceEntry,
  type StripeKeyMode,
} from "../config/stripePrices";

export interface TrustedStripePlan {
  planLookupKey: CheckoutLookupKey;
  priceId: string;
  isHistorical?: boolean;
}

export interface StripePriceConfigurationStatus {
  configured: TrustedStripePlan[];
  historical: TrustedStripePlan[];
  missingPlanLookupKeys: CheckoutLookupKey[];
  duplicatePriceIds: Array<{
    priceId: string;
    planLookupKeys: CheckoutLookupKey[];
  }>;
  valid: boolean;
}

function configuredPlans(
  priceMap: Record<string, string> = STRIPE_PRICE_IDS,
): TrustedStripePlan[] {
  return Object.entries(priceMap)
    .filter((entry): entry is [CheckoutLookupKey, string] => Boolean(entry[1]))
    .map(([planLookupKey, priceId]) => ({ planLookupKey, priceId, isHistorical: false }));
}

function resolveMode(livemode?: boolean): StripeKeyMode {
  if (typeof livemode === "boolean") {
    return livemode ? "LIVE" : "TEST";
  }
  return STRIPE_KEY_MODE;
}

/**
 * Returns recognized historical prices strictly bounded to the active Stripe provider mode.
 * Live historical prices are NEVER recognized in TEST mode.
 */
export function historicalPlansForMode(
  mode: StripeKeyMode = STRIPE_KEY_MODE,
  entries: readonly HistoricalStripePriceEntry[] = HISTORICAL_STRIPE_PRICES,
): TrustedStripePlan[] {
  if (mode !== "LIVE" && mode !== "TEST") return [];
  return entries
    .filter((entry) => entry.mode === mode && Boolean(entry.priceId))
    .map((entry) => ({
      planLookupKey: entry.planLookupKey as CheckoutLookupKey,
      priceId: entry.priceId,
      isHistorical: true,
    }));
}

/**
 * Combines current checkout prices with mode-matched historical prices for
 * recognition of existing subscriptions, flagging any conflicting SKU mappings.
 */
export function buildRecognizedPriceRegistry(options?: {
  currentPrices?: Record<string, string>;
  historicalEntries?: readonly HistoricalStripePriceEntry[];
  livemode?: boolean;
}): {
  byPriceId: Map<string, TrustedStripePlan>;
  conflicts: Array<{ priceId: string; planLookupKeys: CheckoutLookupKey[] }>;
} {
  const current = configuredPlans(options?.currentPrices ?? STRIPE_PRICE_IDS);
  const mode = resolveMode(options?.livemode);
  const historical = historicalPlansForMode(mode, options?.historicalEntries ?? HISTORICAL_STRIPE_PRICES);

  const keysByPriceId = new Map<string, Set<CheckoutLookupKey>>();
  const primaryByPriceId = new Map<string, TrustedStripePlan>();

  for (const plan of [...current, ...historical]) {
    const keys = keysByPriceId.get(plan.priceId) ?? new Set<CheckoutLookupKey>();
    keys.add(plan.planLookupKey);
    keysByPriceId.set(plan.priceId, keys);
    // Prefer current entry over historical when the exact same priceId & SKU appear in both
    if (!primaryByPriceId.has(plan.priceId)) {
      primaryByPriceId.set(plan.priceId, plan);
    }
  }

  const conflicts: Array<{ priceId: string; planLookupKeys: CheckoutLookupKey[] }> = [];
  const byPriceId = new Map<string, TrustedStripePlan>();
  for (const [priceId, keys] of keysByPriceId.entries()) {
    if (keys.size > 1) {
      conflicts.push({ priceId, planLookupKeys: [...keys] });
    } else {
      byPriceId.set(priceId, primaryByPriceId.get(priceId)!);
    }
  }

  return { byPriceId, conflicts };
}

export function getStripePriceConfigurationStatus(): StripePriceConfigurationStatus {
  const configured = configuredPlans();
  const historical = historicalPlansForMode(STRIPE_KEY_MODE);
  const allPlanLookupKeys = Object.keys(STRIPE_PRICE_IDS) as CheckoutLookupKey[];
  const missingPlanLookupKeys = allPlanLookupKeys.filter(
    (planLookupKey) => !STRIPE_PRICE_IDS[planLookupKey],
  );
  const { conflicts: duplicatePriceIds } = buildRecognizedPriceRegistry();

  return {
    configured,
    historical,
    missingPlanLookupKeys,
    duplicatePriceIds,
    valid: duplicatePriceIds.length === 0,
  };
}

/**
 * Returns ONLY current checkout prices. Historical prices are NEVER selectable for new checkout.
 */
export function getTrustedCheckoutPlan(planLookupKey: string): TrustedStripePlan | null {
  const current = configuredPlans();
  const match = current.find((plan) => plan.planLookupKey === planLookupKey);
  if (!match) return null;
  const priceMatches = current.filter((plan) => plan.priceId === match.priceId);
  if (priceMatches.length !== 1) return null;
  // Also ensure no conflicting historical mapping exists for this checkout price ID.
  const { conflicts } = buildRecognizedPriceRegistry();
  if (conflicts.some((c) => c.priceId === match.priceId)) return null;
  return match;
}

/**
 * Resolves either a current or mode-matched historical Stripe price ID to its
 * canonical SKU. Rejects conflicting or ambiguous mappings and enforces
 * LIVE/TEST provider-mode boundaries.
 */
export function resolveTrustedStripePlan(input: {
  priceId: string | null | undefined;
  metadataSku?: string | null;
  stripeLookupKey?: string | null;
  livemode?: boolean;
  currentPrices?: Record<string, string>;
  historicalEntries?: readonly HistoricalStripePriceEntry[];
}): TrustedStripePlan | null {
  if (!input.priceId) return null;
  const { byPriceId } = buildRecognizedPriceRegistry({
    currentPrices: input.currentPrices,
    historicalEntries: input.historicalEntries,
    livemode: input.livemode,
  });
  const trusted = byPriceId.get(input.priceId);
  if (!trusted) return null;

  if (input.metadataSku && input.metadataSku !== trusted.planLookupKey) return null;
  if (
    input.stripeLookupKey
    && input.stripeLookupKey !== trusted.planLookupKey
  ) {
    return null;
  }
  return trusted;
}

export function planFromSubscription(
  subscription: Stripe.Subscription,
  metadataSku?: string | null,
): TrustedStripePlan | null {
  const price = subscription.items.data[0]?.price;
  return resolveTrustedStripePlan({
    priceId: price?.id,
    metadataSku: metadataSku ?? subscription.metadata?.sku,
    stripeLookupKey: price?.lookup_key,
    livemode: typeof subscription.livemode === "boolean" ? subscription.livemode : undefined,
  });
}
