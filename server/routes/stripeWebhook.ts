import { Router } from "express";
import Stripe from "../services/isolatedStripeClient";
import { db, pool } from "../db";
import { users } from "@shared/schema";
import { eq, and } from "drizzle-orm";
import {
  updateUserSubscription,
  cancelUserSubscription,
  resolveSubscriptionUser,
  resolveStripeEventUser,
} from "../services/subscriptionService";
import { clientLinks } from "../db/schema/procare";
import { deactivateProCareClient } from "../services/procareActivation";
import type { LookupKey } from "../../client/src/data/planSkus";
import { isProCarePlanKey } from "@shared/planFeatures";
import { verifyOrganizationCheckoutConsentEvidence, verifyOrganizationSubscriptionConsentEvidence } from "../services/organizationCheckoutConsent";
import {
  claimBillingEvent,
  completeBillingEvent,
  failBillingEvent,
} from "../services/stripeBillingEventService";
import { planFromSubscription } from "../services/stripePlanCatalog";
import { assertStripeBillingOwnership } from "../services/stripeRuntimePolicy";
import { verifyStripeWebhookEvent } from "../services/stripeWebhookSignature";
import { applyBusinessSubscriptionTransition } from "../services/businessSubscriptionService";
import {
  persistVerifiedTerminalFromHistory,
  prepareVerifiedSnapshotHook,
} from "../services/verifiedServiceBillingWriter";
import { isStripeBillingReady } from "../services/stripeBillingReadiness";
import { requestBillingDuplicateScan } from "../services/billingSafeguards/monitor";
import {
  extractInvoiceSubscriptionId,
  verifyWebhookPersonalPlanChangeOperation,
} from "../services/billingSafeguards/planChanges";
import {
  applyStudioStripeSubscription,
  type StudioStripeMutation,
} from "../services/studioStripeBillingService";
import { hasStudioBillingMetadata } from "../services/studioStripePlanCatalog";

const router = Router();

let stripe: Stripe | null = null;

if (process.env.STRIPE_SECRET_KEY) {
  stripe = new Stripe(process.env.STRIPE_SECRET_KEY, {
    apiVersion: "2025-10-29.clover",
  });
}

const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;

/**
 * Resolve the plan lookup key from a Stripe subscription object.
 * Returns null if the price has no lookup_key set.
 */
function eventRank(type: string): number {
  switch (type) {
    case "customer.subscription.deleted": return 100;
    case "invoice.payment_failed": return 85;
    case "customer.subscription.updated": return 75;
    case "invoice.payment_succeeded": return 65;
    case "customer.subscription.created": return 55;
    case "checkout.session.completed": return 50;
    default: return 0;
  }
}

function stripeObjectId(value: string | { id: string } | null | undefined): string | null {
  if (typeof value === "string") return value;
  return value?.id ?? null;
}

function eventObjectIdentity(event: Stripe.Event): {
  customerId: string | null;
  subscriptionId: string | null;
  userId: string | null;
} {
  const object = event.data.object as any;
  const customerId = typeof object.customer === "string"
    ? object.customer
    : object.customer?.id ?? null;
  const subscriptionId = object.object === "subscription"
    ? object.id
    : object.object === "invoice"
      ? extractInvoiceSubscriptionId(object)
      : typeof object.subscription === "string"
        ? object.subscription
        : object.subscription?.id ?? null;
  return {
    customerId,
    subscriptionId,
    userId: object.metadata?.userId ?? null,
  };
}

import { computeEffectiveAccess } from "../services/effectiveAccess";
import {
  executeScheduledOrganizationProTransition,
  recordPersonalSetupAuthorizationFromWebhook,
} from "../services/organizationProTransitionExecutionService";

const CLINICAL_PLAN_KEYS = ["mpm_ultimate", "mpm_ultimate_monthly", "mpm_ultimate_plan_2999"];

/**
 * Terminates ONLY ProCare coaching/client relationships that actually depended
 * on the cancelled subscription or organization.
 *
 * Preserves:
 * - Coaching relationships scoped to any other active organization (`sourceBusinessId !== cancelledBusinessId`)
 * - Independent Studio / unscoped coaching relationships when the coach still holds
 *   another active paid organization, verified paid Studio, or personal ProCare plan
 * - Client relationships when the user still holds Clinical/Ultimate access from
 *   another active paid organization, Studio, or personal subscription
 */
