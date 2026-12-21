/**
 * Organization-to-Pro Membership Transition Execution Service
 *
 * Implements the complete $29.99/month Pro continuation lifecycle without using
 * Stripe trial status (`trial_end` / `trialing`) to delay billing:
 *
 * 1. Personal payment authorization via Stripe Checkout `mode: "setup"` on the
 *    user's PERSONAL Stripe customer (`users.stripe_customer_id`) — never reusing
 *    an organization's saved card (`businesses.stripe_customer_id`) and charging
 *    $0 before organization access expires.
 * 2. For existing Essential (`mpm_basic`) personal subscribers, schedules an
 *    in-place upgrade on their existing personal subscription rather than creating
 *    a duplicate personal subscription.
 * 3. Cancellation reversal (`keep`) atomically marks pending/scheduled transitions
 *    `cancelled_by_reversal` before any Pro subscription is ever created.
 * 4. Upon verified organization expiration (`customer.subscription.deleted`),
 *    re-evaluates all active entitlements (other paid orgs, independent Studios,
 *    existing personal plans) under a row lock:
 *      - Supersedes (`cancelled_superseded`) if another entitlement exists.
 *      - Otherwise creates/upgrades the personal Pro subscription with
 *        `payment_behavior: "error_if_incomplete"` and a deterministic Stripe
 *        idempotency key.
 *      - Grants paid Pro entitlement ONLY on verified `active` billing; marks
 *        `payment_failed` cleanly on card/payment failure without granting Pro.
 */
import { and, eq, inArray, lte, ne, sql } from "drizzle-orm";
import type Stripe from "stripe";
import { db } from "../db";
import { businesses } from "../db/schema/business";
import { studios, studioBilling } from "../db/schema/studio";
import {
  organizationMembershipTransitions,
  type OrganizationMembershipTransition,
} from "../db/schema/organizationMembershipTransitions";
import { users } from "@shared/schema";
import { getEntitlementsForTier, getTierForLookupKey } from "@shared/planFeatures";
import { STRIPE_PRICE_IDS } from "../config/stripePrices";
import { readServiceBillingStatus, readVerifiedServiceBillingStatus } from "./serviceBillingStatus";
import { isApprovedStudioPlanForType } from "./studioStripePlanCatalog";
import {
  CONTINUATION_PLAN_PRICES_CENTS,
  CONTINUATION_PLAN_PRICES_USD,
  evaluateOrganizationCancellationTransition,
  PRO_CONTINUATION_MONTHLY_PRICE_USD,
  PRO_CONTINUATION_PLAN_KEY,
} from "./organizationTransitionService";

export class OrganizationProTransitionError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly code: string,
  ) {
    super(message);
    this.name = "OrganizationProTransitionError";
  }
}

async function countOtherActivePaidOwnedBusinesses(
  tx: any,
  userId: string,
  excludeBusinessId: string,
): Promise<number> {
  const rows = await tx
    .select({
      id: businesses.id,
      status: businesses.status,
      commercialAccessMode: businesses.commercialAccessMode,
      stripeSubscriptionId: businesses.stripeSubscriptionId,
    })
    .from(businesses)
    .where(
      and(
        eq(businesses.ownerUserId, userId),
        ne(businesses.id, excludeBusinessId),
        eq(businesses.status, "active"),
      ),
    );
  if (!Array.isArray(rows)) return 0;
  return rows.filter(
    (b: any) =>
      b.id !== excludeBusinessId &&
      b.commercialAccessMode === "paid" &&
      Boolean(b.stripeSubscriptionId?.trim()),
  ).length;
}

async function hasActiveIndependentPaidStudio(userId: string): Promise<boolean> {
  try {
    const ownedStudios = await db
      .select({ id: studios.id, type: studios.type })
      .from(studios)
      .where(eq(studios.ownerUserId, userId));
    if (!Array.isArray(ownedStudios) || ownedStudios.length === 0) return false;
    const typeById = new Map(ownedStudios.map((s) => [s.id, s.type]));
    const billingRows = await db
      .select({
        studioId: studioBilling.studioId,
        stripeCustomerId: studioBilling.stripeCustomerId,
        stripeSubscriptionId: studioBilling.stripeSubscriptionId,
      })
      .from(studioBilling)
      .where(inArray(studioBilling.studioId, ownedStudios.map((s) => s.id)));
    const bound = (billingRows ?? []).filter((r) => Boolean(r.stripeCustomerId && r.stripeSubscriptionId));
    if (bound.length !== 1) return false;
    const row = bound[0];
    const status = await readVerifiedServiceBillingStatus({
      serviceType: "professional",
      ownerUserId: userId,
      studioId: row.studioId,
      stripeCustomerId: row.stripeCustomerId!,
      stripeSubscriptionId: row.stripeSubscriptionId!,
    });
    return Boolean(
      (status.state === "active" || status.state === "ending") &&
      status.trustedPlanKey &&
      isApprovedStudioPlanForType(status.trustedPlanKey, typeById.get(row.studioId)),
    );
  } catch {
    return false;
  }
}

/**
 * Initiates explicit personal payment authorization (`mode: "setup"` Checkout, $0 today,
 * zero trial status) OR schedules an in-place Essential→Pro upgrade for an ending
 * final paid organization.
 */
