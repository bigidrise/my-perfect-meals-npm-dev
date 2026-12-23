import { and, eq, inArray, or, sql } from "drizzle-orm";
import { studios, studioBilling, studioMemberships } from "../db/schema/studio";
import { businesses, businessMembers } from "../db/schema/business";
import { users } from "@shared/schema";
import {
  getStudioClientCapacityForPlan,
  isApprovedStudioPlanForType,
} from "./studioStripePlanCatalog";
import {
  readServiceBillingStatus,
  readVerifiedServiceBillingStatus,
} from "./serviceBillingStatus";
import { isLegacyStudioBilling } from "./independentStudioAccess";
import { getActivePilotProCareGrant } from "./pilotProcareAccess";
import { getActivePilotFullAccess } from "./pilotProgramAccess";

/**
 * Approved active managed client capacity for paid entry-level Clinical Business
 * Organization subscriptions ($44.99/month).
 * Organization capacity is shared across the entire Organization subscription
 * and NEVER multiplies across locations or providers.
 */
export const PAID_ORGANIZATION_CLIENT_CAPACITY = 5;

export interface ClientCapacityErrorDetails {
  code: "CLIENT_CAPACITY_REACHED" | "CLIENT_CAPACITY_BILLING_UNVERIFIED";
  message: string;
  messageEs: string;
  activeCount?: number;
  capacity?: number;
  scopeType?: "studio" | "organization";
  planLookupKey?: string | null;
}

export class ClientCapacityError extends Error {
  readonly code: ClientCapacityErrorDetails["code"];
  readonly messageEs: string;
  readonly activeCount?: number;
  readonly capacity?: number;
  readonly scopeType?: "studio" | "organization";
  readonly planLookupKey?: string | null;

  constructor(details: ClientCapacityErrorDetails) {
    super(details.message);
    this.name = "ClientCapacityError";
    this.code = details.code;
    this.messageEs = details.messageEs;
    this.activeCount = details.activeCount;
    this.capacity = details.capacity;
    this.scopeType = details.scopeType;
    this.planLookupKey = details.planLookupKey;
  }
}

export interface CapacityScopeResolution {
  enforced: boolean;
  exemptReason?:
    | "internal_or_founder"
    | "pilot_arrangement"
    | "legacy_studio_arrangement"
    | "no_commercial_subscription";
  scopeType?: "studio" | "organization";
  scopeId?: string;
  lockKey?: string;
  capacity?: number;
  planLookupKey?: string | null;
}

export interface EnforceClientCapacityInput {
  tx: any;
  studioId: string;
  studioType: string;
  proUserId: string;
  clientUserId: string;
  attribution?: {
    organizationId?: string | null;
    sourceBusinessId?: string | null;
  } | null;
}

export function buildCapacityReachedMessages(
  activeCount: number,
  capacity: number,
  isClinic: boolean,
): { message: string; messageEs: string } {
  const unitEn = isClinic ? "patients" : "clients";
  const unitEs = isClinic ? "pacientes" : "clientes";
  return {
    message:
      `This professional has reached their active managed ${unitEn} limit (${activeCount}/${capacity}). ` +
      `Existing ${unitEn} are not affected; capacity must be available before adding or restoring another ${isClinic ? "patient" : "client"}.`,
    messageEs:
      `Este profesional ha alcanzado el límite de ${unitEs} gestionados activos (${activeCount}/${capacity}). ` +
      `Los ${unitEs} existentes no se ven afectados; debe haber capacidad disponible antes de agregar o restaurar otro ${isClinic ? "paciente" : "cliente"}.`,
  };
}

export function buildUnverifiedBillingMessages(): { message: string; messageEs: string } {
  return {
    message:
      "Professional subscription capacity could not be verified. Additional managed clients cannot be activated until billing is active.",
    messageEs:
      "No se pudo verificar la capacidad de la suscripción profesional. No se pueden activar más clientes gestionados hasta que la facturación esté activa.",
  };
}

/**
 * Resolves the authoritative commercial capacity scope (Studio vs Organization)
 * or authorized non-commercial exemption for a professional enrollment.
 * Reuses `getStudioClientCapacityForPlan` from `studioStripePlanCatalog.ts`.
 */
