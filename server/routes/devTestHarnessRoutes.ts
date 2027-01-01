import express, { type Request, type Response, type NextFunction } from "express";
import { eq } from "drizzle-orm";
import { db } from "../db";
import { users } from "@shared/schema";
import { isSupportedCountry } from "@shared/regionalConfig";
import type { PlanLookupKey } from "@shared/planFeatures";
import { rotateAuthToken, findUserByValidAuthToken } from "../services/authTokenService";
import { clearSessionCookie, destroySession, regenerateSession } from "../lib/sessionSecurity";
import {
  clearDevTestOriginCookie,
  isDevTestHarnessEnabled,
  isDisposableDevTestEmail,
  readDevTestOriginFromRequest,
  setDevTestOriginCookie,
} from "../services/devTestGuard";
import { runAsHarnessOperator } from "../services/devTestBillingGrant";
import {
  clearDevEmails,
  getDevEmailById,
  isDevEmailCaptureAllEnabled,
  listDevEmails,
  setDevEmailCaptureAllEnabled,
  type DevEmailWorkflow,
} from "../services/devEmailInbox";
import {
  DEV_CANONICAL_SUBSCRIPTION_OPTIONS,
  applyAcademyStageForDisposableUser,
  attachRegisteredDisposableUser,
  createSimulatedClientForJourney,
  ensureDisposableOrganization,
  getJourneyById,
  listJourneysForFounder,
  resetDevTestJourney,
  setLanguageForDisposableUser,
  simulatePhysicianCredentialsForDisposableUser,
  simulateSubscriptionForDisposableUser,
  skipOnboardingForDisposableUser,
  startDevTestJourney,
  type DevAcademyStage,
  type DevBillingState,
  type DevJourneyType,
  type DevStartingPoint,
} from "../services/devTestJourneyService";

export const devTestHarnessRouter = express.Router();

interface DevTestRequest<P extends Record<string, string> = Record<string, string>> extends Request<P> {
  devFounderUser: typeof users.$inferSelect;
  devCurrentUser: typeof users.$inferSelect | null;
  devActiveJourneyId: string | null;
}

/**
 * Resolves the currently signed-in user from browser session OR x-auth-token
 * without failing when unauthenticated (e.g., while testing `/auth` signup from scratch).
 */
async function resolveOptionalCurrentUser(req: Request): Promise<typeof users.$inferSelect | null> {
  const sessionUserId = (req.session as any)?.userId;
  if (typeof sessionUserId === "string" && sessionUserId) {
    const [u] = await db.select().from(users).where(eq(users.id, sessionUserId)).limit(1);
    if (u) return u;
  }
  const token = req.headers["x-auth-token"];
  if (typeof token === "string" && token.trim()) {
    const found = await findUserByValidAuthToken(token.trim());
    if (found) return found;
  }
  return null;
}

function isAuthorizedDevTestOperator(
  user: typeof users.$inferSelect | null | undefined,
): boolean {
  return Boolean(user && (user.isFounder || user.isAdmin || user.isSandbox));
}

/**
 * Fail-closed gate for EVERY Dev Test Harness endpoint:
 * 1. Returns 404 outside local Development (Production/Deployed always fails closed).
 * 2. Requires either an authenticated Founder/Admin/Sandbox session OR a valid signed
 *    `mpm_dev_test_origin` cookie backed by an active Founder/Admin/Sandbox record in DB.
 */
async function requireDevTestAuthorized(req: Request, res: Response, next: NextFunction) {
  if (!isDevTestHarnessEnabled()) {
    return res.status(404).json({ error: "Not found" });
  }

  try {
    const currentUser = await resolveOptionalCurrentUser(req);
    const origin = readDevTestOriginFromRequest(req);

    let founderUser: typeof users.$inferSelect | null = null;
    if (origin?.founderUserId) {
      const [candidate] = await db
        .select()
        .from(users)
        .where(eq(users.id, origin.founderUserId))
        .limit(1);
      if (isAuthorizedDevTestOperator(candidate)) {
        founderUser = candidate;
      }
    }

    if (!founderUser && isAuthorizedDevTestOperator(currentUser)) {
      founderUser = currentUser;
    }

    if (!founderUser) {
      return res.status(403).json({
        error: "Development Test Harness requires authorized Development founder, admin, or sandbox access.",
      });
    }

    const devReq = req as DevTestRequest;
    devReq.devFounderUser = founderUser;
    devReq.devCurrentUser = currentUser;
    devReq.devActiveJourneyId = origin?.activeJourneyId ?? null;
    return runAsHarnessOperator(founderUser.id, () => next());
  } catch (err: any) {
    console.error("[DevTestHarness] Auth check error:", err?.message || err);
    return res.status(500).json({ error: "Development Test Harness authorization failed" });
  }
}