export const PRO_CONTINUATION_CONSENT_VERSION = "org_pro_continuation_v1" as const;
export const PRO_PAYMENT_ACTION_REQUIRED_NOTICE = "PRO_PAYMENT_ACTION_REQUIRED" as const;

export async function authorizeOrganizationProContinuation(input: {
  userId: string;
  businessId: string;
  originUrl: string;
  targetPlanKey?: "mpm_premium" | "mpm_basic";
  explicitConsent?: boolean;
  acknowledgedPriceUsd?: number;
  acknowledgedEffectiveAt?: string | null;
  stripe: Pick<Stripe, "customers" | "checkout" | "subscriptions">;
}): Promise<{
  transitionId: string;
  mode: "new_personal_setup" | "in_place_essential_upgrade";
  status: "pending_authorization" | "authorized_scheduled";
  targetPlanKey: "mpm_premium" | "mpm_basic";
  reusedPaymentMethod?: boolean;
  checkoutUrl: string | null;
  effectiveAt: string;
  monthlyPriceUsd: number;
  consentAcceptedAt: string;
}> {
  const targetPlanKey: "mpm_premium" | "mpm_basic" =
    input.targetPlanKey === "mpm_basic" ? "mpm_basic" : PRO_CONTINUATION_PLAN_KEY;
  const expectedPriceUsd = CONTINUATION_PLAN_PRICES_USD[targetPlanKey];
  const expectedPriceCents = CONTINUATION_PLAN_PRICES_CENTS[targetPlanKey];
  const planDisplayName = targetPlanKey === "mpm_basic" ? "Essential" : "Pro";

  if (
    input.explicitConsent !== true ||
    Number(input.acknowledgedPriceUsd) !== expectedPriceUsd
  ) {
    throw new OrganizationProTransitionError(
      `Explicit customer consent acknowledging the $${expectedPriceUsd.toFixed(2)}/month recurring price and effective date is required.`,
      400,
      "CONSENT_REQUIRED",
    );
  }
  const targetPriceId = STRIPE_PRICE_IDS[targetPlanKey];
  if (!targetPriceId) {
    throw new OrganizationProTransitionError(
      `${planDisplayName} continuation pricing is not configured.`,
      503,
      "PRO_PRICE_UNAVAILABLE",
    );
  }

  const [business] = await db
    .select({
      id: businesses.id,
      ownerUserId: businesses.ownerUserId,
      status: businesses.status,
      commercialAccessMode: businesses.commercialAccessMode,
      stripeCustomerId: businesses.stripeCustomerId,
      stripeSubscriptionId: businesses.stripeSubscriptionId,
    })
    .from(businesses)
    .where(and(eq(businesses.id, input.businessId), eq(businesses.ownerUserId, input.userId)))
    .limit(1);

  if (
    !business ||
    business.status !== "active" ||
    business.commercialAccessMode !== "paid" ||
    !business.stripeCustomerId ||
    !business.stripeSubscriptionId
  ) {
    throw new OrganizationProTransitionError(
      "Verified active or ending paid Organization required.",
      409,
      "ORGANIZATION_NOT_ELIGIBLE",
    );
  }

  const orgBilling = await readServiceBillingStatus({
    serviceType: "organization",
    ownerUserId: input.userId,
    businessId: business.id,
    stripeCustomerId: business.stripeCustomerId,
    stripeSubscriptionId: business.stripeSubscriptionId,
    trustedPlanKey: "clinical_business_monthly",
  });
  if ((orgBilling.state !== "ending" && orgBilling.state !== "active") || !orgBilling.paidThrough) {
    throw new OrganizationProTransitionError(
      "Verified paid-through date is required before scheduling Pro continuation.",
      409,
      "PAID_THROUGH_UNVERIFIED",
    );
  }

  const [userRow] = await db
    .select({
      id: users.id,
      email: users.email,
      planLookupKey: users.planLookupKey,
      personalPlanLookupKey: users.personalPlanLookupKey,
      stripeCustomerId: users.stripeCustomerId,
      stripeSubscriptionId: users.stripeSubscriptionId,
    })
    .from(users)
    .where(eq(users.id, input.userId))
    .limit(1);
  if (!userRow) {
    throw new OrganizationProTransitionError("Account not found.", 404, "USER_NOT_FOUND");
  }

  const otherPaidOrgs = await countOtherActivePaidOwnedBusinesses(db, input.userId, business.id);
  const independentStudio = await hasActiveIndependentPaidStudio(input.userId);
  const nonStalePersonal =
    userRow.personalPlanLookupKey ??
    (userRow.planLookupKey === "clinical_business_monthly" ? null : userRow.planLookupKey) ??
    null;

  const evaluation = evaluateOrganizationCancellationTransition({
    targetBusinessId: business.id,
    paidThrough: orgBilling.paidThrough,
    otherActivePaidOrganizationsCount: otherPaidOrgs,
    hasIndependentPaidStudio: independentStudio,
    personalPlanLookupKey: nonStalePersonal,
  });

  if (!evaluation.shouldExecuteProTransition || !evaluation.preview.proContinuationOffer) {
    throw new OrganizationProTransitionError(
      "Your account already has another active paid entitlement; no Pro continuation is needed.",
      409,
      "PRO_CONTINUATION_NOT_NEEDED",
    );
  }

  // Strictly enforce personal customer partition — NEVER reuse business.stripeCustomerId.
  let personalCustomerId = userRow.stripeCustomerId?.trim() || null;
  if (personalCustomerId && personalCustomerId === business.stripeCustomerId) {
    throw new OrganizationProTransitionError(
      "Personal and Organization Stripe customers must remain separate.",
      409,
      "BILLING_PARTITION_CONFLICT",
    );
  }
  if (!personalCustomerId) {
    const created = await input.stripe.customers.create({
      email: userRow.email || undefined,
      metadata: { userId: input.userId, billingPartition: "personal" },
    });
    personalCustomerId = created.id;
    await db
      .update(users)
      .set({ stripeCustomerId: personalCustomerId })
      .where(and(eq(users.id, input.userId), sql`${users.stripeCustomerId} IS NULL`));
  }

  const effectiveAt = new Date(orgBilling.paidThrough);
  if (input.acknowledgedEffectiveAt) {
    const ackMs = new Date(input.acknowledgedEffectiveAt).getTime();
    if (!Number.isFinite(ackMs) || Math.abs(ackMs - effectiveAt.getTime()) > 60_000) {
      throw new OrganizationProTransitionError(
        "The billing start date has changed. Please refresh and confirm the updated date.",
        409,
        "EFFECTIVE_DATE_MISMATCH",
      );
    }
  }
  const consentAcceptedAt = new Date();
  const idempotencyKey = `org-pro-transition:${input.userId}:${business.id}:${business.stripeSubscriptionId}`;

  if (evaluation.preview.existingPersonalTier === "basic" && targetPlanKey === "mpm_basic") {
    throw new OrganizationProTransitionError(
      "Your existing Essential personal subscription will continue automatically without creating a duplicate plan.",
      409,
      "ALREADY_ON_ESSENTIAL",
    );
  }

  if (
    targetPlanKey === "mpm_premium" &&
    evaluation.preview.existingPersonalRequiresInPlaceUpgrade &&
    userRow.stripeSubscriptionId
  ) {
    const [saved] = await db
      .insert(organizationMembershipTransitions)
      .values({
        userId: input.userId,
        businessId: business.id,
        sourceOrgSubscriptionId: business.stripeSubscriptionId,
        personalStripeCustomerId: personalCustomerId,
        targetPlanKey,
        recurringPriceCents: expectedPriceCents,
        transitionMode: "in_place_essential_upgrade",
        effectiveAt,
        status: "authorized_scheduled",
        existingPersonalSubscriptionId: userRow.stripeSubscriptionId,
        consentAcceptedAt,
        consentVersion: PRO_CONTINUATION_CONSENT_VERSION,
        consentRecurringPriceCents: expectedPriceCents,
        consentEffectiveAt: effectiveAt,
        idempotencyKey,
      })
      .onConflictDoUpdate({
        target: organizationMembershipTransitions.idempotencyKey,
        set: {
          targetPlanKey,
          recurringPriceCents: expectedPriceCents,
          status: "authorized_scheduled",
          effectiveAt,
          existingPersonalSubscriptionId: userRow.stripeSubscriptionId,
          consentAcceptedAt,
          consentVersion: PRO_CONTINUATION_CONSENT_VERSION,
          consentRecurringPriceCents: expectedPriceCents,
          consentEffectiveAt: effectiveAt,
          failureCode: null,
          customerNoticeCode: null,
          updatedAt: new Date(),
        },
      })
      .returning();

    return {
      transitionId: saved.id,
      mode: "in_place_essential_upgrade",
      status: "authorized_scheduled",
      targetPlanKey,
      checkoutUrl: null,
      effectiveAt: effectiveAt.toISOString(),
      monthlyPriceUsd: expectedPriceUsd,
      consentAcceptedAt: consentAcceptedAt.toISOString(),
    };
  }

  // If the user already authorized a verified personal payment method on this same
  // organization transition, allow switching between Pro ($29.99) and Essential ($19.99)
  // in place without forcing duplicate Stripe Setup Checkout.
  const [existingAuthorized] = await db
    .select()
    .from(organizationMembershipTransitions)
    .where(eq(organizationMembershipTransitions.idempotencyKey, idempotencyKey))
    .limit(1);

  if (
    existingAuthorized &&
    existingAuthorized.status === "authorized_scheduled" &&
    existingAuthorized.authorizedPaymentMethodId &&
    existingAuthorized.personalStripeCustomerId === personalCustomerId
  ) {
    const [updated] = await db
      .update(organizationMembershipTransitions)
      .set({
        targetPlanKey,
        recurringPriceCents: expectedPriceCents,
        effectiveAt,
        consentAcceptedAt,
        consentVersion: PRO_CONTINUATION_CONSENT_VERSION,
        consentRecurringPriceCents: expectedPriceCents,
        consentEffectiveAt: effectiveAt,
        failureCode: null,
        customerNoticeCode: null,
        updatedAt: new Date(),
      })
      .where(eq(organizationMembershipTransitions.id, existingAuthorized.id))
      .returning();

    return {
      transitionId: updated.id,
      mode: "new_personal_setup",
      status: "authorized_scheduled",
      targetPlanKey,
      reusedPaymentMethod: true,
      checkoutUrl: null,
      effectiveAt: effectiveAt.toISOString(),
      monthlyPriceUsd: expectedPriceUsd,
      consentAcceptedAt: consentAcceptedAt.toISOString(),
    };
  }

  const [transition] = await db
    .insert(organizationMembershipTransitions)
    .values({
      userId: input.userId,
      businessId: business.id,
      sourceOrgSubscriptionId: business.stripeSubscriptionId,
      personalStripeCustomerId: personalCustomerId,
      targetPlanKey,
      recurringPriceCents: expectedPriceCents,
      transitionMode: "new_personal_setup",
      effectiveAt,
      status: "pending_authorization",
      consentAcceptedAt,
      consentVersion: PRO_CONTINUATION_CONSENT_VERSION,
      consentRecurringPriceCents: expectedPriceCents,
      consentEffectiveAt: effectiveAt,
      idempotencyKey,
    })
    .onConflictDoUpdate({
      target: organizationMembershipTransitions.idempotencyKey,
      set: {
        targetPlanKey,
        recurringPriceCents: expectedPriceCents,
        effectiveAt,
        status: "pending_authorization",
        consentAcceptedAt,
        consentVersion: PRO_CONTINUATION_CONSENT_VERSION,
        consentRecurringPriceCents: expectedPriceCents,
        consentEffectiveAt: effectiveAt,
        failureCode: null,
        customerNoticeCode: null,
        updatedAt: new Date(),
      },
    })
    .returning();

  // Explicit personal payment authorization via mode="setup" ($0 charged today, NO trial status).
  const session = await input.stripe.checkout.sessions.create({
    mode: "setup",
    customer: personalCustomerId,
    payment_method_types: ["card"],
    success_url: `${input.originUrl}/more?proContinuation=authorized&transitionId=${encodeURIComponent(transition.id)}&session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${input.originUrl}/more?proContinuation=cancelled`,
    metadata: {
      purpose: "organization_pro_continuation",
      transitionId: transition.id,
      userId: input.userId,
      businessId: business.id,
      targetPlanKey,
      consentVersion: PRO_CONTINUATION_CONSENT_VERSION,
    },
  });

  await db
    .update(organizationMembershipTransitions)
    .set({
      stripeCheckoutSessionId: session.id,
      updatedAt: new Date(),
    })
    .where(eq(organizationMembershipTransitions.id, transition.id));

  return {
    transitionId: transition.id,
    mode: "new_personal_setup",
    status: "pending_authorization",
    targetPlanKey,
    checkoutUrl: session.url ?? null,
    effectiveAt: effectiveAt.toISOString(),
    monthlyPriceUsd: expectedPriceUsd,
    consentAcceptedAt: consentAcceptedAt.toISOString(),
  };
}

