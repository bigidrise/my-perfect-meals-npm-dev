import { Router } from "express";
import Stripe from "../services/isolatedStripeClient";
import type { LookupKey } from "../../client/src/data/planSkus";
import { requireAuth } from "../middleware/requireAuth";
import { getTrustedCheckoutPlan } from "../services/stripePlanCatalog";
import { assertStripeBillingOwnership, getStripeKeyMode } from "../services/stripeRuntimePolicy";
import { reconcileCheckoutSession } from "../services/stripeReconciliationService";
import {
  CheckoutBillingConflictError,
  assertNoOtherActiveUserSubscription,
  consumerCheckoutIdempotencyKey,
  findBlockingMpmSubscription,
  resolveCanonicalCheckoutCustomer,
} from "../services/stripeCheckoutGuard";
import { updateUserSubscription } from "../services/subscriptionService";
import { claimStripeIdentityOwnership } from "../services/stripeIdentityOwnershipService";
import { db, pool } from "../db";
import { billingCheckoutCreator, billingSafeguardsEnabled, billingSafetyResponse, managedBillingPrices } from "../services/billingSafeguards/runtime";
import { assertPersonalCheckoutPlan } from "../services/billingSafeguards/subjects";
import {
  previewPersonalPlanChange,
  confirmPersonalPlanChange,
  cancelPersonalSubscriptionAtPeriodEnd,
} from "../services/billingSafeguards/planChanges";
import { STRIPE_PRICE_IDS } from "../config/stripePrices";
import { users } from "@shared/schema";
import { and, eq, inArray, isNotNull, isNull, or, sql } from "drizzle-orm";
import { stripeBillingEvents, stripeIdentityOwners } from "../db/schema/stripeBilling";
import { studios, studioBilling } from "../db/schema/studio";
import { businesses } from "../db/schema/business";
import { serviceBillingSnapshots } from "../db/schema/serviceBillingSnapshots";
import { randomUUID } from "node:crypto";
import { getBusinessOfferCheckoutAttribution } from "../services/businessOfferLinkService";
import { validateRewardfulReferralForAffiliate } from "../services/rewardfulApi";
import { getExpiredOrganizationForReconnect } from "../services/organizationBillingLifecycleService";
import {
  readServiceBillingStatus,
  readVerifiedServiceBillingStatus,
  resolveServiceBillingStatus,
} from "../services/serviceBillingStatus";
import { isApprovedStudioPlanForType } from "../services/studioStripePlanCatalog";
import { prepareVerifiedSnapshotHook } from "../services/verifiedServiceBillingWriter";

const PERSONAL_PLAN_KEY_SET = new Set([
  "mpm_basic",
  "mpm_basic_monthly",
  "mpm_basic_plan_999",
  "mpm_premium",
  "mpm_premium_monthly",
  "mpm_premium_beta_monthly",
  "mpm_upgrade_monthly",
  "mpm_upgrade_beta_monthly",
  "mpm_premium_plan_1999",
  "mpm_ultimate",
  "mpm_ultimate_monthly",
  "mpm_ultimate_plan_2999",
  "mpm_guidance",
  "mpm_family_base",
  "mpm_family_base_monthly",
  "mpm_family_premium",
  "mpm_family_all_upgrade_monthly",
  "mpm_family_all_premium_monthly",
  "mpm_family_ultimate",
  "mpm_family_all_ultimate_monthly",
]);

function isPersonalPlanKey(planKey: string | null | undefined): boolean {
  return Boolean(planKey && PERSONAL_PLAN_KEY_SET.has(planKey));
}
import {
  businessPilotActivationEnabled, assertOrganizationChargeAllowed,
  validateOrganizationBillingConsent, BusinessPilotActivationError,
  ORGANIZATION_BILLING_TERMS_VERSION,
} from "../services/businessPilotActivationPolicy";
import { organizationQuoteFromPrice, recordOrganizationCheckoutConsent } from "../services/organizationCheckoutConsent";
import { organizationPaidContinuationEnabled, assertOrganizationPaidContinuationPurchaseAllowed, assertOrganizationContinuationPrice } from "../services/organizationPaidContinuationPolicy";
import { resolveStripeRedirectOrigin } from "../services/stripeRedirectOrigin";
import { recordDurableEnrollmentContinuationChoice } from "../services/organizationProTransitionExecutionService";

function pilotBillingError(error: unknown, res: any) {
  if (!(error instanceof BusinessPilotActivationError)) return false;
  res.status(error.statusCode).json({ error: error.message, code: error.code });
  return true;
}

const router = Router();

const stripeKey = process.env.STRIPE_SECRET_KEY ?? "";

const keyMode = stripeKey.startsWith("sk_live_")
  ? "LIVE"
  : stripeKey.startsWith("sk_test_")
    ? "TEST"
    : "UNKNOWN";

const stripe = stripeKey
  ? new Stripe(stripeKey, { apiVersion: "2024-06-20" as any })
  : null;

function getUserId(req: any): string | null {
  if (req.authUser?.id) return req.authUser.id as string;

  if (req.session?.userId) return req.session.userId as string;

  return null;
}

/**
 * Build the Personal-checkout exclusion set from the exact Studio row and
 * authoritative billing snapshot. Customer IDs from studio_billing are never
 * accepted as Personal customers; subscriptions are ignored as Personal
 * blockers only when ownership and verified snapshot identity all agree.
 */
async function getOwnedStudioBillingIdentities(userId: string): Promise<{
  customerIds: string[];
  subscriptionIds: string[];
  activeSubscriptionIds: string[];
}> {
  const owned = await db.select({
    studioId: studios.id,
    customerId: studioBilling.stripeCustomerId,
    subscriptionId: studioBilling.stripeSubscriptionId,
    planKey: studioBilling.planCode,
  }).from(studios)
    .innerJoin(studioBilling, eq(studioBilling.studioId, studios.id))
    .where(eq(studios.ownerUserId, userId))
    .limit(2);
  if (owned.length > 1) {
    throw new CheckoutBillingConflictError(
      "BILLING_IDENTITY_REVIEW_REQUIRED",
      "Multiple Studio billing identities need review before Personal checkout.",
    );
  }

  const customerIds = owned.flatMap(({ customerId }) => customerId ? [customerId] : []);
  const subscriptionIds: string[] = [];
  const activeSubscriptionIds: string[] = [];
  for (const studio of owned) {
    if (!studio.customerId || !studio.subscriptionId) continue;
    const [snapshot] = await db.select().from(serviceBillingSnapshots)
      .where(eq(serviceBillingSnapshots.stripeSubscriptionId, studio.subscriptionId))
      .limit(1);
    const claims = await db.select({
      identityType: stripeIdentityOwners.identityType,
      identityValue: stripeIdentityOwners.identityValue,
    }).from(stripeIdentityOwners).where(and(
      eq(stripeIdentityOwners.ownerUserId, userId),
      isNull(stripeIdentityOwners.businessId),
      or(
        and(
          eq(stripeIdentityOwners.identityType, "customer"),
          eq(stripeIdentityOwners.identityValue, studio.customerId),
        ),
        and(
          eq(stripeIdentityOwners.identityType, "subscription"),
          eq(stripeIdentityOwners.identityValue, studio.subscriptionId),
        ),
      ),
    ));
    const customerClaimed = claims.some((claim) =>
      claim.identityType === "customer" && claim.identityValue === studio.customerId);
    const subscriptionClaimed = claims.some((claim) =>
      claim.identityType === "subscription" && claim.identityValue === studio.subscriptionId);
    if (!customerClaimed || !subscriptionClaimed) continue;
    const billing = resolveServiceBillingStatus({
      serviceType: "professional",
      ownerUserId: userId,
      stripeCustomerId: studio.customerId,
      stripeSubscriptionId: studio.subscriptionId,
      studioId: studio.studioId,
      trustedPlanKey: studio.planKey,
    }, snapshot ?? null);
    if (billing.state !== "needs_review") subscriptionIds.push(studio.subscriptionId);
    if (billing.state === "active" || billing.state === "ending") activeSubscriptionIds.push(studio.subscriptionId);
  }
  return { customerIds, subscriptionIds, activeSubscriptionIds };
}