devTestHarnessRouter.use(requireDevTestAuthorized);

async function establishBrowserSessionForUser(
  req: Request,
  user: typeof users.$inferSelect,
): Promise<{ authToken: string; userPayload: Record<string, unknown> }> {
  const { authToken } = await rotateAuthToken(user.id, {
    expectedSecurityVersion: user.authSecurityVersion,
  });
  await regenerateSession(req);
  (req.session as any).userId = user.id;
  (req.session as any).authSecurityVersion = user.authSecurityVersion;

  return {
    authToken,
    userPayload: {
      id: user.id,
      email: user.email,
      username: user.username,
      firstName: user.firstName,
      lastName: user.lastName,
      role: user.role,
      professionalRole: user.professionalRole,
      isProCare: user.isProCare,
      isFounder: user.isFounder,
      isAdmin: user.isAdmin,
      isTester: user.isTester,
      isSandbox: user.isSandbox,
      planLookupKey: user.planLookupKey,
      subscriptionStatus: user.subscriptionStatus,
      onboardingCompletedAt: user.onboardingCompletedAt,
      preferredLanguage: user.preferredLanguage || "en",
      entitlements: user.entitlements || [],
      authToken,
    },
  };
}

// GET /api/dev-test/status
devTestHarnessRouter.get("/status", async (req, res) => {
  const devReq = req as DevTestRequest;
  const current = devReq.devCurrentUser;
  const activeJourney = getJourneyById(devReq.devActiveJourneyId);

  // Auto-attach if founder just completed a real registration using a disposable email
  if (activeJourney && current && isDisposableDevTestEmail(current.email)) {
    await attachRegisteredDisposableUser(activeJourney.journeyId, current.id);
  }

  return res.json({
    enabled: true,
    founder: {
      id: devReq.devFounderUser.id,
      email: devReq.devFounderUser.email,
      username: devReq.devFounderUser.username,
    },
    currentUser: current
      ? {
          id: current.id,
          email: current.email,
          username: current.username,
          isDisposableTestUser: isDisposableDevTestEmail(current.email),
          planLookupKey: current.planLookupKey,
          subscriptionStatus: current.subscriptionStatus,
          professionalRole: current.professionalRole,
          isProCare: current.isProCare,
          onboardingCompletedAt: current.onboardingCompletedAt,
          preferredLanguage: current.preferredLanguage || "en",
          countryCode: current.countryCode,
          measurementSystem: current.measurementSystem,
          timezone: current.timezone,
        }
      : null,
    isActingAsDisposableUser: Boolean(current && isDisposableDevTestEmail(current.email)),
    activeJourney,
    journeys: listJourneysForFounder(devReq.devFounderUser.id),
    subscriptionOptions: DEV_CANONICAL_SUBSCRIPTION_OPTIONS,
    captureAllDevEmails: isDevEmailCaptureAllEnabled(),
    inboxCount: listDevEmails().length,
  });
});