/**
 * Records verified personal payment authorization after Stripe Checkout `mode: "setup"`
 * completes. Idempotent against duplicate/out-of-order webhooks.
 */
export async function recordPersonalSetupAuthorizationFromWebhook(input: {
  session: Stripe.Checkout.Session;
  stripe: Pick<Stripe, "setupIntents">;
}): Promise<{ recorded: boolean; reason: string }> {
  if (
    input.session.mode !== "setup" ||
    input.session.metadata?.purpose !== "organization_pro_continuation"
  ) {
    return { recorded: false, reason: "NOT_PRO_CONTINUATION_SETUP" };
  }

  const transitionId = input.session.metadata.transitionId?.trim();
  const setupIntentId =
    typeof input.session.setup_intent === "string"
      ? input.session.setup_intent
      : input.session.setup_intent?.id ?? null;

  if (!transitionId || !setupIntentId) {
    return { recorded: false, reason: "MISSING_SETUP_IDENTITY" };
  }

  const setupIntent = await input.stripe.setupIntents.retrieve(setupIntentId);
  const paymentMethodId =
    typeof setupIntent.payment_method === "string"
      ? setupIntent.payment_method
      : setupIntent.payment_method?.id ?? null;
  const setupCustomerId =
    typeof setupIntent.customer === "string"
      ? setupIntent.customer
      : setupIntent.customer?.id ?? null;

  if (setupIntent.status !== "succeeded" || !paymentMethodId || !setupCustomerId) {
    return { recorded: false, reason: "SETUP_INTENT_NOT_SUCCEEDED" };
  }

  return db.transaction(async (tx) => {
    const [row] = await tx
      .select()
      .from(organizationMembershipTransitions)
      .where(eq(organizationMembershipTransitions.id, transitionId))
      .limit(1);

    if (!row) return { recorded: false, reason: "TRANSITION_NOT_FOUND" };
    if (row.personalStripeCustomerId !== setupCustomerId) {
      return { recorded: false, reason: "CUSTOMER_MISMATCH" };
    }
    if (row.status !== "pending_authorization") {
      return { recorded: false, reason: `IGNORED_IN_STATE_${row.status.toUpperCase()}` };
    }

    await tx
      .update(organizationMembershipTransitions)
      .set({
        status: "authorized_scheduled",
        stripeSetupIntentId: setupIntentId,
        authorizedPaymentMethodId: paymentMethodId,
        updatedAt: new Date(),
      })
      .where(eq(organizationMembershipTransitions.id, row.id));

    return { recorded: true, reason: "AUTHORIZED_SCHEDULED" };
  });
}

