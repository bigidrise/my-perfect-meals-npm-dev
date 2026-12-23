import type Stripe from "stripe";
import { and, eq } from "drizzle-orm";
import { db } from "../db";
import { businesses } from "../db/schema/business";
import { organizations } from "../db/schema/organizations";
import { businessPilotAuthorizations } from "../db/schema/businessPilotAuthorization";
import {
  verifyOrganizationRewardfulPayment,
  type OrganizationPaymentEvidence,
} from "./organizationRewardfulPolicy";

export type AuthorizedArrangementEvidence = {
  id: string;
  organizationId: string | null;
  status: string;
  durationPolicy: string;
  createdByUserId: string;
  accessProvenance: string;
  startsAt: Date | null;
  expiresAt: Date | null;
  revokedAt: Date | null;
  endedAt: Date | null;
  convertedAt: Date | null;
};

export type OrganizationCommercialEligibilityResult =
  | {
      eligible: true;
      basis: "verified_paid_organization" | "authorized_commercial_arrangement";
      code: "ORGANIZATION_COMMERCIALLY_ELIGIBLE";
      reason: string;
      authorizationId?: string;
    }
  | {
      eligible: false;
      basis: "administrative_review_required" | "ineligible";
      code:
        | "ORGANIZATION_NOT_FOUND"
        | "ORGANIZATION_PAID_ACTIVATION_REQUIRED"
        | "AUTHORIZED_ARRANGEMENT_REVIEW_REQUIRED"
        | "STRIPE_VERIFICATION_UNAVAILABLE";
      reason: string;
    };

/**
 * Validates that a `business_pilot_authorizations` row represents an active,
 * non-revoked, non-ended, non-converted, effective, indefinite commercial
 * arrangement bound to the exact organization.
 *
 * Temporary / fixed-term / expired unpaid pilots NEVER satisfy this check.
 */
export function isValidAuthorizedCommercialArrangement(
  record: AuthorizedArrangementEvidence | null | undefined,
  organizationId: string,
  now: Date = new Date(),
): boolean {
  if (!record) return false;
  if (record.organizationId !== organizationId) return false;
  if (record.status !== "active") return false;
  if (record.revokedAt || record.endedAt || record.convertedAt) return false;
  if (record.durationPolicy !== "indefinite") return false;
  if (!record.id || !record.createdByUserId?.trim()) return false;
  if (record.accessProvenance !== "business_pilot") return false;
  if (!Number.isFinite(now.getTime())) return false;
  if (!record.startsAt) return false;
  if (!Number.isFinite(record.startsAt.getTime())) return false;
  if (record.startsAt.getTime() > now.getTime()) return false;
  if (record.expiresAt !== null) return false;
  return true;
}

/**
 * Authoritative organization-scoped commercial eligibility service.
 *
 * Independent of rollout flags (`ORGANIZATION_PAID_CONTINUATION_ENABLED`,
 * `NODE_ENV`, `BILLING_ENFORCED`) and never requires a duplicate personal
 * consumer subscription from the organization owner.
 *
 * Existing `authorized_arrangement` businesses that lack a valid backing
 * `business_pilot_authorizations` record are NOT cancelled — they are flagged
 * as `AUTHORIZED_ARRANGEMENT_REVIEW_REQUIRED` for administrative review.
 */
