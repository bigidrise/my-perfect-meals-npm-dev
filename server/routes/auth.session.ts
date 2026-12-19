import { Router } from "express";
import { isValidIanaTimezone } from "../services/nutritionDayService";
import { registerSessionProbeRoutes } from "./authSessionProbe";
import { db } from "../db";
import { businessInvitations } from "../db/schema/business";
import { trialAccessInvites, users } from "@shared/schema";
import { isCanonicalPractitionerRole, isClinicalPractitionerRole } from "@shared/professionalRoles";
import { eq, sql, and, or, isNotNull, gt, isNull } from "drizzle-orm";
import bcrypt from "bcryptjs";
import crypto from "crypto";
import { requireAuth, AuthenticatedRequest } from "../middleware/requireAuth";
import { autoAcceptPendingInvites, lookupExistingMembership } from "../services/inviteAutoAccept";
import { selfHealProCareState } from "../services/procareActivation";
import { checkLegalAcceptance } from "../services/legalCheck";
import { logAudit, getClientIp } from "../lib/auditLog";
import { emailServiceAvailable } from "../middleware/requireEmailService";
import { sendTrialStartEmail } from "../services/emailService";
import { normalizeEmailIdentity, resolveEmailIdentityForEmail } from "../services/emailIdentityService";
import { accountEmailUniquenessEnabled, SAFE_REGISTRATION_GUIDANCE } from "../services/accountEmailUniqueness";
import {
  findPendingPreRegistrationAccess,
  resolveSignupTrial,
} from "../services/preRegistrationAccess";
import { findOrganizationalPilotInvitation } from "../services/organizationalPilotInvitationService";
import { enrollClinicPatientInTransaction, inspectClinicPilotEnrollmentLink } from "../services/clinicPilotEnrollmentService";
import { inspectBusinessOffer, redeemBusinessOffer } from "../services/businessOfferLinkService";
import { inspectPilotAuthorizationToken } from "../services/organizationalPilotAuthorizationService";
import {
  claimBusinessPilotAuthorizationInTransaction,
  findOpenBusinessPilotAuthorizationByEmail,
} from "../services/businessPilotAuthorizationService";
import {
  clearSessionCookie,
  destroySession,
  regenerateSession,
} from "../lib/sessionSecurity";
import {
  AuthSecurityStateChangedError,
  findUserByValidAuthToken,
  revokeAuthToken,
  rotateAuthToken,
} from "../services/authTokenService";
import { AUTH_ATTEMPT_SCOPES, createAuthAttemptSubject } from "../services/authAttemptTracker";
import { authAttemptTracker } from "../services/authAttemptTrackingService";
import { requiresPrivilegedMfa } from "../lib/privilegedMfaPolicy";
import { createWithUniqueSignupUsername, isSignupEmailConflict, signupDatabaseError } from "../services/signupUsername";

const router = Router();

async function loginRequiresPrivilegedMfa(user: typeof users.$inferSelect): Promise<boolean> {
  return requiresPrivilegedMfa({ email: user.email });
}

function generateAuthToken(): string {
  return crypto.randomBytes(32).toString("hex");
}

// ─── Password policy (NIST SP 800-63B aligned) ───────────────────────────────
const MIN_PASSWORD_LENGTH = 12;
const MAX_PASSWORD_LENGTH = 128;

function validatePassword(password: string): string | null {
  if (typeof password !== "string") return "Password must be a string";
  if (password.length < MIN_PASSWORD_LENGTH) return `Password must be at least ${MIN_PASSWORD_LENGTH} characters`;
  if (password.length > MAX_PASSWORD_LENGTH) return `Password must be at most ${MAX_PASSWORD_LENGTH} characters`;
  return null;
}

// Common/compromised passwords block-list (basic subset — extend as needed)
const COMMON_PASSWORDS = new Set([
  "password123456", "qwerty123456789", "123456789012", "iloveyou123456",
  "password1234567", "admin12345678", "welcome12345678", "monkey12345678",
]);

function isCommonPassword(password: string): boolean {
  return COMMON_PASSWORDS.has(password.toLowerCase());
}