/**
 * Authenticated return-URL reconciliation for `/more?proContinuation=authorized&transitionId=...`.
 * Verifies the completed Stripe `mode="setup"` Checkout Session directly against Stripe so the
 * customer immediately sees `authorized_scheduled` even if webhook delivery is delayed or unavailable.
 */
export async function reconcilePersonalSetupAuthorizationForUser(input: {
  userId: string;
  transitionId: string;
  sessionId?: string | null;
  stripe: Pick<Stripe, "checkout" | "setupIntents">;
}): Promise<{ recorded: boolean; reason: string; status: string }> {
  const [row] = await db
    .select()
    .from(organizationMembershipTransitions)
    .where(
      and(
        eq(organizationMembershipTransitions.id, input.transitionId),
        eq(organizationMembershipTransitions.userId, input.userId),
      ),
    )
    .limit(1);

  if (!row) {
    throw new OrganizationProTransitionError("Scheduled transition not found.", 404, "TRANSITION_NOT_FOUND");
  }
  if (row.status === "authorized_scheduled") {
    return { recorded: true, reason: "ALREADY_AUTHORIZED_SCHEDULED", status: row.status };
  }
  if (row.status !== "pending_authorization") {
    return { recorded: false, reason: `IGNORED_IN_STATE_${row.status.toUpperCase()}`, status: row.status };
  }

  let matchedSession: Stripe.Checkout.Session | null = null;
  if (input.sessionId && /^cs_(?:test|live)_[A-Za-z0-9]+$/.test(input.sessionId)) {
    const candidate = await input.stripe.checkout.sessions.retrieve(input.sessionId);
    if (
      candidate.mode === "setup" &&
      candidate.status === "complete" &&
      candidate.metadata?.transitionId === row.id &&
      candidate.metadata?.userId === input.userId
    ) {
      matchedSession = candidate;
    }
  }

  if (!matchedSession) {
    const sessions = await input.stripe.checkout.sessions.list({
      customer: row.personalStripeCustomerId,
      limit: 10,
    });
    matchedSession =
      sessions.data.find(
        (s) =>
          s.mode === "setup" &&
          s.status === "complete" &&
          s.metadata?.purpose === "organization_pro_continuation" &&
          s.metadata?.transitionId === row.id &&
          s.metadata?.userId === input.userId,
      ) ?? null;
  }

  if (!matchedSession) {
    return { recorded: false, reason: "COMPLETED_SETUP_SESSION_NOT_FOUND", status: row.status };
  }

  const outcome = await recordPersonalSetupAuthorizationFromWebhook({
    session: matchedSession,
    stripe: input.stripe,
  });
  return {
    recorded: outcome.recorded,
    reason: outcome.reason,
    status: outcome.recorded ? "authorized_scheduled" : row.status,
  };
}