// POST /api/dev-test/journeys/start
devTestHarnessRouter.post("/journeys/start", async (req, res) => {
  const devReq = req as DevTestRequest;
  const journeyType = req.body?.journeyType as DevJourneyType;
  const language = req.body?.language === "es" ? "es" : "en";
  const startingPoint = req.body?.startingPoint as DevStartingPoint;

  const validTypes: DevJourneyType[] = [
    "new_customer",
    "affiliate_creator",
    "chef_studio",
    "business_organization",
    "trainer_studio",
    "physician_clinic",
  ];
  const validStarts: DevStartingPoint[] = [
    "start_from_registration",
    "start_at_academy",
    "start_activated",
  ];

  if (!validTypes.includes(journeyType) || !validStarts.includes(startingPoint)) {
    return res.status(400).json({ error: "Invalid journeyType or startingPoint" });
  }

  try {
    const { journey, primaryUser } = await startDevTestJourney({
      founderUserId: devReq.devFounderUser.id,
      journeyType,
      language,
      startingPoint,
    });

    // Always issue/refresh signed founder origin cookie BEFORE switching or clearing session
    setDevTestOriginCookie(res, {
      founderUserId: devReq.devFounderUser.id,
      issuedAt: Date.now(),
      activeJourneyId: journey.journeyId,
    });

    if (!primaryUser) {
      // Start from Registration: cleanly log out active session so `/auth` signup runs authentically
      await destroySession(req);
      clearSessionCookie(res);
      return res.json({
        ok: true,
        journey,
        switchedUser: null,
        authToken: null,
        landingRoute: journey.recommendedLandingRoute,
      });
    }

    const session = await establishBrowserSessionForUser(req, primaryUser);
    return res.json({
      ok: true,
      journey,
      switchedUser: session.userPayload,
      authToken: session.authToken,
      landingRoute: journey.recommendedLandingRoute,
    });
  } catch (err: any) {
    // Never expose SQL statements, parameters, password hashes,
    // or raw database errors through the developer interface.
    let underlying = err;

    for (let i = 0; i < 5 && underlying?.cause; i++) {
      underlying = underlying.cause;
    }

    const safeIdentifier = (value: unknown): string | undefined =>
      typeof value === "string" &&
      /^[a-zA-Z0-9_.-]{1,128}$/.test(value)
        ? value
        : undefined;

    const sqlState =
      typeof underlying?.code === "string" &&
      /^[A-Z0-9]{5}$/.test(underlying.code)
        ? underlying.code
        : undefined;

    const missingColumn =
      typeof underlying?.message === "string"
        ? underlying.message.match(
            /column "([a-zA-Z0-9_.]+)"(?: of relation "[a-zA-Z0-9_.]+")? does not exist/
          )?.[1]
        : undefined;

    const diagnostic = {
      sqlState,
      table: safeIdentifier(underlying?.table),
      column: safeIdentifier(underlying?.column || missingColumn),
      constraint: safeIdentifier(underlying?.constraint),
    };

    console.error(
      "[DevTestHarness] Failed to start journey",
      diagnostic
    );

    const details = Object.entries(diagnostic)
      .filter(([, value]) => Boolean(value))
      .map(([key, value]) => `${key}: ${value}`)
      .join(" | ");

    return res.status(500).json({
      error: details
        ? `Failed to start test journey — ${details}`
        : "Failed to start test journey. Review Development diagnostics.",
      code: "TEST_JOURNEY_START_FAILED",
    });
  }
});

// POST /api/dev-test/return-to-account
devTestHarnessRouter.post("/return-to-account", async (req, res) => {
  const devReq = req as DevTestRequest;
  try {
    const session = await establishBrowserSessionForUser(req, devReq.devFounderUser);
    clearDevTestOriginCookie(res);
    return res.json({
      ok: true,
      switchedUser: session.userPayload,
      authToken: session.authToken,
      landingRoute: "/dashboard",
    });
  } catch (err: any) {
    console.error("[DevTestHarness] Failed to return to founder account:", err);
    return res.status(500).json({ error: err?.message || "Failed to return to founder account" });
  }
});

// POST /api/dev-test/skip-onboarding
devTestHarnessRouter.post("/skip-onboarding", async (req, res) => {
  const devReq = req as DevTestRequest;
  const current = devReq.devCurrentUser;
  if (!current || !isDisposableDevTestEmail(current.email)) {
    return res.status(400).json({ error: "Skip Onboarding is only available for an active disposable test account." });
  }
  try {
    const updated = await skipOnboardingForDisposableUser(current.id, devReq.devActiveJourneyId);
    return res.json({ ok: true, onboardingCompletedAt: updated.onboardingCompletedAt });
  } catch (err: any) {
    return res.status(400).json({ error: err?.message || "Failed to skip onboarding" });
  }
});

