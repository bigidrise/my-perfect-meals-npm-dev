export type BillableService = "personal" | "professional" | "organization";

export type ServiceBillingState = "active" | "ending" | "expired" | "needs_review";

/** No Stripe identifiers are included in responses sent to the browser. */
export interface ServiceBillingStatus {
  state: ServiceBillingState;
  paidThrough: string | null;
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
  /** Optional $29.99/month Pro continuation details — populated ONLY when resultingOutcome === "pro_continuation_eligible". */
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
  /** Current state of any optional Pro continuation transition for this organization. */
  proTransitionStatus?: {
    id: string;
    status: "pending_authorization" | "authorized_scheduled" | "payment_failed" | "completed";
    effectiveAt: string;
    failureCode?: string | null;
    customerNoticeCode?: string | null;
  } | null;
}

export interface OrganizationAccessStatus {
  organizations: OrganizationAccessEntry[];
}