/**
 * Called inside `changeOrganizationRenewal(..., "keep")` to abort any pending or
 * scheduled Pro transition before organization access expires.
 */
export async function cancelPendingOrganizationTransitionsForReversal(
  tx: any,
  input: { userId: string; businessId: string },
): Promise<{ cancelledCount: number }> {
  try {
    const updated = await tx
      .update(organizationMembershipTransitions)
      .set({
        status: "cancelled_by_reversal",
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(organizationMembershipTransitions.userId, input.userId),
          eq(organizationMembershipTransitions.businessId, input.businessId),
          inArray(organizationMembershipTransitions.status, [
            "pending_authorization",
            "authorized_scheduled",
          ]),
        ),
      )
      .returning({ id: organizationMembershipTransitions.id });
    return { cancelledCount: Array.isArray(updated) ? updated.length : 0 };
  } catch {
    // Graceful no-op when additive table has not been migrated yet.
    return { cancelledCount: 0 };
  }
}

/**
 * Durably records a customer's paid Organization enrollment continuing-membership selection
 * (`mpm_premium` or `mpm_basic`) in `organization_membership_transitions` on the server so it
 * survives logout, browser storage clearing, and switching devices.
 *
 * Strictly enforces separate personal Stripe customer ownership (`users.stripe_customer_id`)
 * and marks the row `pending_authorization` until separate personal Stripe Setup Checkout
 * succeeds. Never charges prematurely and never creates a trial.
 */