// POST /api/dev-test/language
devTestHarnessRouter.post("/language", async (req, res) => {
  const devReq = req as DevTestRequest;
  const language = req.body?.language === "es" ? "es" : "en";
  const current = devReq.devCurrentUser;

  if (current && isDisposableDevTestEmail(current.email)) {
    await setLanguageForDisposableUser(current.id, language, devReq.devActiveJourneyId);
  } else if (devReq.devActiveJourneyId) {
    const journey = getJourneyById(devReq.devActiveJourneyId);
    if (journey) journey.language = language;
  }
  return res.json({ ok: true, language });
});

// POST /api/dev-test/region
// Regional testing uses actual disposable profile preferences.
devTestHarnessRouter.post("/region", async (req, res) => {
  const devReq = req as DevTestRequest;
  const current = devReq.devCurrentUser;
  const journey = getJourneyById(devReq.devActiveJourneyId);

  if (
    !current ||
    !isDisposableDevTestEmail(current.email) ||
    !journey ||
    journey.founderUserId !== devReq.devFounderUser.id ||
    !journey.personas.some(persona => persona.userId === current.id)
  ) {
    return res.status(403).json({
      error: "Regional simulation requires a disposable account in your active test journey.",
    });
  }

  const { countryCode, measurementSystem, timezone } = req.body ?? {};

  if (!isSupportedCountry(countryCode)) {
    return res.status(400).json({ error: "Unsupported country." });
  }

  if (
    measurementSystem !== "auto" &&
    measurementSystem !== "imperial" &&
    measurementSystem !== "metric"
  ) {
    return res.status(400).json({ error: "Invalid measurement preference." });
  }

  if (typeof timezone !== "string" || !timezone.trim() || timezone.length > 100) {
    return res.status(400).json({ error: "Invalid timezone." });
  }

  let canonicalTimezone: string;
  try {
    canonicalTimezone = new Intl.DateTimeFormat("en-US", {
      timeZone: timezone,
    }).resolvedOptions().timeZone;
  } catch {
    return res.status(400).json({ error: "Invalid timezone." });
  }

  if (canonicalTimezone === "Asia/Calcutta") {
    canonicalTimezone = "Asia/Kolkata";
  }

  try {
    await db.update(users).set({
      countryCode,
      measurementSystem,
      timezone: canonicalTimezone,
      timezoneUpdatedAt: new Date(),
    }).where(eq(users.id, current.id));

    const { invalidatePrefix } = await import("../services/queryCache");
    invalidatePrefix(`profile:${current.id}`);

    return res.json({
      ok: true,
      countryCode,
      measurementSystem,
      timezone: canonicalTimezone,
    });
  } catch {
    return res.status(500).json({
      error: "Failed to update disposable regional preferences.",
    });
  }
});

// POST /api/dev-test/access-mode
// Non-billing Development-only Clinical access toggle for disposable @mpm-dev-test.invalid
// test accounts. Never writes billing columns or touches Stripe.
devTestHarnessRouter.post("/access-mode", async (req, res) => {
  const devReq = req as DevTestRequest;
  const current = devReq.devCurrentUser;
  if (!current || !isDisposableDevTestEmail(current.email)) {
    return res.status(400).json({
      error: "Clinical access toggle is only available on an active disposable test account.",
    });
  }
  const clinicalUnlocked = Boolean(req.body?.clinicalUnlocked);
  try {
    await db
      .update(users)
      .set({ isSandbox: clinicalUnlocked })
      .where(eq(users.id, current.id));
    return res.json({ ok: true, clinicalUnlocked });
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || "Failed to update test access mode" });
  }
});