interface CheckoutRequestBody {
  sku?: LookupKey;
  priceLookupKey?: LookupKey;
  context?: string;
  rewardfulReferralId?: string;
  stripePromoCodeId?: string; // Stripe promotion code ID to pre-apply (from Promotion Engine)
}

router.post("/checkout", requireAuth, async (req, res) => {
  if (!stripe) {
    return res.status(503).json({
      error: "Payment system not configured — STRIPE_SECRET_KEY is missing",
    });
  }

  try {
    assertStripeBillingOwnership(stripeKey);
    const body = req.body as CheckoutRequestBody;

    const userId = getUserId(req);

    if (!userId) {
      return res.status(401).json({
        error: "User not authenticated",
      });
    }

    const lookupKey = body.sku || body.priceLookupKey;

    if (!lookupKey) {
      return res.status(400).json({
        error: "Missing plan selection (sku or priceLookupKey)",
      });
    }
    if (billingSafeguardsEnabled()) assertPersonalCheckoutPlan(lookupKey);

    const trustedPlan = getTrustedCheckoutPlan(lookupKey);
    const priceId = trustedPlan?.priceId;

    if (!trustedPlan || !priceId) {
      console.error(
        `❌ No Stripe price configured for plan "${lookupKey}". Check environment variables.`,
      );

      return res.status(500).json({
        error: `No Stripe price configured for plan "${lookupKey}".`,
      });
    }

    if (billingSafeguardsEnabled() && isPersonalPlanKey(trustedPlan.planLookupKey)) {
      const authoritativeSummary = await resolveAuthoritativeBillingSummaryForUser(userId);
      if (
        authoritativeSummary &&
        (authoritativeSummary.studio.billingState === "needs_review" ||
          authoritativeSummary.organization.billingState === "needs_review")
      ) {
        return res.status(409).json({
          code: "BILLING_IDENTITY_REVIEW_REQUIRED",
          error:
            "Your professional billing identity requires review before another personal subscription can be started.",
          billingPath: "/settings",
          canChangePlan: false,
        });
      }
      if (
        authoritativeSummary &&
        (authoritativeSummary.studio.includesFullPersonalAccess ||
          authoritativeSummary.organization.includesFullPersonalAccess)
      ) {
        return res.status(409).json({
          code: "SUBSCRIPTION_ALREADY_ACTIVE",
          error:
            "Your verified paid Studio or Organization subscription already includes full personal platform access.",
          billingPath: "/settings",
          canChangePlan: false,
          includedByProfessionalPlan: true,
        });
      }
    }

    const [billingUser] = await db
      .select({
        id: users.id,
        email: users.email,
        firstName: users.firstName,
        lastName: users.lastName,
        stripeCustomerId: users.stripeCustomerId,
        stripeSubscriptionId: users.stripeSubscriptionId,
      })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);
    if (!billingUser) {
      return res.status(401).json({ error: "Authenticated billing account was not found." });
    }

    const studioBillingIdentities = await getOwnedStudioBillingIdentities(userId);
    const storedSubscriptionIsStudio = Boolean(billingUser.stripeSubscriptionId &&
      studioBillingIdentities.subscriptionIds.includes(billingUser.stripeSubscriptionId));
    const personalBillingUser = {
      ...billingUser,
      stripeCustomerId: billingUser.stripeCustomerId &&
        !studioBillingIdentities.customerIds.includes(billingUser.stripeCustomerId)
        ? billingUser.stripeCustomerId : null,
      stripeSubscriptionId: storedSubscriptionIsStudio ? null : billingUser.stripeSubscriptionId,
    };
    const customer = await resolveCanonicalCheckoutCustomer({
      stripe,
      user: personalBillingUser,
      studioCustomerIds: studioBillingIdentities.customerIds,
      persistCustomerId: async (customerId) => {
        const linked = await db.transaction(async (tx) => {
          await claimStripeIdentityOwnership(tx, {
            ownerUserId: billingUser.id,
            stripeCustomerId: customerId,
          });
          return tx.update(users)
            .set({
              stripeCustomerId: customerId,
              ...(storedSubscriptionIsStudio ? { stripeSubscriptionId: null } : {}),
            })
            .where(and(
              eq(users.id, billingUser.id),
              or(
                isNull(users.stripeCustomerId),
                eq(users.stripeCustomerId, customerId),
                ...(billingUser.stripeCustomerId &&
                    studioBillingIdentities.customerIds.includes(billingUser.stripeCustomerId)
                  ? [eq(users.stripeCustomerId, billingUser.stripeCustomerId)]
                  : []),
              ),
              storedSubscriptionIsStudio
                ? eq(users.stripeSubscriptionId, billingUser.stripeSubscriptionId!)
                : undefined,
            ))
            .returning({ id: users.id });
        });
        if (linked.length !== 1) {
          throw new CheckoutBillingConflictError(
            "BILLING_IDENTITY_REVIEW_REQUIRED",
            "The application account has a conflicting Stripe customer.",
          );
        }
      },
    });
    const [ownedCustomers, historicalCustomers] = await Promise.all([
      db.select({ id: stripeIdentityOwners.identityValue })
        .from(stripeIdentityOwners)
        .where(and(
          eq(stripeIdentityOwners.ownerUserId, userId),
          eq(stripeIdentityOwners.identityType, "customer"),
          isNull(stripeIdentityOwners.businessId),
        )).limit(101),
      db.selectDistinct({ id: stripeBillingEvents.customerId })
        .from(stripeBillingEvents)
        .where(and(eq(stripeBillingEvents.userId, userId), isNotNull(stripeBillingEvents.customerId)))
        .limit(101),
    ]);
    if (ownedCustomers.length > 100 || historicalCustomers.length > 100) {
      throw new CheckoutBillingConflictError(
        "BILLING_IDENTITY_REVIEW_REQUIRED",
        "Billing identity history requires review before another checkout.",
      );
    }
    await assertNoOtherActiveUserSubscription({
      stripe,
      userId,
      email: billingUser.email,
      canonicalCustomerId: customer.id,
      studioCustomerIds: studioBillingIdentities.customerIds,
      studioSubscriptionIds: studioBillingIdentities.activeSubscriptionIds,
      ownedCustomerIds: ownedCustomers.map((row) => row.id),
      historicalCustomerIds: historicalCustomers.flatMap((row) => row.id ? [row.id] : []),
    });

    const blocking = await findBlockingMpmSubscription({
      stripe,
      customerId: customer.id,
      storedSubscriptionId: studioBillingIdentities.subscriptionIds.includes(
        billingUser.stripeSubscriptionId ?? "",
      ) ? null : billingUser.stripeSubscriptionId,
      studioSubscriptionIds: studioBillingIdentities.activeSubscriptionIds,
    });
    if (blocking) {
      const repairId = `checkout-preflight:${blocking.subscription.id}`;
      const repaired = await updateUserSubscription({
        userId,
        lookupKey: blocking.planLookupKey,
        stripeCustomerId: customer.id,
        stripeSubscriptionId: blocking.subscription.id,
        mutation: {
          eventId: repairId,
          eventCreatedAt: new Date(),
          eventRank: 90,
          source: "reconciliation",
        },
      });
      if (!repaired.updated && repaired.reason !== "STALE_EVENT") {
        throw new CheckoutBillingConflictError(
          "BILLING_IDENTITY_REVIEW_REQUIRED",
          "The active Stripe subscription could not be assigned safely.",
        );
      }
      return res.status(409).json({
        code: "SUBSCRIPTION_ALREADY_ACTIVE",
        error: "This account already has an active subscription.",
        billingPath: "/settings",
        canChangePlan: billingSafeguardsEnabled(),
      });
    }

    console.log(
      `📋 Checkout request | plan=${lookupKey} | priceId=${priceId} | keyMode=${keyMode} | user=${userId}`,
    );

    const appUrl = resolveStripeRedirectOrigin(process.env);

    const browserRewardfulReferralId =
      typeof body.rewardfulReferralId === "string" &&
      body.rewardfulReferralId.trim().length > 0
        ? body.rewardfulReferralId.trim()
        : undefined;

    const businessOfferAttribution = await getBusinessOfferCheckoutAttribution(userId);
    if (businessOfferAttribution) {
      const validated = browserRewardfulReferralId
        ? await validateRewardfulReferralForAffiliate(
            browserRewardfulReferralId,
            businessOfferAttribution.affiliateId,
          )
        : false;
      if (!validated) {
        return res.status(409).json({
          code: "REWARDFUL_ATTRIBUTION_REQUIRED",
          error: "Referral attribution is still being established. Reopen the organization’s Business Offer Link and try checkout again.",
        });
      }
    }
    const rewardfulReferralId = browserRewardfulReferralId;

    if (rewardfulReferralId) {
      console.log(
        `🎯 Rewardful referral attached | referralId=${rewardfulReferralId} | user=${userId}`,
      );
    }

    const stripePromoCodeId =
      typeof body.stripePromoCodeId === "string" &&
      body.stripePromoCodeId.trim().length > 0
        ? body.stripePromoCodeId.trim()
        : undefined;

    if (stripePromoCodeId) {
      console.log(
        `🏷️  Promotion code pre-applied | promoCodeId=${stripePromoCodeId} | user=${userId}`,
      );
    }

    const session = await billingCheckoutCreator(stripe, pool, { kind: "personal", ownerUserId: userId })({
      mode: "subscription",
      customer: customer.id,

      line_items: [
        {
          price: priceId,
          quantity: 1,
        },
      ],

      success_url: `${appUrl}/checkout/success?session_id={CHECKOUT_SESSION_ID}`,

      cancel_url: `${appUrl}/billing/cancel`,

      // Promotion Engine: pre-apply a partner discount code if provided.
      // Cannot be combined with allow_promotion_codes (Stripe rejects both).
      ...(stripePromoCodeId
        ? { discounts: [{ promotion_code: stripePromoCodeId }] }
        : { allow_promotion_codes: true }),

      ...(rewardfulReferralId && {
        client_reference_id: rewardfulReferralId,
      }),

      metadata: {
        userId,
        sku: trustedPlan.planLookupKey,
        context: body.context ?? "unknown",
        ...(stripePromoCodeId && { promoCodeId: stripePromoCodeId }),
        ...(businessOfferAttribution && {
          businessOfferId: businessOfferAttribution.offerId,
          attributionOrganizationId: businessOfferAttribution.organizationId,
          rewardfulAffiliateId: businessOfferAttribution.affiliateId,
          rewardfulReferralToken: businessOfferAttribution.referralToken,
        }),
      },
      subscription_data: {
        metadata: {
          userId,
          sku: trustedPlan.planLookupKey,
          context: body.context ?? "unknown",
          ...(businessOfferAttribution && {
            businessOfferId: businessOfferAttribution.offerId,
            attributionOrganizationId: businessOfferAttribution.organizationId,
            rewardfulAffiliateId: businessOfferAttribution.affiliateId,
            rewardfulReferralToken: businessOfferAttribution.referralToken,
          }),
        },
      },
    }, {
      idempotencyKey: consumerCheckoutIdempotencyKey(userId, trustedPlan.planLookupKey),
    });

    if (!session.url) {
      throw new Error("Stripe session created but no checkout URL returned");
    }

    console.log(
      `✅ Checkout session created | plan=${lookupKey} | sessionId=${session.id}`,
    );

    return res.json({ url: session.url });
  } catch (err: any) {
    if (billingSafetyResponse(err, res)) return;
    console.error("❌ Stripe checkout error:", err?.message || err);

    const msg = err?.message || "";
    if (err instanceof CheckoutBillingConflictError) {
      console.warn(`[checkout] ${err.code}; user=${getUserId(req) ?? "unknown"}`);
      return res.status(409).json({
        code: err.code,
        error: "Billing identity needs review before another purchase can be started.",
      });
    }
    if (msg.includes("disabled outside the production billing runtime")) {
      return res.status(503).json({
        error: "Live billing is only available from the production application.",
      });
    }

    if (msg.includes("No such price")) {
      return res.status(500).json({
        error:
          "Invalid Stripe price ID. The configured price does not exist in this Stripe account/mode.",
      });
    }

    return res.status(500).json({
      error: "Failed to create checkout session. Please try again.",
    });
  }
});