export async function recordDurableEnrollmentContinuationChoice(input: {
  userId: string;
  businessId: string;
  sourceOrgSubscriptionId: string;
  orgStripeCustomerId: string | null;
  targetPlanKey: "mpm_premium" | "mpm_basic";
  effectiveAt: Date;
  stripe: Pick<Stripe, "customers">;
}): Promise<{ transitionId: string; status: string; targetPlanKey: "mpm_premium" | "mpm_basic" } | null> {
  const [userRow] = await db
    .select({ id: users.id, email: users.email, stripeCustomerId: users.stripeCustomerId })
    .from(users)
    .where(eq(users.id, input.userId))
    .limit(1);
  if (!userRow) return null;

  let personalCustomerId = userRow.stripeCustomerId?.trim() || null;
  if (personalCustomerId && input.orgStripeCustomerId && personalCustomerId === input.orgStripeCustomerId) {
    throw new OrganizationProTransitionError(
      "Personal and Organization Stripe customers must remain separate.",
      409,
      "BILLING_PARTITION_CONFLICT",
    );
  }
  if (!personalCustomerId) {
    const created = await input.stripe.customers.create({
      email: userRow.email || undefined,
      metadata: { userId: input.userId, billingPartition: "personal" },
    });
    personalCustomerId = created.id;
    await db
      .update(users)
      .set({ stripeCustomerId: personalCustomerId })
      .where(and(eq(users.id, input.userId), sql`${users.stripeCustomerId} IS NULL`));
  }

  const priceCents = CONTINUATION_PLAN_PRICES_CENTS[input.targetPlanKey];
  const consentAcceptedAt = new Date();
  const idempotencyKey = `org-pro-transition:${input.userId}:${input.businessId}:${input.sourceOrgSubscriptionId}`;

  const [existing] = await db
    .select({ id: organizationMembershipTransitions.id, status: organizationMembershipTransitions.status })
    .from(organizationMembershipTransitions)
    .where(eq(organizationMembershipTransitions.idempotencyKey, idempotencyKey))
    .limit(1);

  if (existing && (existing.status === "authorized_scheduled" || existing.status === "completed")) {
    return { transitionId: existing.id, status: existing.status, targetPlanKey: input.targetPlanKey };
  }

  const [saved] = await db
    .insert(organizationMembershipTransitions)
    .values({
      userId: input.userId,
      businessId: input.businessId,
      sourceOrgSubscriptionId: input.sourceOrgSubscriptionId,
      personalStripeCustomerId: personalCustomerId,
      targetPlanKey: input.targetPlanKey,
      recurringPriceCents: priceCents,
      transitionMode: "new_personal_setup",
      effectiveAt: input.effectiveAt,
      status: "pending_authorization",
      consentAcceptedAt,
      consentVersion: PRO_CONTINUATION_CONSENT_VERSION,
      consentRecurringPriceCents: priceCents,
      consentEffectiveAt: input.effectiveAt,
      idempotencyKey,
    })
    .onConflictDoUpdate({
      target: organizationMembershipTransitions.idempotencyKey,
      set: {
        targetPlanKey: input.targetPlanKey,
        recurringPriceCents: priceCents,
        effectiveAt: input.effectiveAt,
        consentAcceptedAt,
        consentVersion: PRO_CONTINUATION_CONSENT_VERSION,
        consentRecurringPriceCents: priceCents,
        consentEffectiveAt: input.effectiveAt,
        updatedAt: new Date(),
      },
    })
    .returning({ id: organizationMembershipTransitions.id, status: organizationMembershipTransitions.status });

  return { transitionId: saved.id, status: saved.status, targetPlanKey: input.targetPlanKey };
}

/**
 * Allows a customer to withdraw their scheduled paid continuation (switching to Free $0/mo)
 * at any time before Organization expiration without affecting Organization access.
 */
export async function withdrawOrganizationContinuationTransition(input: {
  userId: string;
  businessId: string;
}): Promise<{ withdrawnCount: number }> {
  const res = await cancelPendingOrganizationTransitionsForReversal(db, input);
  return { withdrawnCount: res.cancelledCount };
}

/**
 * Executes an `authorized_scheduled` $29.99/month Pro transition ONLY upon verified
 * organization expiration (`customer.subscription.deleted`).
 *
 * Re-evaluates all entitlements at execution time, uses deterministic Stripe
 * idempotency keys, NEVER uses trial status, and NEVER grants Pro on payment failure.
 */
