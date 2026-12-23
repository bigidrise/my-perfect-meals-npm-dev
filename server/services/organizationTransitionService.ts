/**
 * Organization Cancellation & Membership Transition Evaluator (Priority 3)
 *
 * Single source of truth for computing what happens to an owner's membership
 * when a specific paid organization ends at `paidThrough` — used both for:
 *   1. Pre-cancellation confirmation previews in `OrganizationAccessCard`, and
 *   2. Transition-time re-evaluation before any scheduled Pro continuation bills,
 *      preventing duplicate billing or unintended downgrades.
 *
 * Reuses existing `planFeatures` and `effectiveAccess` rules; zero parallel billing state.
 */
import { getTierForLookupKey, type PlanTier } from "../../shared/planFeatures";
import type {
  ContinuingMembershipOption,
  OrganizationCancellationPreview,
  OrganizationPostCancellationOutcome,
} from "../../shared/serviceBilling";

export const PRO_CONTINUATION_PLAN_KEY = "mpm_premium" as const;
export const PRO_CONTINUATION_MONTHLY_PRICE_USD = 29.99 as const;
export const ESSENTIAL_CONTINUATION_PLAN_KEY = "mpm_basic" as const;
export const ESSENTIAL_CONTINUATION_MONTHLY_PRICE_USD = 19.99 as const;
export const CONTINUATION_PLAN_PRICES_USD: Record<"mpm_premium" | "mpm_basic", number> = {
  mpm_premium: PRO_CONTINUATION_MONTHLY_PRICE_USD,
  mpm_basic: ESSENTIAL_CONTINUATION_MONTHLY_PRICE_USD,
};
export const CONTINUATION_PLAN_PRICES_CENTS: Record<"mpm_premium" | "mpm_basic", number> = {
  mpm_premium: 2999,
  mpm_basic: 1999,
};
export const PRO_CONTINUATION_CONSENT_VERSION = "org_pro_continuation_v1" as const;
export const PRO_PAYMENT_ACTION_REQUIRED_NOTICE = "pro_continuation_payment_failed" as const;

export function buildContinuingMembershipOptions(
  paidThrough: string | null,
  existingPersonalTier: PlanTier,
): ContinuingMembershipOption[] {
  return [
    {
      planLookupKey: "mpm_premium",
      planLabel: "Pro",
      monthlyPriceUsd: PRO_CONTINUATION_MONTHLY_PRICE_USD,
      recommended: true,
      requiresSeparatePaymentAuthorization: existingPersonalTier !== "basic",
      affiliateMinimumPersonalTier: true,
      billingStartDate: paidThrough,
    },
    {
      planLookupKey: "mpm_basic",
      planLabel: "Essential",
      monthlyPriceUsd: ESSENTIAL_CONTINUATION_MONTHLY_PRICE_USD,
      recommended: false,
      requiresSeparatePaymentAuthorization: existingPersonalTier !== "basic",
      affiliateMinimumPersonalTier: false,
      billingStartDate: paidThrough,
    },
    {
      planLookupKey: "free",
      planLabel: "Free",
      monthlyPriceUsd: 0,
      recommended: false,
      requiresSeparatePaymentAuthorization: false,
      affiliateMinimumPersonalTier: false,
      billingStartDate: paidThrough,
    },
  ];
}

export function computeDaysRemaining(
  paidThrough: string | null | undefined,
  now: Date = new Date(),
): number | null {
  if (!paidThrough) return null;
  const targetMs = new Date(paidThrough).getTime();
  if (!Number.isFinite(targetMs)) return null;
  const diffMs = targetMs - now.getTime();
  if (diffMs <= 0) return 0;
  return Math.ceil(diffMs / (24 * 60 * 60 * 1000));
}

export interface TransitionEvaluationInput {
  targetBusinessId: string;
  paidThrough: string | null;
  /** Other active paid organizations owned by the same user (excluding targetBusinessId). */
  otherActivePaidOrganizationsCount: number;
  /** Whether the user independently owns a verified paid Studio (`active` or `ending`). */
  hasIndependentPaidStudio: boolean;
  /** User's independent personal plan lookup key (personalPlanLookupKey or non-stale planLookupKey). */
  personalPlanLookupKey: string | null;
  /** Whether the target organization's renewal was reversed (`keep`) before expiry. */
  renewalReversed?: boolean;
  now?: Date;
}

