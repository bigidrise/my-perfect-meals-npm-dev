import { and, eq, inArray, isNotNull } from "drizzle-orm";
import { db } from "../db";
import { businesses } from "../db/schema/business";
import { organizations } from "../db/schema/organizations";
import { userAffiliateAccounts } from "../db/schema/affiliateAccounts";
import { studios, studioBilling } from "../db/schema/studio";
import { organizationMembershipTransitions } from "../db/schema/organizationMembershipTransitions";
import { users } from "@shared/schema";
import { discoverAuthorizedWorkspaces } from "./organizationWorkspaceService";
import { readServiceBillingStatus, readVerifiedServiceBillingStatus } from "./serviceBillingStatus";
import { isApprovedStudioPlanForType } from "./studioStripePlanCatalog";
import { evaluateOrganizationCancellationTransition } from "./organizationTransitionService";
import type { OrganizationAccessEntry, OrganizationAccessStatus } from "@shared/serviceBilling";

type OwnedBusiness = Pick<typeof businesses.$inferSelect,
  "id" | "name" | "organizationId" | "ownerUserId" | "status" | "commercialAccessMode" |
  "commercialAccessStartedAt" | "commercialAccessEndsAt" | "stripeCustomerId" | "stripeSubscriptionId" |
  "ownerWorkspaceDisconnectedAt"
>;

export function resolveOwnedOrganizationEntry(
  business: OwnedBusiness,
  billing: { state: "active" | "ending" | "expired" | "needs_review"; paidThrough: string | null } | null,
  now: Date = new Date(),
  hasWorkspace: boolean = Boolean(business.organizationId),
): OrganizationAccessEntry {
  const attachment = {
    addonBusinessId: hasWorkspace ? business.id : null,
    canDisconnectAddon: hasWorkspace && business.status === "active" &&
      business.ownerWorkspaceDisconnectedAt == null,
    canReconnectAddon: hasWorkspace && business.ownerWorkspaceDisconnectedAt != null,
  };
  if (business.commercialAccessMode === "onboarding_pilot" && !business.stripeSubscriptionId) {
    if (!business.commercialAccessStartedAt || !business.commercialAccessEndsAt) {
      return { name: business.name, state: "needs_review", accessSource: "pilot", paidThrough: null,
        businessId: null, canManageRenewal: false, canReconnect: false, ...attachment,
        canDisconnectAddon: false };
    }
    const active = business.status === "active" &&
      business.commercialAccessStartedAt <= now && business.commercialAccessEndsAt > now;
    return { name: business.name,
      state: active ? "managed_access" : "not_active",
      accessSource: "pilot", paidThrough: null, businessId: null,
      canManageRenewal: false, canReconnect: false, ...attachment,
      canDisconnectAddon: attachment.canDisconnectAddon && active };
  }
  if (business.commercialAccessMode === "authorized_arrangement" && !business.stripeSubscriptionId) {
    const active = business.status === "active" &&
      (!business.commercialAccessEndsAt || business.commercialAccessEndsAt > now);
    return { name: business.name,
      state: active ? "managed_access" : "not_active",
      accessSource: "arrangement", paidThrough: null, businessId: null,
      canManageRenewal: false, canReconnect: false, ...attachment,
      canDisconnectAddon: attachment.canDisconnectAddon && active };
  }
  if (business.commercialAccessMode === "onboarding_pilot" && business.stripeSubscriptionId) {
    return { name: business.name, state: "needs_review", accessSource: "unknown", paidThrough: null,
      businessId: null, canManageRenewal: false, canReconnect: false, ...attachment,
      canDisconnectAddon: false };
  }
  if (!business.stripeCustomerId || !business.stripeSubscriptionId) {
    return { name: business.name, state: "needs_review", accessSource: "unknown", paidThrough: null,
      businessId: null, canManageRenewal: false, canReconnect: false, ...attachment,
      canDisconnectAddon: false };
  }
  if (!billing) return { name: business.name, state: "needs_review", accessSource: "unknown",
    paidThrough: null, businessId: null, canManageRenewal: false, canReconnect: false, ...attachment,
    canDisconnectAddon: false };
  // Subscription and commercial state must agree. Neither one alone proves
  // that the workspace is currently available.
  if ((billing.state === "active" || billing.state === "ending") &&
      business.status !== "active") {
    return { name: business.name, state: "needs_review", accessSource: "paid", paidThrough: null,
      businessId: null, canManageRenewal: false, canReconnect: false, ...attachment,
      canDisconnectAddon: false };
  }
  if (billing.state === "expired" && business.status === "active") {
    return { name: business.name, state: "needs_review", accessSource: "paid", paidThrough: null,
      businessId: null, canManageRenewal: false, canReconnect: false, ...attachment,
      canDisconnectAddon: false };
  }
  const state = billing.state;
  const manageable = business.commercialAccessMode === "paid" &&
    business.status === "active" &&
    (state === "active" || state === "ending");
  const reconnectable = business.commercialAccessMode === "paid" &&
    business.status === "cancelled" && state === "expired";
  return { name: business.name, state,
    accessSource: billing.state === "needs_review" ? "unknown" : "paid",
    paidThrough: billing.paidThrough,
    businessId: manageable || reconnectable ? business.id : null,
    canManageRenewal: manageable,
    canReconnect: reconnectable,
    ...attachment,
    canDisconnectAddon: attachment.canDisconnectAddon &&
      (billing.state === "active" || billing.state === "ending"),
  };
}