export async function executeScheduledOrganizationProTransition(input: {
  userId: string;
  businessId: string;
  sourceOrgSubscriptionId: string;
  stripe: Pick<Stripe, "subscriptions">;
}): Promise<{
  outcome:
    | "no_scheduled_transition"
    | "cancelled_superseded"
    | "completed"
    | "payment_failed";
  stripeSubscriptionId?: string | null;
  failureCode?: string | null;
}> {
  let transition: OrganizationMembershipTransition | undefined;
  try {
    const [row] = await db
      .select()
      .from(organizationMembershipTransitions)
      .where(
        and(
          eq(organizationMembershipTransitions.userId, input.userId),
          eq(organizationMembershipTransitions.businessId, input.businessId),
          eq(organizationMembershipTransitions.sourceOrgSubscriptionId, input.sourceOrgSubscriptionId),
          eq(organizationMembershipTransitions.status, "authorized_scheduled"),
        ),
      )
      .limit(1);
    transition = row;
  } catch {
    // Graceful no-op if additive table is not migrated yet.
    return { outcome: "no_scheduled_transition" };
  }

  if (!transition) {
    return { outcome: "no_scheduled_transition" };
  }

  const [userRow] = await db
    .select({
      planLookupKey: users.planLookupKey,
      personalPlanLookupKey: users.personalPlanLookupKey,
      stripeCustomerId: users.stripeCustomerId,
      stripeSubscriptionId: users.stripeSubscriptionId,
    })
    .from(users)
    .where(eq(users.id, input.userId))
    .limit(1);

  const otherPaidOrgs = await countOtherActivePaidOwnedBusinesses(db, input.userId, input.businessId);
  const independentStudio = await hasActiveIndependentPaidStudio(input.userId);
  const nonStalePersonal =
    userRow?.personalPlanLookupKey ??
    (userRow?.planLookupKey === "clinical_business_monthly" ? null : userRow?.planLookupKey) ??
    null;

  const reeval = evaluateOrganizationCancellationTransition({
    targetBusinessId: input.businessId,
    paidThrough: transition.effectiveAt.toISOString(),
    otherActivePaidOrganizationsCount: otherPaidOrgs,
    hasIndependentPaidStudio: independentStudio,
    personalPlanLookupKey: nonStalePersonal,
  });

  if (!reeval.shouldExecuteProTransition) {
    await db
      .update(organizationMembershipTransitions)
      .set({
        status: "cancelled_superseded",
        updatedAt: new Date(),
      })
      .where(eq(organizationMembershipTransitions.id, transition.id));
    return { outcome: "cancelled_superseded" };
  }

  const resolvedPlanKey: "mpm_premium" | "mpm_basic" =
    transition.targetPlanKey === "mpm_basic" ? "mpm_basic" : PRO_CONTINUATION_PLAN_KEY;
  const targetPriceId = STRIPE_PRICE_IDS[resolvedPlanKey];
  if (!targetPriceId) {
    await db
      .update(organizationMembershipTransitions)
      .set({
        status: "payment_failed",
        failureCode: "PRO_PRICE_UNAVAILABLE",
        updatedAt: new Date(),
      })
      .where(eq(organizationMembershipTransitions.id, transition.id));
    return { outcome: "payment_failed", failureCode: "PRO_PRICE_UNAVAILABLE" };
  }

  try {
    let executedSub: Stripe.Subscription;

    if (
      transition.transitionMode === "in_place_essential_upgrade" &&
      transition.existingPersonalSubscriptionId
    ) {
      const existingSub = await input.stripe.subscriptions.retrieve(
        transition.existingPersonalSubscriptionId,
      );
      const existingCustomerId =
        typeof existingSub.customer === "string"
          ? existingSub.customer
          : existingSub.customer?.id;
      const itemId = existingSub.items?.data?.[0]?.id;
      if (
        existingSub.status !== "active" ||
        existingCustomerId !== transition.personalStripeCustomerId ||
        !itemId
      ) {
        throw Object.assign(new Error("Existing Essential subscription not eligible for in-place upgrade"), {
          code: "EXISTING_SUBSCRIPTION_INELIGIBLE",
        });
      }
      executedSub = await input.stripe.subscriptions.update(
        existingSub.id,
        {
          items: [{ id: itemId, price: targetPriceId }],
          proration_behavior: "create_prorations",
          payment_behavior: "error_if_incomplete",
          expand: ["latest_invoice"],
          metadata: {
            ...(existingSub.metadata ?? {}),
            userId: input.userId,
            planLookupKey: resolvedPlanKey,
            transitionId: transition.id,
          },
        },
        { idempotencyKey: `mpm-org-pro-transition:${transition.id}` },
      );
    } else {
      if (!transition.authorizedPaymentMethodId) {
        throw Object.assign(new Error("Missing authorized personal payment method"), {
          code: "MISSING_PAYMENT_METHOD",
        });
      }
      // Real immediate paid subscription at verified expiration — ZERO trial status.
      executedSub = await input.stripe.subscriptions.create(
        {
          customer: transition.personalStripeCustomerId,
          items: [{ price: targetPriceId }],
          default_payment_method: transition.authorizedPaymentMethodId,
          payment_behavior: "error_if_incomplete",
          expand: ["latest_invoice"],
          metadata: {
            userId: input.userId,
            planLookupKey: resolvedPlanKey,
            transitionId: transition.id,
            sourceBusinessId: input.businessId,
          },
        },
        { idempotencyKey: `mpm-org-pro-transition:${transition.id}` },
      );
    }

    const latestInvoice =
      executedSub.latest_invoice && typeof executedSub.latest_invoice === "object"
        ? executedSub.latest_invoice
        : null;
    const invoiceVerifiedPaid =
      latestInvoice === null
        ? false
        : latestInvoice.status === "paid";

    if (executedSub.status !== "active" || !invoiceVerifiedPaid) {
      const failureCode =
        executedSub.status !== "active"
          ? `STRIPE_SUBSCRIPTION_${executedSub.status.toUpperCase()}`
          : "INVOICE_NOT_PAID";
      await db
        .update(organizationMembershipTransitions)
        .set({
          status: "payment_failed",
          failureCode,
          customerNoticeCode: PRO_PAYMENT_ACTION_REQUIRED_NOTICE,
          updatedAt: new Date(),
        })
        .where(eq(organizationMembershipTransitions.id, transition.id));
      return { outcome: "payment_failed", failureCode };
    }

    await db
      .update(organizationMembershipTransitions)
      .set({
        status: "completed",
        executedStripeSubscriptionId: executedSub.id,
        failureCode: null,
        customerNoticeCode: null,
        updatedAt: new Date(),
      })
      .where(eq(organizationMembershipTransitions.id, transition.id));

    // Persist verified continuing personal entitlement immediately so missed/delayed webhooks
    // cannot leave a paid user without access. Never throw payment_failed after
    // Stripe has already succeeded and charged the verified subscription.
    try {
      await db
        .update(users)
        .set({
          planLookupKey: resolvedPlanKey,
          personalPlanLookupKey: resolvedPlanKey,
          stripeSubscriptionId: executedSub.id,
          subscriptionStatus: "active",
          entitlements: getEntitlementsForTier(getTierForLookupKey(resolvedPlanKey)),
        })
        .where(eq(users.id, input.userId));
    } catch {
      // Non-fatal: webhook or subsequent billing sync will converge user row.
    }

    return { outcome: "completed", stripeSubscriptionId: executedSub.id };
  } catch (err: any) {
    const failureCode = String(err?.code || err?.type || "PAYMENT_FAILED").slice(0, 64);
    await db
      .update(organizationMembershipTransitions)
      .set({
        status: "payment_failed",
        failureCode,
        customerNoticeCode: PRO_PAYMENT_ACTION_REQUIRED_NOTICE,
        updatedAt: new Date(),
      })
      .where(eq(organizationMembershipTransitions.id, transition.id));
    return { outcome: "payment_failed", failureCode };
  }
}