export async function terminateDependentProCareRelationships(input: {
  userId: string;
  planKey: string;
  isProCare?: boolean | null;
  cancelledBusinessId?: string | null;
}): Promise<{ deactivatedCount: number; preservedCount: number }> {
  const { userId, planKey, isProCare, cancelledBusinessId } = input;
  let deactivatedCount = 0;
  let preservedCount = 0;

  try {
    const [currentUser] = await db
      .select({
        id: users.id,
        planLookupKey: users.planLookupKey,
        personalPlanLookupKey: users.personalPlanLookupKey,
        isSandbox: users.isSandbox,
        isFounder: users.isFounder,
        isTester: users.isTester,
        trialEndsAt: users.trialEndsAt,
        trialAccessType: users.trialAccessType,
      })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);

    const remainingAccess = currentUser
      ? await computeEffectiveAccess(currentUser)
      : null;

    if (CLINICAL_PLAN_KEYS.includes(planKey) && isProCare) {
      if (remainingAccess?.tier === "ultimate") {
        console.log(`🛡️ [webhook] Clinical subscription cancelled for ${userId}, but remaining ultimate access preserves client ProCare links`);
        return { deactivatedCount: 0, preservedCount: 0 };
      }

      const activeLinks = await db
        .select({ proUserId: clientLinks.proUserId })
        .from(clientLinks)
        .where(and(eq(clientLinks.clientUserId, userId), eq(clientLinks.active, true)));

      for (const link of activeLinks) {
        try {
          await deactivateProCareClient(userId, link.proUserId, userId, "provider_revoke");
          deactivatedCount += 1;
          console.log(`🔌 [webhook] ProCare terminated: client ${userId} ← coach ${link.proUserId} (Clinical subscription cancelled)`);
        } catch (err) {
          console.error(`⚠️ [webhook] Failed to deactivate link client=${userId} coach=${link.proUserId}:`, err);
        }
      }
      return { deactivatedCount, preservedCount };
    }

    if (!isProCarePlanKey(planKey)) {
      return { deactivatedCount, preservedCount };
    }

    const hasRemainingCoachAccess = Boolean(
      remainingAccess?.sponsoredProCareAccess ||
      remainingAccess?.pilotProCareAccess ||
      (remainingAccess?.planLookupKey &&
        isProCarePlanKey(remainingAccess.planLookupKey) &&
        remainingAccess.planLookupKey !== "clinical_business_monthly"),
    );

    const activeLinks = await db
      .select({
        clientUserId: clientLinks.clientUserId,
        sourceBusinessId: clientLinks.sourceBusinessId,
      })
      .from(clientLinks)
      .where(and(eq(clientLinks.proUserId, userId), eq(clientLinks.active, true)));

    for (const link of activeLinks) {
      let shouldDeactivate = false;
      if (planKey === "clinical_business_monthly") {
        if (cancelledBusinessId && link.sourceBusinessId === cancelledBusinessId) {
          shouldDeactivate = true;
        } else if (link.sourceBusinessId != null && link.sourceBusinessId !== cancelledBusinessId) {
          shouldDeactivate = false;
        } else {
          // Unscoped / Studio link: terminate only if no remaining provider entitlement exists
          shouldDeactivate = !hasRemainingCoachAccess;
        }
      } else {
        // Non-organization ProCare plan cancelled: never terminate links owned by an active organization,
        // and preserve unscoped links if another active paid organization or Studio remains.
        if (link.sourceBusinessId != null) {
          shouldDeactivate = false;
        } else {
          shouldDeactivate = !hasRemainingCoachAccess;
        }
      }

      if (!shouldDeactivate) {
        preservedCount += 1;
        continue;
      }

      try {
        await deactivateProCareClient(link.clientUserId, userId, userId, "provider_revoke");
        deactivatedCount += 1;
        console.log(`🔌 [webhook] ProCare terminated: client ${link.clientUserId} ← coach ${userId} (ProCare subscription cancelled)`);
      } catch (err) {
        console.error(`⚠️ [webhook] Failed to deactivate link client=${link.clientUserId} coach=${userId}:`, err);
      }
    }
  } catch (err) {
    console.error(`⚠️ [webhook] terminateDependentProCareRelationships failed for user ${userId}:`, err);
  }

  return { deactivatedCount, preservedCount };
}

