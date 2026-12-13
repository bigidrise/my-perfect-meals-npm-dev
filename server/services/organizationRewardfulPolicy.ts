import Stripe from "stripe";
import { organizationPaidContinuationEnabled } from "./organizationPaidContinuationPolicy";
import { planFromSubscription } from "./stripePlanCatalog";

// Organization-only policy. The shared legacy campaign configuration is unchanged.
export const FOUNDING_ORGANIZATION_CAMPAIGN = {
  id: "aafa0a9e-5c3b-495a-a515-20b2b656cc0d",
  name: "Founding Partner Referral Program",
  commissionRate: 50,
  commissionMonths: 48,
} as const;

export const STANDARD_AFFILIATE_CAMPAIGN_TERMS = {
  name: "My Perfect Meals Affiliate Program",
  commissionRate: 30,
  commissionMonths: 24,
} as const;

/**
 * Development payment-testing helper — strictly separate from campaign approval.
 * Never grants automatic founding campaign approval to unclassified organizations.
 */
export function foundingOrganizationPolicyEnabled() {
  return process.env.NODE_ENV === "development";
}

export function isFounderApprovedFoundingPartner(
  partner?: { partnerTier?: string | null } | null,
): boolean {
  return partner?.partnerTier === "founding_partner";
}

/**
 * Founder-approved Founding Business Partners receive the 50% / 48-month
 * campaign in BOTH Development and Production ONLY when explicitly approved
 * (`partnerTier === "founding_partner"`).
 *
 * Unclassified or unapproved organizations never receive automatic founding
 * campaign approval in Development or Production.
 */
export function organizationFoundingCampaignApproved(
  partner?: { partnerTier?: string | null } | null,
): boolean {
  return isFounderApprovedFoundingPartner(partner);
}

/** Eligibility rollout is independent of campaign selection and founder pilot activation. */
export function organizationPaidRewardfulPolicyEnabled() {
  return organizationPaidContinuationEnabled() || foundingOrganizationPolicyEnabled();
}

export type OrganizationCommissionPolicyResult =
  | {
      approved: true;
      status: "approved_founding";
      campaignId: string;
      terms: typeof FOUNDING_ORGANIZATION_CAMPAIGN;
    }
  | {
      approved: false;
      status: "pending_approval";
      campaignId: null;
      terms: null;
      reason: string;
    };

/**
 * Authoritative organization commission policy for new organization Rewardful
 * activation. Regular professional commission duration & campaign are pending
 * founder confirmation — never invent a duration, never auto-assign founding
 * 50%/48m to unapproved orgs, and never silently substitute standard 30%/24m.
 */
export function resolveOrganizationCommissionPolicy(
  partner?: { partnerTier?: string | null } | null,
): OrganizationCommissionPolicyResult {
  if (organizationFoundingCampaignApproved(partner)) {
    return {
      approved: true,
      status: "approved_founding",
      campaignId: FOUNDING_ORGANIZATION_CAMPAIGN.id,
      terms: FOUNDING_ORGANIZATION_CAMPAIGN,
    };
  }
  return {
    approved: false,
    status: "pending_approval",
    campaignId: null,
    terms: null,
    reason:
      "Organization commission terms require explicit founder approval before Rewardful activation.",
  };
}

/**
 * Returns the approved Rewardful campaign ID for an organization, or an empty
 * string when commission terms are still pending founder approval.
 */
export function organizationRewardfulCampaignId(
  partner?: { partnerTier?: string | null } | null,
): string {
  const policy = resolveOrganizationCommissionPolicy(partner);
  return policy.approved ? policy.campaignId : "";
}

export type OrganizationPaymentEvidence = {
  status: string;
  commercialAccessMode: string | null;
  stripeCustomerId?: string | null;
  stripeSubscriptionId?: string | null;
  stripeLastEventCreatedAt?: Date | null;
  createdAt?: Date | null;
  commercialAccessEndsAt?: Date | null;
};

/** Explicit pre-existing commercial authorization is not an unpaid-pilot exemption. */
export function hasAuthorizedOrganizationRewardfulException(business: OrganizationPaymentEvidence) {
  return organizationPaidContinuationEnabled()
    && business.status === "active" && business.commercialAccessMode === "authorized_arrangement";
}

export function hasRecordedOrganizationPaidActivation(business: OrganizationPaymentEvidence, at = new Date()) {
  const now = at.getTime();
  // Paid transitions clear the pilot window. Retain the organization creation
  // date as a minimum 30-day backstop, in addition to paid billing authority.
  const trialCompleted = !!business.createdAt
    && Number.isFinite(business.createdAt.getTime())
    && business.createdAt.getTime() + 30 * 24 * 60 * 60 * 1000 <= now
    && (!business.commercialAccessEndsAt || business.commercialAccessEndsAt.getTime() <= now);
  return business.status === "active"
    && business.commercialAccessMode === "paid"
    && (organizationPaidContinuationEnabled() || trialCompleted)
    && !!business.stripeCustomerId?.startsWith("cus_")
    && !!business.stripeSubscriptionId?.startsWith("sub_")
    && !!business.stripeLastEventCreatedAt;
}