function isTesterEmail(email: string): boolean {
  // Allowlist-based: only explicit emails get isTester=true at signup.
  // Set MPM_TESTER_EMAILS as a comma-separated list in env.
  // Example: "coach@example.com,partner@example.com"
  const allowlist = (process.env.MPM_TESTER_EMAILS || "")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
  return allowlist.includes(email.toLowerCase().trim());
}

function isAdminEmail(email: string): boolean {
  // Allowlist-based: emails listed here get isAdmin=true at signup.
  // Set MPM_ADMIN_EMAILS as a comma-separated list in env.
  // Example: "amber@dramie.com,partner@example.com"
  const allowlist = (process.env.MPM_ADMIN_EMAILS || "")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
  return allowlist.includes(email.toLowerCase().trim());
}

/**
 * POST /api/auth/signup
 * Creates a new user account in the database
 */
router.post("/api/auth/signup", async (req, res) => {
  try {
    const { password, procare } = req.body;
    const requestedTimezone = req.body.timezone;
    const timezone = isValidIanaTimezone(requestedTimezone)
      ? requestedTimezone
      : "UTC";
    const requestedLanguage = req.body.preferredLanguage;
    const preferredLanguage =
      requestedLanguage === "en" ||
      requestedLanguage === "es" ||
      requestedLanguage === "auto"
        ? requestedLanguage
        : "auto";
    const email = typeof req.body.email === "string" ? req.body.email.toLowerCase().trim() : req.body.email;

    if (!email || !password) {
      return res.status(400).json({ error: "Email and password are required" });
    }

    const pwError = validatePassword(password);
    if (pwError) return res.status(400).json({ error: pwError });
    if (isCommonPassword(password)) return res.status(400).json({ error: "This password is too common. Please choose a stronger passphrase." });

    // Do not create another case-variant account when a legacy spelling exists.
    const existingIdentity = await resolveEmailIdentityForEmail(email);
    if (accountEmailUniquenessEnabled() && existingIdentity.status !== "not_found") {
      return res.status(409).json(SAFE_REGISTRATION_GUIDANCE);
    }
    if (existingIdentity.status !== "not_found") {
      return res.status(400).json({
        code: "EMAIL_ALREADY_EXISTS",
        error: "An account with this email address already exists. Sign in or reset your password.",
      });
    }

    // Hash password
    const hashedPassword = await bcrypt.hash(password, 10);
    
    // Check if email is in tester/admin allowlists
    const isTester = isTesterEmail(email);
    const isAdmin = isAdminEmail(email);

    // Build user values. Professional signup intent is deliberately kept
    // pending until the new account is authenticated and has recorded the
    // current versioned legal acceptances. Consent alone never grants paid access.
    const isBusinessAccount = req.body.businessAccount === true;
    const inviteToken = typeof req.body.inviteToken === "string" ? req.body.inviteToken : null;
    const clinicPilotToken = typeof req.body.clinicPilotToken === "string" ? req.body.clinicPilotToken : null;
    const clinicPilotLink = clinicPilotToken ? await inspectClinicPilotEnrollmentLink(clinicPilotToken) : null;
    if (clinicPilotToken && (!clinicPilotLink || !clinicPilotLink.available)) {
      return res.status(410).json({ error: "Clinic enrollment link is unavailable.", code: "CLINIC_LINK_UNAVAILABLE" });
    }
    const businessOfferToken = typeof req.body.businessOfferToken === "string" ? req.body.businessOfferToken : null;
    const businessOffer = businessOfferToken ? await inspectBusinessOffer(businessOfferToken) : null;
    if (businessOfferToken && (!businessOffer || !businessOffer.available)) {
      return res.status(410).json({ error: "Business Offer is unavailable.", code: "BUSINESS_OFFER_UNAVAILABLE" });
    }
    const pilotInvite = inviteToken
      ? await findOrganizationalPilotInvitation(inviteToken)
      : null;
    if (pilotInvite && normalizeEmailIdentity(pilotInvite.email) !== normalizeEmailIdentity(email)) {
      return res.status(403).json({ error: "This invitation was issued to a different email address.", code: "EMAIL_MISMATCH" });
    }
    const isValidPilotSignup = Boolean(
      pilotInvite &&
      pilotInvite.status === "pending" &&
      pilotInvite.expiresAt > new Date(),
    );
    const isPilotClientSignup = isValidPilotSignup && pilotInvite?.populationType === "client";
    const [standardClientInvite] = !pilotInvite && inviteToken
      ? await db.select({ id: businessInvitations.id }).from(businessInvitations).where(and(
          eq(businessInvitations.token, inviteToken),
          eq(businessInvitations.invitationType, "client"),
          eq(businessInvitations.status, "pending"),
          gt(businessInvitations.expiresAt, new Date()),
        )).limit(1)
      : [];
    const isPatientSignup = isPilotClientSignup || Boolean(standardClientInvite);
    const pilotAuthorizationToken = typeof req.body.pilotAuthorizationToken === "string"
      ? req.body.pilotAuthorizationToken
      : null;
    const pilotAuthorization = pilotAuthorizationToken
      ? await inspectPilotAuthorizationToken(pilotAuthorizationToken)
      : null;
    if (pilotAuthorizationToken && !pilotAuthorization) {
      return res.status(404).json({ error: "Organizational authorization not found.", code: "AUTHORIZATION_NOT_FOUND" });
    }
    if (pilotAuthorization && normalizeEmailIdentity(pilotAuthorization.championEmail) !== normalizeEmailIdentity(email)) {
      return res.status(403).json({ error: "This organizational authorization was issued to a different email address.", code: "EMAIL_MISMATCH" });
    }
    const isValidPilotAuthorizationSignup = Boolean(
      pilotAuthorization &&
      pilotAuthorization.status === "approved" &&
      (!pilotAuthorization.claimTokenExpiresAt || pilotAuthorization.claimTokenExpiresAt > new Date()),
    );
    if (pilotAuthorizationToken && !isValidPilotAuthorizationSignup) {
      return res.status(410).json({ error: "This organizational authorization is no longer available.", code: "AUTHORIZATION_NOT_AVAILABLE" });
    }
    const professionalSetupRequested = !!procare?.professionalCategory;
    const businessPilotAuthorization = await findOpenBusinessPilotAuthorizationByEmail(email);

    // Tester accounts get immediate full access via planLookupKey. Normal
    // consumers receive Free membership by default (no automatic 7-day trial).
    // Temporary trials are granted only when the email has an explicit pending
    // pre-registration access record (Pilot/Client: 30 days by default, clock
    // starts here at account activation). ProCare accounts get their plan
    // directly and do not receive a trial.
    const isNormalConsumer = !isTester
      && !professionalSetupRequested
      && !isValidPilotSignup
      && !isValidPilotAuthorizationSignup
      && !businessPilotAuthorization
      && (!isBusinessAccount || isPatientSignup);
    const trialNow = isNormalConsumer ? new Date() : null;
    const pendingPreRegistrationAccess = isNormalConsumer
      ? await findPendingPreRegistrationAccess(email)
      : null;
    const signupTrial = trialNow
      ? resolveSignupTrial(trialNow, pendingPreRegistrationAccess)
      : null;
    const userValues: any = {
      email,
      username: email.split("@")[0],
      password: hashedPassword,
      isTester,
      isAdmin,
      isFounder: isTester, // tester-allowlisted signups are founder/partner accounts
      ...(isTester ? { planLookupKey: 'mpm_ultimate_monthly' } : {}),
      ...(signupTrial ? {
        trialStartedAt: signupTrial.trialStartedAt,
        trialEndsAt: signupTrial.trialEndsAt,
        trialSource: signupTrial.trialSource,
        trialAccessType: signupTrial.trialAccessType,
      } : {}),
    };

    // Business / Organization account — not a ProCare practitioner.
    // Gets professionalRole="business" only; no isProCare, no role=coach, no plan override.
    if (isBusinessAccount && !isPatientSignup) {
      userValues.professionalRole = "business";
    }

    // Acquisition source — optional, captured from ?source= or ?ref= URL param
    const signupSource = typeof req.body.signupSource === "string" ? req.body.signupSource.trim().slice(0, 100) : null;
    if (signupSource) {
      userValues.signupSource = signupSource;
    }

    if (professionalSetupRequested) {
      const validCategories = ["certified", "experienced", "non_certified"];
      if (!isCanonicalPractitionerRole(procare.professionalRole)) {
        return res.status(400).json({ error: "Invalid professional role" });
      }
      if (!validCategories.includes(procare.professionalCategory)) {
        return res.status(400).json({ error: "Invalid professional category" });
      }
      // Licensed roles (physician / dietitian / NP-PA) must supply license number + state
      if (isClinicalPractitionerRole(procare.professionalRole) && procare.professionalCategory === "certified") {
        if (!procare.credentialNumber?.trim()) {
          return res.status(400).json({ error: "License number is required for licensed professionals" });
        }
        if (!procare.credentialBody?.trim()) {
          return res.status(400).json({ error: "License state is required for licensed professionals" });
        }
      }
      // Do not activate ProCare here. This unauthenticated endpoint cannot
      // create legal acceptance records on the user's behalf. The authenticated
      // professional identity and verified billing paths retain their authority.
    }

    // Create the user and claim any pre-registration record atomically. If the
    // record was claimed by another request, the user insert rolls back rather
    // than issuing an untracked 30-day entitlement.
    const newUser = await createWithUniqueSignupUsername(userValues.username, username => db.transaction(async (tx) => {
      const [createdUser] = await tx.insert(users).values({
        ...userValues,
        username,
        measurementSystem: "auto",
        preferredLanguage,
        timezone,
        timezoneUpdatedAt: isValidIanaTimezone(requestedTimezone) ? new Date() : null,
      }).returning();
      if (clinicPilotToken) {
        await enrollClinicPatientInTransaction(tx, clinicPilotToken, createdUser.id);
      }
      if (businessOfferToken) {
        await redeemBusinessOffer(businessOfferToken, createdUser.id, tx);
      }

      if (pendingPreRegistrationAccess) {
        const [claimed] = await tx
          .update(trialAccessInvites)
          .set({
            activatedAt: trialNow!,
            activatedUserId: createdUser.id,
          })
          .where(and(
            eq(trialAccessInvites.id, pendingPreRegistrationAccess.id),
            isNull(trialAccessInvites.activatedAt),
            isNull(trialAccessInvites.revokedAt),
          ))
          .returning({ id: trialAccessInvites.id });

        if (!claimed) {
          throw new Error("Pre-registration access was already activated");
        }
      }

      // BP1 claim is intentionally limited to the authorization binding. It
      // does not create organizations, memberships, roles, Studio state, or
      // alter billing/plan columns.
      if (businessPilotAuthorization) {
        await claimBusinessPilotAuthorizationInTransaction(tx, {
          userId: createdUser.id,
          email: createdUser.email,
        });
      }

      return createdUser;
    }));

  await regenerateSession(req);
  (req.session as any).userId = newUser.id;
  (req.session as any).authSecurityVersion = newUser.authSecurityVersion;

  console.log("✅ Created new user ID:", newUser.id);
  logAudit({
    actor: newUser.id,
    action: "AUTH_SIGNUP",
    resourceType: "auth",
    route: "/api/auth/signup",
    ip: getClientIp(req as any),
    meta: {
      isProCare: newUser.isProCare || false,
        professionalSetupRequested,
      trialAccessType: signupTrial?.trialAccessType ?? null,
    },
  });

    // Send trial-start confirmation email for standard consumer trial (non-fatal)
    if (isNormalConsumer && signupTrial && emailServiceAvailable()) {
      sendTrialStartEmail({
        to: newUser.email,
        userName: newUser.username || newUser.email.split('@')[0],
        trialSource: signupTrial.trialSource,
        durationDays: signupTrial.durationDays,
        trialEndsAt: signupTrial.trialEndsAt,
      }).catch((err) =>
        console.error('[signup] Trial start email failed (non-fatal):', err)
      );
    }

    const inviteResult = await autoAcceptPendingInvites(newUser.id, newUser.email);

    if (!inviteResult.accepted) {
      await selfHealProCareState(newUser.id);
    }

    const membership = inviteResult.membership || await lookupExistingMembership(newUser.id);
    const [currentUser] = await db.select().from(users).where(eq(users.id, newUser.id)).limit(1);
    const privilegedSignup = currentUser ? await loginRequiresPrivilegedMfa(currentUser) : true;
    const issuedCredential = privilegedSignup
      ? null
      : await rotateAuthToken(newUser.id);

    res.json({
      id: newUser.id,
      email: newUser.email,
      username: newUser.username,
      preferredLanguage: newUser.preferredLanguage ?? "auto",
      timezone: newUser.timezone ?? null,
      timezoneUpdatedAt: newUser.timezoneUpdatedAt?.toISOString() ?? null,
      authToken: issuedCredential?.authToken ?? null,
      mfaEnrollmentRequired: privilegedSignup,
      isProCare: newUser.isProCare || !!inviteResult.membership,
      professionalRole: newUser.professionalRole || null,
      role: newUser.role || "client",
      isTester: newUser.isTester || false,
      isFounder: newUser.isFounder || false,
      planLookupKey: newUser.planLookupKey || null,
      professionalSetupRequired: professionalSetupRequested,
      ...(membership && { studioMembership: membership }),
    });
  } catch (error: any) {
    if (isSignupEmailConflict(error)) {
      if (accountEmailUniquenessEnabled()) return res.status(409).json(SAFE_REGISTRATION_GUIDANCE);
      return res.status(400).json({
        code: "EMAIL_ALREADY_EXISTS",
        error: "An account with this email address already exists. Sign in or reset your password.",
      });
    }
    // Wrapped SQL errors can contain password hashes and other signup values.
    console.error("Signup error:", { name: error?.name, ...signupDatabaseError(error) });
    res.status(500).json({ error: "Failed to create account" });
  }
});