export async function resolveProfessionalCapacityScope(
  input: Omit<EnforceClientCapacityInput, "clientUserId">,
): Promise<CapacityScopeResolution> {
  const { tx, studioId, studioType, proUserId, attribution } = input;

  // 1. Preserve internal, founder, sandbox, and tester accounts.
  const [proUser] = await tx
    .select({
      id: users.id,
      isFounder: users.isFounder,
      isSandbox: users.isSandbox,
      isTester: users.isTester,
    })
    .from(users)
    .where(eq(users.id, proUserId))
    .limit(1);

  if (proUser && (proUser.isFounder || proUser.isSandbox || proUser.isTester)) {
    return { enforced: false, exemptReason: "internal_or_founder" };
  }

  // 2. Preserve authorized pilot arrangements (never impose standard commercial limits).
  const [pilotGrant, pilotFull] = await Promise.all([
    getActivePilotProCareGrant(proUserId).catch(() => null),
    getActivePilotFullAccess(proUserId).catch(() => null),
  ]);
  if (pilotGrant || pilotFull) {
    return { enforced: false, exemptReason: "pilot_arrangement" };
  }

  // 3. Check independent Studio billing record.
  const [billingRow] = await tx
    .select({
      studioId: studioBilling.studioId,
      stripeCustomerId: studioBilling.stripeCustomerId,
      stripeSubscriptionId: studioBilling.stripeSubscriptionId,
      stripeCheckoutReservationId: studioBilling.stripeCheckoutReservationId,
      stripeCheckoutSessionId: studioBilling.stripeCheckoutSessionId,
      planCode: studioBilling.planCode,
      status: studioBilling.status,
    })
    .from(studioBilling)
    .where(eq(studioBilling.studioId, studioId))
    .limit(1);

  const hasStudioStripeBinding = Boolean(
    billingRow?.stripeCustomerId || billingRow?.stripeSubscriptionId,
  );

  // 4. Check Organization scope when explicitly attributed or when the provider
  // belongs to an active Organization without an independent paid Studio subscription.
  const candidateOrgId = attribution?.sourceBusinessId ?? attribution?.organizationId ?? null;
  let orgRow: {
    id: string;
    ownerUserId: string;
    plan: string | null;
    commercialAccessMode: string | null;
    stripeCustomerId: string | null;
    stripeSubscriptionId: string | null;
    status: string;
  } | null = null;

  if (candidateOrgId) {
    const [found] = await tx
      .select({
        id: businesses.id,
        ownerUserId: businesses.ownerUserId,
        plan: businesses.plan,
        commercialAccessMode: businesses.commercialAccessMode,
        stripeCustomerId: businesses.stripeCustomerId,
        stripeSubscriptionId: businesses.stripeSubscriptionId,
        status: businesses.status,
      })
      .from(businesses)
      .where(and(eq(businesses.id, candidateOrgId), eq(businesses.status, "active")))
      .limit(1);
    orgRow = found ?? null;
  } else if (!hasStudioStripeBinding) {
    const [membership] = await tx
      .select({
        id: businesses.id,
        ownerUserId: businesses.ownerUserId,
        plan: businesses.plan,
        commercialAccessMode: businesses.commercialAccessMode,
        stripeCustomerId: businesses.stripeCustomerId,
        stripeSubscriptionId: businesses.stripeSubscriptionId,
        status: businesses.status,
      })
      .from(businessMembers)
      .innerJoin(businesses, eq(businesses.id, businessMembers.businessId))
      .where(
        and(
          eq(businessMembers.userId, proUserId),
          eq(businessMembers.status, "active"),
          eq(businesses.status, "active"),
        ),
      )
      .limit(1);
    orgRow = membership ?? null;
  }

  // Organization scope applies when explicitly attributed to an Organization OR
  // when the provider operates under an Organization without an independent paid Studio.
  if (orgRow && (candidateOrgId || !hasStudioStripeBinding)) {
    if (
      orgRow.plan === "organizational_pilot" ||
      orgRow.commercialAccessMode === "onboarding_pilot"
    ) {
      return { enforced: false, exemptReason: "pilot_arrangement" };
    }

    if (orgRow.plan === "clinical_business_monthly") {
      if (process.env.SERVICE_BILLING_SNAPSHOTS_ENABLED === "true") {
        const status = await readServiceBillingStatus({
          serviceType: "organization",
          ownerUserId: orgRow.ownerUserId,
          businessId: orgRow.id,
          stripeCustomerId: orgRow.stripeCustomerId,
          stripeSubscriptionId: orgRow.stripeSubscriptionId,
          trustedPlanKey: "clinical_business_monthly",
        });
        if (status.state !== "active" && status.state !== "ending") {
          const msgs = buildUnverifiedBillingMessages();
          throw new ClientCapacityError({
            code: "CLIENT_CAPACITY_BILLING_UNVERIFIED",
            ...msgs,
            scopeType: "organization",
            planLookupKey: "clinical_business_monthly",
          });
        }
      } else if (!orgRow.stripeSubscriptionId?.trim()) {
        const msgs = buildUnverifiedBillingMessages();
        throw new ClientCapacityError({
          code: "CLIENT_CAPACITY_BILLING_UNVERIFIED",
          ...msgs,
          scopeType: "organization",
          planLookupKey: "clinical_business_monthly",
        });
      }

      return {
        enforced: true,
        scopeType: "organization",
        scopeId: orgRow.id,
        lockKey: `procare-capacity:org:${orgRow.id}`,
        capacity: PAID_ORGANIZATION_CLIENT_CAPACITY,
        planLookupKey: "clinical_business_monthly",
      };
    }

    // Separately negotiated / legacy enterprise business plan: do not impose standard 5-client cap.
    return { enforced: false, exemptReason: "no_commercial_subscription" };
  }

  // 5. Independent Studio subscription scope.
  if (!hasStudioStripeBinding) {
    if (
      isLegacyStudioBilling(
        billingRow
          ? {
              customerId: billingRow.stripeCustomerId,
              subscriptionId: billingRow.stripeSubscriptionId,
              reservationId: billingRow.stripeCheckoutReservationId,
              checkoutSessionId: billingRow.stripeCheckoutSessionId,
              planKey: billingRow.planCode,
              status: billingRow.status,
            }
          : null,
      )
    ) {
      return { enforced: false, exemptReason: "legacy_studio_arrangement" };
    }
    return { enforced: false, exemptReason: "no_commercial_subscription" };
  }

  let verifiedPlanKey: string | null = null;
  if (process.env.SERVICE_BILLING_SNAPSHOTS_ENABLED === "true") {
    const status = await readVerifiedServiceBillingStatus({
      serviceType: "professional",
      ownerUserId: proUserId,
      studioId,
      stripeCustomerId: billingRow.stripeCustomerId,
      stripeSubscriptionId: billingRow.stripeSubscriptionId,
    });
    if (
      (status.state !== "active" && status.state !== "ending") ||
      !status.trustedPlanKey ||
      !isApprovedStudioPlanForType(status.trustedPlanKey, studioType)
    ) {
      const msgs = buildUnverifiedBillingMessages();
      throw new ClientCapacityError({
        code: "CLIENT_CAPACITY_BILLING_UNVERIFIED",
        ...msgs,
        scopeType: "studio",
        planLookupKey: status.trustedPlanKey,
      });
    }
    verifiedPlanKey = status.trustedPlanKey;
  } else {
    if (!isApprovedStudioPlanForType(billingRow.planCode, studioType)) {
      const msgs = buildUnverifiedBillingMessages();
      throw new ClientCapacityError({
        code: "CLIENT_CAPACITY_BILLING_UNVERIFIED",
        ...msgs,
        scopeType: "studio",
        planLookupKey: billingRow.planCode,
      });
    }
    verifiedPlanKey = billingRow.planCode;
  }

  const capacity = getStudioClientCapacityForPlan(verifiedPlanKey);
  if (!capacity || capacity <= 0) {
    const msgs = buildUnverifiedBillingMessages();
    throw new ClientCapacityError({
      code: "CLIENT_CAPACITY_BILLING_UNVERIFIED",
      ...msgs,
      scopeType: "studio",
      planLookupKey: verifiedPlanKey,
    });
  }

  return {
    enforced: true,
    scopeType: "studio",
    scopeId: studioId,
    lockKey: `procare-capacity:studio:${studioId}`,
    capacity,
    planLookupKey: verifiedPlanKey,
  };
}