for (const action of ["preview", "confirm", "cancel"] as const) {
  router.post(`/plan-change/${action}`, requireAuth, async (req: any, res) => {
    if (!billingSafeguardsEnabled() || !stripe) {
      return res.status(503).json({ code: "BILLING_SAFEGUARDS_NOT_RELEASED" });
    }
    try {
      assertStripeBillingOwnership(stripeKey);
      const userId = getUserId(req);
      const [user] = await db.select({
        id: users.id, customerId: users.stripeCustomerId, subscriptionId: users.stripeSubscriptionId,
      }).from(users).where(eq(users.id, userId!)).limit(1);
      if (!user?.customerId || !user.subscriptionId) {
        return res.status(409).json({ code: "BILLING_IDENTITY_REVIEW_REQUIRED" });
      }
      const input = { stripe, pool, ownerUserId: user.id, customerId: user.customerId,
        subscriptionId: user.subscriptionId, managedPrices: managedBillingPrices(STRIPE_PRICE_IDS) };
      if (action === "preview") {
        const plan = typeof req.body?.sku === "string" ? getTrustedCheckoutPlan(req.body.sku) : null;
        if (!plan) return res.status(400).json({ code: "BILLING_PRICE_INVALID" });
        return res.json(await previewPersonalPlanChange({
          ...input, targetPlanKey: plan.planLookupKey, targetPriceId: plan.priceId,
        }));
      }
      if (action === "cancel") {
        const canceled = await cancelPersonalSubscriptionAtPeriodEnd({
          ...input, acceptedCancellation: req.body?.acceptedCancellation === true,
        });
        if (canceled.canceledAtPeriodEnd && canceled.subscription) {
          const canceledPlanKey =
            input.managedPrices.get(canceled.subscription.items.data[0]?.price.id ?? "") ??
            canceled.subscription.metadata?.sku ??
            null;
          if (canceledPlanKey) {
            const onAccepted = await prepareVerifiedSnapshotHook({
              stripe,
              subscription: canceled.subscription,
              customerId: user.customerId,
              ownerUserId: user.id,
              expectedPlanKey: canceledPlanKey,
              mutation: {
                eventId: `plan-cancel:${canceled.subscriptionId}:${canceled.accessThroughAt}`,
                eventCreatedAt: new Date(),
                eventRank: 25,
                source: "reconciliation",
              },
            });
            if (onAccepted) {
              await db.transaction(async (tx) => {
                await onAccepted(tx, user.id, null);
              });
            }
          }
        }
        const { subscription: _sub, ...safeCancelResponse } = canceled;
        return res.json(safeCancelResponse);
      }
      const confirmed = await confirmPersonalPlanChange({
        ...input,
        operationId: req.body?.operationId,
        acceptedDisclosure: req.body?.acceptedDisclosure === true,
        syncEntitlements: async ({ subscription, targetPlanKey, operationId, verifiedAt }) => {
          const mutation = {
            eventId: `plan-change:${operationId}`,
            eventCreatedAt: verifiedAt,
            eventRank: 25,
            source: "reconciliation" as const,
          };
          const onAccepted = await prepareVerifiedSnapshotHook({
            stripe,
            subscription,
            customerId: user.customerId!,
            ownerUserId: user.id,
            expectedPlanKey: targetPlanKey,
            mutation,
          });
          const syncResult = await updateUserSubscription({
            userId: user.id,
            lookupKey: targetPlanKey,
            stripeCustomerId: user.customerId!,
            stripeSubscriptionId: user.subscriptionId!,
            storeAsPersonalPlan: true,
            mutation,
            onAccepted,
          });
          if (syncResult.updated) {
            return { updated: true };
          }
          if (syncResult.reason === "STALE_EVENT") {
            // Do not treat STALE_EVENT as success unless authoritative current DB state
            // establishes the exact subscription identity, customer identity, target plan, and active status.
            const [currentRow] = await db
              .select({
                personalPlanLookupKey: users.personalPlanLookupKey,
                personalSubscriptionStatus: users.personalSubscriptionStatus,
                stripeCustomerId: users.stripeCustomerId,
                stripeSubscriptionId: users.stripeSubscriptionId,
              })
              .from(users)
              .where(eq(users.id, user.id))
              .limit(1);
            const verifiedCurrentState =
              currentRow?.stripeCustomerId === user.customerId &&
              currentRow?.stripeSubscriptionId === user.subscriptionId &&
              currentRow?.personalPlanLookupKey === targetPlanKey &&
              currentRow?.personalSubscriptionStatus === "active";
            return { updated: false, verifiedCurrentState, reason: "STALE_EVENT" };
          }
          return { updated: false, verifiedCurrentState: false, reason: syncResult.reason };
        },
      });
      const { subscription: _confirmedSub, ...safeConfirmedResponse } = confirmed;
      return res.json(safeConfirmedResponse);
    } catch (error) {
      if (billingSafetyResponse(error, res)) return;
      return res.status(503).json({ code: "BILLING_PLAN_CHANGE_UNAVAILABLE",
        error: "Plan changes could not be verified. Do not start another checkout." });
    }
  });
}