/**
 * POST /api/auth/upgrade-to-procare
 * Retired: professional profile assertions and legal acceptance are not
 * payment authority. ProCare access is granted only by verified billing or
 * an explicit audited administrative/pilot entitlement path.
 */
router.post("/api/auth/upgrade-to-procare", requireAuth, async (req: any, res) => {
  return res.status(410).json({
    code: "PROCARE_SELF_UPGRADE_RETIRED",
    error: "ProCare access can only be activated through verified billing.",
  });
});

/**
 * POST /api/auth/login
 * Authenticates user and returns user data
 */
router.post("/api/auth/login", async (req, res) => {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      return res.status(400).json({ error: "Email and password are required" });
    }

    const normalizedEmail = (email as string).toLowerCase().trim();

    const identity = await resolveEmailIdentityForEmail(email);
    const [user] = identity.status === "unique" || identity.status === "legacy_exact"
      ? await db.select().from(users).where(eq(users.id, identity.user.id)).limit(1)
      : [];
    const loginSubject = createAuthAttemptSubject(
      user ? "user" : "login-email",
      user ? user.id : normalizedEmail,
    );

    // A normalized address with multiple legacy accounts cannot select one by
    // position. The caller must use the precise stored spelling or seek review.
    if (identity.status === "ambiguous") {
      return res.status(409).json({
        error: "Multiple accounts use this email address. Sign in using the exact email capitalization for this account or contact support.",
      });
    }

    // ── Lockout check ─────────────────────────────────────────────────────────
    if (await authAttemptTracker.isLocked(loginSubject, AUTH_ATTEMPT_SCOPES.loginPassword)) {
      return res.status(429).json({ error: "Account temporarily locked due to too many failed attempts. Try again in 15 minutes." });
    }
    
    if (!user) {
      const result = await authAttemptTracker.recordFailure(loginSubject, AUTH_ATTEMPT_SCOPES.loginPassword);
      logAudit({ actor: "anonymous", action: "AUTH_FAILED_LOGIN", resourceType: "auth", route: "/api/auth/login", ip: getClientIp(req as any), meta: { reason: "user_not_found" } });
      if (result.lockedUntil) {
        logAudit({ actor: "anonymous", action: "AUTH_LOCKOUT", resourceType: "auth", route: "/api/auth/login", ip: getClientIp(req as any) });
        return res.status(429).json({ error: "Account temporarily locked due to too many failed attempts. Try again in 15 minutes." });
      }
      return res.status(401).json({ error: "Invalid email or password" });
    }

    // Verify password
    const isValidPassword = await bcrypt.compare(password, user.password);
    if (!isValidPassword) {
      const result = await authAttemptTracker.recordFailure(loginSubject, AUTH_ATTEMPT_SCOPES.loginPassword);
      logAudit({ actor: user.id, action: "AUTH_FAILED_LOGIN", resourceType: "auth", route: "/api/auth/login", ip: getClientIp(req as any), meta: { reason: "bad_password", attempt: result.failureCount } });
      if (result.lockedUntil) {
        logAudit({ actor: user.id, action: "AUTH_LOCKOUT", resourceType: "auth", route: "/api/auth/login", ip: getClientIp(req as any) });
        return res.status(429).json({ error: "Account temporarily locked due to too many failed attempts. Try again in 15 minutes." });
      }
      return res.status(401).json({ error: "Invalid email or password" });
    }

    // Successful login — clear failed attempt counter
    await authAttemptTracker.clear(loginSubject, AUTH_ATTEMPT_SCOPES.loginPassword);

    // ── MFA gate ──────────────────────────────────────────────────────────────
    // If the user has MFA enabled, pause here and require a TOTP challenge.
    // Set pendingMfaUserId on the session so the /mfa/challenge endpoint can
    // verify the code and promote to a full session.
    if (user.mfaEnabled && await loginRequiresPrivilegedMfa(user)) {
      // Password acceptance is not sufficient to keep an existing mobile
      // bearer credential active while the MFA challenge is pending.
      await revokeAuthToken(user.id);
      await regenerateSession(req);
      (req.session as any).pendingMfaUserId = user.id;
      (req.session as any).authSecurityVersion = user.authSecurityVersion;
      logAudit({ actor: user.id, action: "AUTH_LOGIN", resourceType: "auth", route: req.path, ip: getClientIp(req as any), meta: { mfaRequired: true } });
      return res.json({ mfaRequired: true });
    }

    if (await loginRequiresPrivilegedMfa(user)) {
      // Permit enrollment through the browser session, but do not issue a
      // bearer credential or allow privileged mounts until MFA is complete.
      await revokeAuthToken(user.id);
      await regenerateSession(req);
      (req.session as any).userId = user.id;
      (req.session as any).authSecurityVersion = user.authSecurityVersion;
      return res.status(403).json({
        error: "Two-factor authentication must be enabled for privileged access.",
        code: "MFA_ENROLLMENT_REQUIRED",
        mfaEnrollmentRequired: true,
      });
    }

    // Successful password authentication rotates the bearer credential.
    const { authToken } = await rotateAuthToken(user.id, {
      expectedSecurityVersion: user.authSecurityVersion,
    });

    await regenerateSession(req);
    (req.session as any).userId = user.id;
    (req.session as any).authSecurityVersion = user.authSecurityVersion;

    console.log("✅ User logged in, ID:", user.id);
    logAudit({ actor: user.id, action: "AUTH_LOGIN", resourceType: "auth", route: "/api/auth/login", ip: getClientIp(req as any) });

    const inviteResult = await autoAcceptPendingInvites(user.id, user.email);

    if (!inviteResult.accepted) {
      await selfHealProCareState(user.id);
    }

    const membership = inviteResult.membership || await lookupExistingMembership(user.id);
    res.json({
      id: user.id,
      email: user.email,
      username: user.username,
      authToken,
      isProCare: user.isProCare || !!inviteResult.membership,
      professionalRole: user.professionalRole || null,
      role: user.role || "client",
      selectedMealBuilder: user.selectedMealBuilder || null,
      activeBoard: user.activeBoard || null,
      onboardingCompletedAt: user.onboardingCompletedAt || null,
      isTester: user.isTester || false,
      isFounder: user.isFounder || false,
      planLookupKey: user.planLookupKey || null,
      ...(membership && { studioMembership: membership }),
    });
  } catch (error: any) {
    if (error instanceof AuthSecurityStateChangedError) {
      return res.status(401).json({
        error: "Authentication state changed. Please sign in again.",
        code: "AUTH_REAUTHENTICATION_REQUIRED",
      });
    }
    console.error("Login error:", error);
    res.status(500).json({ error: "Failed to login" });
  }
});