export interface TransitionReevaluationDecision {
  shouldExecuteProTransition: boolean;
  reason:
    | "RENEWAL_REVERSED"
    | "OTHER_PAID_ORGANIZATION_ACTIVE"
    | "INDEPENDENT_STUDIO_ACTIVE"
    | "EXISTING_QUALIFYING_PERSONAL_PLAN"
    | "PRO_TRANSITION_ELIGIBLE_NEW_PERSONAL"
    | "PRO_TRANSITION_ELIGIBLE_IN_PLACE_UPGRADE";
  preview: OrganizationCancellationPreview;
}

/**
 * Pure, deterministic evaluator shared by both the pre-cancellation UI preview
 * and transition-time re-evaluation.
 */
export function evaluateOrganizationCancellationTransition(
  input: TransitionEvaluationInput,
): TransitionReevaluationDecision {
  const now = input.now ?? new Date();
  const daysRemaining = computeDaysRemaining(input.paidThrough, now);
  const sanitizedPersonalKey =
    input.personalPlanLookupKey &&
    input.personalPlanLookupKey !== "clinical_business_monthly"
      ? input.personalPlanLookupKey
      : null;
  const existingPersonalTier: PlanTier = getTierForLookupKey(sanitizedPersonalKey);
  const remainingPaidOrganizationsCount = Math.max(0, input.otherActivePaidOrganizationsCount);
  const hasIndependentStudio = Boolean(input.hasIndependentPaidStudio);

  let resultingOutcome: OrganizationPostCancellationOutcome;
  let reason: TransitionReevaluationDecision["reason"];
  let shouldExecuteProTransition = false;

  if (remainingPaidOrganizationsCount > 0) {
    resultingOutcome = "preserved_by_other_organization";
    reason = "OTHER_PAID_ORGANIZATION_ACTIVE";
  } else if (hasIndependentStudio) {
    resultingOutcome = "preserved_by_independent_studio";
    reason = "INDEPENDENT_STUDIO_ACTIVE";
  } else if (existingPersonalTier === "premium" || existingPersonalTier === "ultimate") {
    resultingOutcome = "preserved_by_personal_subscription";
    reason = "EXISTING_QUALIFYING_PERSONAL_PLAN";
  } else {
    resultingOutcome = "pro_continuation_eligible";
    shouldExecuteProTransition = !input.renewalReversed;
    reason = input.renewalReversed
      ? "RENEWAL_REVERSED"
      : existingPersonalTier === "basic"
        ? "PRO_TRANSITION_ELIGIBLE_IN_PLACE_UPGRADE"
        : "PRO_TRANSITION_ELIGIBLE_NEW_PERSONAL";
  }

  if (input.renewalReversed) {
    shouldExecuteProTransition = false;
    reason = "RENEWAL_REVERSED";
  }

  const existingPersonalRequiresInPlaceUpgrade =
    resultingOutcome === "pro_continuation_eligible" && existingPersonalTier === "basic";

  const preview: OrganizationCancellationPreview = {
    paidThrough: input.paidThrough,
    daysRemaining,
    currentMembershipLabel: "Organization ($44.99/mo)",
    resultingOutcome,
    remainingPaidOrganizationsCount,
    hasIndependentStudio,
    existingPersonalPlanKey: sanitizedPersonalKey,
    existingPersonalTier,
    existingPersonalRequiresInPlaceUpgrade,
    continuationOptions:
      resultingOutcome === "pro_continuation_eligible"
        ? buildContinuingMembershipOptions(input.paidThrough, existingPersonalTier)
        : [],
    proContinuationOffer:
      resultingOutcome === "pro_continuation_eligible"
        ? {
            planLookupKey: PRO_CONTINUATION_PLAN_KEY,
            planLabel: "Pro",
            monthlyPriceUsd: PRO_CONTINUATION_MONTHLY_PRICE_USD,
            billingStartDate: input.paidThrough,
            requiresSeparatePaymentAuthorization: true,
            affiliateMinimumPersonalTier: true,
          }
        : null,
  };

  return {
    shouldExecuteProTransition,
    reason,
    preview,
  };
}
