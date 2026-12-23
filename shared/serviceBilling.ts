export type BillableService = "personal" | "professional" | "organization";

export type ServiceBillingState = "active" | "ending" | "expired" | "needs_review";

/** No Stripe identifiers are included in responses sent to the browser. */
export interface ServiceBillingStatus {
  state: ServiceBillingState;
  paidThrough: string | null;
}

export type ContinuingMembershipPlanKey = "mpm_premium" | "mpm_basic" | "free";

export interface ContinuingMembershipOption {
  planLookupKey: ContinuingMembershipPlanKey;
  planLabel: "Pro" | "Essential" | "Free";
  monthlyPriceUsd: number;
  recommended: boolean;
  requiresSeparatePaymentAuthorization: boolean;
  affiliateMinimumPersonalTier: boolean;
  billingStartDate: string | null;
}

export type OrganizationPostCancellationOutcome =
  | "preserved_by_other_organization"
  | "preserved_by_independent_studio"
  | "preserved_by_personal_subscription"
  | "pro_continuation_eligible";

export interface OrganizationCancellationPreview {
  paidThrough: string | null;
  daysRemaining: number | null;
  currentMembershipLabel: string;
  resultingOutcome: OrganizationPostCancellationOutcome;
  remainingPaidOrganizationsCount: number;
  hasIndependentStudio: boolean;
  existingPersonalPlanKey: string | null;
  existingPersonalTier: "free" | "basic" | "premium" | "ultimate";
  /** True when user has an existing Essential (basic) personal plan that should upgrade in place rather than creating a second personal subscription. */
  existingPersonalRequiresInPlaceUpgrade: boolean;
  /** Continuing membership options (Pro $29.99, Essential $19.99, Free $0) when eligible. */
  continuationOptions?: ContinuingMembershipOption[];
  /** Optional $29.99/month Pro continuation details — preserved for backward compatibility. */
  proContinuationOffer: {
    planLookupKey: "mpm_premium";
    planLabel: "Pro";
    monthlyPriceUsd: 29.99;
    billingStartDate: string | null;
    requiresSeparatePaymentAuthorization: true;
    affiliateMinimumPersonalTier: true;
  } | null;
}

export interface OrganizationAccessEntry {
  /** Workspace identity for display scoping, not billing authorization. */
  organizationId?: string | null;
  name: string;
  state: ServiceBillingState | "managed_access" | "not_active";
  accessSource: "paid" | "pilot" | "organization" | "arrangement" | "unknown";
  paidThrough: string | null;
  /** Owner-only handle for billing controls; never a Stripe identifier. */
  businessId: string | null;
  canManageRenewal: boolean;
  canReconnect: boolean;
  /** Owner-only attachment control, independent of billing and membership. */
  addonBusinessId?: string | null;
  canDisconnectAddon?: boolean;
  canReconnectAddon?: boolean;
  /** Owner-only handle for read-only historical organization revenue/payouts after expiry. */
  historicalRevenueBusinessId?: string | null;
  /** Server-computed cancellation & membership transition preview for active/ending owned paid organizations. */
  cancellationPreview?: OrganizationCancellationPreview | null;
  /** Current state of any scheduled continuing membership transition for this organization. */
  proTransitionStatus?: {
    id: string;
    status: "pending_authorization" | "authorized_scheduled" | "payment_failed" | "completed";
    targetPlanKey: "mpm_premium" | "mpm_basic";
    recurringPriceCents: number;
    effectiveAt: string;
    hasAuthorizedPaymentMethod?: boolean;
    failureCode?: string | null;
    customerNoticeCode?: string | null;
  } | null;
}

export interface OrganizationAccessStatus {
  organizations: OrganizationAccessEntry[];
}