router.post("/", async (req, res) => {
  if (!stripe || !webhookSecret) {
    return res.status(503).send("Stripe webhook not configured");
  }

  const sig = req.headers["stripe-signature"] as string;

  if (!sig) {
    return res.status(400).send("Missing Stripe signature");
  }

  let event: Stripe.Event;

  try {
    event = verifyStripeWebhookEvent({
      stripe,
      rawBody: req.body,
      signature: sig,
      webhookSecret,
    });
  } catch (err: any) {
    console.error("❌ Webhook signature verification failed:", err.message);
    return res.status(400).send(`Webhook Error: ${err.message}`);
  }

  try {
    assertStripeBillingOwnership(process.env.STRIPE_SECRET_KEY ?? "");
  } catch (error) {
    console.error("[webhook] Refusing live billing event outside production owner");
    return res.status(503).send("Stripe billing runtime is not authorized");
  }

  if (!isStripeBillingReady()) {
    return res.status(503).send("Stripe billing ledger is still initializing");
  }

  const identity = eventObjectIdentity(event);
  let claim: Awaited<ReturnType<typeof claimBillingEvent>>;
  try {
    claim = await claimBillingEvent({
      eventId: event.id,
      eventType: event.type,
      eventCreatedAt: new Date(event.created * 1000),
      customerId: identity.customerId,
      subscriptionId: identity.subscriptionId,
      userId: identity.userId,
      source: "webhook",
    });
  } catch (error) {
    console.error("[webhook] Unable to durably claim Stripe event", error);
    return res.status(503).send("Stripe billing event store unavailable");
  }
  if (claim === "in_progress") {
    return res.status(503).json({ error: "Billing event is still processing; retry delivery" });
  }
  if (claim === "duplicate") {
    return res.json({ received: true, duplicate: true });
  }

  let processedUserId: string | null = identity.userId;
  let eventWasHandled = true;
  const snapshotHook = (
    subscription: Stripe.Subscription,
    customerId: string,
    ownerUserId: string,
    planLookupKey: string,
    paymentFailed = false,
  ) => prepareVerifiedSnapshotHook({
    stripe: stripe!,
    subscription,
    customerId,
    ownerUserId,
    expectedPlanKey: planLookupKey,
    paymentFailed,
    mutation: {
      eventId: event.id,
      eventCreatedAt: new Date(event.created * 1000),
      eventRank: eventRank(event.type),
      source: "webhook",
    },
  });
  const applyStudioEvent = (
    subscription: Stripe.Subscription,
    customerId: string,
    options: { checkoutSessionId?: string; paymentFailed?: boolean } = {},
  ) => {
    const metadata = subscription.metadata ?? {};
    if (!hasStudioBillingMetadata(metadata)) return null;
    if (
      metadata.serviceType !== "studio" ||
      metadata.subscriptionType !== "studio" ||
      !metadata.userId ||
      !metadata.studioId ||
      !metadata.checkoutReservationId
    ) {
      throw new Error("Studio subscription is missing its immutable service, owner, Studio, or reservation metadata");
    }
    return applyStudioStripeSubscription({
      stripe: stripe!,
      subscription,
      customerId,
      ownerUserId: metadata.userId,
      studioId: metadata.studioId,
      reservationId: metadata.checkoutReservationId,
      checkoutSessionId: options.checkoutSessionId,
      paymentFailed: options.paymentFailed,
      mutation: {
        eventId: event.id,
        eventCreatedAt: new Date(event.created * 1000),
        eventRank: eventRank(event.type),
        source: "webhook",
      } satisfies StudioStripeMutation,
    });
  };
  try {
    switch (event.type) {
      // ── Payment completed: new subscription ──────────────────────────────
      case "checkout.session.completed": {
        const session = event.data.object as Stripe.Checkout.Session;

        if (
          session.mode === "setup" &&
          session.metadata?.purpose === "organization_pro_continuation"
        ) {
          const setupResult = await recordPersonalSetupAuthorizationFromWebhook({
            session,
            stripe,
          });
          console.log(
            `[webhook] organization_pro_continuation setup completed: recorded=${setupResult.recorded} reason=${setupResult.reason}`,
          );
          processedUserId = session.metadata.userId ?? null;
          break;
        }

        const metadata = session.metadata || {};
        if (hasStudioBillingMetadata(metadata)) {
          if (
            metadata.serviceType !== "studio" ||
            metadata.subscriptionType !== "studio" ||
            !metadata.userId ||
            !metadata.studioId ||
            !metadata.checkoutReservationId ||
            !metadata.sku ||
            session.payment_status !== "paid"
          ) {
            throw new Error("Completed Studio checkout is missing verified payment or immutable identity metadata");
          }
          const subscriptionId = stripeObjectId(session.subscription as any);
          const customerId = stripeObjectId(session.customer as any);
          if (!subscriptionId || !customerId) {
            throw new Error("Completed Studio checkout is missing its Stripe subscription or customer");
          }
          const subscription = await stripe.subscriptions.retrieve(subscriptionId);
          if (
            subscription.metadata?.serviceType !== "studio" ||
            subscription.metadata?.subscriptionType !== "studio" ||
            subscription.metadata?.userId !== metadata.userId ||
            subscription.metadata?.studioId !== metadata.studioId ||
            subscription.metadata?.checkoutReservationId !== metadata.checkoutReservationId ||
            subscription.metadata?.sku !== metadata.sku
          ) {
            throw new Error("Completed Studio checkout and subscription identity do not match");
          }
          const transition = await applyStudioEvent(subscription, customerId, {
            checkoutSessionId: session.id,
          });
          if (!transition) throw new Error("Studio checkout metadata could not be resolved");
          if (!transition.updated && transition.reason === "STALE_EVENT") {
            processedUserId = metadata.userId;
            await completeBillingEvent(event.id, "ignored", metadata.userId);
            return res.json({ received: true, ignored: "stale_studio_event" });
          }
          processedUserId = metadata.userId;
          break;
        }

        const userId = metadata.userId;
        const sku = metadata.sku as LookupKey;

        if (!userId || !sku) {
          console.warn("⚠️ [webhook] Missing userId or sku in checkout.session.completed");
          break;
        }

        const subscriptionId = stripeObjectId(session.subscription as any);
        const customerId = stripeObjectId(session.customer as any);
        if (!subscriptionId || !customerId) {
          throw new Error("Completed checkout is missing subscription or customer identity");
        }
        const subscription = await stripe.subscriptions.retrieve(subscriptionId);
        if (subscription.metadata?.userId !== userId) {
          throw new Error("Completed checkout subscription identity does not match the MPM user");
        }
        if (stripeObjectId(subscription.customer as any) !== customerId) {
          throw new Error("Completed checkout customer does not match the subscription customer");
        }
        const trustedPlan = planFromSubscription(subscription, sku);
        if (!trustedPlan) {
          throw new Error("Completed checkout price is not mapped to the supplied trusted SKU");
        }
        if (subscription.status !== "active" && subscription.status !== "trialing") {
          throw new Error(`Completed checkout subscription is not active (${subscription.status})`);
        }
        if (
          trustedPlan.planLookupKey === "clinical_business_monthly"
          && subscription.items.data[0]?.quantity !== 1
        ) {
          throw new Error("Flat organization subscriptions must retain Stripe quantity 1");
        }

        const subscriptionType = metadata.subscriptionType ?? "individual";
          // Ordinary clinical_business_monthly checkout is flat. Never accept
          // client metadata (or Stripe quantity) as professional capacity.
          const seatCount = 1;

        if (subscriptionType === "business_seat") {
          if (
            session.payment_status !== "paid"
            || !metadata.businessId
            || !metadata.checkoutReservationId
            || subscription.metadata?.businessId !== metadata.businessId
            || subscription.metadata?.checkoutReservationId !== metadata.checkoutReservationId
            || subscription.metadata?.subscriptionType !== "business_seat"
          ) {
            throw new Error("Completed business checkout payment or reservation could not be verified");
          }
          await verifyOrganizationCheckoutConsentEvidence({ sessionMetadata: metadata, subscriptionMetadata: subscription.metadata, userId, businessId: metadata.businessId!, reservationId: metadata.checkoutReservationId!, priceId: trustedPlan.priceId, subscriptionStatus: subscription.status });
          const { businesses } = await import("../db/schema/business");
          const { eq: eqBiz, sql: drizzleSql } = await import("drizzle-orm");
          const businessId = metadata.businessId ?? subscription.metadata?.businessId;
          const checkoutReservationId =
            metadata.checkoutReservationId
            ?? subscription.metadata?.checkoutReservationId;
          const transition = await applyBusinessSubscriptionTransition({
            ownerUserId: userId,
            businessId,
            checkoutReservationId,
            checkoutSessionId: session.id,
            stripeCustomerId: customerId,
            stripeSubscriptionId: subscriptionId,
            status: "active",
            onAccepted: await snapshotHook(subscription, customerId, userId, trustedPlan.planLookupKey),
            mutation: {
              eventId: event.id,
              eventCreatedAt: new Date(event.created * 1000),
              eventRank: eventRank(event.type),
              source: "webhook",
            },
          });
          processedUserId = userId;
          if (!transition.updated) {
            if (transition.reason === "STALE_EVENT") {
              await completeBillingEvent(event.id, "ignored", userId);
              return res.json({ received: true, ignored: "stale_event" });
            }
            throw new Error(
              `Business checkout could not be assigned safely (${transition.reason})`,
            );
          }
          const bizId = transition.businessId;
          const orgName = transition.businessName;

          // ── Step 2: Welcome email — two-column idempotency ──────────────────
          //
          // welcomeEmailKey  — stable UUID written once before the first send attempt and
          //                    NEVER cleared. Passed to Resend as the idempotency key so
          //                    Resend deduplicates concurrent and retried requests on its end.
          //
          // welcomeEmailSentAt — written ONLY after sendBusinessWelcomeEmail returns true.
          //                      Checked first; if already set, the whole block is skipped.
          //
          // On failure: welcomeEmailKey stays set (next Stripe replay reuses it → Resend
          // deduplicates), welcomeEmailSentAt stays null, and we throw so the outer handler
          // returns 500 and Stripe retries. No-email-address case returns 200 — retrying
          // can't help if the owner has no address.
          if (bizId) {
            // Skip if already confirmed delivered
            const [current] = await db
              .select({ welcomeEmailSentAt: businesses.welcomeEmailSentAt, welcomeEmailKey: businesses.welcomeEmailKey } as any)
              .from(businesses)
              .where(eqBiz(businesses.id, bizId))
              .limit(1) as any[];

            if ((current as any)?.welcomeEmailSentAt) {
              console.log(`ℹ️ [webhook] Business welcome email already confirmed for bizId=${bizId} — skipping`);
            } else {
              // Atomically write the stable provider idempotency key (set once, never cleared)
              await db
                .update(businesses)
                .set({ welcomeEmailKey: drizzleSql`gen_random_uuid()::text` } as any)
                .where(drizzleSql`id = ${bizId} AND welcome_email_key IS NULL`);

              // Read back whichever key is now set (ours or a prior concurrent attempt's)
              const [withKey] = await db
                .select({ key: (businesses as any).welcomeEmailKey })
                .from(businesses)
                .where(eqBiz(businesses.id, bizId))
                .limit(1) as any[];

              const providerKey: string | null = (withKey as any)?.key ?? null;

              const { sendBusinessWelcomeEmail } = await import("../services/emailService");
              const [owner] = await db
                .select({ email: users.email, firstName: users.firstName })
                .from(users)
                .where(eqBiz(users.id, userId))
                .limit(1);

              if (!owner?.email) {
                console.warn(`[webhook] No email address for owner ${userId} — welcome email skipped | bizId=${bizId}`);
              } else {
                const APP_URL = process.env.PUBLIC_APP_URL || "https://app.myperfectmeals.ai";
                const sent = await sendBusinessWelcomeEmail({
                  to: owner.email,
                  ownerName: owner.firstName || "there",
                  orgName,
                  seatCount,
                  dashboardUrl: `${APP_URL}/business-dashboard`,
                  idempotencyKey: providerKey ?? undefined,
                });

                if (sent) {
                  // Mark confirmed delivery — only now is the email considered sent
                  await db
                    .update(businesses)
                    .set({ welcomeEmailSentAt: new Date() } as any)
                    .where(eqBiz(businesses.id, bizId));
                  console.log(`✅ [webhook] Business welcome email delivered | bizId=${bizId}`);
                } else {
                  // welcomeEmailKey stays set so the next Stripe replay reuses the same
                  // Resend idempotency key and Resend deduplicates at the provider level.
                  throw new Error(`[webhook] Welcome email delivery failed for bizId=${bizId} — Stripe will retry`);
                }
              }
            }
          }

          console.log(
            `✅ [webhook] checkout.session.completed — flat organization | user ${userId} → ${trustedPlan.planLookupKey} | quantity=1 | total=$44.99/mo`,
          );
        } else {
          const mutationResult = await updateUserSubscription({
            userId,
            lookupKey: trustedPlan.planLookupKey,
            stripeCustomerId: customerId,
            stripeSubscriptionId: subscriptionId,
            onAccepted: await snapshotHook(subscription, customerId, userId, trustedPlan.planLookupKey),
            mutation: {
              eventId: event.id,
              eventCreatedAt: new Date(event.created * 1000),
              eventRank: eventRank(event.type),
              source: "webhook",
            },
          });
          processedUserId = userId;
          if (!mutationResult.updated) {
            if (mutationResult.reason !== "STALE_EVENT") {
              throw new Error(
                `Completed checkout could not be assigned safely (${mutationResult.reason})`,
              );
            }
            await completeBillingEvent(event.id, "ignored", userId);
            return res.json({ received: true, ignored: "stale_event" });
          }
          console.log(`✅ [webhook] checkout.session.completed — user ${userId} → ${trustedPlan.planLookupKey}`);
        }
        break;
      }

      // ── Renewal or recovery: restore access if it was revoked ────────────
      case "invoice.payment_succeeded": {
        const invoice = event.data.object as Stripe.Invoice;
        const customerId = stripeObjectId(invoice.customer as any);
        const subscriptionId = extractInvoiceSubscriptionId(invoice);

        if (!customerId || !subscriptionId) {
          console.log(`[webhook] invoice.payment_succeeded — no customerId/subscriptionId, skipping`);
          break;
        }

        const subscription = await stripe.subscriptions.retrieve(subscriptionId);
        if (hasStudioBillingMetadata(subscription.metadata)) {
          if (subscription.status !== "active" && subscription.status !== "trialing") {
            console.log("[webhook] invoice.payment_succeeded — Studio subscription is not active");
            break;
          }
          const transition = await applyStudioEvent(subscription, customerId);
          if (!transition) throw new Error("Studio invoice subscription metadata could not be resolved");
          processedUserId = subscription.metadata?.userId ?? null;
          break;
        }
        const user = await resolveStripeEventUser({
          stripeCustomerId: customerId,
          stripeSubscriptionId: subscriptionId,
          metadataUserId: subscription.metadata?.userId,
          allowMetadataBootstrap: true,
        });
        if (!user) {
          console.warn(`[webhook] invoice.payment_succeeded — ambiguous or missing owner for customer ${customerId}`);
          break;
        }

        const trustedPlan = planFromSubscription(subscription);
        if (
          trustedPlan?.planLookupKey === "clinical_business_monthly"
          && subscription.items.data[0]?.quantity !== 1
        ) {
          throw new Error("Flat organization subscriptions must retain Stripe quantity 1");
        }
        if (trustedPlan && (subscription.status === "active" || subscription.status === "trialing")) {
            if (trustedPlan.planLookupKey === "clinical_business_monthly") {
              await verifyOrganizationSubscriptionConsentEvidence({ metadata: subscription.metadata, userId: user.id, priceId: trustedPlan.priceId, subscriptionStatus: subscription.status });
              const transition = await applyBusinessSubscriptionTransition({
                ownerUserId: user.id,
                businessId: subscription.metadata?.businessId,
                checkoutReservationId: subscription.metadata?.checkoutReservationId,
                stripeCustomerId: customerId,
                stripeSubscriptionId: subscriptionId,
                status: "active",
                onAccepted: await snapshotHook(subscription, customerId, user.id, trustedPlan.planLookupKey),
                mutation: {
                  eventId: event.id,
                  eventCreatedAt: new Date(event.created * 1000),
                  eventRank: eventRank(event.type),
                  source: "webhook",
                },
              });
              if (!transition.updated && transition.reason !== "STALE_EVENT") {
                throw new Error(
                  `Business invoice payment could not be assigned safely (${transition.reason})`,
                );
              }
              processedUserId = user.id;
              console.log(
                transition.updated
                  ? `✅ [webhook] invoice.payment_succeeded — business access synchronized for user ${user.id}`
                  : `ℹ️ [webhook] invoice.payment_succeeded — stale business event ignored for user ${user.id}`,
              );
            } else {
              if (stripe) {
                const verification = await verifyWebhookPersonalPlanChangeOperation({
                  stripe,
                  pool,
                  subscription,
                  customerId,
                  invoice,
                });
                if (!verification.allowed) {
                  console.warn(
                    `[webhook] invoice.payment_succeeded — deferred personal plan promotion for ${subscriptionId} (${verification.reason})`,
                  );
                  break;
                }
              }
              const mutationResult = await updateUserSubscription({
                userId: user.id,
                lookupKey: trustedPlan.planLookupKey,
                stripeCustomerId: customerId,
                stripeSubscriptionId: subscriptionId,
                onAccepted: await snapshotHook(subscription, customerId, user.id, trustedPlan.planLookupKey),
                mutation: {
                  eventId: event.id,
                  eventCreatedAt: new Date(event.created * 1000),
                  eventRank: eventRank(event.type),
                  source: "webhook",
                },
              });
              if (!mutationResult.updated && mutationResult.reason !== "STALE_EVENT") {
                throw new Error(
                  `Invoice payment could not be assigned safely (${mutationResult.reason})`,
                );
              }
              processedUserId = user.id;
              console.log(
                mutationResult.updated
                  ? `✅ [webhook] invoice.payment_succeeded — access synchronized for user ${user.id} → ${trustedPlan.planLookupKey}`
                  : `ℹ️ [webhook] invoice.payment_succeeded — stale event ignored for user ${user.id}`,
              );
            }
        } else {
          console.log(`[webhook] invoice.payment_succeeded — subscription not active or price not trusted`);
        }
        break;
      }

      // ── Payment failed: revoke access ────────────────────────────────────
      case "invoice.payment_failed": {
        const invoice = event.data.object as Stripe.Invoice;
        const customerId = stripeObjectId(invoice.customer as any);
        const subscriptionId = extractInvoiceSubscriptionId(invoice);
        if (!customerId || !subscriptionId) {
          console.warn("[webhook] invoice.payment_failed — missing customer or subscription identity");
          break;
        }

        const failedSubscription = await stripe.subscriptions.retrieve(subscriptionId);
        const failedPlan = planFromSubscription(failedSubscription);
        if (!failedPlan) {
          console.warn(
            "[webhook] invoice.payment_failed — subscription price is not mapped to a trusted plan",
          );
          break;
        }
        // A late failed invoice is not authority to revoke a subscription
        // that Stripe currently reports as recovered and active.
        if (failedSubscription.status === "active" || failedSubscription.status === "trialing") {
          console.log("[webhook] invoice.payment_failed — current Stripe subscription is active; ignoring stale invoice failure");
          break;
        }
        if (hasStudioBillingMetadata(failedSubscription.metadata)) {
          const studioOwnerId = failedSubscription.metadata?.userId ?? null;
          const transition = await applyStudioEvent(failedSubscription, customerId, {
            paymentFailed: true,
          });
          if (!transition) throw new Error("Studio failed-invoice subscription metadata could not be resolved");
          processedUserId = studioOwnerId;
          break;
        }
        if (failedPlan.planLookupKey === "clinical_business_monthly") {
          const owner = await resolveStripeEventUser({
            stripeCustomerId: customerId,
            stripeSubscriptionId: subscriptionId,
            metadataUserId: failedSubscription.metadata?.userId,
            allowMetadataBootstrap: true,
          });
          if (!owner) break;
          const transition = await applyBusinessSubscriptionTransition({
            ownerUserId: owner.id,
            businessId: failedSubscription.metadata?.businessId,
            checkoutReservationId: failedSubscription.metadata?.checkoutReservationId,
            stripeCustomerId: customerId,
            stripeSubscriptionId: subscriptionId,
            status: "past_due",
            onAccepted: await snapshotHook(failedSubscription, customerId, owner.id, failedPlan.planLookupKey, true),
            mutation: {
              eventId: event.id,
              eventCreatedAt: new Date(event.created * 1000),
              eventRank: eventRank(event.type),
              source: "webhook",
            },
          });
          if (!transition.updated && transition.reason !== "STALE_EVENT") {
            throw new Error(`Business payment failure could not be applied (${transition.reason})`);
          }
          processedUserId = owner.id;
        } else {
          const failedOwner = process.env.SERVICE_BILLING_SNAPSHOTS_ENABLED === "true"
            ? await resolveSubscriptionUser(customerId, subscriptionId)
            : null;
          const cancelled = await cancelUserSubscription(customerId, subscriptionId, {
            eventId: event.id,
            eventCreatedAt: new Date(event.created * 1000),
            eventRank: eventRank(event.type),
            source: "webhook",
          }, true, failedOwner
            ? await snapshotHook(failedSubscription, customerId, failedOwner.id, failedPlan.planLookupKey, true)
            : undefined);
          processedUserId = cancelled.user?.id ?? null;
        }
        break;
      }

      // ── Subscription deleted: revoke access + terminate ProCare relationships ──
      case "customer.subscription.deleted": {
        const subscription = event.data.object as Stripe.Subscription;
        const customerId = stripeObjectId(subscription.customer as any);
        if (!customerId) {
          console.warn("[webhook] customer.subscription.deleted — missing customer identity");
          break;
        }
        const cancelledPlan = planFromSubscription(subscription);
        if (!cancelledPlan) {
          console.warn(
            "[webhook] customer.subscription.deleted — subscription price is not mapped to a trusted plan",
          );
          break;
        }
        const cancelledLookupKey = cancelledPlan.planLookupKey;
        if (hasStudioBillingMetadata(subscription.metadata)) {
          const studioOwnerId = subscription.metadata?.userId ?? null;
          const transition = await applyStudioEvent(subscription, customerId);
          if (!transition) throw new Error("Deleted Studio subscription metadata could not be resolved");
          processedUserId = studioOwnerId;
          break;
        }
        const affectedUser = cancelledLookupKey === "clinical_business_monthly"
          ? await resolveStripeEventUser({
              stripeCustomerId: customerId,
              stripeSubscriptionId: subscription.id,
              metadataUserId: subscription.metadata?.userId,
              allowMetadataBootstrap: true,
            })
          : await resolveSubscriptionUser(customerId, subscription.id);
        if (!affectedUser) {
          if (cancelledLookupKey !== "clinical_business_monthly") {
            processedUserId = await persistVerifiedTerminalFromHistory({
              stripe: stripe!,
              subscription,
              customerId,
              expectedPlanKey: cancelledLookupKey,
              mutation: {
                eventId: event.id,
                eventCreatedAt: new Date(event.created * 1000),
                eventRank: eventRank(event.type),
                source: "webhook",
              },
            });
          }
          console.warn(`[webhook] customer.subscription.deleted — ambiguous or missing owner for customer ${customerId}`);
          break;
        }

        const cancellation = cancelledLookupKey === "clinical_business_monthly"
          ? await applyBusinessSubscriptionTransition({
              ownerUserId: affectedUser.id,
              businessId: subscription.metadata?.businessId,
              checkoutReservationId: subscription.metadata?.checkoutReservationId,
              stripeCustomerId: customerId,
              stripeSubscriptionId: subscription.id,
              status: "cancelled",
              onAccepted: await snapshotHook(subscription, customerId, affectedUser.id, cancelledLookupKey),
              mutation: {
                eventId: event.id,
                eventCreatedAt: new Date(event.created * 1000),
                eventRank: eventRank(event.type),
                source: "webhook",
              },
            })
          : await cancelUserSubscription(customerId, subscription.id, {
              eventId: event.id,
              eventCreatedAt: new Date(event.created * 1000),
              eventRank: eventRank(event.type),
              source: "webhook",
            }, true, await snapshotHook(subscription, customerId, affectedUser.id, cancelledLookupKey));
        if (!cancellation.updated) {
          console.warn(
            cancellation.reason === "STALE_EVENT"
              ? `[webhook] customer.subscription.deleted — stale event ignored without side effects`
              : `[webhook] customer.subscription.deleted — no exact stored owner (${cancellation.reason})`,
          );
          break;
        }
        processedUserId = affectedUser.id;
        console.log(`⚠️ [webhook] customer.subscription.deleted — access revoked for customer ${customerId}`);

        const planKey = cancelledLookupKey;
        const cancelledBusinessId =
          cancelledLookupKey === "clinical_business_monthly" && "businessId" in cancellation
            ? cancellation.businessId
            : null;
        await terminateDependentProCareRelationships({
          userId: affectedUser.id,
          planKey,
          isProCare: affectedUser.isProCare,
          cancelledBusinessId,
        });
        if (cancelledLookupKey === "clinical_business_monthly" && cancelledBusinessId) {
          const transitionResult = await executeScheduledOrganizationProTransition({
            userId: affectedUser.id,
            businessId: cancelledBusinessId,
            sourceOrgSubscriptionId: subscription.id,
            stripe,
          });
          console.log(
            `[webhook] organization Pro continuation evaluated for business=${cancelledBusinessId}: outcome=${transitionResult.outcome}`,
          );
        }
        break;
      }

      // ── Plan upgrade / downgrade / reactivation ──────────────────────────
      case "customer.subscription.created":
      case "customer.subscription.updated": {
        const subscription = event.data.object as Stripe.Subscription;
        const customerId = stripeObjectId(subscription.customer as any);
        if (!customerId) {
          console.warn(`[webhook] ${event.type} — missing customer identity`);
          break;
        }
        const trustedPlan = planFromSubscription(subscription);

        if (!trustedPlan) {
          console.log(`[webhook] ${event.type} — price is not mapped to a trusted plan, skipping`);
          break;
        }
        if (
          trustedPlan.planLookupKey === "clinical_business_monthly"
          && subscription.items.data[0]?.quantity !== 1
        ) {
          throw new Error("Flat organization subscriptions must retain Stripe quantity 1");
        }

        if (hasStudioBillingMetadata(subscription.metadata)) {
          const studioOwnerId = subscription.metadata?.userId ?? null;
          const transition = await applyStudioEvent(subscription, customerId, {
            paymentFailed: ["past_due", "unpaid", "paused", "incomplete", "incomplete_expired"]
              .includes(subscription.status),
          });
          if (!transition) throw new Error("Studio subscription metadata could not be resolved");
          processedUserId = studioOwnerId;
          break;
        }

        const user = await resolveStripeEventUser({
          stripeCustomerId: customerId,
          stripeSubscriptionId: subscription.id,
          metadataUserId: subscription.metadata?.userId,
          allowMetadataBootstrap: true,
        });
        if (!user) {
          if (subscription.status === "canceled" &&
              trustedPlan.planLookupKey !== "clinical_business_monthly") {
            processedUserId = await persistVerifiedTerminalFromHistory({
              stripe: stripe!,
              subscription,
              customerId,
              expectedPlanKey: trustedPlan.planLookupKey,
              mutation: {
                eventId: event.id,
                eventCreatedAt: new Date(event.created * 1000),
                eventRank: eventRank(event.type),
                source: "webhook",
              },
            });
          }
          console.warn(`[webhook] ${event.type} — ambiguous or missing owner for customer ${customerId}`);
          break;
        }
        processedUserId = user.id;

        if (subscription.status === "active" || subscription.status === "trialing") {
          if (trustedPlan.planLookupKey === "clinical_business_monthly") {
            await verifyOrganizationSubscriptionConsentEvidence({ metadata: subscription.metadata, userId: user.id, priceId: trustedPlan.priceId, subscriptionStatus: subscription.status });
          } else if (stripe) {
            const verification = await verifyWebhookPersonalPlanChangeOperation({
              stripe,
              pool,
              subscription,
              customerId,
            });
            if (!verification.allowed) {
              console.warn(
                `[webhook] ${event.type} — deferred personal plan promotion for ${subscription.id} (${verification.reason})`,
              );
              break;
            }
          } else if (subscription.pending_update) {
            console.warn(`[webhook] ${event.type} — ignoring subscription ${subscription.id} with unverified pending_update`);
            break;
          }
          const mutationResult = trustedPlan.planLookupKey === "clinical_business_monthly"
            ? await applyBusinessSubscriptionTransition({
                ownerUserId: user.id,
                businessId: subscription.metadata?.businessId,
                checkoutReservationId: subscription.metadata?.checkoutReservationId,
                stripeCustomerId: customerId,
                stripeSubscriptionId: subscription.id,
                status: "active",
                onAccepted: await snapshotHook(subscription, customerId, user.id, trustedPlan.planLookupKey),
                mutation: {
                  eventId: event.id,
                  eventCreatedAt: new Date(event.created * 1000),
                  eventRank: eventRank(event.type),
                  source: "webhook",
                },
              })
            : await updateUserSubscription({
                userId: user.id,
                lookupKey: trustedPlan.planLookupKey,
                stripeCustomerId: customerId,
                stripeSubscriptionId: subscription.id,
                onAccepted: await snapshotHook(subscription, customerId, user.id, trustedPlan.planLookupKey),
                mutation: {
                  eventId: event.id,
                  eventCreatedAt: new Date(event.created * 1000),
                  eventRank: eventRank(event.type),
                  source: "webhook",
                },
              });
          if (!mutationResult.updated && mutationResult.reason !== "STALE_EVENT") {
            throw new Error(
              `${event.type} could not be assigned safely (${mutationResult.reason})`,
            );
          }
          console.log(
            mutationResult.updated
              ? `✅ [webhook] ${event.type} — user ${user.id} → ${trustedPlan.planLookupKey} (${subscription.status})`
              : `ℹ️ [webhook] ${event.type} — stale event ignored for user ${user.id}`,
          );
        } else if (subscription.status === "canceled" || subscription.status === "unpaid") {
          const cancellation = trustedPlan.planLookupKey === "clinical_business_monthly"
            ? await applyBusinessSubscriptionTransition({
                ownerUserId: user.id,
                businessId: subscription.metadata?.businessId,
                checkoutReservationId: subscription.metadata?.checkoutReservationId,
                stripeCustomerId: customerId,
                stripeSubscriptionId: subscription.id,
                status: subscription.status === "unpaid" ? "past_due" : "cancelled",
                onAccepted: await snapshotHook(subscription, customerId, user.id, trustedPlan.planLookupKey),
                mutation: {
                  eventId: event.id,
                  eventCreatedAt: new Date(event.created * 1000),
                  eventRank: eventRank(event.type),
                  source: "webhook",
                },
              })
            : await cancelUserSubscription(customerId, subscription.id, {
                eventId: event.id,
                eventCreatedAt: new Date(event.created * 1000),
                eventRank: eventRank(event.type),
                source: "webhook",
              }, true, await snapshotHook(subscription, customerId, user.id, trustedPlan.planLookupKey));
          if (!cancellation.updated && cancellation.reason !== "STALE_EVENT") {
            const historicalOwner = subscription.status === "canceled" &&
              cancellation.reason === "AMBIGUOUS_OR_NOT_FOUND"
              ? await persistVerifiedTerminalFromHistory({
                  stripe: stripe!,
                  subscription,
                  customerId,
                  expectedPlanKey: trustedPlan.planLookupKey,
                  mutation: {
                    eventId: event.id,
                    eventCreatedAt: new Date(event.created * 1000),
                    eventRank: eventRank(event.type),
                    source: "webhook",
                  },
                })
              : null;
            if (!historicalOwner) {
              throw new Error(`${event.type} cancellation could not be applied (${cancellation.reason})`);
            }
            processedUserId = historicalOwner;
          }
          console.log(`⚠️ [webhook] customer.subscription.updated — user ${user.id} revoked (status: ${subscription.status})`);
        } else if (
          process.env.SERVICE_BILLING_SNAPSHOTS_ENABLED === "true" &&
          ["past_due", "paused", "incomplete", "incomplete_expired"].includes(subscription.status)
        ) {
          // The existing failed-invoice policy revokes paid access. A status
          // update may arrive without that invoice, so apply the same policy
          // atomically rather than reporting Needs review while leaving paid
          // service access active.
          const mutation = {
            eventId: event.id,
            eventCreatedAt: new Date(event.created * 1000),
            eventRank: eventRank(event.type),
            source: "webhook" as const,
          };
          const onAccepted = await snapshotHook(subscription, customerId, user.id, trustedPlan.planLookupKey);
          if (trustedPlan.planLookupKey === "clinical_business_monthly") {
            const transition = await applyBusinessSubscriptionTransition({
              ownerUserId: user.id,
              businessId: subscription.metadata?.businessId,
              checkoutReservationId: subscription.metadata?.checkoutReservationId,
              stripeCustomerId: customerId,
              stripeSubscriptionId: subscription.id,
              status: "past_due",
              mutation,
              onAccepted,
            });
            if (!transition.updated && transition.reason !== "STALE_EVENT") {
              throw new Error(`Business adverse status could not be applied (${transition.reason})`);
            }
          } else {
            const transition = await cancelUserSubscription(
              customerId, subscription.id, mutation, true, onAccepted,
            );
            const reason: string | undefined = transition.reason;
            if (!transition.updated && reason !== "STALE_EVENT" &&
                reason !== "AMBIGUOUS_OR_NOT_FOUND") {
              throw new Error(`Personal adverse status could not be applied (${reason ?? "UNKNOWN"})`);
            }
          }
          processedUserId = user.id;
        } else {
          console.log(`[webhook] customer.subscription.updated — user ${user.id} status ${subscription.status}, no action`);
        }
        break;
      }

      default:
        eventWasHandled = false;
        console.log(`ℹ️ [webhook] Unhandled event type: ${event.type}`);
    }

    await completeBillingEvent(
      event.id,
      eventWasHandled ? "processed" : "ignored",
      processedUserId,
    );
    requestBillingDuplicateScan();
    return res.json({ received: true });
  } catch (err: any) {
    requestBillingDuplicateScan();
    try {
      await failBillingEvent(event.id, err);
    } catch (ledgerError) {
      console.error("[webhook] Unable to record failed Stripe event", ledgerError);
    }
    console.error("❌ [webhook] Handler error:", err);
    if (!res.headersSent) {
      return res.status(500).send("Webhook handler error");
    }
  }
});

export default router;