/**
 * Authoritative read-only billing summary resolver distinguishing verified purchased
 * subscriptions (Individual/Family, Studio, Organization) from effective platform access.
 * - Never converts `needs_review` into `active` based solely on local status.
 * - Never assumes Free when billing identity or historical subscription state is incomplete.
 * - Evaluates all owned Studio and Organization records and marks ambiguous multi-record
 *   ownership as `needs_review` instead of arbitrarily picking the first row.
 */
export async function resolveAuthoritativeBillingSummaryForUser(userId: string) {
  const [user] = await db
    .select({
      id: users.id,
      planLookupKey: users.planLookupKey,
      subscriptionStatus: users.subscriptionStatus,
      personalPlanLookupKey: users.personalPlanLookupKey,
      personalSubscriptionStatus: users.personalSubscriptionStatus,
      stripeCustomerId: users.stripeCustomerId,
      stripeSubscriptionId: users.stripeSubscriptionId,
    })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);

  if (!user) return null;

  const ownedStudios = await db
    .select({ id: studios.id, status: studios.status, type: studios.type })
    .from(studios)
    .where(eq(studios.ownerUserId, userId));

  const studioTypeById = new Map(ownedStudios.map((s) => [s.id, s.type]));
  const ownedStudioIds = ownedStudios.map((s) => s.id);
  const studioBillingRows =
    ownedStudioIds.length > 0
      ? await db
          .select({
            studioId: studioBilling.studioId,
            stripeCustomerId: studioBilling.stripeCustomerId,
            stripeSubscriptionId: studioBilling.stripeSubscriptionId,
            planCode: studioBilling.planCode,
            status: studioBilling.status,
          })
          .from(studioBilling)
          .where(inArray(studioBilling.studioId, ownedStudioIds))
      : [];

  const ownedBusinesses = await db
    .select({
      id: businesses.id,
      status: businesses.status,
      stripeCustomerId: businesses.stripeCustomerId,
      stripeSubscriptionId: businesses.stripeSubscriptionId,
      commercialAccessMode: businesses.commercialAccessMode,
    })
    .from(businesses)
    .where(eq(businesses.ownerUserId, userId));

  // 1. Personal/Family purchased subscription — strictly verified, never fallback needs_review -> active
  const hasPersonalCustomer = Boolean(user.stripeCustomerId);
  const hasPersonalSub = Boolean(user.stripeSubscriptionId);
  const hasPersonalIds = hasPersonalCustomer && hasPersonalSub;
  const recordedPersonalKey =
    user.personalPlanLookupKey && isPersonalPlanKey(user.personalPlanLookupKey)
      ? user.personalPlanLookupKey
      : null;

  let personalBillingState: "active" | "ending" | "expired" | "free" | "needs_review" | "unverified";
  let personalPaidThrough: string | null = null;

  if (hasPersonalIds) {
    const snap = await readServiceBillingStatus({
      serviceType: "personal",
      ownerUserId: user.id,
      stripeCustomerId: user.stripeCustomerId,
      stripeSubscriptionId: user.stripeSubscriptionId,
      trustedPlanKey: recordedPersonalKey,
    });
    personalBillingState = snap.state;
    personalPaidThrough = snap.paidThrough;
  } else if (hasPersonalCustomer || hasPersonalSub || recordedPersonalKey) {
    // Partial Stripe identity or recorded personal plan without complete verified binding
    personalBillingState = "unverified";
  } else if (
    !user.personalSubscriptionStatus ||
    user.personalSubscriptionStatus === "inactive" ||
    user.personalSubscriptionStatus === "free"
  ) {
    personalBillingState = "free";
  } else if (
    user.personalSubscriptionStatus === "cancelled" ||
    user.personalSubscriptionStatus === "canceled"
  ) {
    personalBillingState = "expired";
  } else {
    personalBillingState = "unverified";
  }

  const personalPurchasedPlanKey =
    personalBillingState === "active" || personalBillingState === "ending"
      ? recordedPersonalKey
      : null;

  // 2. Studio purchased subscription — inspect ALL owned studios; ambiguous ownership => needs_review
  let studioBillingState: "active" | "ending" | "expired" | "none" | "needs_review" = "none";
  let studioPaidThrough: string | null = null;
  let studioPurchasedPlanKey: string | null = null;
  let resolvedStudioId: string | null = null;

  const billingBoundStudios = studioBillingRows.filter(
    (r) => Boolean(r.stripeCustomerId || r.stripeSubscriptionId),
  );
  if (billingBoundStudios.length > 1) {
    studioBillingState = "needs_review";
  } else if (billingBoundStudios.length === 1) {
    const row = billingBoundStudios[0];
    resolvedStudioId = row.studioId;
    if (!row.stripeCustomerId || !row.stripeSubscriptionId) {
      studioBillingState = "needs_review";
    } else {
      const studioSnap = await readVerifiedServiceBillingStatus({
        serviceType: "professional",
        ownerUserId: user.id,
        studioId: row.studioId,
        stripeCustomerId: row.stripeCustomerId,
        stripeSubscriptionId: row.stripeSubscriptionId,
      });
      const studioType = studioTypeById.get(row.studioId);
      if (
        (studioSnap.state === "active" || studioSnap.state === "ending") &&
        studioSnap.trustedPlanKey &&
        isApprovedStudioPlanForType(studioSnap.trustedPlanKey, studioType)
      ) {
        studioBillingState = studioSnap.state;
        studioPaidThrough = studioSnap.paidThrough;
        studioPurchasedPlanKey = studioSnap.trustedPlanKey;
      } else if (studioSnap.state === "active" || studioSnap.state === "ending") {
        // Verified snapshot plan does not match this Studio type → fail closed to review.
        studioBillingState = "needs_review";
        studioPaidThrough = null;
        studioPurchasedPlanKey = null;
      } else {
        studioBillingState = studioSnap.state;
        studioPaidThrough = studioSnap.paidThrough;
      }
    }
  }

  // 3. Organization purchased subscription — inspect ALL owned businesses; ambiguous => needs_review
  let orgBillingState: "active" | "ending" | "expired" | "none" | "needs_review" = "none";
  let orgPaidThrough: string | null = null;
  let orgPurchasedPlanKey: string | null = null;
  let resolvedBusinessId: string | null = null;

  const billingBoundOrgs = ownedBusinesses.filter(
    (b) => Boolean(b.stripeCustomerId || b.stripeSubscriptionId),
  );
  if (billingBoundOrgs.length > 1) {
    orgBillingState = "needs_review";
  } else if (billingBoundOrgs.length === 1) {
    const org = billingBoundOrgs[0];
    resolvedBusinessId = org.id;
    if (!org.stripeCustomerId || !org.stripeSubscriptionId) {
      orgBillingState = "needs_review";
    } else {
      const orgSnap = await readServiceBillingStatus({
        serviceType: "organization",
        ownerUserId: user.id,
        businessId: org.id,
        stripeCustomerId: org.stripeCustomerId,
        stripeSubscriptionId: org.stripeSubscriptionId,
        trustedPlanKey: "clinical_business_monthly",
      });
      orgBillingState = orgSnap.state;
      orgPaidThrough = orgSnap.paidThrough;
      if (orgBillingState === "active" || orgBillingState === "ending") {
        orgPurchasedPlanKey = "clinical_business_monthly";
      }
    }
  }

  const studioIncludesPersonal =
    (studioBillingState === "active" || studioBillingState === "ending") &&
    Boolean(studioPurchasedPlanKey);
  const orgIncludesPersonal =
    (orgBillingState === "active" || orgBillingState === "ending") &&
    Boolean(orgPurchasedPlanKey);

  const accessSource =
    personalPurchasedPlanKey
      ? "personal"
      : orgIncludesPersonal
        ? "organization"
        : studioIncludesPersonal
          ? "studio"
          : user.subscriptionStatus === "active" && user.planLookupKey
            ? "sponsored"
            : personalBillingState === "free" &&
                studioBillingState === "none" &&
                orgBillingState === "none"
              ? "free"
              : "unverified";

  return {
    personal: {
      purchasedPlanKey: personalPurchasedPlanKey,
      billingState: personalBillingState,
      paidThrough: personalPaidThrough,
      cancelAtPeriodEnd: personalBillingState === "ending",
      canChangePlan:
        billingSafeguardsEnabled() &&
        hasPersonalIds &&
        personalBillingState === "active" &&
        Boolean(personalPurchasedPlanKey),
      canCancelAtPeriodEnd:
        billingSafeguardsEnabled() &&
        hasPersonalIds &&
        personalBillingState === "active" &&
        Boolean(personalPurchasedPlanKey),
    },
    studio: {
      purchasedPlanKey: studioPurchasedPlanKey,
      studioId: resolvedStudioId,
      billingState: studioBillingState,
      paidThrough: studioPaidThrough,
      includesFullPersonalAccess: studioIncludesPersonal,
    },
    organization: {
      purchasedPlanKey: orgPurchasedPlanKey,
      businessId: resolvedBusinessId,
      billingState: orgBillingState,
      paidThrough: orgPaidThrough,
      includesFullPersonalAccess: orgIncludesPersonal,
    },
    effectiveAccess: {
      planLookupKey: user.planLookupKey ?? null,
      accessSource,
    },
  };
}