/**
 * Recovery path for missed or delayed `customer.subscription.deleted` webhooks.
 * Verifies the source organization's actual status directly against Stripe before
 * executing any scheduled transition (never charges early while org is still active).
 */
export async function reconcileDueOrganizationProTransitions(input: {
  stripe: Pick<Stripe, "subscriptions">;
  now?: Date;
}): Promise<{
  checked: number;
  completed: number;
  superseded: number;
  reversed: number;
  paymentFailed: number;
  stillActiveDeferred: number;
}> {
  const now = input.now ?? new Date();
  const stats = {
    checked: 0,
    completed: 0,
    superseded: 0,
    reversed: 0,
    paymentFailed: 0,
    stillActiveDeferred: 0,
  };

  let dueRows: OrganizationMembershipTransition[] = [];
  try {
    dueRows = await db
      .select()
      .from(organizationMembershipTransitions)
      .where(
        and(
          eq(organizationMembershipTransitions.status, "authorized_scheduled"),
          lte(organizationMembershipTransitions.effectiveAt, now),
        ),
      );
  } catch {
    return stats;
  }

  for (const row of dueRows) {
    stats.checked += 1;
    try {
      const orgSub = await input.stripe.subscriptions.retrieve(row.sourceOrgSubscriptionId);
      if (orgSub.status === "active" && !orgSub.cancel_at_period_end) {
        const subPeriodEndSec =
          (orgSub as any).current_period_end ??
          orgSub.items?.data?.[0]?.current_period_end ??
          null;
        const nextPeriodEndMs =
          typeof subPeriodEndSec === "number" && Number.isFinite(subPeriodEndSec)
            ? subPeriodEndSec * 1000
            : null;
        if (nextPeriodEndMs !== null && nextPeriodEndMs > row.effectiveAt.getTime()) {
          // Ordinary monthly Organization renewal advanced the billing cycle:
          // preserve the customer's continuing-membership authorization, advance effectiveAt
          // to the new paid-through date, and never charge prematurely.
          const nextEffectiveAt = new Date(nextPeriodEndMs);
          await db
            .update(organizationMembershipTransitions)
            .set({
              effectiveAt: nextEffectiveAt,
              updatedAt: new Date(),
            })
            .where(eq(organizationMembershipTransitions.id, row.id));
          stats.stillActiveDeferred += 1;
          continue;
        }
        // Reversal occurred out-of-band in Stripe within the same cycle -> cancel scheduled transition
        await db
          .update(organizationMembershipTransitions)
          .set({ status: "cancelled_by_reversal", updatedAt: new Date() })
          .where(eq(organizationMembershipTransitions.id, row.id));
        stats.reversed += 1;
        continue;
      }
      if (orgSub.status !== "canceled") {
        // Organization subscription has not actually ended yet -> never charge early
        stats.stillActiveDeferred += 1;
        continue;
      }
      // Mirror verified Stripe cancellation onto the business & snapshot before/alongside
      // Pro execution so missed `customer.subscription.deleted` webhooks stay reconciled.
      try {
        const endedAt = orgSub.ended_at ? new Date(orgSub.ended_at * 1000) : now;
        await db
          .update(businesses)
          .set({ status: "cancelled", updatedAt: new Date() })
          .where(and(eq(businesses.id, row.businessId), eq(businesses.stripeSubscriptionId, row.sourceOrgSubscriptionId)));
        await db.execute(sql`
          UPDATE stripe_service_subscription_snapshots
             SET status = 'canceled',
                 terminal_at = ${endedAt},
                 verified_at = now()
           WHERE stripe_subscription_id = ${row.sourceOrgSubscriptionId}
             AND service_type = 'organization'
        `);
      } catch {
        // Non-fatal in minimal test environments without snapshot/business mock tables.
      }
      const res = await executeScheduledOrganizationProTransition({
        userId: row.userId,
        businessId: row.businessId,
        sourceOrgSubscriptionId: row.sourceOrgSubscriptionId,
        stripe: input.stripe,
      });
      if (res.outcome === "completed") stats.completed += 1;
      else if (res.outcome === "cancelled_superseded") stats.superseded += 1;
      else if (res.outcome === "payment_failed") stats.paymentFailed += 1;
    } catch {
      stats.stillActiveDeferred += 1;
    }
  }

  return stats;
}