// POST /api/dev-test/subscription/simulate
devTestHarnessRouter.post("/subscription/simulate", async (req, res) => {
  const devReq = req as DevTestRequest;
  const current = devReq.devCurrentUser;
  if (!current || !isDisposableDevTestEmail(current.email)) {
    return res.status(400).json({ error: "Subscription simulation is only allowed on disposable test accounts." });
  }
  const lookupKey = req.body?.lookupKey as PlanLookupKey;
  const billingState = (req.body?.billingState || "active") as DevBillingState;
  try {
    const updated = await simulateSubscriptionForDisposableUser({
      userId: current.id,
      lookupKey,
      billingState,
      journeyId: devReq.devActiveJourneyId,
    });
    return res.json({
      ok: true,
      planLookupKey: updated.planLookupKey,
      subscriptionStatus: updated.subscriptionStatus,
      entitlements: updated.entitlements,
    });
  } catch (err: any) {
    return res.status(400).json({ error: err?.message || "Failed to simulate subscription" });
  }
});

// POST /api/dev-test/academy/stage
devTestHarnessRouter.post("/academy/stage", async (req, res) => {
  const devReq = req as DevTestRequest;
  const current = devReq.devCurrentUser;
  if (!current || !isDisposableDevTestEmail(current.email)) {
    return res.status(400).json({ error: "Academy stage jumping is only allowed on disposable test accounts." });
  }
  const stage = req.body?.stage as DevAcademyStage;
  const validStages: DevAcademyStage[] = ["phase1", "phase2_specialist", "procare_training", "reset"];
  if (!validStages.includes(stage)) {
    return res.status(400).json({ error: "Invalid Academy stage" });
  }
  try {
    const result = await applyAcademyStageForDisposableUser({
      userId: current.id,
      stage,
      journeyId: devReq.devActiveJourneyId,
    });
    return res.json({ ok: true, ...result });
  } catch (err: any) {
    return res.status(400).json({ error: err?.message || "Failed to apply Academy stage" });
  }
});

// POST /api/dev-test/physician/verify-credentials
devTestHarnessRouter.post("/physician/verify-credentials", async (req, res) => {
  const devReq = req as DevTestRequest;
  const current = devReq.devCurrentUser;
  if (!current || !isDisposableDevTestEmail(current.email)) {
    return res.status(400).json({ error: "Credential simulation is only allowed on disposable test accounts." });
  }
  try {
    const result = await simulatePhysicianCredentialsForDisposableUser(
      current.id,
      devReq.devActiveJourneyId,
    );
    return res.json({
      ok: true,
      credentialNumber: result.user.credentialNumber,
      studioId: result.studio.id,
    });
  } catch (err: any) {
    return res.status(400).json({ error: err?.message || "Failed to simulate physician credentials" });
  }
});

// POST /api/dev-test/organization/activate
devTestHarnessRouter.post("/organization/activate", async (req, res) => {
  const devReq = req as DevTestRequest;
  const current = devReq.devCurrentUser;
  if (!current || !isDisposableDevTestEmail(current.email)) {
    return res.status(400).json({ error: "Organization simulation is only allowed on disposable test accounts." });
  }
  try {
    const org = await ensureDisposableOrganization(current, req.body?.name);
    const journey = getJourneyById(devReq.devActiveJourneyId);
    if (journey) journey.organizationId = org.id;
    return res.json({ ok: true, organizationId: org.id, name: org.name, status: org.status });
  } catch (err: any) {
    return res.status(400).json({ error: err?.message || "Failed to activate test organization" });
  }
});

// POST /api/dev-test/personas/create-client
devTestHarnessRouter.post("/personas/create-client", async (req, res) => {
  const devReq = req as DevTestRequest;
  const current = devReq.devCurrentUser;
  const journeyId = (req.body?.journeyId as string) || devReq.devActiveJourneyId;
  if (!journeyId || !current || !isDisposableDevTestEmail(current.email)) {
    return res.status(400).json({ error: "Active disposable professional test journey required." });
  }
  try {
    const result = await createSimulatedClientForJourney({
      journeyId,
      professionalUserId: current.id,
      clientName: req.body?.clientName,
    });
    return res.json({
      ok: true,
      client: {
        userId: result.clientUser.id,
        email: result.clientUser.email,
        username: result.clientUser.username,
      },
      studioId: result.studioId,
      journey: result.journey,
    });
  } catch (err: any) {
    return res.status(400).json({ error: err?.message || "Failed to create simulated client" });
  }
});