/**
 * Counts distinct active, non-archived managed clients within the resolved billing scope.
 * - Studio scope: active, non-archived rows in `studio_memberships` for that `studioId`.
 * - Organization scope: active, non-archived rows across ALL locations & providers covered
 *   by the Organization subscription (never multiplying capacity per location or provider).
 * Pending invitations (`status = 'invited'`), archived/revoked rows, independent affiliate
 * referrals, and ordinary consumer subscriptions are NOT counted.
 */
async function countActiveManagedClientsInScope(
  tx: any,
  scope: Required<Pick<CapacityScopeResolution, "scopeType" | "scopeId">>,
): Promise<number> {
  if (scope.scopeType === "studio") {
    const rows = await tx
      .select({ clientUserId: studioMemberships.clientUserId })
      .from(studioMemberships)
      .where(
        and(
          eq(studioMemberships.studioId, scope.scopeId),
          eq(studioMemberships.status, "active"),
          eq(studioMemberships.isArchived, false),
        ),
      );
    return new Set((rows ?? []).map((r: any) => r.clientUserId)).size;
  }

  // Organization scope: gather all studios owned by active members of this Organization
  // so clients managed across any location or provider under the same Organization
  // subscription count against the single shared Organization cap.
  const memberRows = await tx
    .select({ userId: businessMembers.userId })
    .from(businessMembers)
    .where(
      and(
        eq(businessMembers.businessId, scope.scopeId),
        eq(businessMembers.status, "active"),
      ),
    );
  const memberUserIds: string[] = Array.from(
    new Set<string>((memberRows ?? []).map((m: any) => String(m.userId)).filter(Boolean)),
  );

  const orgStudioRows =
    memberUserIds.length > 0
      ? await tx
          .select({ id: studios.id })
          .from(studios)
          .where(inArray(studios.ownerUserId, memberUserIds))
      : [];
  const orgStudioIds: string[] = Array.from(
    new Set<string>((orgStudioRows ?? []).map((s: any) => String(s.id)).filter(Boolean)),
  );

  const scopePredicates = [
    eq(studioMemberships.organizationId, scope.scopeId),
    eq(studioMemberships.sourceBusinessId, scope.scopeId),
    ...(orgStudioIds.length > 0 ? [inArray(studioMemberships.studioId, orgStudioIds)] : []),
  ];

  const rows = await tx
    .select({ clientUserId: studioMemberships.clientUserId })
    .from(studioMemberships)
    .where(
      and(
        eq(studioMemberships.status, "active"),
        eq(studioMemberships.isArchived, false),
        or(...scopePredicates),
      ),
    );
  return new Set((rows ?? []).map((r: any) => r.clientUserId)).size;
}