/**
 * GET /api/stripe/billing-summary
 * Authoritative read-only summary distinguishing verified purchased subscriptions
 * (Individual/Family, Studio, Organization) from effective platform access.
 */
router.get("/billing-summary", requireAuth, async (req: any, res) => {
  res.setHeader("Cache-Control", "no-store");
  try {
    const userId = getUserId(req);
    if (!userId) return res.status(401).json({ error: "Authentication required" });
    const summary = await resolveAuthoritativeBillingSummaryForUser(userId);
    if (!summary) return res.status(404).json({ error: "User not found" });
    return res.json(summary);
  } catch (err) {
    console.error("[stripe/billing-summary] Error:", err);
    return res.status(503).json({
      code: "BILLING_SUMMARY_UNAVAILABLE",
      error: "Billing status could not be verified right now.",
    });
  }
});

router.post("/reconcile-checkout", requireAuth, async (req: any, res) => {
  if (!stripe) {
    return res.status(503).json({ error: "Payment system not configured" });
  }

  try {
    assertStripeBillingOwnership(stripeKey);
    const sessionId = typeof req.body?.sessionId === "string"
      ? req.body.sessionId.trim()
      : "";
    if (!sessionId) {
      return res.status(400).json({ error: "Missing checkout session ID" });
    }

    const result = await reconcileCheckoutSession({
      stripe,
      userId: req.authUser.id,
      sessionId,
    });
    let continuingMembership: {
      planLookupKey: "mpm_premium" | "mpm_basic";
      status: string;
      businessId: string;
    } | null = null;
    if (result.status === "active" && result.planLookupKey === "clinical_business_monthly") {
      try {
        const retrieved = await stripe.checkout.sessions.retrieve(sessionId, { expand: ["subscription"] });
        const plan = retrieved.metadata?.continuingMembershipPlan;
        const bizId = retrieved.metadata?.businessId;
        const subObj = typeof retrieved.subscription === "object" && retrieved.subscription ? retrieved.subscription : null;
        const subId = typeof retrieved.subscription === "string" ? retrieved.subscription : subObj?.id ?? null;
        const orgCustId = typeof retrieved.customer === "string" ? retrieved.customer : retrieved.customer?.id ?? null;
        const periodEndSec = (subObj as any)?.current_period_end ?? (subObj as any)?.items?.data?.[0]?.current_period_end ?? null;
        if ((plan === "mpm_premium" || plan === "mpm_basic") && bizId && subId && periodEndSec) {
          const recorded = await recordDurableEnrollmentContinuationChoice({
            userId: req.authUser.id,
            businessId: bizId,
            sourceOrgSubscriptionId: subId,
            orgStripeCustomerId: orgCustId,
            targetPlanKey: plan,
            effectiveAt: new Date(periodEndSec * 1000),
            stripe,
          });
          if (recorded) {
            continuingMembership = { planLookupKey: plan, status: recorded.status, businessId: bizId };
          }
        }
      } catch (contErr) {
        console.warn("[stripe/reconcile-checkout] Non-fatal continuing membership recording warning:", contErr);
      }
    }
    return res.json({ ...result, ...(continuingMembership ? { continuingMembership } : {}) });
  } catch (error: any) {
    const message = error?.message ?? "Subscription reconciliation failed";
    const forbidden = message.includes("does not belong")
      || message.includes("identity does not match");
    console.error("[stripe/reconcile-checkout] Verification did not complete:", message);
    return res.status(forbidden ? 403 : 409).json({
      code: forbidden ? "CHECKOUT_ACCOUNT_MISMATCH" : "BILLING_VERIFICATION_PENDING",
      error: forbidden
        ? "Checkout session does not belong to this account."
        : "Payment may have succeeded, but organization billing has not been verified. Do not pay again; retry this checkout session shortly.",
    });
  }
});

