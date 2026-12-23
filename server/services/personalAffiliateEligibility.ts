import Stripe from "stripe";
import { eq } from "drizzle-orm";
import { db } from "../db";
import { users } from "../../shared/schema";
import { getAcademyProgression } from "./academyProgression";
import { STANDARD_AFFILIATE_CAMPAIGN_TERMS } from "./organizationRewardfulPolicy";
import { planFromSubscription } from "./stripePlanCatalog";

type AcademyProgression = Awaited<ReturnType<typeof getAcademyProgression>>;

/**
 * Authoritative personal paid Pro & Clinical lookup keys reconciled against
 * `server/config/stripePrices.ts` and `server/services/stripePlanCatalog.ts`.
 *
 * Explicitly EXCLUDED:
 * - Free (`mpm_free`) and Essential/Basic (`mpm_basic*`)
 * - Paid Family plans (`mpm_family_*`) — pending founder commercial policy
 * - Internal / special access (`mpm_contributor`, `mpm_special_access`) — pending founder commercial policy
 * - Professional organization/studio capacity products (`mpm_trainer_*`, `mpm_physician_*`, `mpm_procare_*`, `clinical_business_monthly`)
 */
export const QUALIFYING_PERSONAL_AFFILIATE_PLAN_KEYS: ReadonlySet<string> = new Set([
  // Trusted Stripe catalog personal Pro & Clinical keys
  "mpm_premium",
  "mpm_ultimate",
  "mpm_guidance",
  // Legacy personal paid Pro & Clinical lookup keys retained for existing subscribers
  "mpm_premium_monthly",
  "mpm_premium_beta_monthly",
  "mpm_premium_plan_1999",
  "mpm_upgrade_monthly",
  "mpm_upgrade_beta_monthly",
  "mpm_ultimate_monthly",
  "mpm_ultimate_plan_2999",
]);

/**
 * Canonical keys returned by `planFromSubscription()` in `stripePlanCatalog.ts`
 * that represent qualifying personal paid Pro or Clinical products.
 */
export const QUALIFYING_TRUSTED_STRIPE_PERSONAL_KEYS: ReadonlySet<string> = new Set([
  "mpm_premium",
  "mpm_ultimate",
  "mpm_guidance",
]);

export const PROFESSIONAL_CAPACITY_PLAN_KEYS: ReadonlySet<string> = new Set([
  "mpm_procare_monthly",
  "mpm_procare_trainer_5",
  "mpm_procare_trainer_10",
  "mpm_procare_trainer_25",
  "mpm_procare_trainer_50",
  "mpm_procare_trainer_150",
  "mpm_trainer_5",
  "mpm_trainer_10",
  "mpm_trainer_25",
  "mpm_trainer_50",
  "mpm_physician_50",
  "mpm_physician_150",
]);

export const FAMILY_PLAN_KEYS: ReadonlySet<string> = new Set([
  "mpm_family_base",
  "mpm_family_base_monthly",
  "mpm_family_premium",
  "mpm_family_all_upgrade_monthly",
  "mpm_family_all_premium_monthly",
  "mpm_family_ultimate",
  "mpm_family_all_ultimate_monthly",
]);

export const INTERNAL_SPECIAL_ACCESS_KEYS: ReadonlySet<string> = new Set([
  "mpm_contributor",
  "mpm_special_access",
]);

export type PersonalSubscriptionEvidence = {
  planLookupKey?: string | null;
  subscriptionStatus?: string | null;
  stripeCustomerId?: string | null;
  stripeSubscriptionId?: string | null;
};

export type PersonalSubscriptionEvidenceResult =
  | {
      eligible: true;
      planLookupKey: string;
      tier: "pro" | "clinical";
      reason: "verified_paid_personal_subscription";
    }
  | {
      eligible: false;
      code:
        | "QUALIFYING_PAID_SUBSCRIPTION_REQUIRED"
        | "FAMILY_PLAN_POLICY_PENDING"
        | "INTERNAL_EXCEPTION_NOT_ESTABLISHED"
        | "ORGANIZATION_PLAN_NOT_PERSONAL"
        | "PROFESSIONAL_CAPACITY_PLAN_NOT_PERSONAL"
        | "SUBSCRIPTION_NOT_ACTIVE"
        | "BILLING_EVIDENCE_REQUIRED"
        | "STRIPE_PRODUCT_MISMATCH"
        | "STRIPE_INVOICE_NOT_VERIFIED";
      reason: string;
    };

const CLINICAL_PERSONAL_KEYS = new Set([
  "mpm_ultimate",
  "mpm_ultimate_monthly",
  "mpm_ultimate_plan_2999",
]);

/**
 * Pure server-side commercial subscription check for standard Personal Affiliates.
 * Intentionally ignores BILLING_ENFORCED, pilot/temporary/sponsored flags,
 * founder/sandbox/tester flags, and consumer effectiveAccess shortcuts.
 */
