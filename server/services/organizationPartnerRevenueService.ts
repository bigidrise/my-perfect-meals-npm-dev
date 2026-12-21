import { eq } from "drizzle-orm";
import { db } from "../db";
import { userAffiliateAccounts } from "../db/schema/affiliateAccounts";
import { businesses } from "../db/schema/business";
import { organizations } from "../db/schema/organizations";
import { partnerRecords } from "../db/schema/partnerRecords";
import { deriveBusinessCommercialState } from "./businessCommercialAccessService";
import {
  checkOrganizationCommercialEligibility,
  type OrganizationCommercialEligibilityResult,
} from "./organizationCommercialEligibility";
import type {
  OrganizationPaymentEvidence,
} from "./organizationRewardfulPolicy";

export const ORGANIZATION_PARTNER_TERMS = {
  customerDiscount: 10,
  commissionRate: 40,
  commissionMonths: 60,
} as const;

type DatabaseExecutor = Pick<typeof db, "insert">;

export function affiliateAccountScope(organizationId: string) {
  return eq(userAffiliateAccounts.organizationId, organizationId);
}

export function partnerRecordScope(organizationId: string) {
  return eq(partnerRecords.organizationId, organizationId);
}

export type OrganizationPartnerLifecycleState =
  | "not_available"
  | "setup_available"
  | "setup_in_progress"
  | "reconciliation_required"
  | "active";

export function deriveOrganizationPartnerLifecycle(input: {
  rewardfulAffiliateId: string | null;
  rewardfulState: string;
  business: OrganizationPaymentEvidence & {
    status: "active" | "cancelled" | "past_due" | "pending_billing";
    commercialAccessMode: "onboarding_pilot" | "paid" | "authorized_arrangement" | null;
    commercialAccessStartedAt: Date | null;
    commercialAccessEndsAt: Date | null;
  } | null;
  now?: Date;
  commercialEligibility?: OrganizationCommercialEligibilityResult;
}) {
  if (input.rewardfulState === "reconciliation_required") {
    return {
      state: "reconciliation_required" as const,
      setupAvailable: false,
      reason: "rewardful_reconciliation_required",
      commercialState: null,
    };
  }
  if (
    input.rewardfulState === "deleted" ||
    input.rewardfulState === "disabled" ||
    input.rewardfulState === "suspicious"
  ) {
    return {
      state: "not_available" as const,
      setupAvailable: false,
      reason: `rewardful_${input.rewardfulState}`,
      commercialState: null,
    };
  }
  if (input.rewardfulAffiliateId) {
    return {
      state: input.rewardfulState === "active" ? "active" : "setup_in_progress",
      setupAvailable: false,
      reason: input.rewardfulState === "active" ? "rewardful_active" : "rewardful_linked",
      commercialState: null,
    } as const;
  }
  if (input.rewardfulState === "setup_in_progress") {
    return {
      state: "setup_in_progress" as const,
      setupAvailable: false,
      reason: "rewardful_creation_in_progress",
      commercialState: null,
    };
  }
  if (!input.business) {
    return {
      state: "not_available" as const,
      setupAvailable: false,
      reason: "organization_commercial_record_missing",
      commercialState: null,
    };
  }
  const commercialState = deriveBusinessCommercialState(input.business, input.now);
  const eligibility = input.commercialEligibility;
  const setupAvailable = eligibility?.eligible === true;

  return {
    state: setupAvailable
      ? "setup_available" as const
      : "not_available" as const,
    setupAvailable,
    reason: setupAvailable
      ? eligibility.basis
      : eligibility?.code === "AUTHORIZED_ARRANGEMENT_REVIEW_REQUIRED"
        ? "authorized_arrangement_review_required"
        : eligibility?.code === "STRIPE_VERIFICATION_UNAVAILABLE"
          ? "stripe_verification_unavailable"
          : commercialState === "pilot_active"
            ? "onboarding_pilot_active"
            : "organization_paid_activation_required",
    commercialState,
  };
}

export async function resolveOrganizationPartnerLifecycle(
  organizationId: string,
  account: typeof userAffiliateAccounts.$inferSelect,
  now = new Date(),
) {
  const [business] = await db
    .select({
      status: businesses.status,
      commercialAccessMode: businesses.commercialAccessMode,
      commercialAccessStartedAt: businesses.commercialAccessStartedAt,
      commercialAccessEndsAt: businesses.commercialAccessEndsAt,
      stripeCustomerId: businesses.stripeCustomerId,
      stripeSubscriptionId: businesses.stripeSubscriptionId,
      stripeLastEventCreatedAt: businesses.stripeLastEventCreatedAt,
      createdAt: businesses.createdAt,
    })
    .from(organizations)
    .innerJoin(businesses, eq(businesses.id, organizations.sourceBusinessId))
    .where(eq(organizations.id, organizationId))
    .limit(1);

  if (account.organizationId !== organizationId) {
    return {
      state: "not_available" as const,
      setupAvailable: false,
      reason: "organization_scope_mismatch",
      commercialState: null,
    };
  }

  const requiresCommercialVerification =
    Boolean(business) &&
    !account.rewardfulAffiliateId &&
    account.rewardfulState !== "setup_in_progress" &&
    account.rewardfulState !== "reconciliation_required";

  const commercialEligibility = requiresCommercialVerification
    ? await checkOrganizationCommercialEligibility(
        organizationId,
        { now },
      )
    : undefined;

  return deriveOrganizationPartnerLifecycle({
    rewardfulAffiliateId: account.rewardfulAffiliateId,
    rewardfulState: account.rewardfulState ?? "not_activated",
    business: business ?? null,
    commercialEligibility,
    now,
  });
}

export async function ensureOrganizationPartnerRevenueShell(
  executor: DatabaseExecutor,
  input: { userId: string; organizationId: string; organizationName?: string | null },
) {
  await executor
    .insert(userAffiliateAccounts)
    .values({
      userId: input.userId,
      organizationId: input.organizationId,
      affiliateTrack: "business_affiliate",
      requiredPhases: "phase_1_and_2",
      rewardfulState: "not_activated",
    })
    .onConflictDoNothing({ target: userAffiliateAccounts.organizationId });

  // New unapproved organization shells must NEVER advertise or persist
  // unapproved commission terms as established commercial agreements.
  // Existing negotiated rows (e.g. 40% / 60m or 50% / 48m) are preserved
  // untouched via onConflictDoNothing.
  await executor
    .insert(partnerRecords)
    .values({
      userId: input.userId,
      organizationId: input.organizationId,
      partnerName: input.organizationName ?? null,
      partnerTypes: [],
      customerDiscount: null,
      commissionRate: null,
      commissionMonths: null,
      status: "pending_approval",
    })
    .onConflictDoNothing({ target: partnerRecords.organizationId });
}