/** The owner sees their own historical business even when it is no longer an active workspace. */
export async function getOrganizationAccessStatus(userId: string): Promise<OrganizationAccessStatus> {
  const [workspaces, owned] = await Promise.all([
    discoverAuthorizedWorkspaces(userId),
    db.select({
      id: businesses.id,
      name: businesses.name,
      organizationId: businesses.organizationId,
      ownerUserId: businesses.ownerUserId,
      status: businesses.status,
      commercialAccessMode: businesses.commercialAccessMode,
      commercialAccessStartedAt: businesses.commercialAccessStartedAt,
      commercialAccessEndsAt: businesses.commercialAccessEndsAt,
      stripeCustomerId: businesses.stripeCustomerId,
      stripeSubscriptionId: businesses.stripeSubscriptionId,
      ownerWorkspaceDisconnectedAt: businesses.ownerWorkspaceDisconnectedAt,
    }).from(businesses).where(eq(businesses.ownerUserId, userId)),
  ]);
  const linkedOrganizations = owned.length
    ? await db.select({
        id: organizations.id,
        sourceBusinessId: organizations.sourceBusinessId,
      }).from(organizations).where(inArray(
        organizations.sourceBusinessId,
        owned.map((business) => business.id),
      ))
    : [];
  const allOwnedOrgIds = Array.from(new Set([
    ...owned.map((b) => b.organizationId).filter((id): id is string => Boolean(id)),
    ...linkedOrganizations.map((o) => o.id),
  ]));
  const orgIdsWithAffiliate = new Set<string>();
  if (allOwnedOrgIds.length > 0) {
    try {
      const affiliateRows = await db
        .select({ organizationId: userAffiliateAccounts.organizationId })
        .from(userAffiliateAccounts)
        .where(and(
          inArray(userAffiliateAccounts.organizationId, allOwnedOrgIds),
          isNotNull(userAffiliateAccounts.organizationId),
        ));
      if (Array.isArray(affiliateRows)) {
        for (const row of affiliateRows) {
          if (row.organizationId) orgIdsWithAffiliate.add(row.organizationId);
        }
      }
    } catch {
      // Non-fatal: Organization Access still renders even if affiliate lookup fails.
    }
  }
  let personalPlanLookupKey: string | null = null;
  let hasIndependentPaidStudio = false;
  if (owned.length > 0) {
    try {
      const [userRow] = await db
        .select({
          planLookupKey: users.planLookupKey,
          personalPlanLookupKey: users.personalPlanLookupKey,
        })
        .from(users)
        .where(eq(users.id, userId))
        .limit(1);
      if (userRow) {
        const nonStale =
          userRow.planLookupKey === "clinical_business_monthly" ? null : userRow.planLookupKey;
        personalPlanLookupKey = userRow.personalPlanLookupKey ?? nonStale ?? null;
      }
    } catch {
      // Non-fatal fallback
    }
    try {
      const ownedStudios = await db
        .select({ id: studios.id, type: studios.type })
        .from(studios)
        .where(eq(studios.ownerUserId, userId));
      if (Array.isArray(ownedStudios) && ownedStudios.length > 0) {
        const studioTypeById = new Map(ownedStudios.map((s) => [s.id, s.type]));
        const billingRows = await db
          .select({
            studioId: studioBilling.studioId,
            stripeCustomerId: studioBilling.stripeCustomerId,
            stripeSubscriptionId: studioBilling.stripeSubscriptionId,
          })
          .from(studioBilling)
          .where(inArray(studioBilling.studioId, ownedStudios.map((s) => s.id)));
        const bound = (billingRows ?? []).filter((r) => Boolean(r.stripeCustomerId && r.stripeSubscriptionId));
        if (bound.length === 1) {
          const row = bound[0];
          const studioStatus = await readVerifiedServiceBillingStatus({
            serviceType: "professional",
            ownerUserId: userId,
            studioId: row.studioId,
            stripeCustomerId: row.stripeCustomerId!,
            stripeSubscriptionId: row.stripeSubscriptionId!,
          });
          hasIndependentPaidStudio = Boolean(
            (studioStatus.state === "active" || studioStatus.state === "ending") &&
            studioStatus.trustedPlanKey &&
            isApprovedStudioPlanForType(studioStatus.trustedPlanKey, studioTypeById.get(row.studioId)),
          );
        }
      }
    } catch {
      // Non-fatal fallback
    }
  }

  const now = new Date();
  const evaluatedOwned = await Promise.all(owned.map(async (business) => {
    const billing = business.stripeCustomerId && business.stripeSubscriptionId
      ? await readServiceBillingStatus({
          serviceType: "organization",
          ownerUserId: business.ownerUserId,
          stripeCustomerId: business.stripeCustomerId,
          stripeSubscriptionId: business.stripeSubscriptionId,
          businessId: business.id,
          trustedPlanKey: "clinical_business_monthly",
        })
      : null;
    const matchedOrgId =
      business.organizationId ??
      linkedOrganizations.find((link) => link.sourceBusinessId === business.id)?.id ??
      null;
    const entry = resolveOwnedOrganizationEntry(business, billing, now, Boolean(matchedOrgId));
    return { business, matchedOrgId, entry };
  }));

  const activePaidBusinessIds = new Set(
    evaluatedOwned
      .filter(({ business, entry }) =>
        business.commercialAccessMode === "paid" &&
        business.status === "active" &&
        (entry.state === "active" || entry.state === "ending"),
      )
      .map(({ business }) => business.id),
  );

  const transitionByBusinessId = new Map<string, NonNullable<OrganizationAccessEntry["proTransitionStatus"]>>();
  if (owned.length > 0) {
    try {
      const transitionRows = await db
        .select({
          id: organizationMembershipTransitions.id,
          businessId: organizationMembershipTransitions.businessId,
          status: organizationMembershipTransitions.status,
          targetPlanKey: organizationMembershipTransitions.targetPlanKey,
          recurringPriceCents: organizationMembershipTransitions.recurringPriceCents,
          authorizedPaymentMethodId: organizationMembershipTransitions.authorizedPaymentMethodId,
          effectiveAt: organizationMembershipTransitions.effectiveAt,
          failureCode: organizationMembershipTransitions.failureCode,
          customerNoticeCode: organizationMembershipTransitions.customerNoticeCode,
        })
        .from(organizationMembershipTransitions)
        .where(and(
          eq(organizationMembershipTransitions.userId, userId),
          inArray(organizationMembershipTransitions.businessId, owned.map((b) => b.id)),
          inArray(organizationMembershipTransitions.status, [
            "pending_authorization",
            "authorized_scheduled",
            "payment_failed",
            "completed",
          ]),
        ));
      if (Array.isArray(transitionRows)) {
        for (const row of transitionRows) {
          transitionByBusinessId.set(row.businessId, {
            id: row.id,
            status: row.status as "pending_authorization" | "authorized_scheduled" | "payment_failed" | "completed",
            targetPlanKey: row.targetPlanKey === "mpm_basic" ? "mpm_basic" : "mpm_premium",
            recurringPriceCents: Number(row.recurringPriceCents) || (row.targetPlanKey === "mpm_basic" ? 1999 : 2999),
            hasAuthorizedPaymentMethod: Boolean(row.authorizedPaymentMethodId),
            effectiveAt: row.effectiveAt instanceof Date ? row.effectiveAt.toISOString() : String(row.effectiveAt),
            failureCode: row.failureCode ?? null,
            customerNoticeCode: row.customerNoticeCode ?? null,
          });
        }
      }
    } catch {
      // Non-fatal while additive organization_membership_transitions table is not migrated yet.
    }
  }

  const entries: OrganizationAccessEntry[] = evaluatedOwned.map(({ business, matchedOrgId, entry }) => {
    const isHistorical =
      business.status !== "active" ||
      entry.state === "expired" ||
      entry.state === "not_active";
    const otherActivePaidOrganizationsCount = Array.from(activePaidBusinessIds).filter(
      (id) => id !== business.id,
    ).length;
    const cancellationPreview =
      entry.canManageRenewal && (entry.state === "active" || entry.state === "ending")
        ? evaluateOrganizationCancellationTransition({
            targetBusinessId: business.id,
            paidThrough: entry.paidThrough,
            otherActivePaidOrganizationsCount,
            hasIndependentPaidStudio,
            personalPlanLookupKey,
            now,
          }).preview
        : null;
    const proTransitionStatus = transitionByBusinessId.get(business.id) ?? null;
    return {
      ...entry,
      organizationId: matchedOrgId,
      ...(isHistorical && matchedOrgId && orgIdsWithAffiliate.has(matchedOrgId)
        ? { historicalRevenueBusinessId: business.id }
        : {}),
      ...(cancellationPreview ? { cancellationPreview } : {}),
      ...(proTransitionStatus ? { proTransitionStatus } : {}),
    };
  });
  // Legacy business links may live on the organization rather than on the
  // business row. Compare exact IDs so owners do not see a duplicate card.
  for (const workspace of workspaces) {
    if (owned.some((business) => business.organizationId === workspace.id) ||
        linkedOrganizations.some((link) => link.id === workspace.id)) continue;
    entries.push({
      organizationId: workspace.id,
      name: workspace.name,
      state: workspace.role === "owner" ? "needs_review" : "managed_access",
      accessSource: workspace.role === "owner" ? "unknown" : "organization",
      paidThrough: null,
      businessId: null,
      canManageRenewal: false,
      canReconnect: false,
    });
  }
  return { organizations: entries };
}