/**
 * Atomically serializes and verifies purchased professional client capacity inside
 * the caller's active DB transaction.
 *
 * Lock ordering invariant (deadlock-free):
 *   Callers MUST hold `procare-client:<clientUserId>` BEFORE calling this helper.
 *   This helper acquires `procare-capacity:<scope>` second, forming a strict DAG
 *   (`client` → `capacity`) so competing enrollments never deadlock.
 *
 * Existing active clients in the same Studio are idempotent and MUST be skipped
 * by callers before invoking this check; transfers into a new Studio and restorations
 * of archived clients MUST invoke this check.
 */
export async function assertProfessionalClientCapacityInTx(
  input: EnforceClientCapacityInput,
): Promise<CapacityScopeResolution & { activeCount?: number }> {
  const scope = await resolveProfessionalCapacityScope(input);
  if (!scope.enforced || !scope.scopeType || !scope.scopeId || !scope.lockKey || !scope.capacity) {
    return scope;
  }

  // Serialize competing enrollments within this billing scope atomically.
  await input.tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${scope.lockKey}))`);

  const activeCount = await countActiveManagedClientsInScope(input.tx, {
    scopeType: scope.scopeType,
    scopeId: scope.scopeId,
  });

  if (activeCount >= scope.capacity) {
    const msgs = buildCapacityReachedMessages(
      activeCount,
      scope.capacity,
      input.studioType === "clinic",
    );
    throw new ClientCapacityError({
      code: "CLIENT_CAPACITY_REACHED",
      ...msgs,
      activeCount,
      capacity: scope.capacity,
      scopeType: scope.scopeType,
      planLookupKey: scope.planLookupKey,
    });
  }

  return { ...scope, activeCount };
}
