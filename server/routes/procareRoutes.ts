import { providerLicenseCondition } from "../services/providerLicense";
import { Router, Request, Response, NextFunction } from "express";
import express from "express";
import { db, pool } from "../db";
import { billingCheckoutCreator, billingSafetyResponse, billingSafeguardsEnabled } from "../services/billingSafeguards/runtime";
import { proAccounts, clientLinks, subscriptions, payouts } from "../db/schema/procare";
import { users, userGlycemicSettings, glp1Shots } from "@shared/schema";
import { eq, and, gte, desc, sql, isNull, or } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { requirePhase1Cert } from "../middleware/requirePhase1Cert";
import { requirePhase2Training } from "../middleware/requirePhase2Training";
import { diabetesProfile, glucoseLogs } from "../../shared/diabetes-schema";
import {
  stripe,
  createConnectAccount,
  createAccountLink,
  isAccountActive,
  createCheckoutSession,
  findBlockingProcareSubscription,
  retrieveProcareCheckoutSession,
  classifyProcareCheckoutSession,
  ProcareCheckoutConflictError,
  transferToPro,
  constructWebhookEvent,
} from "../services/stripeProcare";
import { resolveCanonicalCheckoutCustomer } from "../services/stripeCheckoutGuard";
import { claimStripeIdentityOwnership } from "../services/stripeIdentityOwnershipService";
import { assertStripeBillingOwnership } from "../services/stripeRuntimePolicy";
import {
  assertProfessionalClientCapacityInTx,
  ClientCapacityError,
} from "../services/professionalClientCapacity";
import { endLink, getActiveLink } from "../services/clientLinkService";
import { studios, studioMemberships } from "../db/schema/studio";
import { requireAuth, AuthenticatedRequest } from "../middleware/requireAuth";
import { requireProAccess } from "../middleware/requireProAccess";
import { requireWorkspaceAccess, WorkspaceRequest } from "../middleware/requireWorkspaceAccess";
import { getWeekBoard, upsertWeekBoard } from "../data/weekBoardsRepo";
import { getWeekStartISO } from "../utils/week";
import { verifyClinicalAccess } from "../utils/verifyClinicalAccess";
import { readClinicalGLP1Active, setClinicalGLP1Authority } from "../services/glp1/clinicalProtocolWrite";
import { assertSameOrg, handleOrgIsolationError } from "../lib/orgIsolation";
import { logAudit, getClientIp } from "../lib/auditLog";
import { isOncologySupportEnabled } from "../services/guardrails/prompt/oncologySupportPromptBuilder";
import {
  ONCOLOGY_LEGACY_SYMPTOMS,
  type StoredOncologySupportContext,
} from "../../shared/oncologyProfile";
import { oncologyDisplayCopy } from "../utils/oncologyDisplayCopy";
import { z } from "zod";
import { loadUserProtocolEnvelope } from "../services/protocolEnvelope";
import {
  buildNutritionSummary,
  type UserExtrasForSummary,
} from "../services/nutritionSummary/buildNutritionSummary";
import { filterNutritionSummaryForProvider } from "../services/procareClientDataPolicy";
import { clinicalFunctionNeedsLicense } from "../services/licenseGate";
import {
  professionalGlucosePeriodSchema,
  type ProfessionalGlucoseContext,
} from "@shared/professionalGlucose";
import {
  queryProfessionalGlucoseClientSummaries,
  resolveProfessionalGlucoseAccess,
} from "../services/professionalGlucoseAccess";
import {
  buildProfessionalGlucoseHistory,
  getProfessionalGlucoseWindowStart,
} from "../services/professionalGlucoseHistory";
import { createStudioStarchPreferencesRouter, authorizeStudioStarchClient, StudioStarchAccessError } from "./studioStarchPreferences";
import { resolveDailyNutritionPrescription } from "../services/prescriptionResolver";
import { getUserTimezone, todayInTimezone } from "../services/nutritionDayService";
import type { StudioStarchState } from "@shared/starchPreferences";
import { writeStudioStarchPreferences } from "../services/studioStarchPreferenceWrite";
import { resolveInvitationProviderContext } from "../services/invitationProviderContext";
import { CareInvitationError } from "../services/careInvitationPolicy";

const router = Router();

// Development-only correction. Parent /api/pro retains auth, MFA and ProCare
// gates; this route uses the same professional gates and relationship as summary.
router.use("/clients/:clientId/starch-preferences",
  requireAuth, requireProAccess, requirePhase1Cert, requirePhase2Training,
  createStudioStarchPreferencesRouter({
    developmentEnabled: () => process.env.NODE_ENV === "development",
    authorize: (actorId, clientId) => authorizeStudioStarchClient({
      async professionalRole(id) {
        const [actor] = await db.select({ role: users.professionalRole }).from(users).where(eq(users.id, id)).limit(1);
        return actor?.role ?? null;
      },
      async businessStudioReady(id) {
        // Reuse the established read-only operating-authority resolver. Never
        // promote business ownership into a trainer occupation or clinical role.
        try {
          const context = await resolveInvitationProviderContext({ id, professionalRole: "business" });
          return context?.relationshipRole === "studio_operator" && !!context.studioId;
        } catch (error) {
          if (error instanceof CareInvitationError) throw new StudioStarchAccessError(error.status, error.message);
          throw error;
        }
      },
      sameOrganization: assertSameOrg,
      async activeRelationship(actor, client) {
        const [link] = await db.select({ id: clientLinks.id }).from(clientLinks)
          .where(and(eq(clientLinks.proUserId, actor), eq(clientLinks.clientUserId, client), eq(clientLinks.active, true))).limit(1);
        return !!link;
      },
    }, actorId, clientId),
    async read(clientId) {
      const [client] = await db.select({
        count: users.defaultStarchMealsPerDay,
        timing: users.starchDistributionStrategy,
        defined: users.starchPlanDefined,
        performance: users.performanceModeEnabled,
        schedule: users.weeklyTrainingSchedule,
      }).from(users).where(eq(users.id, clientId)).limit(1);
      if (!client) throw new StudioStarchAccessError(404, "Client not found");
      const dateISO = todayInTimezone(await getUserTimezone(clientId));
      const prescription = await resolveDailyNutritionPrescription({ userId: clientId, dateISO });
      if (prescription.source === "fallback") throw new Error("Client prescription unavailable");
      const state: StudioStarchState = {
        clientUserId: clientId,
        savedPreferences: {
          defaultStarchMealsPerDay: client.count,
          starchDistributionStrategy: client.timing,
          starchPlanDefined: client.defined ?? false,
        },
        currentPrescription: {
          starchyCarbsTarget: prescription.starchyCarbsTarget,
          starchMealsAllowed: prescription.starchMealsAllowed,
          starchDistributionStrategy: prescription.starchDistributionStrategy,
        },
        workoutTimingAvailable: !!(client.performance && client.schedule),
      };
      return state;
    },
    async save(actorId, clientId, preferences) {
      await writeStudioStarchPreferences(db, actorId, clientId, preferences);
    },
    audit(req, actorId, clientId) {
      logAudit({
        actor: actorId, target: clientId,
        orgId: (req as any).authUser?.organizationId ?? null,
        action: "WRITE", resourceType: "starch_preferences", table: "users",
        route: req.path, ip: getClientIp(req as any),
        meta: { changedFields: ["defaultStarchMealsPerDay", "starchDistributionStrategy"] },
      });
    },
  }),
);

// ─── GATE CONVENTION (enforced by server/tests/procareRouteGates.test.ts) ───
//
// Every route that uses requirePhase1Cert or requirePhase2Training MUST also
// include requireProAccess in its middleware chain.
//
// • requireProAccess  — subscription/billing gate (Pro or Clinical tier)
// • requirePhase1Cert — clinical certification gate (Platform Mastery cert)
// • requirePhase2Training — Phase 2 training gate
//
// The cert/training gates enforce clinical capability but do NOT check billing.
// Omitting requireProAccess silently lets free-tier users reach Studio endpoints.
//
// Correct order:  requireAuth, requireProAccess, requirePhase1Cert, requirePhase2Training
//
// Routes legitimately exempt from ALL gates (client self-service flows, Stripe
// webhooks, connection-status) are annotated with [PHASE2-EXEMPT] and must NOT
// include requirePhase1Cert so the test won't flag them.
// ─────────────────────────────────────────────────────────────────────────────

