/**
 * Effective Access Service
 *
 * Computes a user's effective plan from two sources:
 *   1. Active business membership (sponsor pays → sponsored gets clinical tier)
 *   2. Personal plan (what the user owns independently)
 *
 * Business membership takes precedence while active. When membership ends
 * (status = "removed", or the business goes inactive), the user automatically
 * falls back to their personal plan — no manual DB writes required.
 *
 * Rule: billing authority ≠ data ownership. This service only controls access
 * tier; it says nothing about who owns the client relationships.
 */

import { db } from "../db";
import { businessMembers, businesses } from "../db/schema/business";
import { studios, studioBilling } from "../db/schema/studio";
import { eq, and, gt, inArray, isNull, ne, or } from "drizzle-orm";
import { readServiceBillingStatus, readVerifiedServiceBillingStatus } from "./serviceBillingStatus";
import {
  getStudioClientCapacityForPlan,
  isApprovedStudioPlanForType,
} from "./studioStripePlanCatalog";
import { getActivePilotProCareGrant, getPilotClientSponsorshipState } from "./pilotProcareAccess";
import { getActivePilotFullAccess } from "./pilotProgramAccess";
import { getActiveClinicTrialEntitlement, getActiveProfessionalTemporaryAccess } from "./clinicPilotEnrollmentService";
import { getActiveBusinessOfferEntitlement } from "./businessOfferLinkService";
import { getActiveBusinessPilotClinicalAccess } from "./businessPilotActivationService";
import { getActivePersonalClinicalReconciliation } from "./personalClinicalReconciliation";
import {
  getTierForLookupKey,
  getEntitlementsForTier,
  TRIAL_UNLOCKS_TIER,
  type PlanTier,
} from "../../shared/planFeatures";

export interface EffectiveAccess {
  /** Personal product access only; never a credential or Studio entitlement. */
  temporaryClinicalAccess?: boolean;
  businessPilotClinicalAccessEndsAt?: Date | string | null;
  personalClinicalReconciliationEndsAt?: Date | string | null;
  planLookupKey: string | null;
  entitlements: string[];
  tier: PlanTier;
  /** Non-null when access is sponsored by an active business membership. */
  sponsoredByBusinessId: string | null;
  sponsoredByBusinessName: string | null;
  /**
   * True only for a sponsored business seat whose membership role may use
   * clinical Studio tools. This prevents staff/admin seats from inheriting
   * provider access simply because their organization pays for Clinical.
   */
  sponsoredProCareAccess: boolean;
  pilotProCareAccess: boolean;
  pilotProCareGrantId: string | null;
  pilotProCareEndsAt: Date | null;
  pilotFullAccess: boolean;
  pilotParticipantId: string | null;
  pilotProgramName: string | null;
  pilotFullAccessEndsAt: Date | null;
}

interface UserSnapshot {
  id: string;
  planLookupKey?: string | null;
  /** Snapshot of personal plan taken at business invite accept time. */
  personalPlanLookupKey?: string | null;
  personalEntitlements?: string[] | null;
  isSandbox?: boolean | null;
  isFounder?: boolean | null;
  isTester?: boolean | null;
  /** ISO string or Date — used to grant TRIAL_UNLOCKS_TIER entitlements during active trial */
  trialEndsAt?: Date | string | null;
  trialAccessType?: "pilot" | "client" | null;
}

const STUDIO_ELIGIBLE_BUSINESS_ROLES = new Set([
  "owner",
  "coach",
  "trainer",
  "physician",
]);

/**
 * Checks whether the user owns a single, unambiguous, verified paid Studio
 * subscription (`active` or `ending` through a verified paid cancellation period).
 * Resolves the ACTUAL verified purchased professional SKU from authoritative
 * billing evidence (never substituting an entry-level default).
 * Expired, unverified, wrong-Studio-type, or ambiguous multi-Studio records return null.
 */