export function assertFoundingOrganizationCampaign(campaign: {
  id: string;
  name: string;
  reward_type: string;
  commission_percent: number;
  max_commission_period_months: number | null;
}) {
  if (campaign.id !== FOUNDING_ORGANIZATION_CAMPAIGN.id
    || campaign.name !== FOUNDING_ORGANIZATION_CAMPAIGN.name
    || campaign.reward_type !== "percent"
    || campaign.commission_percent !== FOUNDING_ORGANIZATION_CAMPAIGN.commissionRate
    || campaign.max_commission_period_months !== FOUNDING_ORGANIZATION_CAMPAIGN.commissionMonths) {
    throw new Error("The organization Rewardful campaign does not match the approved 50% / 48-month terms.");
  }
}

export function assertStandardAffiliateCampaign(campaign: {
  id: string;
  name: string;
  reward_type: string;
  commission_percent: number;
  max_commission_period_months: number | null;
}) {
  if (campaign.reward_type !== "percent"
    || campaign.commission_percent !== STANDARD_AFFILIATE_CAMPAIGN_TERMS.commissionRate
    || campaign.max_commission_period_months !== STANDARD_AFFILIATE_CAMPAIGN_TERMS.commissionMonths) {
    throw new Error("The standard Rewardful campaign does not match the approved 30% / 24-month terms.");
  }
}

export function validateApprovedRewardfulCampaign(
  campaign: {
    id?: string | null;
    name?: string | null;
    reward_type?: string | null;
    commission_percent?: number | null;
    max_commission_period_months?: number | null;
  } | null | undefined,
  expected: {
    id?: string;
    name?: string;
    commissionRate: number;
    commissionMonths: number;
  },
) {
  if (
    !campaign ||
    !campaign.id ||
    (expected.id && campaign.id !== expected.id) ||
    (expected.name && campaign.name !== expected.name) ||
    campaign.reward_type !== "percent" ||
    campaign.commission_percent !== expected.commissionRate ||
    campaign.max_commission_period_months !== expected.commissionMonths
  ) {
    throw new Error(
      `The Rewardful campaign does not match the approved ${expected.commissionRate}% / ${expected.commissionMonths}-month terms.`,
    );
  }
}

// Read-only verification immediately before creation. No Stripe mutations.
// Commercial verification is NEVER weakened by rollout flags or environment.
export async function verifyOrganizationRewardfulPayment(
  business: OrganizationPaymentEvidence,
  stripeClient?: Pick<Stripe, "subscriptions" | "invoices">,
): Promise<boolean> {
  if (hasAuthorizedOrganizationRewardfulException(business)) return true;
  if (!hasRecordedOrganizationPaidActivation(business)) return false;
  const key = process.env.STRIPE_SECRET_KEY;
  if (!stripeClient && !key) return false;
  const stripe = stripeClient ?? new Stripe(key!, { timeout: 15000, maxNetworkRetries: 0 });
  const subscription = await stripe.subscriptions.retrieve(business.stripeSubscriptionId!);
  const customerId = typeof subscription.customer === "string"
    ? subscription.customer : subscription.customer.id;
  if (subscription.status !== "active" || customerId !== business.stripeCustomerId
    || (subscription.trial_end != null && subscription.trial_end * 1000 > Date.now())
    || !subscription.latest_invoice) return false;
  // Verify purchased product whenever items are present on the subscription
  if (subscription.items?.data) {
    if (subscription.items.data.length !== 1) return false;
    if (
      planFromSubscription(subscription)?.planLookupKey !== "clinical_business_monthly" ||
      subscription.items.data[0]?.quantity !== 1
    ) {
      return false;
    }
  }
  const invoice = typeof subscription.latest_invoice === "string"
    ? await stripe.invoices.retrieve(subscription.latest_invoice) : subscription.latest_invoice;
  const invoiceCustomerId =
    typeof invoice.customer === "string" ? invoice.customer : invoice.customer?.id;
  const rawInvoiceSub = (invoice as any).subscription;
  const invoiceSubId = typeof rawInvoiceSub === "string" ? rawInvoiceSub : rawInvoiceSub?.id ?? null;
  if (invoiceCustomerId && invoiceCustomerId !== business.stripeCustomerId) return false;
  if (invoiceSubId && invoiceSubId !== subscription.id) return false;
  return invoice.status === "paid" && invoice.amount_paid > 0;
}