/**
 * POST /api/stripe/checkout/business
 * Creates the initial Stripe Checkout Session for a Clinical Business owner.
 * New organizations use one flat-fee subscription with Stripe quantity 1.
 * Client and professional invitations never change billing quantity.
 * Price ID is resolved through the same server-owned trusted catalog used by
 * consumer checkout.
 */
router.get("/checkout/business/quote", requireAuth, async (req: any, res) => {
  res.setHeader("Cache-Control", "no-store");
  if (!organizationPaidContinuationEnabled() && !businessPilotActivationEnabled()) return res.status(503).json({ error: "Paid continuation awaits release approval." });
  const deployed = process.env.REPLIT_DEPLOYMENT === "1" || process.env.REPLIT_DEPLOYMENT === "true";
  if (!stripe || (!deployed && getStripeKeyMode(stripeKey) !== "TEST")) {
    return res.status(503).json({ error: "Billing review is unavailable in this environment." });
  }
  try {
    const result: any = await db.execute(sql`
      SELECT status, commercial_access_mode, commercial_access_ends_at FROM businesses
      WHERE id = ${req.query.businessId} AND owner_user_id = ${req.authUser.id}`);
    const [business] = result.rows ?? result;
    if (!business) return res.status(403).json({ error: "Organization owner access required." });
    assertOrganizationPaidContinuationPurchaseAllowed({ status: business.status, commercialAccessMode: business.commercial_access_mode, commercialAccessEndsAt: business.commercial_access_ends_at });
    assertOrganizationChargeAllowed({
      commercialAccessMode: business.commercial_access_mode,
      commercialAccessEndsAt: business.commercial_access_ends_at,
    });
    const plan = getTrustedCheckoutPlan("clinical_business_monthly");
    if (!plan) return res.status(503).json({ error: "Organization subscription price is not configured." });
    const quote = organizationQuoteFromPrice(await stripe.prices.retrieve(plan.priceId), plan.priceId);
    if (business.commercial_access_mode === "onboarding_pilot") assertOrganizationContinuationPrice(quote);
    return res.json(quote);
  } catch (error) {
    if (pilotBillingError(error, res)) return;
    return res.status(503).json({ error: "Could not verify the subscription price. No checkout was started." });
  }
});