/**
 * GET /api/auth/session
 * Validates auth token and returns user data if authenticated.
 */
registerSessionProbeRoutes(router);

/**
 * POST /api/auth/logout
 * Invalidates the auth token in the database so it cannot be reused after sign-out.
 * Client must also clear localStorage regardless of whether this call succeeds.
 */
router.post("/api/auth/logout", requireAuth, async (req: any, res) => {
  const userId = req.authUser.id;
  try {
    await revokeAuthToken(userId);
    await destroySession(req);
    clearSessionCookie(res);
    console.log(`✅ [logout] Token invalidated for user ${userId}`);
    logAudit({ actor: userId, action: "AUTH_LOGOUT", resourceType: "auth", route: "/api/auth/logout", ip: getClientIp(req as any) });
    return res.json({ success: true });
  } catch (err: any) {
    console.error(`[logout] DB error for user ${userId}:`, err.message);
    return res.status(500).json({ error: "Logout failed" });
  }
});

/**
 * DELETE /api/auth/delete-account
 * Permanently deletes the authenticated user's account and all associated data.
 * Apple App Store requirement 5.1.1 - self-service account deletion.
 */
router.delete("/api/auth/delete-account", requireAuth, async (req, res) => {
  const authReq = req as AuthenticatedRequest;
  const userId = authReq.authUser.id;
  const userEmail = authReq.authUser.email;

  try {
    console.log(`🗑️ Account deletion requested for user ID: ${userId}`);
    const { eraseAccount } = await import("../services/professionalAccountErasure");
    await eraseAccount(userId);
    logAudit({ actor: userId, action: "AUTH_ACCOUNT_DELETED", resourceType: "auth", route: "/api/auth/delete-account", ip: getClientIp(req as any) });

    console.log(`✅ Account deleted successfully, user ID: ${userId}`);

    res.status(204).send();
  } catch (error: any) {
    console.error("Account deletion error:", error);
    res.status(500).json({ error: "Failed to delete account" });
  }
});