function getUserId(req: any): string {
  const authUser = (req as AuthenticatedRequest).authUser;
  if (authUser?.id) return authUser.id;
  if (req.session?.userId) return req.session.userId as string;
  return "";
}

function auditProfessionalGlucoseRejectedResponse(
  req: any,
  res: any,
  next: any,
) {
  const parsedRequestedPeriod = professionalGlucosePeriodSchema.safeParse(
    req.query?.period ?? 14,
  );
  res.on("finish", () => {
    if (
      res.statusCode >= 400 &&
      res.statusCode < 500 &&
      !res.locals.professionalGlucoseAccessAudited
    ) {
      logAudit({
        actor: getUserId(req),
        target: req.params?.clientId,
        orgId: req.authUser?.organizationId ?? null,
        action: "READ",
        resourceType: "professional_glucose_access",
        table: "none",
        route: req.path,
        ip: getClientIp(req),
        meta: {
          professionalRole:
            req.authUser?.professionalRole ?? req.authUser?.role ?? "unknown",
          requestedPeriod: parsedRequestedPeriod.success
            ? parsedRequestedPeriod.data
            : "invalid",
          outcome: "denied",
          reason:
            res.statusCode === 400
              ? "invalid_request"
              : "route_middleware_denied",
        },
      });
    }
  });
  next();
}

/**
 * POST /api/pro/onboard
 * Create Stripe Connect onboarding link for pros
 *
 * [PHASE2-EXEMPT] — Pro self-service account setup. The caller is the professional
 * setting up their own Stripe Connect account; no client data is accessed or returned.
 * Phase 2 gate is not applicable here.
 */
router.post("/onboard", async (req, res) => {
  try {
    const userId = getUserId(req);
    const { returnUrl, email } = req.body;

    // Check if pro account already exists
    const [existing] = await db
      .select()
      .from(proAccounts)
      .where(eq(proAccounts.userId, userId));

    let stripeAccountId: string;

    if (existing) {
      stripeAccountId = existing.stripeAccountId;
      
      // Check if already active
      const active = await isAccountActive(stripeAccountId);
      if (active) {
        await db
          .update(proAccounts)
          .set({ status: "active", updatedAt: new Date() })
          .where(eq(proAccounts.userId, userId));
      }
    } else {
      // Create new Stripe Connect account
      stripeAccountId = await createConnectAccount(email);
      
      // Save to database
      await db.insert(proAccounts).values({
        userId,
        stripeAccountId,
        status: "pending",
      });
    }

    // Generate onboarding link
    const appUrl = process.env.APP_URL 
      || (process.env.RAILWAY_STATIC_URL ? `https://${process.env.RAILWAY_STATIC_URL}` : null)
      || "http://localhost:5000";
    
    const refreshUrl = `${appUrl}/pro/onboarding/refresh`;
    const finalReturnUrl = returnUrl || `${appUrl}/pro/onboarding/complete`;

    const onboardingUrl = await createAccountLink(
      stripeAccountId,
      refreshUrl,
      finalReturnUrl
    );

    res.json({ url: onboardingUrl });
  } catch (error) {
    console.error("❌ Error creating onboarding link:", error);
    res.status(500).json({ error: "Failed to create onboarding link" });
  }
});

/**
 * POST /api/checkout/session
 * Create subscription checkout session for clients
 *
 * [PHASE2-EXEMPT] — Client-initiated payment flow. The caller IS the client (not a
 * professional); the route reads the client's own active link to locate their pro's
 * Stripe account. No client data is exposed to a professional actor.
 * Phase 2 gate is not applicable here.
 */