export async function checkOrganizationCommercialEligibility(
  organizationId: string,
  options?: {
    /** @deprecated Compatibility only. Paid verification is always live. */
    verifyLiveStripe?: boolean;
    stripeClient?: Pick<Stripe, "subscriptions" | "invoices">;
    now?: Date;
  },
): Promise<OrganizationCommercialEligibilityResult> {
  const now = options?.now ?? new Date();

  const [row] = await db
    .select({
      business: {
        status: businesses.status,
        commercialAccessMode: businesses.commercialAccessMode,
        stripeCustomerId: businesses.stripeCustomerId,
        stripeSubscriptionId: businesses.stripeSubscriptionId,
        stripeLastEventCreatedAt: businesses.stripeLastEventCreatedAt,
        createdAt: businesses.createdAt,
        commercialAccessEndsAt: businesses.commercialAccessEndsAt,
      },
    })
    .from(organizations)
    .innerJoin(businesses, eq(businesses.id, organizations.sourceBusinessId))
    .where(eq(organizations.id, organizationId))
    .limit(1);

  if (!row?.business) {
    return {
      eligible: false,
      basis: "ineligible",
      code: "ORGANIZATION_NOT_FOUND",
      reason: "Organization commercial record was not found.",
    };
  }

  const business: OrganizationPaymentEvidence = row.business;

  // Path A: Explicitly authorized commercial arrangement — verify exact org binding & active indefinite record.
  if (business.status === "active" && business.commercialAccessMode === "authorized_arrangement") {
    const authorizations = await db
      .select({
        id: businessPilotAuthorizations.id,
        organizationId: businessPilotAuthorizations.organizationId,
        status: businessPilotAuthorizations.status,
        durationPolicy: businessPilotAuthorizations.durationPolicy,
        createdByUserId: businessPilotAuthorizations.createdByUserId,
        accessProvenance: businessPilotAuthorizations.accessProvenance,
        startsAt: businessPilotAuthorizations.startsAt,
        expiresAt: businessPilotAuthorizations.expiresAt,
        revokedAt: businessPilotAuthorizations.revokedAt,
        endedAt: businessPilotAuthorizations.endedAt,
        convertedAt: businessPilotAuthorizations.convertedAt,
      })
      .from(businessPilotAuthorizations)
      .where(
        and(
          eq(businessPilotAuthorizations.organizationId, organizationId),
          eq(businessPilotAuthorizations.status, "active"),
        ),
      );

    const validAuth = authorizations.find((a) =>
      isValidAuthorizedCommercialArrangement(a, organizationId, now),
    );
    if (validAuth) {
      return {
        eligible: true,
        basis: "authorized_commercial_arrangement",
        code: "ORGANIZATION_COMMERCIALLY_ELIGIBLE",
        reason: "Verified explicitly authorized commercial arrangement.",
        authorizationId: validAuth.id,
      };
    }

    // Never cancel existing legitimate arrangements automatically — flag for administrative review.
    return {
      eligible: false,
      basis: "administrative_review_required",
      code: "AUTHORIZED_ARRANGEMENT_REVIEW_REQUIRED",
      reason:
        "This organization's authorized commercial arrangement requires administrative verification before commercial affiliate activation.",
    };
  }

  // Path B: Verified qualifying paid organization subscription & payment.
  // Temporary or expired unpaid onboarding pilots never qualify.
  if (business.commercialAccessMode !== "paid") {
    return {
      eligible: false,
      basis: "ineligible",
      code: "ORGANIZATION_PAID_ACTIVATION_REQUIRED",
      reason: "Complete your organization trial and qualifying paid activation before commercial affiliate activation.",
    };
  }

  let liveVerified = false;
  try {
    liveVerified = await verifyOrganizationRewardfulPayment(
      business,
      options?.stripeClient,
    );
  } catch (err: any) {
    const isDevIsolation = err?.code === "DEVELOPMENT_STRIPE_ISOLATION";
    return {
      eligible: false,
      basis: "ineligible",
      code: "STRIPE_VERIFICATION_UNAVAILABLE",
      reason: isDevIsolation
        ? "Live Stripe payment verification is disabled in the Development isolated runtime."
        : "Live organization subscription verification is temporarily unavailable.",
    };
  }

  if (!liveVerified) {
    return {
      eligible: false,
      basis: "ineligible",
      code: "ORGANIZATION_PAID_ACTIVATION_REQUIRED",
      reason: "Live organization subscription and paid invoice could not be verified.",
    };
  }

  return {
    eligible: true,
    basis: "verified_paid_organization",
    code: "ORGANIZATION_COMMERCIALLY_ELIGIBLE",
    reason: "Verified active paid organization subscription.",
  };
}