/**
 * POST /api/auth/forgot-password
 * Generates a password reset token and sends email via Resend.
 * Always returns 200 to avoid leaking whether email exists.
 */
router.post("/api/auth/forgot-password", async (req, res) => {
  try {
    const { email } = req.body;
    console.log(`📧 [FORGOT-PASSWORD] Request received`);

    if (!email) {
      return res.status(400).json({ error: "Email is required" });
    }

    const normalizedEmail = email.toLowerCase().trim();
    console.log(`📧 [FORGOT-PASSWORD] Email normalized`);

    const identity = await resolveEmailIdentityForEmail(email);
    const [user] = identity.status === "unique" || identity.status === "legacy_exact"
      ? await db.select().from(users).where(eq(users.id, identity.user.id)).limit(1)
      : [];
    console.log(`📧 [FORGOT-PASSWORD] User found: ${user ? 'YES' : 'NO'}`);

    if (user) {
      const resetToken = crypto.randomBytes(32).toString("hex");
      const resetTokenHash = await bcrypt.hash(resetToken, 10);
      const resetTokenExpires = new Date(Date.now() + 30 * 60 * 1000);

      await db.update(users).set({
        resetTokenHash,
        resetTokenExpires,
      }).where(eq(users.id, user.id));
      logAudit({ actor: user.id, action: "AUTH_RESET_REQUESTED", resourceType: "auth", route: "/api/auth/forgot-password", ip: getClientIp(req as any) });
      console.log(`📧 [FORGOT-PASSWORD] Token saved to database`);

      const fwdProto = req.headers["x-forwarded-proto"];
      const fwdHost = req.headers["x-forwarded-host"];
      let appUrl: string;
      if (fwdProto && fwdHost) {
        appUrl = `${fwdProto}://${fwdHost}`;
      } else if (process.env.PUBLIC_APP_URL) {
        appUrl = process.env.PUBLIC_APP_URL;
      } else if (process.env.REPLIT_DEV_DOMAIN) {
        appUrl = `https://${process.env.REPLIT_DEV_DOMAIN}`;
      } else {
        appUrl = `${req.protocol}://${req.headers.host || "localhost:5000"}`;
      }
      const resetLink = `${appUrl}/reset-password?token=${resetToken}`;
      console.log(`📧 [FORGOT-PASSWORD] Reset link generated`);

      if (!emailServiceAvailable()) {
        console.warn("⚠️ [FORGOT-PASSWORD] RESEND_API_KEY not configured — password reset email skipped");
      } else {
        try {
          const { sendPasswordResetEmail } = await import("../services/emailService");
          console.log(`📧 [FORGOT-PASSWORD] Calling sendPasswordResetEmail...`);
          await sendPasswordResetEmail({
            to: normalizedEmail,
            resetLink,
            userName: user.username || user.email.split("@")[0],
          });
          console.log(`✅ [FORGOT-PASSWORD] Email sent successfully`);
        } catch (emailError: any) {
          console.error(`❌ [FORGOT-PASSWORD] Email sending failed:`, emailError.message);
        }
      }
    } else {
      console.log(`⚠️ [FORGOT-PASSWORD] Email not found in database`);
    }

    res.json({ message: "If that email exists, a reset link has been sent." });
  } catch (error: any) {
    console.error("❌ [FORGOT-PASSWORD] Error:", error);
    res.status(500).json({ error: "Failed to process password reset request" });
  }
});