router.post("/checkout/session", requireAuth, async (req, res) => {
  try {
    const clientUserId = getUserId(req);
    const { successUrl, cancelUrl } = req.body;

    assertStripeBillingOwnership(process.env.STRIPE_SECRET_KEY ?? "");
    if (!stripe) {
      return res.status(503).json({ error: "Payment system not configured" });
    }

    const [billingUser] = await db
      .select({
        id: users.id,
        email: users.email,
        firstName: users.firstName,
        lastName: users.lastName,
        stripeCustomerId: users.stripeCustomerId,
      })
      .from(users)
      .where(eq(users.id, clientUserId))
      .limit(1);
    if (!billingUser) {
      return res.status(401).json({ error: "Authenticated billing account was not found." });
    }

    // Find the client's active pro link
    const [link] = await db
      .select({
        id: clientLinks.id,
        clientUserId: clientLinks.clientUserId,
        proUserId: clientLinks.proUserId,
        stripeCheckoutReservationId: clientLinks.stripeCheckoutReservationId,
        stripeCheckoutSessionId: clientLinks.stripeCheckoutSessionId,
      })
      .from(clientLinks)
      .where(
        and(
          eq(clientLinks.clientUserId, clientUserId),
          eq(clientLinks.active, true)
        )
      );

    if (!link) {
      return res.status(400).json({ error: "No active pro link found" });
    }

    // Check if pro account is active
    const [pro] = await db
      .select()
      .from(proAccounts)
      .where(eq(proAccounts.userId, link.proUserId));

    if (!pro || pro.status !== "active") {
      return res.status(400).json({ error: "Pro account not active" });
    }

    // Payment ordering safeguard: never create a Stripe Checkout session that could
    // charge a client for a managed relationship whose professional is at capacity
    // or lacks verified subscription capacity.
    const [proStudio] = await db
      .select({ id: studios.id, ownerUserId: studios.ownerUserId, type: studios.type })
      .from(studios)
      .where(eq(studios.ownerUserId, link.proUserId))
      .limit(1);
    if (proStudio) {
      const [existingActiveMembership] = await db
        .select({ id: studioMemberships.id })
        .from(studioMemberships)
        .where(
          and(
            eq(studioMemberships.studioId, proStudio.id),
            eq(studioMemberships.clientUserId, clientUserId),
            eq(studioMemberships.status, "active"),
            eq(studioMemberships.isArchived, false),
          ),
        )
        .limit(1);
      if (!existingActiveMembership) {
        try {
          await db.transaction(async (tx) => {
            await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${"procare-client:" + clientUserId}))`);
            await assertProfessionalClientCapacityInTx({
              tx,
              studioId: proStudio.id,
              studioType: proStudio.type,
              proUserId: proStudio.ownerUserId,
              clientUserId,
            });
          });
        } catch (capErr) {
          if (capErr instanceof ClientCapacityError) {
            return res.status(409).json({
              code: capErr.code,
              error: capErr.message,
              message: capErr.message,
              messageEs: capErr.messageEs,
              activeCount: capErr.activeCount,
              capacity: capErr.capacity,
            });
          }
          throw capErr;
        }
      }
    }

    const customer = await resolveCanonicalCheckoutCustomer({
      stripe: stripe!,
      user: billingUser,
      persistCustomerId: async (customerId) => {
        await db.transaction(async (tx) => {
          await claimStripeIdentityOwnership(tx, {
            ownerUserId: billingUser.id,
            stripeCustomerId: customerId,
          });
          const [persisted] = await tx
            .update(users)
            .set({ stripeCustomerId: customerId })
            .where(and(
              eq(users.id, billingUser.id),
              or(isNull(users.stripeCustomerId), eq(users.stripeCustomerId, customerId)),
            ))
            .returning({ id: users.id });
          if (!persisted) {
            throw new ProcareCheckoutConflictError(
              "PROCARE_BILLING_IDENTITY_REVIEW_REQUIRED",
              "The application account has a conflicting Stripe customer.",
            );
          }
        });
      },
    });

    const storedSubscriptions = await db
      .select({ id: subscriptions.stripeSubscriptionId })
      .from(subscriptions)
      .where(and(
        eq(subscriptions.clientUserId, clientUserId),
        eq(subscriptions.proUserId, link.proUserId),
      ));
    const blocking = await findBlockingProcareSubscription({
      customerId: customer.id,
      clientUserId,
      proUserId: link.proUserId,
      storedSubscriptionIds: storedSubscriptions.map((item) => item.id),
    });
    if (blocking) {
      return res.status(409).json({
        code: "PROCARE_SUBSCRIPTION_ALREADY_ACTIVE",
        error: "This ProCare relationship already has an active subscription.",
      });
    }

    let activeReservationId = link.stripeCheckoutReservationId;
    if (link.stripeCheckoutSessionId) {
      if (!link.stripeCheckoutReservationId) {
        throw new ProcareCheckoutConflictError(
          "PROCARE_BILLING_IDENTITY_REVIEW_REQUIRED",
          "The stored ProCare checkout has no durable reservation.",
        );
      }
      const existingSession = await retrieveProcareCheckoutSession(
        link.stripeCheckoutSessionId,
      );
      const action = classifyProcareCheckoutSession({
        session: existingSession,
        customerId: customer.id,
        clientUserId,
        proUserId: link.proUserId,
        clientLinkId: link.id,
        checkoutReservationId: link.stripeCheckoutReservationId,
      });
      if (action === "reuse") {
        return res.json({ url: existingSession.url });
      }

      const replacementReservationId = randomUUID();
      const [rotated] = await db
        .update(clientLinks)
        .set({
          stripeCheckoutReservationId: replacementReservationId,
          stripeCheckoutSessionId: null,
        })
        .where(and(
          eq(clientLinks.id, link.id),
          eq(clientLinks.clientUserId, clientUserId),
          eq(clientLinks.proUserId, link.proUserId),
          eq(clientLinks.active, true),
          eq(clientLinks.stripeCheckoutReservationId, link.stripeCheckoutReservationId),
          eq(clientLinks.stripeCheckoutSessionId, link.stripeCheckoutSessionId),
        ))
        .returning({ reservationId: clientLinks.stripeCheckoutReservationId });
      if (!rotated?.reservationId) {
        throw new ProcareCheckoutConflictError(
          "PROCARE_BILLING_IDENTITY_REVIEW_REQUIRED",
          "The ProCare checkout changed while a replacement was being prepared.",
        );
      }
      activeReservationId = rotated.reservationId;
    }

    const proposedReservationId = randomUUID();
    const [reservedLink] = await db
      .update(clientLinks)
      .set({
        stripeCheckoutReservationId: sql`
          COALESCE(
            ${clientLinks.stripeCheckoutReservationId},
            ${activeReservationId ?? proposedReservationId}
          )
        `,
      })
      .where(and(
        eq(clientLinks.id, link.id),
        eq(clientLinks.clientUserId, clientUserId),
        eq(clientLinks.proUserId, link.proUserId),
        eq(clientLinks.active, true),
        isNull(clientLinks.stripeCheckoutSessionId),
      ))
      .returning({
        id: clientLinks.id,
        reservationId: clientLinks.stripeCheckoutReservationId,
      });
    if (!reservedLink?.reservationId) {
      throw new ProcareCheckoutConflictError(
        "PROCARE_BILLING_IDENTITY_REVIEW_REQUIRED",
        "The ProCare checkout reservation changed unexpectedly.",
      );
    }

    // Create Stripe checkout session
    const appUrl = process.env.APP_URL 
      || (process.env.RAILWAY_STATIC_URL ? `https://${process.env.RAILWAY_STATIC_URL}` : null)
      || "http://localhost:5000";

    // Use test price or configured price
    const priceId = process.env.STRIPE_PRICE_ID || "price_test_2999";

    const checkoutSession = await createCheckoutSession({
      sessionCreator: billingCheckoutCreator(stripe!, pool, {
        kind: "procare", ownerUserId: clientUserId,
        scopeId: JSON.stringify([clientUserId, link.proUserId]),
      }),
      customerId: customer.id,
      clientUserId,
      proUserId: link.proUserId,
      clientLinkId: link.id,
      checkoutReservationId: reservedLink.reservationId,
      successUrl: successUrl || `${appUrl}/billing/success`,
      cancelUrl: cancelUrl || `${appUrl}/billing/cancel`,
      priceId,
    });

    const [bound] = await db
      .update(clientLinks)
      .set({ stripeCheckoutSessionId: checkoutSession.id })
      .where(and(
        eq(clientLinks.id, link.id),
        eq(clientLinks.stripeCheckoutReservationId, reservedLink.reservationId),
        isNull(clientLinks.stripeCheckoutSessionId),
      ))
      .returning({ id: clientLinks.id });
    if (!bound) {
      const [alreadyBound] = await db.select({ sessionId: clientLinks.stripeCheckoutSessionId })
        .from(clientLinks).where(and(
          eq(clientLinks.id, link.id),
          eq(clientLinks.stripeCheckoutReservationId, reservedLink.reservationId),
          eq(clientLinks.stripeCheckoutSessionId, checkoutSession.id),
        )).limit(1);
      if (alreadyBound) return res.json({ url: checkoutSession.url });
      throw new ProcareCheckoutConflictError(
        "PROCARE_BILLING_IDENTITY_REVIEW_REQUIRED",
        "The ProCare checkout reservation changed before it could be bound.",
      );
    }

    res.json({ url: checkoutSession.url });
  } catch (error) {
    if (billingSafetyResponse(error, res)) return;
    console.error("❌ Error creating checkout session:", error);
    if (error instanceof ProcareCheckoutConflictError) {
      return res.status(409).json({ code: error.code, error: error.message });
    }
    res.status(500).json({ error: "Failed to create checkout session" });
  }
});

/**
 * POST /api/stripe/webhook
 * Handle Stripe webhooks for payment events and auto-transfer $10 to pros
 * Note: Must use raw body for signature verification
 *
 * [PHASE2-EXEMPT] — External Stripe webhook. There is no user session to gate;
 * access is controlled by Stripe signature verification (constructWebhookEvent).
 * Phase 2 gate is not applicable here.
 */
router.post("/webhook", express.raw({ type: "application/json" }), async (req, res) => {
  // The canonical signed, event-ledger-backed webhook is the only supported receiver.
  if (billingSafeguardsEnabled()) {
    return res.status(410).json({ code: "LEGACY_PROCARE_WEBHOOK_RETIRED" });
  }
  const signature = req.headers["stripe-signature"] as string;
  const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;

  if (!webhookSecret) {
    console.error("❌ Missing STRIPE_WEBHOOK_SECRET");
    return res.status(400).send("Webhook secret not configured");
  }

  try {
    const event = constructWebhookEvent(req.body, signature, webhookSecret);

    switch (event.type) {
      case "checkout.session.completed": {
        const session = event.data.object as any;
        const {
          userId,
          clientUserId,
          proUserId,
          clientLinkId,
          checkoutReservationId,
        } = session.metadata ?? {};
        const customerId = session.customer as string;
        const subscriptionId = session.subscription as string;

        if (
          !clientUserId
          || userId !== clientUserId
          || !proUserId
          || !clientLinkId
          || !checkoutReservationId
          || !customerId
          || !subscriptionId
        ) {
          throw new Error("ProCare checkout is missing immutable billing identity");
        }

        const [billingIdentity] = await db
          .select({
            userId: users.id,
            stripeCustomerId: users.stripeCustomerId,
            linkId: clientLinks.id,
            reservationId: clientLinks.stripeCheckoutReservationId,
            sessionId: clientLinks.stripeCheckoutSessionId,
          })
          .from(clientLinks)
          .innerJoin(users, eq(users.id, clientLinks.clientUserId))
          .where(and(
            eq(clientLinks.id, clientLinkId),
            eq(clientLinks.clientUserId, clientUserId),
            eq(clientLinks.proUserId, proUserId),
            eq(clientLinks.active, true),
          ))
          .limit(1);
        if (
          !billingIdentity
          || billingIdentity.userId !== clientUserId
          || billingIdentity.stripeCustomerId !== customerId
          || billingIdentity.reservationId !== checkoutReservationId
          || billingIdentity.sessionId !== session.id
        ) {
          throw new Error("ProCare checkout does not match its durable billing reservation");
        }

        const stripeSubscription = await stripe!.subscriptions.retrieve(subscriptionId);
        const subscriptionCustomerId = typeof stripeSubscription.customer === "string"
          ? stripeSubscription.customer
          : stripeSubscription.customer.id;
        if (
          subscriptionCustomerId !== customerId
          || stripeSubscription.metadata?.userId !== clientUserId
          || stripeSubscription.metadata?.clientUserId !== clientUserId
          || stripeSubscription.metadata?.proUserId !== proUserId
          || stripeSubscription.metadata?.clientLinkId !== clientLinkId
          || stripeSubscription.metadata?.checkoutReservationId !== checkoutReservationId
        ) {
          throw new Error("ProCare subscription identity does not match the completed checkout");
        }

        // Save subscription
        await db.insert(subscriptions).values({
          clientUserId,
          proUserId,
          stripeCustomerId: customerId,
          stripeSubscriptionId: subscriptionId,
          planCode: "mpm_pro_2999",
          status: "active",
        });

        console.log(`✅ Subscription created for client ${clientUserId}`);
        break;
      }

      case "invoice.payment_succeeded": {
        const invoice = event.data.object as any;
        const subscriptionId = invoice.subscription as string;

        // Find the subscription
        const [sub] = await db
          .select()
          .from(subscriptions)
          .where(eq(subscriptions.stripeSubscriptionId, subscriptionId));

        if (!sub) {
          console.log(`⚠️ No subscription found for ${subscriptionId}`);
          break;
        }

        // Get pro account
        const [pro] = await db
          .select()
          .from(proAccounts)
          .where(eq(proAccounts.userId, sub.proUserId));

        if (!pro || pro.status !== "active") {
          console.log(`⚠️ Pro account not active for ${sub.proUserId}`);
          break;
        }

        // Transfer $10 to pro
        const transferId = await transferToPro(
          pro.stripeAccountId,
          1000, // $10.00
          `ProCare share for client ${sub.clientUserId}`
        );

        // Record payout
        await db.insert(payouts).values({
          subscriptionId: sub.id,
          proUserId: sub.proUserId,
          amountCents: 1000,
          currency: "usd",
          stripeTransferId: transferId,
          status: "succeeded",
        });

        console.log(`✅ Transferred $10 to pro ${sub.proUserId} (${transferId})`);
        break;
      }

      case "customer.subscription.updated":
      case "customer.subscription.deleted": {
        const subscription = event.data.object as any;
        const stripeSubId = subscription.id;
        const status = subscription.status;

        await db
          .update(subscriptions)
          .set({
            status: status === "active" ? "active" : status === "past_due" ? "past_due" : "canceled",
            currentPeriodEnd: subscription.current_period_end
              ? new Date(subscription.current_period_end * 1000)
              : null,
            updatedAt: new Date(),
          })
          .where(eq(subscriptions.stripeSubscriptionId, stripeSubId));

        console.log(`✅ Updated subscription ${stripeSubId} to status: ${status}`);
        break;
      }

      default:
        console.log(`ℹ️ Unhandled event type: ${event.type}`);
    }

    res.json({ received: true });
  } catch (error: any) {
    console.error("❌ Webhook error:", error.message);
    res.status(400).send(`Webhook Error: ${error.message}`);
  }
});

// GET /api/pro/clients/:clientId/board-control — read current board control setting
router.get("/clients/:clientId/board-control", requireAuth, requireProAccess, requirePhase1Cert, requirePhase2Training, async (req, res) => {
  try {
    const proUserId = (req as AuthenticatedRequest).authUser?.id;
    if (!proUserId) return res.status(401).json({ error: "Authentication required" });
    const { clientId } = req.params;
    try { await assertSameOrg(proUserId, clientId); } catch (err) {
      if (handleOrgIsolationError(err, res)) return; throw err;
    }
    const [link] = await db
      .select({ mealBoardControl: clientLinks.mealBoardControl })
      .from(clientLinks)
      .where(and(eq(clientLinks.clientUserId, clientId), eq(clientLinks.proUserId, proUserId), eq(clientLinks.active, true)))
      .limit(1);
    if (!link) return res.status(404).json({ error: "No active relationship found with this client" });
    return res.json({ control: link.mealBoardControl });
  } catch (error) {
    console.error("❌ Error reading board control:", error);
    res.status(500).json({ error: "Failed to read board control" });
  }
});

// PATCH /api/pro/clients/:clientId/board-control — set board control ("client" or "professional")
router.patch("/clients/:clientId/board-control", requireAuth, requireProAccess, requirePhase1Cert, requirePhase2Training, async (req, res) => {
  try {
    const proUserId = (req as AuthenticatedRequest).authUser?.id;
    if (!proUserId) return res.status(401).json({ error: "Authentication required" });
    const { clientId } = req.params;
    try { await assertSameOrg(proUserId, clientId); } catch (err) {
      if (handleOrgIsolationError(err, res)) return; throw err;
    }
    const { control } = req.body as { control: 'client' | 'professional' };
    if (control !== 'client' && control !== 'professional') {
      return res.status(400).json({ error: "control must be 'client' or 'professional'" });
    }
    const [existing] = await db
      .select({ id: clientLinks.id })
      .from(clientLinks)
      .where(and(eq(clientLinks.clientUserId, clientId), eq(clientLinks.proUserId, proUserId), eq(clientLinks.active, true)))
      .limit(1);
    if (!existing) return res.status(404).json({ error: "No active relationship found with this client" });
    await db
      .update(clientLinks)
      .set({ mealBoardControl: control })
      .where(eq(clientLinks.id, existing.id));
    console.log(`🔒 Board control for client ${clientId} set to '${control}' by pro ${proUserId}`);
    return res.json({ control });
  } catch (error) {
    console.error("❌ Error setting board control:", error);
    res.status(500).json({ error: "Failed to set board control" });
  }
});

router.post("/end-relationship", requireAuth, requireProAccess, requirePhase1Cert, requirePhase2Training, async (req, res) => {
  try {
    const authUser = (req as AuthenticatedRequest).authUser;
    if (!authUser) {
      return res.status(401).json({ error: "Authentication required" });
    }

    const { clientUserId } = req.body;
    if (!clientUserId) {
      return res.status(400).json({ error: "Missing clientUserId" });
    }

    const proUserId = authUser.id;

    try { await assertSameOrg(proUserId, clientUserId); } catch (err) {
      if (handleOrgIsolationError(err, res)) return; throw err;
    }

    const activeLink = await getActiveLink(clientUserId);
    if (!activeLink || activeLink.proUserId !== proUserId) {
      return res.status(404).json({ error: "No active relationship found with this client" });
    }

    const result = await endLink(clientUserId, proUserId);
    res.json(result);
  } catch (error) {
    console.error("❌ Error ending relationship:", error);
    res.status(500).json({ error: "Failed to end relationship" });
  }
});

// ---------------------------------------------------------------------------
// Cancer Support Nutrition — ProCare Assignment Endpoints
// Feature flag: oncology_support_v1 (ONCOLOGY_SUPPORT_V1 env var)
// Only verified studio owners may read or write a client's oncologySupportContext.
// ---------------------------------------------------------------------------

const oncologySupportSchema = z.object({
  enabled: z.boolean(),
  symptoms: z.array(
    z.enum(ONCOLOGY_LEGACY_SYMPTOMS)
  ),
  emphasis: z.object({
    highProteinNutrientDensity: z.boolean(),
  }).strict(),
}).strict();

/**
 * GET /api/pro/oncology-support/:clientUserId
 * Retrieve the current Cancer Support Nutrition context for a client.
 * Only accessible by the verified studio owner for this client.
 */
router.get("/oncology-support/:clientUserId", requireAuth, requireProAccess, requirePhase1Cert, requirePhase2Training, async (req, res) => {
  try {
    if (!isOncologySupportEnabled()) {
      return res.status(404).json({ error: oncologyDisplayCopy("feature_unavailable"), code: "feature_unavailable" });
    }

    const requesterId = (req as AuthenticatedRequest).authUser?.id;
    if (!requesterId) return res.status(401).json({ error: oncologyDisplayCopy("authentication_required"), code: "authentication_required" });
    const { clientUserId } = req.params;

    const hasAccess = await verifyClinicalAccess(requesterId, clientUserId);
    if (!hasAccess) {
      console.warn(`[oncology-support GET] UNAUTHORIZED: ${requesterId} attempted to read oncology context for ${clientUserId}`);
      return res.status(403).json({ error: oncologyDisplayCopy("read_not_authorized"), code: "read_not_authorized" });
    }

    const rows = await db
      .select({ oncologySupportContext: users.oncologySupportContext })
      .from(users)
      .where(eq(users.id, clientUserId as any))
      .limit(1);

    if (rows.length === 0) {
      return res.status(404).json({ error: oncologyDisplayCopy("client_not_found"), code: "client_not_found" });
    }

    logAudit({ actor: requesterId!, target: clientUserId, orgId: (req as any).authUser?.organizationId ?? null, action: "READ", resourceType: "oncology_context", table: "users", field: "oncology_support_context", route: req.path, ip: getClientIp(req as any) });
    res.json({ oncologySupportContext: rows[0].oncologySupportContext ?? null });
  } catch (error: any) {
    console.error("[oncology-support GET]", error);
    res.status(500).json({ error: oncologyDisplayCopy("retrieval_failed"), code: "retrieval_failed" });
  }
});

/**
 * PUT /api/pro/oncology-support/:clientUserId
 * Assign or update a Cancer Support Nutrition context for a client.
 * Only accessible by the verified studio owner for this client.
 *
 * Body: { enabled, symptoms[], emphasis: { highProteinNutrientDensity } }
 *
 * To disable: send { enabled: false, symptoms: [], emphasis: { highProteinNutrientDensity: false } }
 */
router.put("/oncology-support/:clientUserId", requireAuth, requireProAccess, requirePhase1Cert, requirePhase2Training, async (req, res) => {
  try {
    if (!isOncologySupportEnabled()) {
      return res.status(404).json({ error: oncologyDisplayCopy("feature_unavailable"), code: "feature_unavailable" });
    }

    const requesterId = getUserId(req);
    const { clientUserId } = req.params;

    const hasAccess = await verifyClinicalAccess(requesterId, clientUserId);
    if (!hasAccess) {
      console.warn(`[oncology-support PUT] UNAUTHORIZED: ${requesterId} attempted to write oncology context for ${clientUserId}`);
      return res.status(403).json({ error: oncologyDisplayCopy("write_not_authorized"), code: "write_not_authorized" });
    }

    const [requesterOncologyStudio] = await db
      .select({ type: studios.type })
      .from(studios)
      .where(eq(studios.ownerUserId, requesterId as any))
      .limit(1);

    if (!requesterOncologyStudio || requesterOncologyStudio.type !== "clinic") {
      console.warn(`[oncology-support PUT] ROLE RESTRICTED: ${requesterId} (non-clinic workspace) attempted to assign oncology support for ${clientUserId}`);
      return res.status(403).json({
        error: "ClinicalRoleRequired",
        message: oncologyDisplayCopy("clinical_role_required"),
      });
    }

    const parsed = oncologySupportSchema.safeParse(req.body);

    if (!parsed.success) {
      return res.status(400).json({
        error: oncologyDisplayCopy("invalid_oncology_selection"),
        code: "invalid_oncology_selection",
      });
    }

    const body = parsed.data;

    // Look up the physician's display name for the ownership trail
    const [physician] = await db
      .select({ firstName: users.firstName, lastName: users.lastName, username: users.username })
      .from(users)
      .where(eq(users.id, requesterId as any))
      .limit(1);

    const ownerName = physician
      ? (physician.firstName && physician.lastName
          ? `${physician.firstName} ${physician.lastName}`
          : physician.firstName || physician.username || null)
      : null;

    const context = await db.transaction(async (tx) => {
      const [current] = await tx
        .select({
          oncologySupportContext: users.oncologySupportContext,
        })
        .from(users)
        .where(eq(users.id, clientUserId as any))
        .for("update")
        .limit(1);

      if (!current) return null;

      // Recheck the exact clinical relationship under the same customer
      // row lock used by the relationship termination services.
      const [activeRelationship] = await tx
        .select({ id: clientLinks.id })
        .from(clientLinks)
        .innerJoin(
          studioMemberships,
          eq(studioMemberships.clientUserId, clientLinks.clientUserId)
        )
        .innerJoin(
          studios,
          eq(studios.id, studioMemberships.studioId)
        )
        .where(
          and(
            eq(clientLinks.clientUserId, clientUserId),
            eq(clientLinks.proUserId, requesterId),
            eq(clientLinks.active, true),
            eq(studioMemberships.status, "active"),
            eq(studioMemberships.isArchived, false),
            eq(studios.ownerUserId, requesterId),
            eq(studios.type, "clinic"),
            eq(studios.status, "active"),
            providerLicenseCondition()
          )
        )
        .limit(1);

      if (!activeRelationship) return "relationship_inactive" as const;

      const previous = current.oncologySupportContext;

      const next: StoredOncologySupportContext = {
        enabled: body.enabled,
        symptoms: body.symptoms,
        emphasis: {
          highProteinNutrientDensity: body.emphasis.highProteinNutrientDensity,
        },
        ...(previous?.patientReported !== undefined
          ? {
              profileVersion: 2 as const,
              patientReported: previous.patientReported,
            }
          : {}),
        source: "physician",
        locked: body.enabled,
        ownerName,
        updatedBy: requesterId,
        updatedAt: new Date().toISOString(),
      };

      await tx
        .update(users)
        .set({
          oncologySupportContext: next,
        })
        .where(eq(users.id, clientUserId as any));

      return next;
    });

    if (context === "relationship_inactive") {
      return res.status(403).json({
        error: oncologyDisplayCopy("write_not_authorized"),
        code: "write_not_authorized",
      });
    }

    if (!context) {
      return res.status(404).json({
        error: oncologyDisplayCopy("client_not_found"),
        code: "client_not_found",
      });
    }

    console.log(`[oncology-support PUT] Physician ${requesterId} ${body.enabled ? "assigned" : "disabled"} Cancer Support Nutrition for client ${clientUserId} | symptomsCount=${body.symptoms.length}`);
    logAudit({ actor: requesterId, target: clientUserId, orgId: (req as any).authUser?.organizationId ?? null, action: "WRITE", resourceType: "oncology_context", table: "users", field: "oncology_support_context", route: req.path, ip: getClientIp(req as any), meta: { enabled: body.enabled, symptomsCount: body.symptoms.length } });
    res.json({ ok: true, oncologySupportContext: context });
  } catch (error: any) {
    console.error("[oncology-support PUT]", error);
    res.status(500).json({
      error: oncologyDisplayCopy("update_failed"),
      code: "update_failed",
    });
  }
});

// ─── GLP-1 Protocol — Physician Assignment ────────────────────────────────────

/**
 * GET /api/pro/glp1-protocol/:clientUserId
 * Read whether GLP-1 protocol is physician-assigned for a client.
 */
router.get("/glp1-protocol/:clientUserId", requireAuth, requireProAccess, requirePhase1Cert, requirePhase2Training, async (req, res) => {
  try {
    const requesterId = getUserId(req);
    const { clientUserId } = req.params;

    const hasAccess = await verifyClinicalAccess(requesterId, clientUserId);
    if (!hasAccess) {
      return res.status(403).json({ error: "Not authorized" });
    }

    const [row] = await db
      .select({ medicalConditions: users.medicalConditions })
      .from(users)
      .where(eq(users.id, clientUserId as any))
      .limit(1);

    const mc: string[] = Array.isArray(row?.medicalConditions) ? row.medicalConditions as string[] : [];
    logAudit({ actor: requesterId, target: clientUserId, orgId: (req as any).authUser?.organizationId ?? null, action: "READ", resourceType: "glp1_protocol", table: "users", field: "medical_conditions", route: req.path, ip: getClientIp(req as any) });
    res.json({ glp1Active: await readClinicalGLP1Active(clientUserId, mc), medicalConditions: mc });
  } catch (error: any) {
    console.error("[glp1-protocol GET]", error);
    res.status(500).json({ error: "Failed to retrieve GLP-1 protocol status" });
  }
});

/**
 * PUT /api/pro/glp1-protocol/:clientUserId
 * Physician-only: assign or remove GLP-1 Active from a client's medicalConditions.
 * Body: { enabled: boolean }
 *
 * Preserves all other medicalConditions values — only toggles 'glp1'.
 * The protocol envelope reads medicalConditions and stacks GLP-1 guidance
 * automatically on the next meal generation call.
 */
router.put("/glp1-protocol/:clientUserId", requireAuth, requireProAccess, requirePhase1Cert, requirePhase2Training, async (req, res) => {
  try {
    const requesterId = getUserId(req);
    const { clientUserId } = req.params;

    const hasAccess = await verifyClinicalAccess(requesterId, clientUserId);
    if (!hasAccess) {
      console.warn(`[glp1-protocol PUT] UNAUTHORIZED: ${requesterId} attempted to write GLP-1 protocol for ${clientUserId}`);
      return res.status(403).json({ error: "You are not authorized to update this client's protocol" });
    }

    const [requesterGlp1Studio] = await db
      .select({ type: studios.type })
      .from(studios)
      .where(eq(studios.ownerUserId, requesterId as any))
      .limit(1);

    if (!requesterGlp1Studio || requesterGlp1Studio.type !== "clinic") {
      console.warn(`[glp1-protocol PUT] ROLE RESTRICTED: ${requesterId} (non-clinic workspace) attempted to assign GLP-1 protocol for ${clientUserId}`);
      return res.status(403).json({
        error: "ClinicalRoleRequired",
        message: "GLP-1 protocol can only be assigned by a verified physician workspace.",
      });
    }

    const { enabled } = req.body;
    if (typeof enabled !== "boolean") {
      return res.status(400).json({ error: "enabled must be a boolean" });
    }

    // Physician name for audit trail
    const [physician] = await db
      .select({ firstName: users.firstName, lastName: users.lastName, username: users.username })
      .from(users)
      .where(eq(users.id, requesterId as any))
      .limit(1);

    const ownerName = physician
      ? (physician.firstName && physician.lastName
          ? `${physician.firstName} ${physician.lastName}`
          : physician.firstName || physician.username || "Your Physician")
      : null;

    // Toggle 'glp1' — preserve all other medicalConditions values
    const [clientRow] = await db
      .select({ medicalConditions: users.medicalConditions })
      .from(users)
      .where(eq(users.id, clientUserId as any))
      .limit(1);

    const existing: string[] = Array.isArray(clientRow?.medicalConditions) ? clientRow.medicalConditions as string[] : [];
    const withoutGlp1 = existing.filter((v: string) => v !== "glp1");
    const updated = enabled ? [...withoutGlp1, "glp1"] : withoutGlp1;

    const medicalConditions = await setClinicalGLP1Authority({
      clientUserId, requesterId, enabled, existing, updated,
    });

    console.log(`[glp1-protocol PUT] GLP-1 Active ${enabled ? "assigned" : "removed"}`);
    logAudit({ actor: requesterId, target: clientUserId, orgId: (req as any).authUser?.organizationId ?? null, action: "WRITE", resourceType: "glp1_protocol", table: "users", field: "medical_conditions", route: req.path, ip: getClientIp(req as any), meta: { enabled } });
    res.json({ ok: true, glp1Active: enabled, medicalConditions });
  } catch (error: any) {
    console.error("[glp1-protocol PUT]", error);
    res.status(500).json({ error: "Failed to update GLP-1 protocol", detail: error?.message });
  }
});

// ─── Workspace-Aware Board Endpoints (T002) ───────────────────────────────────
// Architecture: actorUserId = req.authUser.id (pro), workspaceUserId = :clientId (client)
// requireWorkspaceAccess validates the active clientLinks relationship before any data is served.

// GET /api/pro/week-boards/:clientId/current-week — client's current week board
router.get("/week-boards/:clientId/current-week", requireAuth, requireProAccess, requirePhase1Cert, requirePhase2Training, requireWorkspaceAccess, async (req, res) => {
  try {
    const { workspaceUserId } = (req as WorkspaceRequest).workspace;
    const builderType = (req.query.bt as string | undefined) ?? "";
    const weekStartISO = getWeekStartISO();
    const board = await getWeekBoard(workspaceUserId, weekStartISO, builderType);
    return res.json({ week: board ?? null, weekStartISO });
  } catch (error) {
    console.error("[workspace] GET current-week error:", error);
    res.status(500).json({ error: "Failed to load client board" });
  }
});

// GET /api/pro/week-board/:clientId/:weekStartISO — client's board for a specific week
router.get("/week-board/:clientId/:weekStartISO", requireAuth, requireProAccess, requirePhase1Cert, requirePhase2Training, requireWorkspaceAccess, async (req, res) => {
  try {
    const { workspaceUserId } = (req as WorkspaceRequest).workspace;
    const { weekStartISO } = req.params;
    const builderType = (req.query.bt as string | undefined) ?? "";
    const board = await getWeekBoard(workspaceUserId, weekStartISO, builderType);
    return res.json({ week: board ?? null, weekStartISO });
  } catch (error) {
    console.error("[workspace] GET week-board error:", error);
    res.status(500).json({ error: "Failed to load client board" });
  }
});

// PUT /api/pro/week-board/:clientId/:weekStartISO — save to client's board
router.put("/week-board/:clientId/:weekStartISO", requireAuth, requireProAccess, requirePhase1Cert, requirePhase2Training, requireWorkspaceAccess, async (req, res) => {
  try {
    const { workspaceUserId, boardLocked } = (req as WorkspaceRequest).workspace;
    const { weekStartISO } = req.params;
    const builderType = (req.query.bt as string | undefined) ?? "";
    const { week } = req.body as { week: any };

    if (!week) {
      return res.status(400).json({ error: "Missing week data" });
    }

    // If board is in client-controlled mode, only the pro can still write because
    // the pro is the actor here. Board lock only restricts the CLIENT from writing.
    const saved = await upsertWeekBoard(workspaceUserId, weekStartISO, week, builderType);
    console.log(`[workspace] Pro ${(req as WorkspaceRequest).workspace.actorUserId} saved board for client ${workspaceUserId} (week ${weekStartISO}, bt=${builderType || "none"})`);
    return res.json({ week: saved, weekStartISO, boardLocked });
  } catch (error) {
    console.error("[workspace] PUT week-board error:", error);
    res.status(500).json({ error: "Failed to save client board" });
  }
});

// ─── Workspace-Aware Board Lock Status (T003) ─────────────────────────────────
// GET /api/pro/clients/:clientId/board-lock — client's board lock state (pro perspective)
// Replaces /api/me/board-lock when a pro is operating inside a client workspace.
router.get("/clients/:clientId/board-lock", requireAuth, requireProAccess, requirePhase1Cert, requirePhase2Training, requireWorkspaceAccess, async (req, res) => {
  try {
    const { boardLocked } = (req as WorkspaceRequest).workspace;
    return res.json({ locked: boardLocked });
  } catch (error) {
    console.error("[workspace] GET board-lock error:", error);
    res.status(500).json({ error: "Failed to read board lock status" });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// GET /api/pro/clients/:clientId/nutrition-strategy
// Returns active hub configuration, guardrails, and glucose trend for a client.
// Role-gated: physicians see insulin + GLP-1 dose + medications; coaches do not.
// ─────────────────────────────────────────────────────────────────────────────
router.get("/clients/:clientId/nutrition-strategy", requireAuth, requireProAccess, requirePhase1Cert, requirePhase2Training, async (req: any, res) => {
  try {
    const callerId = getUserId(req);
    const { clientId } = req.params;

    if (!clientId) {
      return res.status(400).json({ error: "clientId required" });
    }

    // Verify caller is a professional linked to this client (or an admin)
    const [callerUser] = await db
      .select({ role: users.role, professionalRole: users.professionalRole })
      .from(users)
      .where(eq(users.id, callerId))
      .limit(1);

    const isPhysician = callerUser?.professionalRole === "physician";
    try { await assertSameOrg(callerId, clientId); } catch (err) {
      if (handleOrgIsolationError(err, res)) return; throw err;
    }
    const [link] = await db
      .select()
      .from(clientLinks)
      .where(and(eq(clientLinks.proUserId, callerId), eq(clientLinks.clientUserId, clientId), eq(clientLinks.active, true)))
      .limit(1);
    if (!link) {
      return res.status(403).json({ error: "No active ProCare link to this client" });
    }

    const glucoseAccess = await resolveProfessionalGlucoseAccess(callerId, clientId);

    // ── Parallel data fetch ────────────────────────────────────────────────
    const fourteenDaysAgo = new Date(Date.now() - 14 * 24 * 60 * 60 * 1000);

    const [diabeticProfile, glycemicRow, recentGlucose, lastShot] = await Promise.all([
      glucoseAccess.allowed
        ? db.select().from(diabetesProfile).where(eq(diabetesProfile.userId, clientId)).limit(1).then(r => r[0] ?? null)
        : Promise.resolve(null),
      glucoseAccess.allowed
        ? db.select({ preferredCarbs: userGlycemicSettings.preferredCarbs })
            .from(userGlycemicSettings)
            .where(eq(userGlycemicSettings.userId, clientId))
            .limit(1)
            .then(r => r[0] ?? null)
        : Promise.resolve(null),
      glucoseAccess.allowed
        ? db.select()
            .from(glucoseLogs)
            .where(and(eq(glucoseLogs.userId, clientId), gte(glucoseLogs.recordedAt, fourteenDaysAgo)))
            .orderBy(desc(glucoseLogs.recordedAt))
            .limit(20)
        : Promise.resolve([]),
      glucoseAccess.allowed
        ? db.select()
            .from(glp1Shots)
            .where(eq(glp1Shots.userId, clientId))
            .orderBy(desc(glp1Shots.dateUtc))
            .limit(1)
            .then(rows => rows[0] ?? null)
        : Promise.resolve(null)
    ]);

    // ── Determine active hubs ──────────────────────────────────────────────
    const hasDiabeticHub = diabeticProfile && diabeticProfile.type !== "NONE";
    const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
    const hasGlp1Hub = lastShot && new Date(lastShot.dateUtc) > thirtyDaysAgo;

    // ── Guardrails (from diabetes profile) ────────────────────────────────
    const guardrails = diabeticProfile?.guardrails as any;
    const dailyCarbLimit = guardrails?.carbLimit ?? null;
    const mealFrequency = Math.max(1, guardrails?.mealFrequency ?? 3);
    const perMealCarbCeiling = dailyCarbLimit ? Math.round(dailyCarbLimit / mealFrequency) : null;
    const preferredCarbs: string[] = (glycemicRow?.preferredCarbs as string[]) ?? [];

    // ── Glucose trend analysis ─────────────────────────────────────────────
    const glucoseValues = recentGlucose.map(g => g.valueMgdl);
    const avgGlucose = glucoseValues.length
      ? Math.round(glucoseValues.reduce((s, v) => s + v, 0) / glucoseValues.length)
      : null;

    let trendLabel: "Stable" | "Elevated" | "High variability" | null = null;
    if (glucoseValues.length >= 3) {
      const mean = avgGlucose!;
      const variance = glucoseValues.reduce((s, v) => s + (v - mean) ** 2, 0) / glucoseValues.length;
      const stdDev = Math.sqrt(variance);
      if (stdDev > 45) trendLabel = "High variability";
      else if (mean > 180) trendLabel = "Elevated";
      else trendLabel = "Stable";
    }

    // Sparkline — last 14 readings, oldest first for chart direction
    const sparkline = recentGlucose
      .slice(0, 14)
      .reverse()
      .map(g => ({
        value: g.valueMgdl,
        date: new Date(g.recordedAt).toLocaleDateString(undefined, { month: "short", day: "numeric" }),
        context: g.context,
      }));

    // Physician-only: insulin pattern
    let insulinPattern: { avgUnits: number | null; readings: number } | null = null;
    if (isPhysician) {
      const insulinLogs = recentGlucose.filter(g => g.insulinUnits !== null && g.insulinUnits !== undefined);
      if (insulinLogs.length > 0) {
        const total = insulinLogs.reduce((s, g) => s + parseFloat(String(g.insulinUnits ?? 0)), 0);
        insulinPattern = { avgUnits: Math.round((total / insulinLogs.length) * 10) / 10, readings: insulinLogs.length };
      } else {
        insulinPattern = { avgUnits: null, readings: 0 };
      }
    }

    const visibleDiabeticHub = hasDiabeticHub && glucoseAccess.allowed;
    const visibleGlp1Hub = hasGlp1Hub && glucoseAccess.allowed;

    // ── Strategy summary line ──────────────────────────────────────────────
    const parts: string[] = [];
    if (visibleDiabeticHub && visibleGlp1Hub) {
      parts.push("Dual protocol — GLP-1 phase management with diabetic carb control");
    } else if (visibleDiabeticHub) {
      if (trendLabel === "High variability") parts.push("Active glucose management — tightened carb protocol");
      else if (trendLabel === "Elevated") parts.push("Elevated glucose — reduced carb focus");
      else parts.push("Stable diabetic management — moderate carb control");
    } else if (visibleGlp1Hub) {
      parts.push("GLP-1 phase management — small portions, high protein priority");
    }
    if (visibleDiabeticHub && diabeticProfile?.hypoHistory) parts.push("with hypoglycemia precautions");
    const strategySummary = parts.join(" ");

    // ── Build response ─────────────────────────────────────────────────────
    const payload: Record<string, unknown> = {
      hasData: visibleDiabeticHub || visibleGlp1Hub,
      activeHubs: [
        ...(visibleDiabeticHub ? ["diabetic"] : []),
        ...(visibleGlp1Hub ? ["glp1"] : []),
      ],
      diabetic: visibleDiabeticHub ? {
        type: diabeticProfile!.type,
        a1cPercent: diabeticProfile?.a1cPercent ?? null,
        hypoRisk: diabeticProfile?.hypoHistory ?? false,
        perMealCarbCeiling,
        mealFrequency,
        preferredCarbs,
      } : null,
      glp1: visibleGlp1Hub ? {
        lastShotDate: lastShot!.dateUtc,
        daysSinceShot: Math.floor((Date.now() - new Date(lastShot!.dateUtc).getTime()) / (1000 * 60 * 60 * 24)),
        ...(isPhysician ? { doseMg: lastShot!.doseMg, injectionSite: lastShot!.location } : {}),
      } : null,
      strategySummary,
    };

    if (glucoseAccess.allowed) {
      payload.glucose = {
          sparkline,
          avgMgdl: avgGlucose,
          trendLabel,
          readingCount: recentGlucose.length,
        };
    }

    // Physician-only additions
    if (isPhysician && glucoseAccess.allowed) {
      payload.physicianOnly = {
        insulinPattern,
        medications: diabeticProfile?.medications ?? [],
      };
    }

    logAudit({
      actor: callerId,
      target: clientId,
      orgId: glucoseAccess.organizationId,
      action: "READ",
      resourceType: "nutrition_strategy",
      table: glucoseAccess.allowed ? "users,clinical_labs,glucose_logs,glp1_shots" : "users",
      route: req.path,
      ip: getClientIp(req as any),
      meta: {
        activeHubs: payload.activeHubs,
        callerRole: callerUser?.professionalRole ?? callerUser?.role ?? "unknown",
        glucoseAccess: glucoseAccess.allowed ? "allowed" : "denied",
        glucoseAccessReason: glucoseAccess.reason,
      },
    });
    return res.json(payload);

  } catch (error) {
    console.error("❌ [nutrition-strategy] Error:", error);
    return res.status(500).json({ error: "Failed to fetch nutrition strategy" });
  }
});

router.get(
  "/clients/:clientId/glucose-history",
  requireAuth,
  auditProfessionalGlucoseRejectedResponse,
  requireProAccess,
  requirePhase1Cert,
  requirePhase2Training,
  async (req, res) => {
    const callerId = getUserId(req);
    const clientId = req.params.clientId;
    const parsedPeriod = professionalGlucosePeriodSchema.safeParse(
      req.query.period ?? 14,
    );
    if (!parsedPeriod.success) {
      return res.status(400).json({
        error: "INVALID_PERIOD",
        message: "Period must be one of 7, 14, 30, or 90 days.",
      });
    }

    const access = await resolveProfessionalGlucoseAccess(callerId, clientId);
    const audit = (outcome: "success" | "denied", reason: string) => {
      res.locals.professionalGlucoseAccessAudited = true;
      logAudit({
        actor: callerId,
        target: clientId,
        orgId: access.organizationId,
        action: "READ",
        resourceType: "professional_glucose_history",
        table: "glucose_logs,diabetes_profile",
        route: req.path,
        ip: getClientIp(req as any),
        meta: {
          studioId: access.studioId,
          professionalRole: access.professionalRole,
          periodDays: parsedPeriod.data,
          outcome,
          reason,
        },
      });
    };

    if (!access.allowed) {
      audit("denied", access.reason);
      return res.status(403).json({
        error: "GLUCOSE_ACCESS_DENIED",
        message: "You are not authorized to access this client's glucose history.",
      });
    }

    try {
      const since = getProfessionalGlucoseWindowStart(parsedPeriod.data);
      const [readings, profile, client] = await Promise.all([
        db
          .select({
            valueMgdl: glucoseLogs.valueMgdl,
            context: glucoseLogs.context,
            recordedAt: glucoseLogs.recordedAt,
            notes: glucoseLogs.notes,
          })
          .from(glucoseLogs)
          .where(
            and(
              eq(glucoseLogs.userId, clientId),
              gte(glucoseLogs.recordedAt, since),
            ),
          )
          .orderBy(desc(glucoseLogs.recordedAt)),
        db
          .select({ guardrails: diabetesProfile.guardrails })
          .from(diabetesProfile)
          .where(eq(diabetesProfile.userId, clientId))
          .limit(1)
          .then((rows) => rows[0] ?? null),
        db
          .select({ timeZone: users.timezone })
          .from(users)
          .where(eq(users.id, clientId))
          .limit(1)
          .then((rows) => rows[0] ?? null),
      ]);

      const data = buildProfessionalGlucoseHistory(
        readings.map((reading) => ({
          ...reading,
          context: reading.context as ProfessionalGlucoseContext,
        })),
        {
          periodDays: parsedPeriod.data,
          timeZone: client?.timeZone,
          guardrails: profile?.guardrails,
        },
      );
      audit("success", "allowed");
      return res.json(data);
    } catch (error) {
      audit("denied", "data_read_failed");
      console.error("[professional-glucose-history] Read failed:", error);
      return res.status(500).json({ error: "Failed to fetch glucose history" });
    }
  },
);

router.get(
  "/glucose/client-summaries",
  requireAuth,
  auditProfessionalGlucoseRejectedResponse,
  requireProAccess,
  requirePhase1Cert,
  requirePhase2Training,
  async (req, res) => {
    const callerId = getUserId(req);
    try {
      const result = await queryProfessionalGlucoseClientSummaries(callerId);
      res.locals.professionalGlucoseAccessAudited = true;
      if ("reason" in result) {
        logAudit({
          actor: callerId,
          orgId: result.organizationId,
          action: "READ",
          resourceType: "professional_glucose_client_summaries",
          table: "glucose_logs,studio_memberships,client_links",
          route: req.path,
          ip: getClientIp(req as any),
          meta: {
            studioId: result.studioId,
            professionalRole: result.professionalRole,
            requestedPeriod: "latest",
            outcome: "denied",
            reason: result.reason,
          },
        });
        return res.status(403).json({
          error: "GLUCOSE_ACCESS_DENIED",
          message: "You are not authorized to access glucose summaries.",
        });
      }

      logAudit({
        actor: callerId,
        orgId: result.organizationId,
        action: "READ",
        resourceType: "professional_glucose_client_summaries",
        table: "glucose_logs,studio_memberships,client_links",
        route: req.path,
        ip: getClientIp(req as any),
        meta: {
          studioId: result.studioId,
          professionalRole: result.professionalRole,
          requestedPeriod: "latest",
          outcome: "success",
          resultCount: result.data.summaries.length,
        },
      });
      return res.json(result.data);
    } catch (error) {
      console.error("[professional-glucose-summaries] Read failed:", error);
      return res.status(500).json({ error: "Failed to fetch glucose summaries" });
    }
  },
);

// ─────────────────────────────────────────────────────────────────────────────
// GET /api/pro/clients/:clientId/nutrition-summary
// Read-only. Physicians receive the Clinical DTO. Coaches/trainers receive an
// explicitly filtered coaching DTO without diagnoses, therapeutic inputs,
// medications, glucose, labs, or other Clinical-only details.
// ─────────────────────────────────────────────────────────────────────────────
router.get("/clients/:clientId/nutrition-summary", requireAuth, requireProAccess, requirePhase1Cert, requirePhase2Training, async (req, res) => {
  try {
    const callerId = getUserId(req);
    if (!callerId) return res.status(401).json({ error: "Unauthorized" });

    const { clientId } = req.params;

    const [callerUser] = await db
      .select({ role: users.role, professionalRole: users.professionalRole })
      .from(users)
      .where(eq(users.id, callerId))
      .limit(1);
    if (!callerUser) return res.status(401).json({ error: "Caller not found" });

    const isAdmin = callerUser.role === "admin";

    if (!isAdmin) {
      try {
        await assertSameOrg(callerId, clientId);
      } catch (err) {
        return handleOrgIsolationError(err, res);
      }

      const [link] = await db
        .select({ id: clientLinks.id })
        .from(clientLinks)
        .where(
          and(
            eq(clientLinks.proUserId, callerId),
            eq(clientLinks.clientUserId, clientId),
            eq(clientLinks.active, true)
          )
        )
        .limit(1);
      if (!link) return res.status(403).json({ error: "No active client relationship" });
    }

    const envelope = await loadUserProtocolEnvelope(clientId);
    if (!envelope) return res.status(404).json({ error: "Client not found" });

    const rawUserResult = await db.execute(sql`
      SELECT
        daily_calorie_target        AS "dailyCalorieTarget",
        daily_protein_target        AS "dailyProteinTarget",
        daily_carbs_target          AS "dailyCarbTarget",
        daily_starchy_carbs_target  AS "dailyStarchyCarbsTarget",
        daily_fibrous_carbs_target  AS "dailyFibrousCarbsTarget",
        daily_fat_target            AS "dailyFatTarget",
        goal_type                   AS "goalType",
        goal_target                 AS "goalTarget",
        fitness_goal                AS "fitnessGoal",
        performance_context         AS "performanceContext",
        weekly_training_schedule    AS "weeklyTrainingSchedule",
        selected_meal_builder       AS "selectedMealBuilder",
        active_board                AS "activeBoard",
        food_inclusion_priorities   AS "foodInclusionPriorities"
      FROM users
      WHERE id = ${clientId}
      LIMIT 1
    `);
    const userRow = (rawUserResult.rows?.[0] ?? rawUserResult[0] ?? null) as any;

    const [latestGlucoseLog] = await db
      .select({ value: glucoseLogs.valueMgdl })
      .from(glucoseLogs)
      .where(eq(glucoseLogs.userId, clientId))
      .orderBy(desc(glucoseLogs.recordedAt))
      .limit(1);

    const extras: UserExtrasForSummary = {
      dailyCalorieTarget:       userRow?.dailyCalorieTarget       ?? null,
      dailyProteinTarget:       userRow?.dailyProteinTarget       ?? null,
      dailyCarbTarget:          userRow?.dailyCarbTarget          ?? null,
      dailyStarchyCarbsTarget:  userRow?.dailyStarchyCarbsTarget  ?? null,
      dailyFibrousCarbsTarget:  userRow?.dailyFibrousCarbsTarget  ?? null,
      dailyFatTarget:           userRow?.dailyFatTarget           ?? null,
      goalType:                 userRow?.goalType                 ?? null,
      goalTarget:               userRow?.goalTarget               ?? null,
      fitnessGoal:              userRow?.fitnessGoal              ?? null,
      performanceContext:       userRow?.performanceContext        ?? null,
      weeklyTrainingSchedule:   userRow?.weeklyTrainingSchedule   ?? null,
      latestGlucose:            latestGlucoseLog?.value           ?? null,
      selectedMealBuilder:      userRow?.selectedMealBuilder      ?? null,
      activeBoard:              userRow?.activeBoard              ?? null,
      foodInclusionPriorities:  userRow?.foodInclusionPriorities  ?? null,
    };

    // Without a license a physician sees the same coaching view as a Trainer.
    const clinicalRole = await clinicalFunctionNeedsLicense(callerId, callerUser.professionalRole)
      ? null : callerUser.professionalRole;
    const summary = filterNutritionSummaryForProvider(
      buildNutritionSummary(envelope, {
        ...extras,
        latestGlucose: clinicalRole === "physician"
          ? extras.latestGlucose
          : null,
      }),
      clinicalRole,
    );

    logAudit({
      actor: callerId,
      target: clientId,
      orgId: (req as any).authUser?.organizationId ?? null,
      action: "READ",
      resourceType: "nutrition_life_plan",
      table: "users,glucose_logs",
      route: req.path,
      ip: getClientIp(req as any),
      meta: { callerRole: callerUser.professionalRole ?? callerUser.role ?? "coach", hasDrivers: !!summary.nutritionDrivers },
    });

    return res.json(summary);
  } catch (error) {
    console.error("❌ [nutrition-summary/pro] Error:", error);
    return res.status(500).json({ error: "Failed to fetch client nutrition summary" });
  }
});

export default router;