async function resolveVerifiedPaidStudioPersonalAccess(
  userId: string,
): Promise<{
  planLookupKey: string;
  billingState: "active" | "ending";
  clientCapacity: number | null;
} | null> {
  try {
    const ownedStudios = await db
      .select({ id: studios.id, type: studios.type })
      .from(studios)
      .where(eq(studios.ownerUserId, userId));
    if (!Array.isArray(ownedStudios) || ownedStudios.length === 0) return null;

    const studioTypeById = new Map(ownedStudios.map((s) => [s.id, s.type]));
    const studioIds = ownedStudios.map((s) => s.id);
    const billingRows = await db
      .select({
        studioId: studioBilling.studioId,
        stripeCustomerId: studioBilling.stripeCustomerId,
        stripeSubscriptionId: studioBilling.stripeSubscriptionId,
        planCode: studioBilling.planCode,
      })
      .from(studioBilling)
      .where(inArray(studioBilling.studioId, studioIds));

    const bound = (billingRows ?? []).filter((r) =>
      Boolean(r.stripeCustomerId || r.stripeSubscriptionId),
    );
    // Ambiguous multi-Studio billing or missing identity never grants paid access.
    if (bound.length !== 1) return null;
    const row = bound[0];
    if (!row.stripeCustomerId || !row.stripeSubscriptionId) return null;

    const studioType = studioTypeById.get(row.studioId);
    const status = await readVerifiedServiceBillingStatus({
      serviceType: "professional",
      ownerUserId: userId,
      studioId: row.studioId,
      stripeCustomerId: row.stripeCustomerId,
      stripeSubscriptionId: row.stripeSubscriptionId,
    });
    if (
      (status.state === "active" || status.state === "ending") &&
      status.trustedPlanKey &&
      isApprovedStudioPlanForType(status.trustedPlanKey, studioType)
    ) {
      return {
        planLookupKey: status.trustedPlanKey,
        billingState: status.state,
        clientCapacity: getStudioClientCapacityForPlan(status.trustedPlanKey),
      };
    }
    return null;
  } catch {
    return null;
  }
}

