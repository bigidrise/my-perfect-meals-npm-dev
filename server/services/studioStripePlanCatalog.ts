import type Stripe from "stripe";
import type { CheckoutLookupKey } from "@shared/planFeatures";
import { getTrustedCheckoutPlan, planFromSubscription, type TrustedStripePlan } from "./stripePlanCatalog";

export type StudioWorkspaceType = "studio" | "clinic";

export interface ProfessionalStudioPlanSpec {
  readonly planLookupKey: CheckoutLookupKey;
  readonly studioType: StudioWorkspaceType;
  readonly clientCapacity: number;
  readonly isDefaultEntryPlan: boolean;
}

/**
 * Authoritative server-owned professional Studio/Clinic subscription catalog.
 * Maps every approved professional SKU to its exact Studio type and purchased
 * client/patient capacity.
 */
export const PROFESSIONAL_STUDIO_PLAN_CATALOG: readonly ProfessionalStudioPlanSpec[] = [
  { planLookupKey: "mpm_trainer_5", studioType: "studio", clientCapacity: 5, isDefaultEntryPlan: true },
  { planLookupKey: "mpm_trainer_10", studioType: "studio", clientCapacity: 10, isDefaultEntryPlan: false },
  { planLookupKey: "mpm_trainer_25", studioType: "studio", clientCapacity: 25, isDefaultEntryPlan: false },
  { planLookupKey: "mpm_trainer_50", studioType: "studio", clientCapacity: 50, isDefaultEntryPlan: false },
  { planLookupKey: "mpm_physician_50", studioType: "clinic", clientCapacity: 50, isDefaultEntryPlan: true },
  { planLookupKey: "mpm_physician_150", studioType: "clinic", clientCapacity: 150, isDefaultEntryPlan: false },
];

export function isApprovedStudioPlanForType(
  planLookupKey: string | null | undefined,
  studioType: string | null | undefined,
): boolean {
  if (!planLookupKey || (studioType !== "studio" && studioType !== "clinic")) {
    return false;
  }
  return PROFESSIONAL_STUDIO_PLAN_CATALOG.some(
    (entry) => entry.planLookupKey === planLookupKey && entry.studioType === studioType,
  );
}

export function getStudioClientCapacityForPlan(
  planLookupKey: string | null | undefined,
): number | null {
  if (!planLookupKey) return null;
  const spec = PROFESSIONAL_STUDIO_PLAN_CATALOG.find(
    (entry) => entry.planLookupKey === planLookupKey,
  );
  return spec ? spec.clientCapacity : null;
}

/**
 * Selects a current checkout price from the server-owned professional catalog.
 * - When `requestedPlanLookupKey` is omitted, selects the default entry-level tier
 *   for the Studio type (`mpm_trainer_5` for studio, `mpm_physician_50` for clinic).
 * - When `requestedPlanLookupKey` is provided, strictly validates that it is an
 *   approved SKU for that exact Studio type.
 * - Always resolves via `getTrustedCheckoutPlan` so historical prices are NEVER
 *   selectable for new checkout.
 */
export function getTrustedStudioPlan(
  studioType: string,
  requestedPlanLookupKey?: string | null,
): TrustedStripePlan | null {
  if (studioType !== "studio" && studioType !== "clinic") return null;

  const trimmedRequest = requestedPlanLookupKey?.trim();
  const key = trimmedRequest
    ? isApprovedStudioPlanForType(trimmedRequest, studioType)
      ? trimmedRequest
      : null
    : PROFESSIONAL_STUDIO_PLAN_CATALOG.find(
        (entry) => entry.studioType === studioType && entry.isDefaultEntryPlan,
      )?.planLookupKey ?? null;

  return key ? getTrustedCheckoutPlan(key) : null;
}

/**
 * Verifies an existing purchased Studio/Clinic Stripe subscription against ALL
 * approved professional SKUs for `studioType` (including mode-matched historical
 * Stripe prices via `planFromSubscription`). Never substitutes the entry-level SKU.
 */
export function resolveTrustedStudioSubscription(
  subscription: Stripe.Subscription,
  studioType: string,
): TrustedStripePlan | null {
  if (studioType !== "studio" && studioType !== "clinic") return null;
  const actual = planFromSubscription(subscription, subscription.metadata?.sku);
  if (!actual) return null;
  return isApprovedStudioPlanForType(actual.planLookupKey, studioType) ? actual : null;
}

export function hasStudioBillingMetadata(metadata: Record<string, string> | null | undefined): boolean {
  return Boolean(
    metadata?.serviceType === "studio" ||
    metadata?.subscriptionType === "studio" ||
    metadata?.studioId,
  );
}