/**
 * POST /api/auth/reset-password
 * Validates reset token and updates password.
 */
router.post("/api/auth/reset-password", async (req, res) => {
  try {
    const { token, password } = req.body;

    if (!token || !password) {
      return res.status(400).json({ error: "Token and password are required" });
    }

    const pwResetError = validatePassword(password);
    if (pwResetError) return res.status(400).json({ error: pwResetError });
    if (isCommonPassword(password)) return res.status(400).json({ error: "This password is too common. Please choose a stronger passphrase." });

    const now = new Date();
    const usersWithValidExpiry = await db.select().from(users).where(
      and(
        isNotNull(users.resetTokenHash),
        gt(users.resetTokenExpires!, now)
      )
    );
    console.log(`🔑 [RESET-PASSWORD] Users with valid tokens: ${usersWithValidExpiry.length}`);

    let matchedUser = null;
    for (const user of usersWithValidExpiry) {
      if (user.resetTokenHash) {
        const isValidToken = await bcrypt.compare(token, user.resetTokenHash);
        if (isValidToken) {
          matchedUser = user;
          break;
        }
      }
    }

    if (!matchedUser) {
      return res.status(400).json({ error: "Invalid or expired reset token" });
    }

    const hashedPassword = await bcrypt.hash(password, 12);
    const [consumedReset] = await db.update(users).set({
      password: hashedPassword,
      authToken: null,
      authTokenCreatedAt: null,
      authTokenMfaVerifiedAt: null,
      authSecurityVersion: sql`${users.authSecurityVersion} + 1`,
      resetTokenHash: null,
      resetTokenExpires: null,
    }).where(and(
      eq(users.id, matchedUser.id),
      eq(users.resetTokenHash, matchedUser.resetTokenHash!),
      gt(users.resetTokenExpires!, now),
    )).returning({ id: users.id });

    if (!consumedReset) {
      return res.status(400).json({ error: "Invalid or expired reset token" });
    }

    // Verify the update actually landed
    const [verify] = await db.select({ password: users.password })
      .from(users)
      .where(eq(users.id, matchedUser.id))
      .limit(1);

    const verifyOk = verify && await bcrypt.compare(password, verify.password);
    console.log(`✅ Password reset for user ${matchedUser.id} — verify bcrypt: ${verifyOk}`);
    logAudit({ actor: matchedUser.id, action: "AUTH_RESET_COMPLETED", resourceType: "auth", route: "/api/auth/reset-password", ip: getClientIp(req as any) });

    res.json({
      message: "Password reset successful",
      requiresLogin: true,
      mfaRequired: matchedUser.mfaEnabled === true,
    });
  } catch (error: any) {
    console.error("Reset password error:", error);
    res.status(500).json({ error: "Failed to reset password" });
  }
});

export default router;