router.post("/checkout/business", requireAuth, async (req, res) => {
  if (!stripe) {
    return res.status(503).json({
      error: "Payment system not configured — STRIPE_SECRET_KEY is missing",
    });
  }
  const deployed = process.env.REPLIT_DEPLOYMENT === "1" ||
    process.env.REPLIT_DEPLOYMENT === "true";
  if (!deployed && getStripeKeyMode(stripeKey) !== "TEST") {
    return res.status(503).json({
      error: "Organization checkout is disabled in Development unless Stripe is configured with a test key.",
    });
  }

  const userId = getUserId(req);
  if (!userId) {
    return res.status(401).json({ error: "User not authenticated" });
  }

  const clientRequestedQuantity = req.body?.seats == null ? 1 : Number(req.body.seats);
  if (clientRequestedQuantity !== 1) {
    return res.status(400).json({
      code: "FLAT_ORGANIZATION_QUANTITY_ONLY",
      error: "The Organization subscription is a flat $44.99 monthly fee.",
    });
  }
  const requestedSeats = 1;
  const businessId = typeof req.body?.businessId === "string" ? req.body.businessId.trim() : "";
  if (!businessId) {
    return res.status(400).json({
      code: "ORGANIZATION_REQUIRED",
      error: "The organization being activated is required.",
    });
  }

  const trustedBusinessPlan = getTrustedCheckoutPlan("clinical_business_monthly");
  if (!trustedBusinessPlan) {
    console.error("❌ Business checkout price is missing or conflicts with another trusted plan");
    return res.status(500).json({
      error: "Business subscription not configured. Please contact support.",
    });
  }

  const appUrl = resolveStripeRedirectOrigin(process.env);

  try {
    assertStripeBillingOwnership(stripeKey);
    const { db: checkoutDb } = await import("../db");
    const { businesses: bizTable } = await import("../db/schema/business");
    const { and, eq, isNull, or, sql: drizzleSql } = await import("drizzle-orm");
    const proposedReservationId = randomUUID();
    const [ownedBusiness] = await checkoutDb.select().from(bizTable).where(and(
      eq(bizTable.id, businessId),
      eq(bizTable.ownerUserId, userId),
    )).limit(1);
    if (!ownedBusiness) {
      return res.status(403).json({
        code: "ORGANIZATION_REQUIRED",
        error: "Please complete organization setup before starting checkout.",
      });
    }
    const consentRequired = ownedBusiness.commercialAccessMode === "onboarding_pilot"
      || (businessPilotActivationEnabled() && req.body?.billingConsent != null);
    try {
      assertOrganizationPaidContinuationPurchaseAllowed(ownedBusiness);
      assertOrganizationChargeAllowed(ownedBusiness);
      if (consentRequired) {
        validateOrganizationBillingConsent(req.body?.billingConsent, trustedBusinessPlan.priceId);
      }
    } catch (error) {
      if (pilotBillingError(error, res)) return;
      throw error;
    }
    const billingQuote = consentRequired
      ? organizationQuoteFromPrice(await stripe.prices.retrieve(trustedBusinessPlan.priceId), trustedBusinessPlan.priceId)
      : null;
    if (ownedBusiness.commercialAccessMode === "onboarding_pilot" && billingQuote) assertOrganizationContinuationPrice(billingQuote);

    if (ownedBusiness.stripeCustomerId || ownedBusiness.stripeSubscriptionId) {
      let previousIdentity;
      try {
        previousIdentity = await getExpiredOrganizationForReconnect(userId, businessId);
      } catch {
        return res.status(409).json({
          code: "ORGANIZATION_BILLING_NEEDS_REVIEW",
          error: "Organization billing could not be verified as expired. No checkout was started.",
        });
      }

      if (ownedBusiness.stripeCheckoutReservationId && !ownedBusiness.stripeCheckoutSessionId) {
        return res.status(409).json({
          code: "ORGANIZATION_CHECKOUT_UNBOUND",
          error: "A checkout was already started but could not be verified. Do not pay again; contact support to recover it.",
        });
      }

      if (ownedBusiness.stripeCheckoutSessionId) {
        const savedSession = await stripe.checkout.sessions.retrieve(
          ownedBusiness.stripeCheckoutSessionId,
        );
        const savedCustomerId = typeof savedSession.customer === "string"
          ? savedSession.customer
          : savedSession.customer?.id ?? null;
        if (savedSession.metadata?.userId !== userId ||
            savedSession.metadata?.businessId !== businessId ||
            savedSession.metadata?.checkoutReservationId !== ownedBusiness.stripeCheckoutReservationId ||
            savedSession.metadata?.sku !== "clinical_business_monthly" ||
            (savedCustomerId && savedCustomerId !== previousIdentity.stripeCustomerId)) {
          return res.status(409).json({
            code: "ORGANIZATION_CHECKOUT_CONFLICT",
            error: "The saved checkout does not match this organization. Contact support before paying again.",
          });
        }
        const savedSubscriptionId = typeof savedSession.subscription === "string"
          ? savedSession.subscription
          : savedSession.subscription?.id ?? null;
        if (savedSession.status === "open" && savedSession.url &&
            savedSession.metadata?.context === "business_reconnect") {
          return res.json({ url: savedSession.url });
        }
        if ((savedSession.status === "complete" || savedSession.payment_status === "paid" ||
             savedSubscriptionId) && savedSubscriptionId !== previousIdentity.stripeSubscriptionId) {
          return res.status(409).json({
            code: "BILLING_VERIFICATION_PENDING",
            error: "A recent Organization checkout may already have succeeded. Do not pay again; verify the existing payment.",
            recoveryUrl: `/business-dashboard?checkout=success&session_id=${encodeURIComponent(savedSession.id)}`,
          });
        }
        if (savedSession.status !== "expired" && savedSubscriptionId !== previousIdentity.stripeSubscriptionId) {
          return res.status(409).json({
            code: "ORGANIZATION_CHECKOUT_CONFLICT",
            error: "The saved checkout could not be verified. Contact support before paying again.",
          });
        }
      }

      const reservationCondition = ownedBusiness.stripeCheckoutReservationId
        ? eq(bizTable.stripeCheckoutReservationId, ownedBusiness.stripeCheckoutReservationId)
        : isNull(bizTable.stripeCheckoutReservationId);
      const [reservedBusiness] = await checkoutDb.update(bizTable).set({
        stripeCheckoutReservationId: proposedReservationId,
        stripeCheckoutSessionId: null,
        stripeCheckoutSeatCount: requestedSeats,
        updatedAt: new Date(),
      }).where(and(
        eq(bizTable.id, businessId),
        eq(bizTable.ownerUserId, userId),
        eq(bizTable.status, "cancelled"),
        eq(bizTable.commercialAccessMode, "paid"),
        eq(bizTable.stripeCustomerId, previousIdentity.stripeCustomerId),
        eq(bizTable.stripeSubscriptionId, previousIdentity.stripeSubscriptionId),
        reservationCondition,
      )).returning({
        id: bizTable.id,
        reservationId: bizTable.stripeCheckoutReservationId,
      });
      if (!reservedBusiness) {
        return res.status(409).json({
          code: "ORGANIZATION_CHECKOUT_CONFLICT",
          error: "Organization billing changed before reconnection could start. Refresh and try again.",
        });
      }

      const reconnectMetadata = {
        ...(billingQuote ? { billingTermsVersion: ORGANIZATION_BILLING_TERMS_VERSION } : {}),
        userId,
        businessId: reservedBusiness.id,
        checkoutReservationId: reservedBusiness.reservationId!,
        sku: "clinical_business_monthly",
        subscriptionType: "business_seat",
        seatCount: String(requestedSeats),
        context: "business_reconnect",
      };
      if (billingQuote) await recordOrganizationCheckoutConsent(
        reservedBusiness.reservationId!, reservedBusiness.id, userId, billingQuote,
      );
      const session = await billingCheckoutCreator(stripe, pool, {
        kind: "organization", ownerUserId: userId, scopeId: reservedBusiness.id,
      })({
        mode: "subscription",
        customer: previousIdentity.stripeCustomerId,
        line_items: [{ price: trustedBusinessPlan.priceId, quantity: requestedSeats }],
        success_url: `${appUrl}/business-dashboard?checkout=success&session_id={CHECKOUT_SESSION_ID}`,
        cancel_url: `${appUrl}/business-dashboard`,
        metadata: reconnectMetadata,
        subscription_data: { metadata: reconnectMetadata },
      }, {
        idempotencyKey: `mpm-business-reconnect:${reservedBusiness.id}:${reservedBusiness.reservationId}`,
      });
      if (!session.url) {
        throw new Error("Stripe reconnect session created but no checkout URL returned");
      }
      const [sessionBound] = await checkoutDb.update(bizTable).set({
        stripeCheckoutSessionId: session.id,
        updatedAt: new Date(),
      }).where(and(
        eq(bizTable.id, reservedBusiness.id),
        eq(bizTable.ownerUserId, userId),
        eq(bizTable.stripeCheckoutReservationId, reservedBusiness.reservationId!),
        eq(bizTable.stripeSubscriptionId, previousIdentity.stripeSubscriptionId),
      )).returning({ id: bizTable.id });
      if (!sessionBound) {
        throw new Error("Organization reconnect reservation changed before the session could be bound");
      }
      return res.json({ url: session.url });
    }

    const [reservedBusiness] = await checkoutDb
      .update(bizTable)
      .set({
        stripeCheckoutReservationId: drizzleSql`
          COALESCE(${bizTable.stripeCheckoutReservationId}, ${proposedReservationId})
        `,
        stripeCheckoutSeatCount: drizzleSql`
          COALESCE(${bizTable.stripeCheckoutSeatCount}, ${requestedSeats})
        `,
        updatedAt: new Date(),
      })
      .where(and(
        eq(bizTable.id, businessId),
        eq(bizTable.ownerUserId, userId),
        or(
          eq(bizTable.status, "pending_billing"),
          and(
            eq(bizTable.status, "active"),
            eq(bizTable.commercialAccessMode, "onboarding_pilot"),
          ),
        ),
        isNull(bizTable.stripeSubscriptionId),
      ))
      .returning({
        id: bizTable.id,
        reservationId: bizTable.stripeCheckoutReservationId,
        reservedSeatCount: bizTable.stripeCheckoutSeatCount,
        savedSessionId: bizTable.stripeCheckoutSessionId,
      });

    if (!reservedBusiness) {
      const [existingBusiness] = await checkoutDb
        .select({ id: bizTable.id, status: bizTable.status })
        .from(bizTable)
        .where(and(eq(bizTable.id, businessId), eq(bizTable.ownerUserId, userId)))
        .limit(1);
      return res.status(existingBusiness ? 409 : 403).json({
        code: existingBusiness ? "ORGANIZATION_CHECKOUT_UNAVAILABLE" : "ORGANIZATION_REQUIRED",
        error: existingBusiness
          ? "This organization already has active or conflicting billing."
          : "Please complete organization setup before starting checkout.",
      });
    }

    if (
      !reservedBusiness.reservationId
      || reservedBusiness.reservedSeatCount !== requestedSeats
    ) {
      return res.status(409).json({
        code: "ORGANIZATION_CHECKOUT_CONFLICT",
        error: "A checkout with a different seat count is already in progress.",
      });
    }

    if (!reservedBusiness.savedSessionId && reservedBusiness.reservationId !== proposedReservationId) {
      // Stripe may have created a session before the previous request lost its
      // database write. Reusing an old reservation after the idempotency window
      // could create another payable subscription, so require manual review.
      return res.status(409).json({
        code: "ORGANIZATION_CHECKOUT_UNBOUND",
        error: "A checkout was already started but could not be verified. Do not pay again; contact support to recover it.",
      });
    }

    if (reservedBusiness.savedSessionId) {
      const savedSession = await stripe.checkout.sessions.retrieve(reservedBusiness.savedSessionId);
      if (
        savedSession.metadata?.userId !== userId
        || savedSession.metadata?.businessId !== reservedBusiness.id
        || savedSession.metadata?.checkoutReservationId !== reservedBusiness.reservationId
        || savedSession.metadata?.sku !== "clinical_business_monthly"
      ) {
        return res.status(409).json({
          code: "ORGANIZATION_CHECKOUT_CONFLICT",
          error: "The saved checkout does not match this organization. Contact support before paying again.",
        });
      }
      if (savedSession.status === "complete" || savedSession.payment_status === "paid" || savedSession.subscription) {
        return res.status(409).json({
          code: "BILLING_VERIFICATION_PENDING",
          error: "This organization already has a completed checkout. Do not pay again; verify the existing payment.",
          recoveryUrl: `/business-dashboard?checkout=success&session_id=${encodeURIComponent(savedSession.id)}`,
        });
      }
      if (savedSession.status === "open" && savedSession.url) {
        return res.json({ url: savedSession.url });
      }
      if (savedSession.status !== "expired") {
        return res.status(409).json({
          code: "ORGANIZATION_CHECKOUT_CONFLICT",
          error: "The saved checkout could not be verified. Contact support before paying again.",
        });
      }
      // An expired, unpaid checkout cannot collect payment. The existing
      // idempotency key remains authoritative for any replacement attempt.
    }

    if (billingQuote) await recordOrganizationCheckoutConsent(
      reservedBusiness.reservationId!, reservedBusiness.id, userId, billingQuote,
    );
    // Isolated Billing Sandbox ONLY: attach checkout to a pre-provisioned Stripe Test Clock
    // Organization customer so end-of-billing-cycle expiration can be fast-forwarded in Test Mode.
    // Unreachable in Production (!deployed) and outside BILLING_SANDBOX_MODE.
    const sandboxOrgTestClockCustomerId =
      !deployed &&
      process.env.BILLING_SANDBOX_MODE === "true" &&
      getStripeKeyMode(stripeKey) === "TEST" &&
      process.env.BILLING_SANDBOX_ORG_TEST_CLOCK_BUSINESS_ID === reservedBusiness.id &&
      process.env.BILLING_SANDBOX_ORG_TEST_CLOCK_CUSTOMER_ID?.startsWith("cus_")
        ? process.env.BILLING_SANDBOX_ORG_TEST_CLOCK_CUSTOMER_ID
        : undefined;
    const requestedContinuingPlan =
      req.body?.continuingMembership?.planLookupKey === "mpm_premium" ||
      req.body?.continuingMembership?.planLookupKey === "mpm_basic" ||
      req.body?.continuingMembership?.planLookupKey === "free"
        ? (req.body.continuingMembership.planLookupKey as "mpm_premium" | "mpm_basic" | "free")
        : undefined;
    const session = await billingCheckoutCreator(stripe, pool, {
      kind: "organization", ownerUserId: userId, scopeId: reservedBusiness.id,
    })({
      ...(sandboxOrgTestClockCustomerId ? { customer: sandboxOrgTestClockCustomerId } : {}),
      mode: "subscription",
      line_items: [
        {
          price: trustedBusinessPlan.priceId,
          quantity: requestedSeats,
        },
      ],
      success_url: `${appUrl}/business-dashboard?checkout=success&session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${appUrl}/business/setup`,
      metadata: {
        ...(billingQuote ? { billingTermsVersion: ORGANIZATION_BILLING_TERMS_VERSION } : {}),
        ...(requestedContinuingPlan ? { continuingMembershipPlan: requestedContinuingPlan } : {}),
        userId,
        businessId: reservedBusiness.id,
        checkoutReservationId: reservedBusiness.reservationId,
        sku: "clinical_business_monthly",
        subscriptionType: "business_seat",
        seatCount: String(requestedSeats),
        context: "business_checkout",
      },
      subscription_data: {
        metadata: {
          ...(billingQuote ? { billingTermsVersion: ORGANIZATION_BILLING_TERMS_VERSION } : {}),
          userId,
          businessId: reservedBusiness.id,
          checkoutReservationId: reservedBusiness.reservationId,
          sku: "clinical_business_monthly",
          subscriptionType: "business_seat",
          seatCount: String(requestedSeats),
        },
      },
    }, {
      idempotencyKey: `mpm-business-checkout:${reservedBusiness.id}:${reservedBusiness.reservationId}`,
    });

    if (!session.url) {
      throw new Error("Stripe session created but no checkout URL returned");
    }

    const [sessionBound] = await checkoutDb
      .update(bizTable)
      .set({
        stripeCheckoutSessionId: session.id,
        updatedAt: new Date(),
      })
      .where(and(
        eq(bizTable.id, reservedBusiness.id),
        eq(bizTable.stripeCheckoutReservationId, reservedBusiness.reservationId),
        isNull(bizTable.stripeSubscriptionId),
      ))
      .returning({ id: bizTable.id });
    if (!sessionBound) {
      throw new Error("Business checkout reservation changed before the session could be bound");
    }

    console.log(
      `✅ Business checkout session created | quantity=1 | total=$44.99/mo | user=${userId}`,
    );

    return res.json({ url: session.url });
  } catch (err: any) {
    if (billingSafetyResponse(err, res)) return;
    console.error("❌ Business checkout error:", err?.message || err);
    if (pilotBillingError(err, res)) return;

    if (err?.message?.includes("No such price")) {
      return res.status(500).json({
        error: "Invalid Stripe price ID. Please contact support.",
      });
    }

    return res.status(500).json({
      error: "Failed to create checkout session. Please try again.",
    });
  }
});

export default router;
