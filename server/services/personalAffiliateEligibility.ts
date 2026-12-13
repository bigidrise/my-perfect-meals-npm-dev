import Stripe from "stripe";
import { eq } from "drizzle-orm";
import { db } from "../db";
import { users } from "../../shared/schema";
import { getAcademyProgression } from "./academyProgression";
import { STANDARD_AFFILIATE_CAMPAIGN_TERMS } from "./organizationRewardfulPolicy";

type AcademyProgression = Awaited<ReturnType<typeof getAcademyProgression>>;

/**
 * Authoritative personal paid Pro & Clinical lookup keys that qualify for
 * standard Personal Affiliate & Creator commercial eligibility (30% / 24 months).
 *
 * Explicitly EXCLUDED:
 * - Free (`mpm_free`) and Essential/Basic (`mpm_basic*`)
 * - Family plans (`mpm_family_*`) — unresolved founder commercial policy
 * - Internal / special access (`mpm_contributor`, `mpm_special_access`) — not automatic commercial eligibility
 * - Organization business billing (`clinical_business_monthly`) — governed separately by organization revenue policy
 */
export const QUALIFYING_PERSONAL_AFFILIATE_PLAN_KEYS: ReadonlySet<string> = new Set([
  // Pro (premium) personal paid keys
  "mpm_premium",
  "mpm_premium_monthly",
  "mpm_premium_beta_monthly",
  "mpm_premium_plan_1999",
  "mpm_upgrade_monthly",
  "mpm_upgrade_beta_monthly",
  "mpm_guidance",
  // Clinical (ultimate) personal paid keys
  "mpm_ultimate",
  "mpm_ultimate_monthly",
  "mpm_ultimate_plan_2999",
  // Paid individual ProCare personal plans (Clinical tier)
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
        | "SUBSCRIPTION_NOT_ACTIVE"
        | "BILLING_EVIDENCE_REQUIRED";
      reason: string;
    };

const CLINICAL_PERSONAL_KEYS = new Set([
  "mpm_ultimate",
  "mpm_ultimate_monthly",
  "mpm_ultimate_plan_2999",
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

  // Require real Stripe billing evidence — never trust synthetic/pilot/sponsored rows.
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

/**
 * Optional read-only Stripe verification immediately before commercial activation.
 * Verifies the live subscription is active (not trialing/canceled), belongs to
 * the user's Stripe customer, and has a positive paid latest invoice.
 */
export async function verifyPersonalAffiliateStripePayment(
  user: PersonalSubscriptionEvidence,
  stripeClient?: Pick<Stripe, "subscriptions" | "invoices">,
): Promise<boolean> {
  const local = evaluatePersonalAffiliateSubscriptionEvidence(user);
  if (!local.eligible) return false;
  const key = process.env.STRIPE_SECRET_KEY;
  if (!stripeClient && !key) return false;
  const stripe = stripeClient ?? new Stripe(key!, { timeout: 15000, maxNetworkRetries: 0 });
  const subscription = await stripe.subscriptions.retrieve(user.stripeSubscriptionId!);
  const customerId =
    typeof subscription.customer === "string"
      ? subscription.customer
      : subscription.customer.id;
  if (
    subscription.status !== "active" ||
    customerId !== user.stripeCustomerId ||
    (subscription.trial_end != null && subscription.trial_end * 1000 > Date.now()) ||
    !subscription.latest_invoice
  ) {
    return false;
  }
  const invoice =
    typeof subscription.latest_invoice === "string"
      ? await stripe.invoices.retrieve(subscription.latest_invoice)
      : subscription.latest_invoice;
  return invoice.status === "paid" && invoice.amount_paid > 0;
}

export type PersonalAffiliateCommercialEligibility = {
  /** Backward-compatible boolean indicating enrollment eligibility (paid Pro/Clinical). */
  eligible: boolean;
  /** True when the user has a verified qualifying paid Pro/Clinical subscription (may start Academy). */
  enrollmentEligible: boolean;
  /** True when enrollmentEligible AND canonical Academy Phase 1 + Phase 2 (MPM Specialist) are complete. */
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
    const liveOk = await verifyPersonalAffiliateStripePayment(
      userRow,
      options.stripeClient,
    );
    if (!liveOk) {
      subscription = {
        eligible: false,
        code: "BILLING_EVIDENCE_REQUIRED",
        reason: "Your paid Pro or Clinical subscription could not be verified as active and paid.",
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

  const code = !enrollmentEligible
    ? subscription.code
    : !academyComplete
      ? "ACADEMY_INCOMPLETE"
      : "ELIGIBLE_FOR_ACTIVATION";

  const reason = !enrollmentEligible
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