export async function computeEffectiveAccess(
  user: UserSnapshot
): Promise<EffectiveAccess> {
  const ultimateEntitlements = getEntitlementsForTier("ultimate") as string[];

  const BILLING_ENFORCED = process.env.BILLING_ENFORCED === "true";
  const pilotGrant = await getActivePilotProCareGrant(user.id);
  const pilotFullAccess = await getActivePilotFullAccess(user.id);
  const clinicTrial = await getActiveClinicTrialEntitlement(user.id);
  const professionalTemporaryAccess = await getActiveProfessionalTemporaryAccess(user.id);
  const businessOfferAccess = await getActiveBusinessOfferEntitlement(user.id);
  const founderClinical = await getActiveBusinessPilotClinicalAccess(user.id);
  const reconciliation = await getActivePersonalClinicalReconciliation(user.id);
  const temporaryClinicalAccess = Boolean(clinicTrial || professionalTemporaryAccess || businessOfferAccess || founderClinical || reconciliation);
  const pilotClientSponsorship = user.trialAccessType === "client"
    ? await getPilotClientSponsorshipState(user.id)
    : { linked: false, active: false };

  // Founders always get ultimate (permanent access regardless of billing mode).
  // Sandbox accounts get ultimate only in pre-launch mode — once billing is enforced
  // they use their real plan/trial so each tier can be tested by assigning the
  // appropriate plan_lookup_key to the test account.
  //
  // IMPORTANT — entitlements and subscription identity are separate concepts:
  //   • Founder status elevates entitlements to ultimate.
  //   • The real planLookupKey must be preserved so downstream middleware
  //     (e.g. requireProCareAccess) can still recognise the actual product
  //     this account owns.
  //
  // We fall back to the synthetic "mpm_ultimate_monthly" key only when the
  // founder has no real paid plan on record (pure internal/founder accounts).
  if (user.isFounder || user.isSandbox || user.isTester) {
    // Prefer the real plan key; treat empty strings as absent.
    const realKey = user.planLookupKey || user.personalPlanLookupKey || null;
    return {
      planLookupKey: realKey ?? "mpm_ultimate_monthly",
      entitlements: ultimateEntitlements,
      tier: "ultimate",
      sponsoredByBusinessId: null,
      sponsoredByBusinessName: null,
      sponsoredProCareAccess: false,
      pilotProCareAccess: Boolean(pilotGrant),
      pilotProCareGrantId: pilotGrant?.id ?? null,
      pilotProCareEndsAt: pilotGrant?.endsAt ?? null,
      pilotFullAccess: Boolean(pilotFullAccess),
      pilotParticipantId: pilotFullAccess?.participantId ?? null,
      pilotProgramName: pilotFullAccess?.programName ?? null,
      pilotFullAccessEndsAt: pilotFullAccess?.expiresAt ?? null,
    };
  }

  const [membership] = await db
    .select({
      businessId: businesses.id,
      businessName: businesses.name,
      businessOwnerUserId: businesses.ownerUserId,
      plan: businesses.plan,
      commercialAccessMode: businesses.commercialAccessMode,
      stripeCustomerId: businesses.stripeCustomerId,
      stripeSubscriptionId: businesses.stripeSubscriptionId,
      membershipRole: businessMembers.role,
    })
    .from(businessMembers)
    .innerJoin(businesses, eq(businesses.id, businessMembers.businessId))
    .where(
      and(
        eq(businessMembers.userId, user.id),
        eq(businessMembers.status, "active"),
        eq(businesses.status, "active"),
        or(
          isNull(businesses.commercialAccessMode),
          ne(businesses.commercialAccessMode, "onboarding_pilot"),
          gt(businesses.commercialAccessEndsAt, new Date()),
        ),
      )
    )
    .limit(1);

  if (membership) {
    // The ordinary flat-fee organization product is not a pooled professional
    // plan for invited members: membership preserves organization/history
    // context, while invited staff use their own entitlement (or one-time
    // 30-day introductory trial). An active PAID flat-fee Organization's owner
    // (verified Stripe subscription, not an unpaid onboarding pilot) receives
    // full Clinical app access and ProCare Studio under that single $44.99 plan
    // so they never double-pay.
    let isPaidFlatOrganizationOwner =
      membership.plan === "clinical_business_monthly" &&
      membership.businessOwnerUserId === user.id &&
      membership.commercialAccessMode !== "onboarding_pilot" &&
      Boolean(membership.stripeSubscriptionId?.trim());

    if (
      isPaidFlatOrganizationOwner &&
      process.env.SERVICE_BILLING_SNAPSHOTS_ENABLED === "true"
    ) {
      const orgBilling = await readServiceBillingStatus({
        serviceType: "organization",
        ownerUserId: user.id,
        businessId: membership.businessId,
        stripeCustomerId: membership.stripeCustomerId ?? null,
        stripeSubscriptionId: membership.stripeSubscriptionId ?? null,
        trustedPlanKey: "clinical_business_monthly",
      });
      // Expired or unverified Organization subscriptions must NOT establish paid
      // entitlement solely from a stored Stripe subscription ID.
      isPaidFlatOrganizationOwner =
        orgBilling.state === "active" || orgBilling.state === "ending";
    }

    if (membership.plan === "clinical_business_monthly" && !isPaidFlatOrganizationOwner) {
      // An independent verified paid Studio subscription must NOT lose its included
      // full personal Clinical access simply because its owner also belongs to an Organization.
      // Conversely, an expired/unverified Organization must NOT regain paid access via a
      // stale `clinical_business_monthly` fallback on `user.planLookupKey`.
      const verifiedPaidStudio = await resolveVerifiedPaidStudioPersonalAccess(user.id);
      const nonStaleUserPlanKey =
        user.planLookupKey === "clinical_business_monthly" ? null : user.planLookupKey;
      const effectiveLookupKey =
        user.personalPlanLookupKey ??
        nonStaleUserPlanKey ??
        verifiedPaidStudio?.planLookupKey ??
        null;
      const trialEnd = user.trialEndsAt
        ? (user.trialEndsAt instanceof Date ? user.trialEndsAt : new Date(user.trialEndsAt))
        : null;
      const hasActiveTrial = !effectiveLookupKey && trialEnd != null && trialEnd > new Date();
      const tier: PlanTier = verifiedPaidStudio
        ? "ultimate"
        : (hasActiveTrial || pilotGrant || pilotFullAccess || temporaryClinicalAccess)
          ? TRIAL_UNLOCKS_TIER
          : getTierForLookupKey(effectiveLookupKey);
      return {
        temporaryClinicalAccess,
        businessPilotClinicalAccessEndsAt: founderClinical?.endsAt ?? null,
        personalClinicalReconciliationEndsAt: reconciliation?.endsAt ?? null,
        planLookupKey: effectiveLookupKey,
        entitlements: getEntitlementsForTier(tier) as string[],
        tier,
        sponsoredByBusinessId: null,
        sponsoredByBusinessName: null,
        sponsoredProCareAccess: false,
        pilotProCareAccess: Boolean(pilotGrant),
        pilotProCareGrantId: pilotGrant?.id ?? null,
        pilotProCareEndsAt: pilotGrant?.endsAt ?? null,
        pilotFullAccess: Boolean(pilotFullAccess),
        pilotParticipantId: pilotFullAccess?.participantId ?? null,
        pilotProgramName: pilotFullAccess?.programName ?? null,
        pilotFullAccessEndsAt: pilotFullAccess?.expiresAt ?? null,
      };
    }
    const baseMembershipTier = getTierForLookupKey(membership.plan);
    const effectiveMembershipTier: PlanTier = (pilotFullAccess || temporaryClinicalAccess)
      ? TRIAL_UNLOCKS_TIER
      : baseMembershipTier;
    const isOrganizationalPilotBusiness = membership.plan === "organizational_pilot";
    return {
      temporaryClinicalAccess,
      businessPilotClinicalAccessEndsAt: founderClinical?.endsAt ?? null,
      personalClinicalReconciliationEndsAt: reconciliation?.endsAt ?? null,
      planLookupKey: membership.plan,
      entitlements: getEntitlementsForTier(effectiveMembershipTier) as string[],
      tier: effectiveMembershipTier,
      sponsoredByBusinessId: membership.businessId,
      sponsoredByBusinessName: membership.businessName,
      sponsoredProCareAccess:
        !isOrganizationalPilotBusiness && (
          membership.businessOwnerUserId === user.id ||
          STUDIO_ELIGIBLE_BUSINESS_ROLES.has(membership.membershipRole)
        ),
      pilotProCareAccess: Boolean(pilotGrant),
      pilotProCareGrantId: pilotGrant?.id ?? null,
      pilotProCareEndsAt: pilotGrant?.endsAt ?? null,
      pilotFullAccess: Boolean(pilotFullAccess),
      pilotParticipantId: pilotFullAccess?.participantId ?? null,
      pilotProgramName: pilotFullAccess?.programName ?? null,
      pilotFullAccessEndsAt: pilotFullAccess?.expiresAt ?? null,
    };
  }

  // Verified paid Studio subscribers receive full personal platform access
  // (including through a verified paid cancellation period) without requiring
  // an additional personal subscription. Existing personal contracts are never
  // overwritten or canceled.
  const verifiedPaidStudio = await resolveVerifiedPaidStudioPersonalAccess(user.id);

  const effectiveLookupKey =
    user.personalPlanLookupKey ?? user.planLookupKey ?? verifiedPaidStudio?.planLookupKey ?? null;
  const baseTier = getTierForLookupKey(effectiveLookupKey);

  // Active trial with no paid plan → elevate entitlements to TRIAL_UNLOCKS_TIER.
  // resolveAccessTier already returns PAID_FULL for active trial; this fixes
  // the split-brain where accessTier=PAID_FULL but entitlements=free.
  const now = new Date();
  const trialEnd = user.trialEndsAt
    ? (user.trialEndsAt instanceof Date ? user.trialEndsAt : new Date(user.trialEndsAt as string))
    : null;
  const hasActiveTrial = !effectiveLookupKey
    && trialEnd != null
    && trialEnd > now
    && (!pilotClientSponsorship.linked || pilotClientSponsorship.active);
  const effectiveTier: PlanTier = verifiedPaidStudio
    ? "ultimate"
    : (hasActiveTrial || pilotGrant || pilotFullAccess || temporaryClinicalAccess)
      ? TRIAL_UNLOCKS_TIER
      : baseTier;

  return {
    temporaryClinicalAccess,
    businessPilotClinicalAccessEndsAt: founderClinical?.endsAt ?? null,
    personalClinicalReconciliationEndsAt: reconciliation?.endsAt ?? null,
    planLookupKey: effectiveLookupKey,
    entitlements: getEntitlementsForTier(effectiveTier) as string[],
    tier: effectiveTier,
    sponsoredByBusinessId: null,
    sponsoredByBusinessName: null,
    sponsoredProCareAccess: false,
    pilotProCareAccess: Boolean(pilotGrant),
    pilotProCareGrantId: pilotGrant?.id ?? null,
    pilotProCareEndsAt: pilotGrant?.endsAt ?? null,
    pilotFullAccess: Boolean(pilotFullAccess),
    pilotParticipantId: pilotFullAccess?.participantId ?? null,
    pilotProgramName: pilotFullAccess?.programName ?? null,
    pilotFullAccessEndsAt: pilotFullAccess?.expiresAt ?? null,
  };
}