export function evaluatePersonalAffiliateSubscriptionEvidence(
  user: PersonalSubscriptionEvidence | null | undefined,
): PersonalSubscriptionEvidenceResult {
  if (!user || !user.planLookupKey) {
    return {
      eligible: false,
      code: "QUALIFYING_PAID_SUBSCRIPTION_REQUIRED",
      reason: "An active paid Pro or Clinical subscription is required for personal affiliate participation.",
    };
  }

  const key = user.planLookupKey.trim();

  if (FAMILY_PLAN_KEYS.has(key)) {
    return {
      eligible: false,
      code: "FAMILY_PLAN_POLICY_PENDING",
      reason: "Paid Family subscription affiliate eligibility has not been established. An individual paid Pro or Clinical subscription is required.",
    };
  }

  if (INTERNAL_SPECIAL_ACCESS_KEYS.has(key)) {
    return {
      eligible: false,
      code: "INTERNAL_EXCEPTION_NOT_ESTABLISHED",
      reason: "Internal or complimentary access does not automatically authorize commercial affiliate activation.",
    };
  }

  if (key === "clinical_business_monthly") {
    return {
      eligible: false,
      code: "ORGANIZATION_PLAN_NOT_PERSONAL",
      reason: "Organization billing is governed separately under Organization Partner & Revenue.",
    };
  }

  if (PROFESSIONAL_CAPACITY_PLAN_KEYS.has(key)) {
    return {
      eligible: false,
      code: "PROFESSIONAL_CAPACITY_PLAN_NOT_PERSONAL",
      reason: "Professional capacity plans are not automatically classified as personal affiliate subscriptions.",
    };
  }

  if (!QUALIFYING_PERSONAL_AFFILIATE_PLAN_KEYS.has(key)) {
    return {
      eligible: false,
      code: "QUALIFYING_PAID_SUBSCRIPTION_REQUIRED",
      reason: "Free and Essential plans do not qualify for commercial affiliate participation. Upgrade to a paid Pro or Clinical subscription.",
    };
  }

  if (user.subscriptionStatus !== "active") {
    return {
      eligible: false,
      code: "SUBSCRIPTION_NOT_ACTIVE",
      reason: "Your qualifying Pro or Clinical subscription must be active.",
    };
  }

  if (
    !user.stripeCustomerId?.startsWith("cus_") ||
    !user.stripeSubscriptionId?.startsWith("sub_")
  ) {
    return {
      eligible: false,
      code: "BILLING_EVIDENCE_REQUIRED",
      reason: "Verified paid Stripe subscription evidence is required for commercial affiliate eligibility.",
    };
  }

  return {
    eligible: true,
    planLookupKey: key,
    tier: CLINICAL_PERSONAL_KEYS.has(key) ? "clinical" : "pro",
    reason: "verified_paid_personal_subscription",
  };
}

export type PersonalStripeVerificationDetail =
  | { verified: true; trustedPlanKey: string }
  | { verified: false; code: "BILLING_EVIDENCE_REQUIRED" | "STRIPE_PRODUCT_MISMATCH" | "STRIPE_INVOICE_NOT_VERIFIED"; reason: string };

/**
 * Authoritative read-only Stripe verification immediately before new personal
 * commercial affiliate activation. Reuses `planFromSubscription()` from
 * `stripePlanCatalog.ts` to verify the actual purchased Stripe product,
 * subscription ownership, active non-trial status, unambiguous single-item
 * configuration, and paid positive invoice association.
 */
