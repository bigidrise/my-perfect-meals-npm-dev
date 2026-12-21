/**
 * Historical Organization Revenue Service (Option C — Read-Only)
 *
 * Allows a verified former (or current) organization owner to inspect preserved
 * partner agreement terms and read-only historical Rewardful commissions and
 * payouts even after the organization subscription expires and is no longer
 * selectable in the active workspace selector.
 *
 * Security invariants:
 * - Strictly requires `businesses.ownerUserId === userId` (never grants access to
 *   non-owner staff, admins, coaches, or other users).
 * - Strictly scoped to the exact organization (`userAffiliateAccounts.organizationId`);
 *   never accesses personal affiliate accounts or other organizations.
 * - Strictly read-only: NEVER creates a Rewardful account, NEVER mints an SSO
 *   magic link, and NEVER exposes referral URLs, tokens, promo codes, or sharing tools.
 * - Fails closed on Rewardful unavailability: NEVER substitutes fabricated zero balances.
 */
import { and, eq, isNotNull, or } from "drizzle-orm";
import { db } from "../db";
import { businesses } from "../db/schema/business";
import { organizations } from "../db/schema/organizations";
import { userAffiliateAccounts } from "../db/schema/affiliateAccounts";
import { partnerRecords } from "../db/schema/partnerRecords";
import { checkOrganizationCommercialEligibility } from "./organizationCommercialEligibility";
import {
  getRewardfulAffiliateStatus,
  getRewardfulHistoricalLedger,
  type RewardfulHistoricalLedgerResult,
} from "./rewardfulApi";

export const VERIFIED_PAYOUT_SUPPORT_EMAIL = "support@myperfectmeals.ai";

export class HistoricalOrganizationRevenueError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly code: string,
  ) {
    super(message);
    this.name = "HistoricalOrganizationRevenueError";
  }
}

export interface HistoricalOrganizationRevenueResponse {
  businessId: string;
  organizationId: string;
  organizationName: string;
  businessStatus: string;
  commercialEligible: boolean;
  commercialStatusReason: string;
  /** Always false in historical read-only mode — never exposes referral links/SSO. */
  referralToolsAllowed: false;
  rewardfulAccountLinked: boolean;
  rewardfulState: string | null;
  accountRevoked: boolean;
  agreement: {
    acceptedAt: string | null;
    commissionRate: number | null;
    commissionMonths: number | null;
    campaignName: string | null;
    status: string | null;
  };
  ledger: RewardfulHistoricalLedgerResult;
  supportContact: {
    email: string;
    collectsBankingInApp: false;
  };
}

export async function getHistoricalOrganizationRevenue(
  userId: string,
  businessId: string,
): Promise<HistoricalOrganizationRevenueResponse> {
  const normalizedBusinessId = String(businessId ?? "").trim();
  if (!normalizedBusinessId) {
    throw new HistoricalOrganizationRevenueError(
      "Organization identifier is required.",
      400,
      "INVALID_BUSINESS_ID",
    );
  }

  const [business] = await db
    .select({
      id: businesses.id,
      name: businesses.name,
      ownerUserId: businesses.ownerUserId,
      organizationId: businesses.organizationId,
      status: businesses.status,
    })
    .from(businesses)
    .where(eq(businesses.id, normalizedBusinessId))
    .limit(1);

  if (!business) {
    throw new HistoricalOrganizationRevenueError(
      "Organization not found.",
      404,
      "ORGANIZATION_NOT_FOUND",
    );
  }

  if (business.ownerUserId !== userId) {
    throw new HistoricalOrganizationRevenueError(
      "Only the verified organization owner can view historical organization revenue.",
      403,
      "OWNER_REQUIRED",
    );
  }

  const [org] = await db
    .select({
      id: organizations.id,
      name: organizations.name,
    })
    .from(organizations)
    .where(
      business.organizationId
        ? or(
            eq(organizations.id, business.organizationId),
            eq(organizations.sourceBusinessId, business.id),
          )
        : eq(organizations.sourceBusinessId, business.id),
    )
    .limit(1);

  if (!org) {
    throw new HistoricalOrganizationRevenueError(
      "No organization record is linked to this business.",
      404,
      "ORGANIZATION_RECORD_NOT_FOUND",
    );
  }

  const [affiliateAccount] = await db
    .select({
      id: userAffiliateAccounts.id,
      organizationId: userAffiliateAccounts.organizationId,
      rewardfulAffiliateId: userAffiliateAccounts.rewardfulAffiliateId,
      rewardfulState: userAffiliateAccounts.rewardfulState,
      activatedAt: userAffiliateAccounts.activatedAt,
    })
    .from(userAffiliateAccounts)
    .where(
      and(
        eq(userAffiliateAccounts.organizationId, org.id),
        isNotNull(userAffiliateAccounts.organizationId),
      ),
    )
    .limit(1);

  const [partnerRecord] = await db
    .select({
      acceptedAt: partnerRecords.acceptedAt,
      commissionRate: partnerRecords.commissionRate,
      commissionMonths: partnerRecords.commissionMonths,
      referralCampaignName: partnerRecords.referralCampaignName,
      status: partnerRecords.status,
    })
    .from(partnerRecords)
    .where(
      and(
        eq(partnerRecords.organizationId, org.id),
        isNotNull(partnerRecords.organizationId),
      ),
    )
    .limit(1);

  const commercialEligibility = await checkOrganizationCommercialEligibility(org.id);

  const linkedAffiliateId = affiliateAccount?.rewardfulAffiliateId?.trim() || null;
  let rewardfulState: string | null = affiliateAccount?.rewardfulState ?? null;
  let ledger: RewardfulHistoricalLedgerResult;

  if (!linkedAffiliateId) {
    ledger = {
      available: false,
      code: "NO_REWARDFUL_ACCOUNT_LINKED",
      reason: "No Rewardful partner account was linked to this organization.",
    };
  } else {
    const [liveStatus, historicalLedger] = await Promise.all([
      getRewardfulAffiliateStatus(linkedAffiliateId),
      getRewardfulHistoricalLedger(linkedAffiliateId),
    ]);
    if (liveStatus?.state) {
      rewardfulState = liveStatus.state;
    }
    ledger = historicalLedger;
  }

  const normalizedState = (rewardfulState ?? "").toLowerCase();
  const accountRevoked =
    normalizedState === "disabled" ||
    normalizedState === "suspicious" ||
    normalizedState === "deleted";

  return {
    businessId: business.id,
    organizationId: org.id,
    organizationName: org.name || business.name,
    businessStatus: business.status,
    commercialEligible: commercialEligibility.eligible,
    commercialStatusReason: commercialEligibility.reason,
    referralToolsAllowed: false,
    rewardfulAccountLinked: Boolean(linkedAffiliateId),
    rewardfulState,
    accountRevoked,
    agreement: {
      acceptedAt: partnerRecord?.acceptedAt ? partnerRecord.acceptedAt.toISOString() : null,
      commissionRate: partnerRecord?.commissionRate ?? null,
      commissionMonths: partnerRecord?.commissionMonths ?? null,
      campaignName: partnerRecord?.referralCampaignName ?? null,
      status: partnerRecord?.status ?? null,
    },
    ledger,
    supportContact: {
      email: VERIFIED_PAYOUT_SUPPORT_EMAIL,
      collectsBankingInApp: false,
    },
  };
}