// POST /api/dev-test/personas/switch
devTestHarnessRouter.post("/personas/switch", async (req, res) => {
  const devReq = req as DevTestRequest;
  const targetUserId = String(req.body?.userId ?? "").trim();
  if (!targetUserId) {
    return res.status(400).json({ error: "userId is required" });
  }
  const [target] = await db.select().from(users).where(eq(users.id, targetUserId)).limit(1);
  if (!target || !isDisposableDevTestEmail(target.email)) {
    return res.status(403).json({ error: "Persona switch is strictly restricted to disposable test identities." });
  }

  try {
    setDevTestOriginCookie(res, {
      founderUserId: devReq.devFounderUser.id,
      issuedAt: Date.now(),
      activeJourneyId: devReq.devActiveJourneyId,
    });
    const session = await establishBrowserSessionForUser(req, target);
    return res.json({
      ok: true,
      switchedUser: session.userPayload,
      authToken: session.authToken,
      landingRoute: target.professionalRole === "physician" ? "/pro/clinic" : target.professionalRole === "trainer" ? "/pro/studio" : "/dashboard",
    });
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || "Failed to switch persona" });
  }
});

// POST /api/dev-test/journeys/:journeyId/reset
devTestHarnessRouter.post("/journeys/:journeyId/reset", async (req, res) => {
  const devReq = req as DevTestRequest<{ journeyId: string }>;
  const journeyId = String(req.params.journeyId ?? "").trim();
  if (!journeyId) return res.status(400).json({ error: "journeyId required" });

  try {
    const result = await resetDevTestJourney(journeyId);
    // If founder was currently signed into a disposable user from this journey, restore founder session cleanly
    let restoredFounder: { authToken: string; userPayload: Record<string, unknown> } | null = null;
    if (
      !devReq.devCurrentUser ||
      isDisposableDevTestEmail(devReq.devCurrentUser.email) ||
      devReq.devActiveJourneyId === journeyId
    ) {
      restoredFounder = await establishBrowserSessionForUser(req, devReq.devFounderUser);
      clearDevTestOriginCookie(res);
    }

    return res.json({
      ok: true,
      ...result,
      restoredFounder: restoredFounder?.userPayload ?? null,
      authToken: restoredFounder?.authToken ?? null,
    });
  } catch (err: any) {
    console.error("[DevTestHarness] Reset failed:", err);
    return res.status(500).json({ error: err?.message || "Failed to reset test journey" });
  }
});

// ─── DEVELOPMENT EMAIL INSPECTOR (TEST INBOX) ────────────────────────────────

// GET /api/dev-test/emails
devTestHarnessRouter.get("/emails", (req, res) => {
  const journeyId = typeof req.query.journeyId === "string" ? req.query.journeyId : undefined;
  const language =
    req.query.language === "en" || req.query.language === "es" ? req.query.language : "all";
  const workflow =
    typeof req.query.workflow === "string" ? (req.query.workflow as DevEmailWorkflow | "all") : "all";
  const recipient = typeof req.query.recipient === "string" ? req.query.recipient : undefined;

  const emails = listDevEmails({ journeyId, language, workflow, recipient });
  return res.json({
    ok: true,
    captureAllDevEmails: isDevEmailCaptureAllEnabled(),
    emails,
  });
});

// GET /api/dev-test/emails/:id
devTestHarnessRouter.get("/emails/:id", (req, res) => {
  const email = getDevEmailById(req.params.id);
  if (!email) return res.status(404).json({ error: "Captured email not found" });
  return res.json({ ok: true, email });
});

// POST /api/dev-test/emails/capture-mode
devTestHarnessRouter.post("/emails/capture-mode", (req, res) => {
  const enabled = Boolean(req.body?.captureAll);
  const current = setDevEmailCaptureAllEnabled(enabled);
  return res.json({ ok: true, captureAllDevEmails: current });
});

// DELETE /api/dev-test/emails
devTestHarnessRouter.delete("/emails", (req, res) => {
  const journeyId = typeof req.query.journeyId === "string" ? req.query.journeyId : undefined;
  const cleared = clearDevEmails(journeyId);
  return res.json({ ok: true, cleared });
});