export async function verifyPersonalAffiliateStripePaymentDetailed(
  user: PersonalSubscriptionEvidence,
  stripeClient?: Pick<Stripe, "subscriptions" | "invoices">,
): Promise<PersonalStripeVerificationDetail> {
  const local = evaluatePersonalAffiliateSubscriptionEvidence(user);
  if (!local.eligible) {
    return {
      verified: false,
      code: "BILLING_EVIDENCE_REQUIRED",
      reason: local.reason,
    };
  }
  const key = process.env.STRIPE_SECRET_KEY;
  if (!stripeClient && !key) {
    return {
      verified: false,
      code: "BILLING_EVIDENCE_REQUIRED",
      reason: "Stripe payment verification is unavailable.",
    };
  }

  const stripe = stripeClient ?? new Stripe(key!, { timeout: 15000, maxNetworkRetries: 0 });
  const subscription = await stripe.subscriptions.retrieve(user.stripeSubscriptionId!);
  const customerId =
    typeof subscription.customer === "string"
      ? subscription.customer
      : subscription.customer?.id;

  if (
    subscription.status !== "active" ||
    customerId !== user.stripeCustomerId ||
    (subscription.trial_end != null && subscription.trial_end * 1000 > Date.now())
  ) {
    return {
      verified: false,
      code: "BILLING_EVIDENCE_REQUIRED",
      reason: "Subscription is not active, is still in trial, or does not match account ownership.",
    };
  }

  // Reject missing, multi-item ambiguous, unknown, or mismatched products.
  const items = subscription.items?.data ?? [];
  if (items.length !== 1) {
    return {
      verified: false,
      code: "STRIPE_PRODUCT_MISMATCH",
      reason: "Ambiguous or unsupported subscription configuration.",
    };
  }

  const trustedPlan = planFromSubscription(subscription);
  if (!trustedPlan || !QUALIFYING_TRUSTED_STRIPE_PERSONAL_KEYS.has(trustedPlan.planLookupKey)) {
    return {
      verified: false,
      code: "STRIPE_PRODUCT_MISMATCH",
      reason: "Purchased Stripe product does not match a qualifying personal Pro or Clinical plan.",
    };
  }

  if (!subscription.latest_invoice) {
    return {
      verified: false,
      code: "STRIPE_INVOICE_NOT_VERIFIED",
      reason: "No paid invoice found for this subscription.",
    };
  }

  const invoice =
    typeof subscription.latest_invoice === "string"
      ? await stripe.invoices.retrieve(subscription.latest_invoice)
      : subscription.latest_invoice;

  const invoiceCustomerId =
    typeof invoice.customer === "string" ? invoice.customer : invoice.customer?.id;
  const rawInvoiceSub = (invoice as any).subscription;
  const invoiceSubscriptionId =
    typeof rawInvoiceSub === "string" ? rawInvoiceSub : rawInvoiceSub?.id ?? null;

  if (
    invoice.status !== "paid" ||
    !(typeof invoice.amount_paid === "number" && invoice.amount_paid > 0) ||
    (invoiceCustomerId && invoiceCustomerId !== user.stripeCustomerId) ||
    (invoiceSubscriptionId && invoiceSubscriptionId !== subscription.id)
  ) {
    return {
      verified: false,
      code: "STRIPE_INVOICE_NOT_VERIFIED",
      reason: "Latest subscription invoice is not paid or does not match this subscription.",
    };
  }

  return { verified: true, trustedPlanKey: trustedPlan.planLookupKey };
}

export async function verifyPersonalAffiliateStripePayment(
  user: PersonalSubscriptionEvidence,
  stripeClient?: Pick<Stripe, "subscriptions" | "invoices">,
): Promise<boolean> {
  const result = await verifyPersonalAffiliateStripePaymentDetailed(user, stripeClient);
  return result.verified;
}

export type PersonalAffiliateCommercialEligibility = {
  eligible: boolean;
  enrollmentEligible: boolean;
  activationEligible: boolean;
  subscription: PersonalSubscriptionEvidenceResult;
  academyComplete: boolean;
  academyProgression: AcademyProgression | null;
  requiresTermsAcceptance: true;
  standardTerms: typeof STANDARD_AFFILIATE_CAMPAIGN_TERMS;
  reason: string;
  code: string;
};

export async function checkPersonalAffiliateCommercialEligibility(
  userId: string,
  options?: {
    includeAcademy?: boolean;
    verifyLiveStripe?: boolean;
    stripeClient?: Pick<Stripe, "subscriptions" | "invoices">;
  },
): Promise<PersonalAffiliateCommercialEligibility> {
  const includeAcademy = options?.includeAcademy ?? true;

  const [userRow] = await db
    .select({
      planLookupKey: users.planLookupKey,
      subscriptionStatus: users.subscriptionStatus,
      stripeCustomerId: users.stripeCustomerId,
      stripeSubscriptionId: users.stripeSubscriptionId,
    })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);

  let subscription = evaluatePersonalAffiliateSubscriptionEvidence(userRow);

  if (subscription.eligible && options?.verifyLiveStripe) {
    const live = await verifyPersonalAffiliateStripePaymentDetailed(
      userRow,
      options.stripeClient,
    );
    if (live.verified === false) {
      subscription = {
        eligible: false,
        code: live.code,
        reason: live.reason,
      };
    }
  }

  let academyProgression: AcademyProgression | null = null;
  if (includeAcademy) {
    try {
      academyProgression = await getAcademyProgression(userId);
    } catch {
      academyProgression = null;
    }
  }

  const academyComplete = Boolean(academyProgression?.summary?.coreComplete);
  const enrollmentEligible = subscription.eligible;
  const activationEligible = enrollmentEligible && academyComplete;

  const code = subscription.eligible === false
    ? subscription.code
    : !academyComplete
      ? "ACADEMY_INCOMPLETE"
      : "ELIGIBLE_FOR_ACTIVATION";

  const reason = subscription.eligible === false
    ? subscription.reason
    : !academyComplete
      ? "Complete My Perfect Meals Academy Phase 1 (Platform Mastery) and Phase 2 (Marketing & Coaching) before activating your affiliate account."
      : "Eligible for personal affiliate activation once affiliate terms are accepted.";

  return {
    eligible: enrollmentEligible,
    enrollmentEligible,
    activationEligible,
    subscription,
    academyComplete,
    academyProgression,
    requiresTermsAcceptance: true,
    standardTerms: STANDARD_AFFILIATE_CAMPAIGN_TERMS,
    reason,
    code,
  };
}
