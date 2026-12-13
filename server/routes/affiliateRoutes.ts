import { Router } from "express";
import { createHash, randomBytes } from "node:crypto";
import { db } from "../db";
import { and, eq, gt, isNull, ne, sql } from "drizzle-orm";
import { requireAuth, AuthenticatedRequest } from "../middleware/requireAuth";
import { requireProAccess } from "../middleware/requireProAccess";
import { requireAdmin } from "../middleware/requireAdmin";
import { userAffiliateAccounts } from "../db/schema/affiliateAccounts";
import { users } from "../../shared/schema";
import { checkBusinessAffiliateEligibility } from "../services/affiliateEligibility";
import { checkPersonalAffiliateCommercialEligibility } from "../services/personalAffiliateEligibility";
import { checkOrganizationCommercialEligibility } from "../services/organizationCommercialEligibility";
import { recordAffiliateAgreementAcceptance } from "../services/affiliateAgreementService";
import { recoverAffiliateAccount } from "../services/affiliateRecoveryService";
import { getAcademyProgression } from "../services/academyProgression";
import {
  createOrganizationRewardfulAffiliate,
  createRewardfulAffiliate,
  getRewardfulMagicLink,
  getRewardfulAffiliate,
  getRewardfulAffiliateByEmail,
  getRewardfulAffiliateStatus,
  getRewardfulCampaign,
  } from "../services/rewardfulApi";
import { sendAffiliateReferralInvite, sendRewardfulConnectionConfirmationEmail } from "../services/emailService";
import { requireEmailService, emailServiceAvailable } from "../middleware/requireEmailService";
import { resolveActiveWorkspace, WorkspaceContextError } from "../services/organizationWorkspaceService";
import {
  affiliateAccountScope,
  ensureOrganizationPartnerRevenueShell,
  partnerRecordScope,
  resolveOrganizationPartnerLifecycle,
} from "../services/organizationPartnerRevenueService";
import { partnerRecords } from "../db/schema/partnerRecords";
import { partnerActivityLog } from "../db/schema/partnerActivityLog";
import { rewardfulConnectionConfirmations } from "../db/schema/rewardfulConnectionConfirmations";
import { businesses } from "../db/schema/business";
import { organizations } from "../db/schema/organizations";
import {
  FOUNDING_ORGANIZATION_CAMPAIGN,
  STANDARD_AFFILIATE_CAMPAIGN_TERMS,
  isFounderApprovedFoundingPartner,
  organizationFoundingCampaignApproved,
  organizationPaidRewardfulPolicyEnabled,
  resolveOrganizationCommissionPolicy,
  assertFoundingOrganizationCampaign,
  assertStandardAffiliateCampaign,
  verifyOrganizationRewardfulPayment,
} from "../services/organizationRewardfulPolicy";

const router = Router();
const REWARDFUL_CONFIRMATION_TTL_MS = 30 * 60 * 1000;
const rewardfulConfirmationAttempts = new Map<string, { count: number; resetAt: number }>();

function requireDevelopmentRewardfulConnection(res: any): boolean {
  if (process.env.NODE_ENV !== "development") {
    res.status(404).json({ error: "Not found" });
    return false;
  }

  res.status(409).json({
    error: "Existing Rewardful account connection requires verified commercial and ownership review.",
    code: "REWARDFUL_CONNECTION_REVIEW_REQUIRED",
  });
  return false;
}

function allowRewardfulConfirmationAttempt(key: string, limit: number): boolean {
  const now = Date.now();
  const existing = rewardfulConfirmationAttempts.get(key);
  if (!existing || existing.resetAt <= now) {
    rewardfulConfirmationAttempts.set(key, { count: 1, resetAt: now + 15 * 60 * 1000 });
    return true;
  }
  if (existing.count >= limit) return false;
  existing.count += 1;
  return true;
}

function hashRewardfulConfirmationToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

function sessionSelection(req: any) {
  return req.session?.activeOrganizationId && req.session?.activeLocationId
    ? {
        organizationId: req.session.activeOrganizationId as string,
        locationId: req.session.activeLocationId as string,
      }
    : null;
}

/**
 * Read-only organization affiliate retrieval.
 * NEVER provisions partner/affiliate shells on read paths.
 */
async function getOrganizationAffiliateAccountReadOnly(req: any) {
  const userId = (req as AuthenticatedRequest).authUser.id;
  const workspace = await resolveActiveWorkspace(userId, sessionSelection(req));
  const [account] = await db
    .select()
    .from(userAffiliateAccounts)
    .where(affiliateAccountScope(workspace.organizationId))
    .limit(1);
  return { userId, workspace, account: account ?? null };
}

/**
 * Authorized organization management retrieval.
 * Enforces owner/admin authorization BEFORE provisioning any revenue shell.
 */
async function getOrganizationAffiliateAccountForManagement(req: any) {
  const userId = (req as AuthenticatedRequest).authUser.id;
  const workspace = await resolveActiveWorkspace(userId, sessionSelection(req));
  requireOrganizationPartnerManager(workspace);
  await ensureOrganizationPartnerRevenueShell(db, {
    userId,
    organizationId: workspace.organizationId,
    organizationName: workspace.organizationName,
  });
  const [account] = await db
    .select()
    .from(userAffiliateAccounts)
    .where(affiliateAccountScope(workspace.organizationId))
    .limit(1);
  return { userId, workspace, account: account ?? null };
}

async function getPersonalAffiliateAccount(userId: string) {
  const [account] = await db
    .select()
    .from(userAffiliateAccounts)
    .where(and(
      eq(userAffiliateAccounts.userId, userId),
      isNull(userAffiliateAccounts.organizationId),
    ))
    .limit(1);
  return account ?? null;
}

function createScopeError(message: string, code: string, status: number) {
  const error = new Error(message) as Error & { status: number; code: string };
  error.status = status;
  error.code = code;
  return error;
}

/**
 * Strict scope resolver:
 * - scope=personal → ONLY authenticated user's personal account
 * - scope=organization → ONLY authorized organization workspace (never falls back to personal)
 * - invalid scope → 400 INVALID_AFFILIATE_SCOPE
 * - omitted scope (legacy navigation compatibility) → read-only organization workspace;
 *   falls back to personal ONLY when the user has NO_AUTHORIZED_WORKSPACE (never swallows DB/auth/selection errors)
 */
async function resolveAffiliateContext(req: any) {
  const userId = (req as AuthenticatedRequest).authUser.id;
  const rawScope = req.query?.scope;
  const requestedScope = rawScope == null ? "" : String(rawScope).trim().toLowerCase();

  if (requestedScope && requestedScope !== "personal" && requestedScope !== "organization") {
    throw createScopeError(
      "Invalid affiliate scope. Must be 'personal' or 'organization'.",
      "INVALID_AFFILIATE_SCOPE",
      400,
    );
  }

  if (requestedScope === "personal") {
    const account = await getPersonalAffiliateAccount(userId);
    return { scope: "personal" as const, userId, workspace: null, account };
  }

  if (requestedScope === "organization") {
    const org = await getOrganizationAffiliateAccountReadOnly(req);
    return { scope: "organization" as const, ...org };
  }

  // Omitted scope (legacy navigation): try read-only organization workspace,
  // falling back to personal ONLY when no authorized organization exists.
  try {
    const org = await getOrganizationAffiliateAccountReadOnly(req);
    return { scope: "organization" as const, ...org };
  } catch (err: any) {
    const isNoWorkspace =
      (err instanceof WorkspaceContextError && err.code === "NO_AUTHORIZED_WORKSPACE") ||
      err?.code === "NO_AUTHORIZED_WORKSPACE" ||
      (err instanceof Error && /no active (workspace|organization)/i.test(err.message));
    if (isNoWorkspace) {
      const account = await getPersonalAffiliateAccount(userId);
      return { scope: "personal" as const, userId, workspace: null, account };
    }
    throw err;
  }
}

async function personalAffiliateResponse(
  userId: string,
  account: typeof userAffiliateAccounts.$inferSelect | null,
) {
  let progression: Awaited<ReturnType<typeof getAcademyProgression>> | null = null;
  try {
    progression = await getAcademyProgression(userId);
  } catch {
    progression = null;
  }
  if (!account) {
    return progression ? {
      scope: "personal" as const,
      organizationId: null,
      affiliateTrack: null,
      requiredPhases: "phase_1_and_2",
      phase1CompletedAt: null,
      phase2CompletedAt: null,
      rewardfulState: "not_activated",
      rewardfulReferralUrl: null,
      rewardfulReferralToken: null,
      rewardfulCampaignId: null,
      activatedAt: null,
      isActive: false,
      hasLinkedRewardful: false,
      canManage: true,
      academyProgression: progression,
      organizationRewardfulTerms: STANDARD_AFFILIATE_CAMPAIGN_TERMS,
    } : null;
  }
  const hasActiveLink = Boolean(account.rewardfulAffiliateId) && account.rewardfulState !== "deleted";
  return {
    scope: "personal" as const,
    organizationId: null,
    affiliateTrack: account.affiliateTrack,
    requiredPhases: account.requiredPhases,
    phase1CompletedAt: account.phase1CompletedAt,
    phase2CompletedAt: account.phase2CompletedAt,
    rewardfulState: account.rewardfulState,
    rewardfulReferralUrl: hasActiveLink ? account.rewardfulReferralUrl : null,
    rewardfulReferralToken: hasActiveLink ? account.rewardfulReferralToken : null,
    rewardfulCampaignId: account.rewardfulCampaignId,
    activatedAt: account.activatedAt,
    isActive: hasActiveLink && account.rewardfulState === "active",
    hasLinkedRewardful: hasActiveLink,
    canManage: true,
    academyProgression: progression,
    organizationRewardfulTerms: STANDARD_AFFILIATE_CAMPAIGN_TERMS,
  };
}

function requireOrganizationPartnerManager(workspace: { organizationRole: string }) {
  if (!["owner", "admin"].includes(workspace.organizationRole)) {
    const error = new Error("Organization owner or administrator access is required.") as Error & { status: number; code: string };
    error.status = 403;
    error.code = "ORGANIZATION_MANAGER_REQUIRED";
    throw error;
  }
}

async function organizationAffiliateResponse(
  account: typeof userAffiliateAccounts.$inferSelect,
  workspace: {
    organizationId: string;
    organizationRole: string;
    organizationRelationshipType: string;
  },
) {
  const lifecycle = await resolveOrganizationPartnerLifecycle(workspace.organizationId, account);
  const canManage = ["owner", "admin"].includes(workspace.organizationRole);
  const [partner] = await db.select().from(partnerRecords).where(
    partnerRecordScope(workspace.organizationId),
  ).limit(1);

  let organizationRewardfulTerms: {
    id?: string;
    name: string;
    commissionRate: number;
    commissionMonths: number;
  } | null = null;
  let commissionTermsStatus: "approved_founding" | "existing_negotiated" | "pending_approval" = "pending_approval";

  if (account.rewardfulAffiliateId && account.rewardfulCampaignId === FOUNDING_ORGANIZATION_CAMPAIGN.id) {
    if (
      partner?.commissionRate === FOUNDING_ORGANIZATION_CAMPAIGN.commissionRate &&
      partner.commissionMonths === FOUNDING_ORGANIZATION_CAMPAIGN.commissionMonths &&
      partner.referralCampaignName === FOUNDING_ORGANIZATION_CAMPAIGN.name
    ) {
      organizationRewardfulTerms = FOUNDING_ORGANIZATION_CAMPAIGN;
      commissionTermsStatus = "approved_founding";
    }
  } else if (
    account.rewardfulAffiliateId &&
    partner?.commissionRate != null &&
    partner?.commissionMonths != null
  ) {
    organizationRewardfulTerms = {
      name: partner.referralCampaignName ?? "Partner Referral Agreement",
      commissionRate: partner.commissionRate,
      commissionMonths: partner.commissionMonths,
    };
    commissionTermsStatus = "existing_negotiated";
  } else if (!account.rewardfulAffiliateId) {
    const policy = resolveOrganizationCommissionPolicy(partner);
    if (policy.approved) {
      organizationRewardfulTerms = policy.terms;
      commissionTermsStatus = policy.status;
    } else if (partner?.commissionRate != null && partner?.commissionMonths != null) {
      organizationRewardfulTerms = {
        name: partner.referralCampaignName ?? "Partner Referral Agreement",
        commissionRate: partner.commissionRate,
        commissionMonths: partner.commissionMonths,
      };
      commissionTermsStatus = "existing_negotiated";
    }
  }

  const hasActiveLink = Boolean(account.rewardfulAffiliateId) && account.rewardfulState !== "deleted";
  const exposeReferralCredentials = canManage && hasActiveLink;

  return {
    scope: "organization" as const,
    organizationId: account.organizationId,
    affiliateTrack: account.affiliateTrack,
    requiredPhases: account.requiredPhases,
    phase1CompletedAt: account.phase1CompletedAt,
    phase2CompletedAt: account.phase2CompletedAt,
    rewardfulState: account.rewardfulState,
    rewardfulReferralUrl: exposeReferralCredentials ? account.rewardfulReferralUrl : null,
    rewardfulReferralToken: exposeReferralCredentials ? account.rewardfulReferralToken : null,
    rewardfulCampaignId: account.rewardfulCampaignId,
    activatedAt: account.activatedAt,
    isActive: hasActiveLink && account.rewardfulState === "active",
    hasLinkedRewardful: hasActiveLink,
    organizationRole: workspace.organizationRole,
    organizationRelationshipType: workspace.organizationRelationshipType,
    canManage,
    organizationRewardfulLifecycle: lifecycle,
    organizationRewardfulTerms,
    commissionTermsStatus,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Tier requirement: ALL participation endpoints (register, account reads,
// dashboard, link generation, activation, invitations) require Pro or higher.
// Free and Essential users receive 403 PRO_REQUIRED when BILLING_ENFORCED=true.
// The single exception is GET /eligibility — it is informational only (no
// revenue participation) so it passes with any authenticated account.
// ─────────────────────────────────────────────────────────────────────────────

// ─── GET /api/affiliate/eligibility ──────────────────────────────────────────
// Informational only — checks whether the user qualifies; does not enrol them.
// No tier gate: Free users may learn their eligibility status before upgrading.
router.get("/eligibility", requireAuth, async (req, res) => {
  try {
    const userId = (req as AuthenticatedRequest).authUser.id;
    let activeOrganizationId: string | null = null;
    let canManageOrganization = false;

    try {
      const workspace = await resolveActiveWorkspace(userId, sessionSelection(req));
      activeOrganizationId = workspace.organizationId;
      canManageOrganization = ["owner", "admin"].includes(workspace.organizationRole);
    } catch {
      activeOrganizationId = null;
    }

    const [personalEligibility, professionalResult, businessResult] = await Promise.all([
      checkPersonalAffiliateCommercialEligibility(userId),
      checkBusinessAffiliateEligibility(userId, activeOrganizationId),
      activeOrganizationId && canManageOrganization
        ? checkOrganizationCommercialEligibility(activeOrganizationId)
        : Promise.resolve({
            eligible: false as const,
            code: activeOrganizationId
              ? "ORGANIZATION_MANAGER_REQUIRED"
              : "ORGANIZATION_NOT_FOUND",
            reason: activeOrganizationId
              ? "Organization owner or administrator access is required."
              : "Select an eligible organization to continue.",
          }),
    ]);

    return res.json({
      social: {
        eligible: personalEligibility.eligible,
        enrollmentEligible: personalEligibility.enrollmentEligible,
        activationEligible: personalEligibility.activationEligible,
        academyComplete: personalEligibility.academyComplete,
        requiresTermsAcceptance: personalEligibility.requiresTermsAcceptance,
        standardTerms: personalEligibility.standardTerms,
        code: personalEligibility.code,
        reason: personalEligibility.reason,
      },
      business: businessResult,
      professional: professionalResult,
    });
  } catch (err) {
    console.error("[Affiliate] eligibility error:", err);
    return res.status(500).json({ error: "Failed to check eligibility" });
  }
});

// ─── POST /api/affiliate/register-track ──────────────────────────────────────
// Scope-specific commercial eligibility:
// Personal enrollment requires a qualifying paid consumer subscription.
// Organization enrollment requires manager authority and qualifying
// organization commercial access without a duplicate personal subscription.
router.post("/register-track", requireAuth, async (req, res) => {
  try {
    const userId = (req as AuthenticatedRequest).authUser.id;
    const { track } = req.body as { track?: string };

    if (!track || !["social_affiliate", "business_affiliate"].includes(track)) {
      return res.status(400).json({ error: "Invalid track. Must be social_affiliate or business_affiliate." });
    }

    // Standard Affiliate & Creator track: personal account (no ProCare or Organization required).
    // Enrollment requires verified paid Pro/Clinical subscription; Academy completion is NOT required to begin.
    // Uses transaction-scoped advisory lock to prevent duplicate personal rows under concurrency.
    if (track === "social_affiliate") {
      const commercial = await checkPersonalAffiliateCommercialEligibility(userId, {
        includeAcademy: false,
      });
      if (!commercial.enrollmentEligible) {
        return res.status(403).json({
          error: commercial.reason,
          code: commercial.code,
        });
      }

      const registrationResult = await db.transaction(async (tx) => {
        if (typeof (tx as any).execute === "function") {
          await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${"personal_affiliate:" + userId}))`);
        }
        const [existingPersonal] = await tx
          .select()
          .from(userAffiliateAccounts)
          .where(and(
            eq(userAffiliateAccounts.userId, userId),
            isNull(userAffiliateAccounts.organizationId),
          ))
          .limit(1);
        if (existingPersonal) {
          return {
            ok: true,
            track: existingPersonal.affiliateTrack,
            requiredPhases: existingPersonal.requiredPhases,
            note: existingPersonal.rewardfulAffiliateId ? "already_activated" : "already_registered",
          };
        }
        await tx.insert(userAffiliateAccounts).values({
          userId,
          organizationId: null,
          affiliateTrack: "social_affiliate",
          requiredPhases: "phase_1_and_2",
          rewardfulState: "not_activated",
        });
        return { ok: true, track: "social_affiliate", requiredPhases: "phase_1_and_2" };
      });
      return res.json(registrationResult);
    }

    // Organization referral enrollment requires manager authority and
    // qualifying commercial access, not personal practitioner credentials.
    const workspace = await resolveActiveWorkspace(userId, sessionSelection(req));
    requireOrganizationPartnerManager(workspace);

    const eligibility = await checkOrganizationCommercialEligibility(
      workspace.organizationId,
    );
    if (!eligibility.eligible) {
      return res.status(403).json({
        error: eligibility.reason,
        code: eligibility.code,
      });
    }

    const { account: existing } = await getOrganizationAffiliateAccountForManagement(req);

    if (existing) {
      if (existing.affiliateTrack === "social_affiliate" && !existing.rewardfulAffiliateId) {
        await db.update(userAffiliateAccounts)
          .set({
            affiliateTrack: "business_affiliate",
            requiredPhases: "phase_1_and_2",
            updatedAt: new Date(),
          })
          .where(affiliateAccountScope(workspace.organizationId));
        return res.json({ ok: true, track: "business_affiliate", upgraded: true });
      }
      return res.json({ ok: true, track: existing.affiliateTrack, note: existing.rewardfulAffiliateId ? "already_activated" : "already_registered" });
    }

    await db.insert(userAffiliateAccounts).values({
      userId,
      organizationId: workspace.organizationId,
      affiliateTrack: "business_affiliate",
      requiredPhases: "phase_1_and_2",
      rewardfulState: "not_activated",
    });

    return res.json({ ok: true, track: "business_affiliate", requiredPhases: "phase_1_and_2" });
  } catch (err: any) {
    console.error("[Affiliate] register-track error:", err);
    return res.status(err?.status ?? 500).json({ error: err?.message ?? "Failed to register track", code: err?.code });
  }
});

// ─── POST /api/affiliate/personal/activate ────────────────────────────────────
// Explicit personal Standard Affiliate & Creator activation (30% / 24 months).
// Requires live Stripe-verified paid Pro/Clinical subscription (independent of
// BILLING_ENFORCED and pilot/sponsored consumer bypasses), canonical Academy
// Phase 1 + Phase 2 completion (MPM Specialist), durable pre-activation
// agreement acceptance, validated standard Rewardful campaign, DB-locked
// duplicate protection, and safe reconciliation_required recovery.
router.post("/personal/activate", requireAuth, requireProAccess, async (req, res) => {
  let claimedPersonalAccountId: number | null = null;
  let externalCreationDispatched = false;
  let externalAffiliateId: string | null = null;
  try {
    const userId = (req as AuthenticatedRequest).authUser.id;
    const termsAccepted = req.body?.termsAccepted === true;
    if (!termsAccepted) {
      return res.status(400).json({
        error: "You must accept the affiliate program terms before activating your account.",
        code: "AFFILIATE_TERMS_REQUIRED",
      });
    }

    const commercial = await checkPersonalAffiliateCommercialEligibility(userId, {
      includeAcademy: true,
      verifyLiveStripe: true,
    });
    if (!commercial.enrollmentEligible) {
      return res.status(403).json({
        error: commercial.reason,
        code: commercial.code,
      });
    }

    const progression = commercial.academyProgression ?? await getAcademyProgression(userId);
    if (!progression.summary.coreComplete) {
      return res.status(403).json({
        error: "Complete My Perfect Meals Academy Phase 1 (Platform Mastery) and Phase 2 (Marketing & Coaching) before activating your affiliate account.",
        code: "ACADEMY_INCOMPLETE",
        progression,
      });
    }

    const campaignId = process.env.REWARDFUL_CAMPAIGN_ID ?? "";
    if (!campaignId || !process.env.REWARDFUL_API_SECRET) {
      return res.status(503).json({
        error: "Standard affiliate activation is not configured right now.",
        code: "REWARDFUL_CONFIGURATION_REQUIRED",
      });
    }

    assertStandardAffiliateCampaign(await getRewardfulCampaign(campaignId));

    const [user] = await db
      .select({ email: users.email, firstName: users.firstName, lastName: users.lastName })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);

    const contactEmail = String(req.body?.email ?? user?.email ?? "").trim().toLowerCase();
    if (!contactEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contactEmail)) {
      return res.status(400).json({ error: "A valid email address is required to activate your affiliate account." });
    }
    const firstName = String(req.body?.firstName ?? user?.firstName ?? "Affiliate").trim() || "Affiliate";
    const lastName = String(req.body?.lastName ?? user?.lastName ?? "Partner").trim() || "Partner";

    // Transactionally lock personal account, durably record agreement acceptance
    // BEFORE any external Rewardful call, and claim setup_in_progress.
    const claimOutcome = await db.transaction(async (tx) => {
      if (typeof (tx as any).execute === "function") {
        await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${"personal_affiliate:" + userId}))`);
      }
      let [existing] = await tx
        .select()
        .from(userAffiliateAccounts)
        .where(and(
          eq(userAffiliateAccounts.userId, userId),
          isNull(userAffiliateAccounts.organizationId),
        ))
        .limit(1);

      if (!existing) {
        const [inserted] = await tx.insert(userAffiliateAccounts).values({
          userId,
          organizationId: null,
          affiliateTrack: "social_affiliate",
          requiredPhases: "phase_1_and_2",
          rewardfulState: "not_activated",
        }).returning();
        existing = inserted;
      }

      if (existing.rewardfulAffiliateId) {
        return { kind: "already_activated" as const, account: existing };
      }

      if (existing.rewardfulState === "reconciliation_required") {
        return { kind: "reconciliation_required" as const, account: existing };
      }

      if (existing.rewardfulState !== "not_activated") {
        return { kind: "in_progress" as const, account: existing };
      }

      const [claimed] = await tx
        .update(userAffiliateAccounts)
        .set({ rewardfulState: "setup_in_progress", updatedAt: new Date() })
        .where(and(
          eq(userAffiliateAccounts.id, existing.id),
          eq(userAffiliateAccounts.userId, userId),
          isNull(userAffiliateAccounts.organizationId),
          isNull(userAffiliateAccounts.rewardfulAffiliateId),
          eq(userAffiliateAccounts.rewardfulState, "not_activated"),
        ))
        .returning();

      if (!claimed) {
        return { kind: "in_progress" as const, account: existing };
      }
      // Durable agreement acceptance MUST succeed before external Rewardful creation.
      const acceptance = await recordAffiliateAgreementAcceptance(tx, {
        actorUserId: userId,
        scope: "personal",
        organizationId: null,
        commissionTerms: STANDARD_AFFILIATE_CAMPAIGN_TERMS,
        ipAddress: req.ip ?? null,
        userAgent: typeof req.headers?.["user-agent"] === "string" ? req.headers["user-agent"] : null,
      });

      await tx.insert(partnerActivityLog).values({
        userId,
        actorId: userId,
        action: "affiliate_activation_claimed",
        details: {
          scope: "personal",
          accountId: claimed.id,
          organizationId: null,
          campaignId,
          contactEmail,
          agreementDocumentType: acceptance.documentType,
          agreementVersion: acceptance.version,
          agreementAcceptedAt: acceptance.acceptedAt.toISOString(),
          commissionTerms: STANDARD_AFFILIATE_CAMPAIGN_TERMS,
        },
      });

      return { kind: "claimed" as const, account: claimed };
    });

    if (claimOutcome.kind === "already_activated") {
      const portalUrl = await getRewardfulMagicLink(claimOutcome.account.rewardfulAffiliateId!).catch(() => null);
      return res.json({
        ...(await personalAffiliateResponse(userId, claimOutcome.account)),
        portalUrl,
        alreadyActivated: true,
      });
    }

    if (claimOutcome.kind === "reconciliation_required") {
      return res.status(409).json({
        error: "Your previous activation attempt requires reconciliation before retrying. Please contact support.",
        code: "ACTIVATION_RECONCILIATION_REQUIRED",
      });
    }

    if (claimOutcome.kind === "in_progress") {
      return res.status(409).json({
        error: "Affiliate activation is already in progress or has already been completed.",
        code: "PERSONAL_AFFILIATE_ACTIVATION_IN_PROGRESS",
      });
    }

    const account = claimOutcome.account;
    claimedPersonalAccountId = account.id;
    externalCreationDispatched = true;

    const affiliate = await createRewardfulAffiliate({
      firstName,
      lastName,
      email: contactEmail,
      campaignId,
    });
    externalAffiliateId = affiliate?.id ?? null;
    if (externalAffiliateId) {
      await db.insert(partnerActivityLog).values({
        userId,
        actorId: userId,
        action: "affiliate_external_identity_received",
        details: {
          scope: "personal",
          accountId: account.id,
          organizationId: null,
          externalAffiliateId,
          expectedCampaignId: campaignId,
          returnedCampaignId: affiliate.campaign?.id ?? null,
        },
      });
    }

    // Missing or mismatched returned campaign MUST NOT be treated as successful verification.
    if (!affiliate?.id || !affiliate.campaign?.id || affiliate.campaign.id !== campaignId) {
      throw createScopeError(
        "Rewardful returned a missing or unexpected campaign for standard affiliate activation.",
        "REWARDFUL_CAMPAIGN_MISMATCH",
        502,
      );
    }

    const link = affiliate.links?.[0];
    const now = new Date();
    const [updated] = await db
      .update(userAffiliateAccounts)
      .set({
        phase1CompletedAt: account.phase1CompletedAt ?? now,
        phase2CompletedAt: account.phase2CompletedAt ?? now,
        rewardfulAffiliateId: affiliate.id,
        rewardfulState: affiliate.state,
        rewardfulReferralUrl: link?.url ?? null,
        rewardfulReferralToken: link?.token ?? null,
        rewardfulCampaignId: affiliate.campaign.id,
        activatedAt: now,
        updatedAt: now,
      })
      .where(and(
        eq(userAffiliateAccounts.id, account.id),
        eq(userAffiliateAccounts.userId, userId),
        isNull(userAffiliateAccounts.organizationId),
        isNull(userAffiliateAccounts.rewardfulAffiliateId),
        eq(userAffiliateAccounts.rewardfulState, "setup_in_progress"),
      ))
      .returning();

    if (!updated) {
      throw createScopeError(
        "Personal affiliate activation could not be finalized.",
        "ACTIVATION_RECONCILIATION_REQUIRED",
        409,
      );
    }

    claimedPersonalAccountId = null;
    const portalUrl = await getRewardfulMagicLink(affiliate.id).catch(() => null);
    return res.status(201).json({
      ...(await personalAffiliateResponse(userId, updated)),
      portalUrl,
    });
  } catch (err: any) {
    if (claimedPersonalAccountId !== null) {
      if (externalCreationDispatched) {
        // Uncertain external outcome (timeout, 5xx, campaign mismatch, or post-create DB failure):
        // NEVER reset to unrestricted not_activated — transition to reconciliation_required.
        try {
          const userId = (req as AuthenticatedRequest).authUser?.id;
          const accountId = claimedPersonalAccountId;

          if (!userId || accountId === null) {
            throw new Error("Missing personal reconciliation identity.");
          }

          await db.transaction(async (tx) => {
            const [changed] = await tx.update(userAffiliateAccounts)
              .set({
                rewardfulState: "reconciliation_required",
                updatedAt: new Date(),
              })
              .where(and(
                eq(userAffiliateAccounts.id, accountId),
                eq(userAffiliateAccounts.userId, userId),
                isNull(userAffiliateAccounts.organizationId),
                isNull(userAffiliateAccounts.rewardfulAffiliateId),
                eq(userAffiliateAccounts.rewardfulState, "setup_in_progress"),
              ))
              .returning({ id: userAffiliateAccounts.id });

            if (!changed) return;

            await tx.insert(partnerActivityLog).values({
              userId,
              actorId: userId,
              action: "affiliate_activation_reconciliation_required",
              details: {
                scope: "personal",
                accountId,
                organizationId: null,
                externalAffiliateId,
                errorCode: "ACTIVATION_RECONCILIATION_REQUIRED",
              },
            });
          });
        } catch {
          console.error("[Affiliate] Personal reconciliation transaction failed.");
        }

        return res.status(err?.status ?? 502).json({
          error: "Activation could not be confirmed and requires reconciliation before retrying.",
          code: err?.code === "REWARDFUL_CAMPAIGN_MISMATCH" ? "REWARDFUL_CAMPAIGN_MISMATCH" : "ACTIVATION_RECONCILIATION_REQUIRED",
        });
      }
    }
    console.error("[Affiliate] personal activation error:", err);
    return res.status(err?.status ?? 500).json({ error: err?.message ?? "Could not activate affiliate account.", code: err?.code });
  }
});

// ─── GET /api/affiliate/account ───────────────────────────────────────────────
// requireProAccess: reading affiliate account data is part of programme participation.
router.get("/account", requireAuth, async (req, res) => {
  try {
    const ctx = await resolveAffiliateContext(req);
    if (ctx.scope === "personal") {
      return res.json({ account: await personalAffiliateResponse(ctx.userId, ctx.account) });
    }
    if (!ctx.account) return res.json({ account: null });
    return res.json({ account: await organizationAffiliateResponse(ctx.account, ctx.workspace) });
  } catch (err: any) {
    console.error("[Affiliate] account error:", err);
    return res.status(err?.status ?? 500).json({ error: err?.message ?? "Failed to fetch affiliate account", code: err?.code });
  }
});

// ─── GET /api/affiliate/dashboard ─────────────────────────────────────────────
// Returns the full affiliate account record for the partner dashboard page.
// Same data as /account but unwrapped (no nesting) to match AffiliateDashboard expectations.
router.get("/dashboard", requireAuth, async (req, res) => {
  try {
    const ctx = await resolveAffiliateContext(req);
    if (ctx.scope === "personal") {
      if (!ctx.account) return res.status(404).json({ error: "No affiliate account found" });
      return res.json(await personalAffiliateResponse(ctx.userId, ctx.account));
    }
    if (!ctx.account) return res.status(404).json({ error: "No affiliate account found" });
    return res.json(await organizationAffiliateResponse(ctx.account, ctx.workspace));
  } catch (err: any) {
    console.error("[Affiliate] dashboard error:", err);
    return res.status(err?.status ?? 500).json({ error: err?.message ?? "Failed to fetch affiliate dashboard", code: err?.code });
  }
});

// ─── GET /api/affiliate/dashboard-link ────────────────────────────────────────
// requireProAccess: generating a Rewardful SSO link is programme participation.
router.get("/dashboard-link", requireAuth, async (req, res) => {
  try {
    const ctx = await resolveAffiliateContext(req);
    if (ctx.scope === "organization") {
      const { workspace } = ctx;
      requireOrganizationPartnerManager(workspace);
    }
    const { account } = ctx;

    if (!account) {
      return res.status(404).json({ error: "No affiliate account found" });
    }

    if (!account.rewardfulAffiliateId) {
      return res.status(404).json({ error: "No Rewardful affiliate account linked" });
    }

    // Generate SSO magic link — this bypasses Rewardful's 2FA entirely.
    // NEVER fall back to the direct dashboard URL: that route requires Rewardful's
    // own login + 2FA, which breaks when their email delivery fails (exactly the
    // "Couldn't send code" error users see). If SSO fails, surface an error so
    // the user retries; do not silently redirect them to a 2FA wall.
    let url: string | null = null;
    try {
      url = await getRewardfulMagicLink(account.rewardfulAffiliateId);
    } catch (ssoErr) {
      console.error("[Affiliate] dashboard-link: SSO magic link failed:", ssoErr);
    }
    if (!url) {
      return res.status(502).json({
        error: "Could not generate your portal link right now. Please try again in a moment.",
      });
    }

    return res.json({ url });
  } catch (err: any) {
    console.error("[Affiliate] dashboard-link error:", err);
    return res.status(err?.status ?? 500).json({ error: err?.message ?? "Failed to generate dashboard link" });
  }
});

// ─── GET /api/affiliate/rewardful-status ─────────────────────────────────────
// Returns live Rewardful account status: email confirmed, signed in, SSO portal URL.
// Called once by the dashboard on mount to show the account-setup card when needed.
// requireProAccess: only active affiliates (Pro+) access their Rewardful account.
router.get("/rewardful-status", requireAuth, async (req, res) => {
  try {
    const ctx = await resolveAffiliateContext(req);
    if (ctx.scope === "organization") {
      const { workspace } = ctx;
      requireOrganizationPartnerManager(workspace);
    }
    const { account } = ctx;

    if (!account?.rewardfulAffiliateId) {
      return res.status(404).json({ error: "No Rewardful affiliate account" });
    }

    const status = await getRewardfulAffiliateStatus(account.rewardfulAffiliateId);
    if (!status) {
      return res.status(502).json({ error: "Could not reach Rewardful" });
    }

    return res.json(status);
  } catch (err: any) {
    console.error("[Affiliate] rewardful-status error:", err);
    return res.status(err?.status ?? 500).json({ error: err?.message ?? "Failed to fetch Rewardful status" });
  }
});

// ─── POST /api/affiliate/sync-link ────────────────────────────────────────────
// Active referral-management action: requires current commercial eligibility,
// workspace manager authorization for organization scope, active linked account,
// and guards against concurrent deletion, disconnection, or reassignment.
router.post("/sync-link", requireAuth, async (req, res) => {
  try {
    const ctx = await resolveAffiliateContext(req);
    if (ctx.scope === "organization") {
      const { workspace } = ctx;
      requireOrganizationPartnerManager(workspace);
      const orgEligibility = await checkOrganizationCommercialEligibility(workspace.organizationId, {
        verifyLiveStripe: false,
      });
      if (!orgEligibility.eligible) {
        return res.status(403).json({ error: orgEligibility.reason, code: orgEligibility.code });
      }
    } else {
      const personalEligibility = await checkPersonalAffiliateCommercialEligibility(ctx.userId, {
        includeAcademy: false,
        verifyLiveStripe: false,
      });
      if (!personalEligibility.enrollmentEligible) {
        return res.status(403).json({ error: personalEligibility.reason, code: personalEligibility.code });
      }
    }
    const { account } = ctx;

    if (!account?.rewardfulAffiliateId || account.rewardfulState === "deleted") {
      return res.status(404).json({ error: "No active Rewardful affiliate account found" });
    }

    const rewardfulAffiliate = await getRewardfulAffiliate(account.rewardfulAffiliateId);
    const fetchedUrl = rewardfulAffiliate?.links?.[0]?.url ?? "";
    const fetchedToken = rewardfulAffiliate?.links?.[0]?.token ?? "";

    if (!fetchedUrl) {
      return res.status(404).json({ error: "Rewardful has not generated a referral link yet" });
    }

    const [updated] = await db.update(userAffiliateAccounts)
      .set({ rewardfulReferralUrl: fetchedUrl, rewardfulReferralToken: fetchedToken, updatedAt: new Date() })
      .where(and(
        eq(userAffiliateAccounts.id, account.id),
        eq(userAffiliateAccounts.rewardfulAffiliateId, account.rewardfulAffiliateId),
        ne(userAffiliateAccounts.rewardfulState, "deleted"),
      ))
      .returning({ id: userAffiliateAccounts.id });

    if (!updated) {
      return res.status(409).json({
        error: "Affiliate account state changed during link synchronization.",
        code: "AFFILIATE_ACCOUNT_STATE_CHANGED",
      });
    }

    console.log(`[Affiliate] sync-link: updated referral URL for scope=${ctx.scope}`);
    return res.json({ ok: true, referralUrl: fetchedUrl, referralToken: fetchedToken });
  } catch (err: any) {
    console.error("[Affiliate] sync-link error:", err);
    return res.status(err?.status ?? 500).json({ error: err?.message ?? "Failed to sync referral link", code: err?.code });
  }
});

// ─── POST /api/affiliate/activate-retry ──────────────────────────────────────
// Organization activation is never inferred from personal Academy credentials.
router.post("/activate-retry", requireAuth, async (req, res) => {
  try {
    const { workspace } = await getOrganizationAffiliateAccountReadOnly(req);
    requireOrganizationPartnerManager(workspace);
    return res.status(409).json({
      error: "This organization has not activated its Partner account.",
      code: "ORGANIZATION_PARTNER_NOT_ACTIVATED",
      organizationId: workspace.organizationId,
    });
  } catch (err: any) {
    console.error("[Affiliate] activate-retry error:", err);
    return res.status(err?.status ?? 500).json({ error: err?.message ?? "Activation retry failed", code: err?.code });
  }
});

// ─── POST /api/affiliate/admin/recover ────────────────────────────────────────
// Canonical MFA-protected administrative recovery for both personal and
// organization affiliate accounts (interrupted_activation and historical_repair).
// Never creates a new external Rewardful account and never resets uncertain
// activations back to not_activated.
router.post("/admin/recover", requireAuth, requireAdmin, async (req, res) => {
  try {
    const actorUserId = (req as AuthenticatedRequest).authUser.id;
    const {
      accountId,
      scope,
      ownerUserId,
      organizationId,
      mode,
      rewardfulAffiliateId,
      recoveryReason,
      externalEvidenceReference,
    } = req.body ?? {};

    const result = await recoverAffiliateAccount({
      actorUserId,
      accountId: Number(accountId),
      scope,
      ownerUserId: String(ownerUserId ?? ""),
      organizationId: organizationId ?? null,
      mode,
      rewardfulAffiliateId: String(rewardfulAffiliateId ?? ""),
      recoveryReason: String(recoveryReason ?? ""),
      externalEvidenceReference: externalEvidenceReference ?? null,
    });

    const portalUrl = await getRewardfulMagicLink(result.rewardfulAffiliateId).catch(() => null);
    return res.json({
      ok: true,
      scope: result.scope,
      mode: result.mode,
      previousState: result.previousState,
      newState: result.newState,
      accountId: result.account.id,
      organizationId: result.account.organizationId,
      rewardfulAffiliateId: result.rewardfulAffiliateId,
      rewardfulReferralUrl: result.account.rewardfulReferralUrl,
      portalUrl,
    });
  } catch (err: any) {
    console.error("[Affiliate] admin recovery error:", err?.code ?? err?.message);
    return res.status(err?.status ?? 500).json({
      error: err?.message ?? "Could not recover affiliate account.",
      code: err?.code ?? "AFFILIATE_RECOVERY_FAILED",
    });
  }
});

router.post("/organization/attach-existing", requireAuth, requireAdmin, async (req, res) => {
  try {
    const { userId, workspace, account } = await getOrganizationAffiliateAccountForManagement(req);
    requireOrganizationPartnerManager(workspace);
    const affiliateId = String(req.body?.rewardfulAffiliateId ?? "").trim();
    if (!affiliateId) {
      return res.status(400).json({ error: "Rewardful affiliate ID is required." });
    }
    if (account?.rewardfulAffiliateId === affiliateId) {
      return res.json(await organizationAffiliateResponse(account, workspace));
    }
    if (account?.rewardfulAffiliateId) {
      return res.status(409).json({
        error: "This organization already has a Rewardful account linked.",
        code: "ORGANIZATION_REWARDFUL_ALREADY_LINKED",
      });
    }
    const lifecycle = await resolveOrganizationPartnerLifecycle(workspace.organizationId, account!);
    if (!lifecycle.setupAvailable) {
      return res.status(403).json({
        error: "Partner & Revenue setup is not available for this organization yet.",
        code: "ORGANIZATION_PARTNER_SETUP_NOT_AVAILABLE",
        organizationRewardfulLifecycle: lifecycle,
      });
    }
    // Check ALL rows (both personal accounts with organizationId=null AND other organizations)
    const [usedBy] = await db
      .select({
        userId: userAffiliateAccounts.userId,
        organizationId: userAffiliateAccounts.organizationId,
      })
      .from(userAffiliateAccounts)
      .where(eq(userAffiliateAccounts.rewardfulAffiliateId, affiliateId))
      .limit(1);
    if (usedBy && usedBy.organizationId !== workspace.organizationId) {
      return res.status(409).json({
        error: usedBy.organizationId
          ? "This Rewardful account is already attached to another organization."
          : "This Rewardful account already belongs to a personal affiliate account.",
        code: "REWARDFUL_AFFILIATE_ALREADY_ASSIGNED",
      });
    }
    const verified = await getRewardfulAffiliate(affiliateId);
    if (!verified?.id || verified.id !== affiliateId) {
      return res.status(404).json({
        error: "Rewardful could not verify that affiliate ID.",
        code: "REWARDFUL_AFFILIATE_NOT_VERIFIED",
      });
    }

    // A Rewardful affiliate ID or stored email match alone is NOT sufficient proof of ownership.
    // Direct ID attachment requires explicitly authorized administrative recovery with a documented reason.
    // Non-admin managers must use verified ownership confirmation (e.g. single-use inbox token in Development).
    const recoveryReason = String(req.body?.recoveryReason ?? "").trim();
    const historicalRepair = req.body?.historicalRepair === true;
    if (!recoveryReason) {
      return res.status(403).json({
        error: "Direct Rewardful ID attachment requires verified ownership confirmation or authorized administrative recovery with a documented reason.",
        code: "REWARDFUL_OWNERSHIP_VERIFICATION_REQUIRED",
      });
    }

    const [existingPartner] = await db.select().from(partnerRecords)
      .where(partnerRecordScope(workspace.organizationId)).limit(1);

    if (
      !historicalRepair ||
      !account ||
      !existingPartner ||
      existingPartner.rewardfulAffiliateId !== verified.id ||
      !existingPartner.acceptedAt ||
      !existingPartner.rewardfulCreatedAt ||
      !existingPartner.referralCampaignName ||
      existingPartner.referralCampaignName !== verified.campaign?.name ||
      !verified.campaign?.id ||
      (account.rewardfulCampaignId &&
        account.rewardfulCampaignId !== verified.campaign.id)
    ) {
      return res.status(409).json({
        error: "Historical recovery requires matching recorded partner identity and agreement evidence.",
        code: "REWARDFUL_RECOVERY_EVIDENCE_REQUIRED",
      });
    }

    const link = verified.links?.[0];
    const now = new Date();
    const [updated] = await db.transaction(async (tx) => {
      // Re-check global uniqueness inside the transaction to prevent concurrent attachment conflicts.
      const [concurrentOwner] = await tx
        .select({ organizationId: userAffiliateAccounts.organizationId })
        .from(userAffiliateAccounts)
        .where(eq(userAffiliateAccounts.rewardfulAffiliateId, verified.id))
        .limit(1);
      if (concurrentOwner && concurrentOwner.organizationId !== workspace.organizationId) {
        throw createScopeError(
          "This Rewardful account was attached to another account concurrently.",
          "REWARDFUL_AFFILIATE_ALREADY_ASSIGNED",
          409,
        );
      }
      const [saved] = await tx
        .update(userAffiliateAccounts)
        .set({
          rewardfulAffiliateId: verified.id,
          rewardfulState: verified.state,
          rewardfulReferralUrl: link?.url ?? null,
          rewardfulReferralToken: link?.token ?? null,
          rewardfulCampaignId: verified.campaign?.id ?? null,
          activatedAt: account.activatedAt ?? existingPartner.rewardfulCreatedAt,
          updatedAt: now,
        })
        .where(and(
          eq(userAffiliateAccounts.id, account.id),
          affiliateAccountScope(workspace.organizationId),
          isNull(userAffiliateAccounts.rewardfulAffiliateId),
          sql`${userAffiliateAccounts.rewardfulState} IS NOT DISTINCT FROM ${account.rewardfulState}`,
        ))
        .returning();
      if (!saved) throw new Error("Organization Rewardful account changed before attachment completed.");
      const [preservedPartner] = await tx.select()
        .from(partnerRecords)
        .where(and(
          eq(partnerRecords.id, existingPartner.id),
          partnerRecordScope(workspace.organizationId),
          eq(partnerRecords.rewardfulAffiliateId, verified.id),
          sql`${partnerRecords.acceptedAt} IS NOT DISTINCT FROM ${existingPartner.acceptedAt}`,
          sql`${partnerRecords.rewardfulCreatedAt} IS NOT DISTINCT FROM ${existingPartner.rewardfulCreatedAt}`,
          sql`${partnerRecords.commissionRate} IS NOT DISTINCT FROM ${existingPartner.commissionRate}`,
          sql`${partnerRecords.commissionMonths} IS NOT DISTINCT FROM ${existingPartner.commissionMonths}`,
          sql`${partnerRecords.referralCampaignName} IS NOT DISTINCT FROM ${existingPartner.referralCampaignName}`,
        ))
        .for("update");

      if (!preservedPartner) {
        throw createScopeError(
          "Historical partner evidence changed during recovery.",
          "REWARDFUL_RECOVERY_EVIDENCE_REQUIRED",
          409,
        );
      }

      await tx.insert(partnerActivityLog).values({
        userId,
        actorId: userId,
        action: "organization_rewardful_attached",
        details: {
          organizationId: workspace.organizationId,
          rewardfulAffiliateId: verified.id,
          previousState: account.rewardfulState,
          accountId: account.id,
          partnerRecordId: existingPartner.id,
          newState: verified.state,
          adminRecovery: true,
          historicalRepair,
          recoveryReason,
        },
      });
      return [saved] as const;
    });
    const portalUrl = await getRewardfulMagicLink(verified.id).catch(() => null);
    return res.json({
      ...(await organizationAffiliateResponse(updated, workspace)),
      portalUrl,
    });
  } catch (err: any) {
    console.error("[Affiliate] attach existing organization Rewardful error:", err);
    return res.status(err?.status ?? 500).json({ error: err?.message ?? "Could not attach Rewardful account.", code: err?.code });
  }
});

router.post("/organization/attach-existing/request-confirmation", requireAuth, async (req, res) => {
  if (!requireDevelopmentRewardfulConnection(res)) return;
  try {
    const { userId, workspace, account } = await getOrganizationAffiliateAccountForManagement(req);
    requireOrganizationPartnerManager(workspace);
    if (!allowRewardfulConfirmationAttempt(`request:${userId}:${workspace.organizationId}:${req.ip}`, 5)) {
      return res.status(429).json({ error: "Too many connection attempts. Please wait before trying again." });
    }
    if (!account) return res.status(404).json({ error: "Organization affiliate account was not found." });
    if (account.rewardfulAffiliateId) {
      return res.status(409).json({
        error: "This organization already has a Rewardful account linked.",
        code: "ORGANIZATION_REWARDFUL_ALREADY_LINKED",
      });
    }
    const lifecycle = await resolveOrganizationPartnerLifecycle(workspace.organizationId, account);
    if (!lifecycle.setupAvailable) {
      return res.status(403).json({
        error: "Partner & Revenue setup is not available for this organization yet.",
        code: "ORGANIZATION_PARTNER_SETUP_NOT_AVAILABLE",
      });
    }
    const email = String(req.body?.email ?? "").trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ error: "Enter the business email used with Rewardful." });
    }
    const affiliate = await getRewardfulAffiliateByEmail(email);
    if (!affiliate?.id || affiliate.email.trim().toLowerCase() !== email) {
      return res.status(404).json({
        found: false,
        code: "REWARDFUL_AFFILIATE_NOT_FOUND",
        error: "No existing Rewardful affiliate was found for that email.",
      });
    }
    const [usedBy] = await db
      .select({ organizationId: userAffiliateAccounts.organizationId })
      .from(userAffiliateAccounts)
      .where(eq(userAffiliateAccounts.rewardfulAffiliateId, affiliate.id))
      .limit(1);
    if (usedBy && usedBy.organizationId !== workspace.organizationId) {
      return res.status(409).json({
        error: usedBy.organizationId
          ? "That Rewardful account is already attached to another organization."
          : "That Rewardful account already belongs to a personal affiliate account.",
        code: "REWARDFUL_AFFILIATE_ALREADY_ASSIGNED",
      });
    }

    const rawToken = randomBytes(32).toString("base64url");
    const expiresAt = new Date(Date.now() + REWARDFUL_CONFIRMATION_TTL_MS);
    await db.transaction(async (tx) => {
      await tx.update(rewardfulConnectionConfirmations)
        .set({ consumedAt: new Date() })
        .where(and(
          eq(rewardfulConnectionConfirmations.organizationId, workspace.organizationId),
          eq(rewardfulConnectionConfirmations.requesterUserId, userId),
          isNull(rewardfulConnectionConfirmations.consumedAt),
        ));
      await tx.insert(rewardfulConnectionConfirmations).values({
        organizationId: workspace.organizationId,
        locationId: workspace.locationId,
        requesterUserId: userId,
        rewardfulAffiliateId: affiliate.id,
        destinationEmail: email,
        tokenHash: hashRewardfulConfirmationToken(rawToken),
        expiresAt,
      });
    });
    const devDomain = process.env.REPLIT_DEV_DOMAIN;
    if (!devDomain) throw new Error("Development confirmation URL is not configured.");
    const confirmationUrl = `https://${devDomain}/rewardful/connect/confirm?token=${encodeURIComponent(rawToken)}`;
    const sent = await sendRewardfulConnectionConfirmationEmail({
      to: email,
      organizationName: workspace.organizationName,
      confirmationUrl,
      expiresAt,
    });
    if (!sent) {
      await db.update(rewardfulConnectionConfirmations)
        .set({ consumedAt: new Date() })
        .where(eq(rewardfulConnectionConfirmations.tokenHash, hashRewardfulConfirmationToken(rawToken)));
      return res.status(503).json({ error: "The confirmation email could not be sent. Please try again." });
    }
    return res.status(202).json({
      found: true,
      confirmationRequired: true,
      message: "We found an existing Rewardful account for this email. Check that inbox to confirm the connection.",
      expiresAt,
    });
  } catch (err: any) {
    console.error("[Affiliate] Rewardful email connection request failed:", err);
    return res.status(err?.status ?? 500).json({ error: err?.message ?? "Could not request Rewardful confirmation." });
  }
});

router.post("/organization/attach-existing/confirm", async (req, res) => {
  if (!requireDevelopmentRewardfulConnection(res)) return;
  const rawToken = String(req.body?.token ?? "").trim();
  if (!rawToken || rawToken.length > 256) {
    return res.status(400).json({ error: "The confirmation link is invalid." });
  }
  if (!allowRewardfulConfirmationAttempt(`confirm:${req.ip}`, 10)) {
    return res.status(429).json({ error: "Too many confirmation attempts. Please wait and try again." });
  }
  try {
    const tokenHash = hashRewardfulConfirmationToken(rawToken);
    const [confirmation] = await db
      .select()
      .from(rewardfulConnectionConfirmations)
      .where(and(
        eq(rewardfulConnectionConfirmations.tokenHash, tokenHash),
        isNull(rewardfulConnectionConfirmations.consumedAt),
        gt(rewardfulConnectionConfirmations.expiresAt, new Date()),
      ))
      .limit(1);
    if (!confirmation) {
      return res.status(410).json({ error: "This confirmation link has expired or was already used." });
    }

    const workspace = await resolveActiveWorkspace(confirmation.requesterUserId, {
      organizationId: confirmation.organizationId,
      locationId: confirmation.locationId,
    });
    requireOrganizationPartnerManager(workspace);
    const [account] = await db.select().from(userAffiliateAccounts)
      .where(affiliateAccountScope(confirmation.organizationId)).limit(1);
    if (!account || account.rewardfulAffiliateId) {
      return res.status(409).json({ error: "This organization's Rewardful connection has already changed." });
    }
    const lifecycle = await resolveOrganizationPartnerLifecycle(confirmation.organizationId, account);
    if (!lifecycle.setupAvailable) {
      return res.status(403).json({ error: "Partner & Revenue setup is no longer available for this organization." });
    }
    const verified = await getRewardfulAffiliate(confirmation.rewardfulAffiliateId);
    if (
      !verified?.id ||
      verified.id !== confirmation.rewardfulAffiliateId ||
      verified.email.trim().toLowerCase() !== confirmation.destinationEmail
    ) {
      return res.status(409).json({ error: "The Rewardful account email changed before confirmation." });
    }
    const [usedBy] = await db.select({ organizationId: userAffiliateAccounts.organizationId })
      .from(userAffiliateAccounts)
      .where(eq(userAffiliateAccounts.rewardfulAffiliateId, verified.id))
      .limit(1);
    if (usedBy && usedBy.organizationId !== confirmation.organizationId) {
      return res.status(409).json({
        error: usedBy.organizationId
          ? "That Rewardful account is already attached to another organization."
          : "That Rewardful account already belongs to a personal affiliate account.",
        code: "REWARDFUL_AFFILIATE_ALREADY_ASSIGNED",
      });
    }

    const link = verified.links?.[0];
    const now = new Date();
    const [updated] = await db.transaction(async (tx) => {
      const [consumed] = await tx.update(rewardfulConnectionConfirmations)
        .set({ consumedAt: now })
        .where(and(
          eq(rewardfulConnectionConfirmations.id, confirmation.id),
          isNull(rewardfulConnectionConfirmations.consumedAt),
          gt(rewardfulConnectionConfirmations.expiresAt, now),
        ))
        .returning({ id: rewardfulConnectionConfirmations.id });
      if (!consumed) throw new Error("This confirmation link has expired or was already used.");
      const [saved] = await tx.update(userAffiliateAccounts).set({
        rewardfulAffiliateId: verified.id,
        rewardfulState: verified.state,
        rewardfulReferralUrl: link?.url ?? null,
        rewardfulReferralToken: link?.token ?? null,
        rewardfulCampaignId: verified.campaign?.id ?? null,
        activatedAt: now,
        updatedAt: now,
      }).where(and(
        affiliateAccountScope(confirmation.organizationId),
        isNull(userAffiliateAccounts.rewardfulAffiliateId),
      )).returning();
      if (!saved) throw new Error("Organization Rewardful account changed before confirmation completed.");
      await tx.update(partnerRecords).set({
        rewardfulAffiliateId: verified.id,
        rewardfulCreatedAt: now,
        acceptedAt: now,
        contactEmail: verified.email,
        status: verified.state === "active" ? "active" : "setup_in_progress",
        updatedAt: now,
      }).where(partnerRecordScope(confirmation.organizationId));
      await tx.insert(partnerActivityLog).values({
        userId: confirmation.requesterUserId,
        actorId: confirmation.requesterUserId,
        action: "organization_rewardful_attached_by_email_confirmation",
        details: {
          organizationId: confirmation.organizationId,
          rewardfulAffiliateId: verified.id,
          previousState: "setup_available",
          newState: verified.state,
        },
      });
      return [saved] as const;
    });
    return res.json({
      ok: true,
      organizationId: updated.organizationId,
      message: "The existing Rewardful account is now connected.",
    });
  } catch (err: any) {
    console.error("[Affiliate] Rewardful email connection confirmation failed:", err);
    const status = /expired|already used/i.test(err?.message ?? "") ? 410 : (err?.status ?? 500);
    return res.status(status).json({ error: err?.message ?? "Could not confirm the Rewardful connection." });
  }
});

router.post("/organization/setup", requireAuth, async (req, res) => {
  let claimedOrganizationId: string | null = null;
  let claimedOrganizationAccountId: number | null = null;
  let externalCreationDispatched = false;
  let externalAffiliateId: string | null = null;
  try {
    const { userId, workspace, account } = await getOrganizationAffiliateAccountForManagement(req);
    requireOrganizationPartnerManager(workspace);
    if (!account) return res.status(404).json({ error: "Organization affiliate account was not found." });
    if (account.rewardfulAffiliateId) {
      return res.status(409).json({
        error: "This organization already has a Rewardful account linked.",
        code: "ORGANIZATION_REWARDFUL_ALREADY_LINKED",
      });
    }
    if (account.rewardfulState === "reconciliation_required") {
      return res.status(409).json({
        error: "Previous organization Rewardful setup requires reconciliation before retrying.",
        code: "ACTIVATION_RECONCILIATION_REQUIRED",
      });
    }
    const lifecycle = await resolveOrganizationPartnerLifecycle(workspace.organizationId, account);
    if (!lifecycle.setupAvailable) {
      return res.status(403).json({
        error: "Partner & Revenue setup is not available for this organization yet.",
        code: "ORGANIZATION_PARTNER_SETUP_NOT_AVAILABLE",
        organizationRewardfulLifecycle: lifecycle,
      });
    }
    const progression = await getAcademyProgression(userId);
    if (!progression.summary.coreComplete) {
      return res.status(403).json({
        error: "Complete My Perfect Meals Academy Phase 1 and Phase 2 before activating your organization affiliate account.",
        code: "ACADEMY_INCOMPLETE",
        progression,
      });
    }

    const email = String(req.body?.email ?? "").trim().toLowerCase();
    const contactName = String(req.body?.contactName ?? "").trim();
    const nameParts = contactName.split(/\s+/).filter(Boolean);
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || nameParts.length < 2) {
      return res.status(400).json({ error: "A valid organization contact name and email are required." });
    }
    const [existingPartner] = await db.select().from(partnerRecords)
      .where(partnerRecordScope(workspace.organizationId)).limit(1);
    if (existingPartner?.rewardfulAffiliateId) {
      return res.status(409).json({
        error: "This organization already has a partner affiliate record. Existing-account repair is required.",
        code: "ORGANIZATION_REWARDFUL_ALREADY_LINKED",
      });
    }
    if (!existingPartner) {
      return res.status(409).json({
        error: "Organization partner identity requires review before activation.",
        code: "ORGANIZATION_PARTNER_REVIEW_REQUIRED",
      });
    }

    const commissionPolicy = resolveOrganizationCommissionPolicy(existingPartner);
    if (!commissionPolicy.approved) {
      return res.status(403).json({
        error: commissionPolicy.reason,
        code: "COMMISSION_TERMS_PENDING_APPROVAL",
        commissionTermsStatus: commissionPolicy.status,
      });
    }
    const useFoundingCampaign = organizationFoundingCampaignApproved(existingPartner);
    const campaignId = commissionPolicy.campaignId;
    if (!campaignId || !process.env.REWARDFUL_API_SECRET) {
      return res.status(503).json({
        error: "Rewardful organization setup is not configured.",
        code: "REWARDFUL_CONFIGURATION_REQUIRED",
      });
    }
    if (useFoundingCampaign) {
      assertFoundingOrganizationCampaign(
        await getRewardfulCampaign(campaignId),
      );
    }

    // Explicit acceptance is mandatory before claiming activation.
    if (req.body?.termsAccepted !== true) {
      return res.status(400).json({
        error: "You must accept the organization partner terms before activating Rewardful.",
        code: "AFFILIATE_TERMS_REQUIRED",
      });
    }

    const partnerIdentityConditions = and(
      partnerRecordScope(workspace.organizationId),
      eq(partnerRecords.id, existingPartner.id),
      isNull(partnerRecords.rewardfulAffiliateId),
      sql`${partnerRecords.partnerTier} IS NOT DISTINCT FROM ${existingPartner.partnerTier}`,
      sql`${partnerRecords.commissionRate} IS NOT DISTINCT FROM ${existingPartner.commissionRate}`,
      sql`${partnerRecords.commissionMonths} IS NOT DISTINCT FROM ${existingPartner.commissionMonths}`,
      sql`${partnerRecords.referralCampaignName} IS NOT DISTINCT FROM ${existingPartner.referralCampaignName}`,
      sql`${partnerRecords.status} IS NOT DISTINCT FROM ${existingPartner.status}`
    );

    const claim = await db.transaction(async (tx) => {
      const [claimed] = await tx
        .update(userAffiliateAccounts)
        .set({ rewardfulState: "setup_in_progress", updatedAt: new Date() })
        .where(and(
          eq(userAffiliateAccounts.id, account.id),
          affiliateAccountScope(workspace.organizationId),
          isNull(userAffiliateAccounts.rewardfulAffiliateId),
          eq(userAffiliateAccounts.rewardfulState, "not_activated"),
        ))
        .returning({ id: userAffiliateAccounts.id });

      if (!claimed) return null;

      const [currentPartner] = await tx
        .select()
        .from(partnerRecords)
        .where(partnerIdentityConditions)
        .for("update");

      if (!currentPartner) {
        throw createScopeError(
          "Organization partner terms changed before activation.",
          "ORGANIZATION_PARTNER_REVIEW_REQUIRED",
          409,
        );
      }

      const acceptance = await recordAffiliateAgreementAcceptance(tx, {
        actorUserId: userId,
        scope: "organization",
        organizationId: workspace.organizationId,
        commissionTerms: commissionPolicy.terms,
        ipAddress: req.ip ?? null,
        userAgent: typeof req.headers?.["user-agent"] === "string" ? req.headers["user-agent"] : null,
      });

      await tx.insert(partnerActivityLog).values({
        userId,
        actorId: userId,
        action: "affiliate_activation_claimed",
        details: {
          scope: "organization",
          accountId: claimed.id,
          organizationId: workspace.organizationId,
          campaignId,
          contactEmail: email,
          partnerRecordId: existingPartner.id,
          agreementDocumentType: acceptance.documentType,
          agreementVersion: acceptance.version,
          agreementAcceptedAt: acceptance.acceptedAt.toISOString(),
          commissionTerms: commissionPolicy.terms,
        },
      });

      return { account: claimed, acceptance };
    });

    if (!claim) {
      return res.status(409).json({
        error: "Rewardful setup is already in progress or has been completed.",
        code: "ORGANIZATION_REWARDFUL_SETUP_ALREADY_STARTED",
      });
    }

    claimedOrganizationId = workspace.organizationId;
    claimedOrganizationAccountId = claim.account.id;
    externalCreationDispatched = true;
    const affiliate = await createOrganizationRewardfulAffiliate({
      firstName: nameParts[0],
      lastName: nameParts.slice(1).join(" "),
      email,
      campaignId,
    });
    externalAffiliateId = affiliate?.id ?? null;
    if (externalAffiliateId) {
      await db.insert(partnerActivityLog).values({
        userId,
        actorId: userId,
        action: "affiliate_external_identity_received",
        details: {
          scope: "organization",
          accountId: claim.account.id,
          organizationId: workspace.organizationId,
          externalAffiliateId,
          expectedCampaignId: campaignId,
          returnedCampaignId: affiliate.campaign?.id ?? null,
        },
      });
    }
    if (!affiliate?.id || !affiliate.campaign?.id || affiliate.campaign.id !== campaignId) {
      throw createScopeError(
        "Rewardful returned a missing or unexpected organization campaign.",
        "REWARDFUL_CAMPAIGN_MISMATCH",
        502,
      );
    }
    const link = affiliate.links?.[0];
    const now = new Date();
    const [updated] = await db.transaction(async (tx) => {
      const [saved] = await tx.update(userAffiliateAccounts).set({
        rewardfulAffiliateId: affiliate.id,
        rewardfulState: affiliate.state,
        rewardfulReferralUrl: link?.url ?? null,
        rewardfulReferralToken: link?.token ?? null,
        rewardfulCampaignId: affiliate.campaign?.id ?? campaignId,
        activatedAt: now,
        updatedAt: now,
      }).where(and(
        eq(userAffiliateAccounts.id, claim.account.id),
        affiliateAccountScope(workspace.organizationId),
        isNull(userAffiliateAccounts.rewardfulAffiliateId),
        eq(userAffiliateAccounts.rewardfulState, "setup_in_progress"),
      )).returning();
      if (!saved) throw new Error("Organization Rewardful setup was already completed.");
      const savedPartners = await tx.update(partnerRecords).set({
        rewardfulAffiliateId: affiliate.id,
        commissionRate: sql`COALESCE(${partnerRecords.commissionRate}, ${commissionPolicy.terms.commissionRate})`,
        commissionMonths: sql`COALESCE(${partnerRecords.commissionMonths}, ${commissionPolicy.terms.commissionMonths})`,
        referralCampaignName: sql`COALESCE(${partnerRecords.referralCampaignName}, ${commissionPolicy.terms.name})`,
        rewardfulCreatedAt: now,
        acceptedAt: sql`COALESCE(${partnerRecords.acceptedAt}, ${claim.acceptance.acceptedAt.toISOString()}::timestamptz)`,
        contactName,
        contactEmail: email,
        status: affiliate.state === "active" ? "active" : "setup_in_progress",
        updatedAt: now,
      }).where(partnerIdentityConditions)
        .returning({ id: partnerRecords.id });

      if (savedPartners.length !== 1) {
        throw new Error("The organization partner identity or commission terms changed during setup.");
      }
      await tx.insert(partnerActivityLog).values({
        userId,
        actorId: userId,
        action: "organization_rewardful_created",
        details: {
          organizationId: workspace.organizationId,
          rewardfulAffiliateId: affiliate.id,
          previousState: "setup_available",
          newState: affiliate.state,
        },
      });
      return [saved] as const;
    });
    claimedOrganizationId = null;
    claimedOrganizationAccountId = null;
    const portalUrl = await getRewardfulMagicLink(affiliate.id).catch(() => null);
    return res.status(201).json({
      ...(await organizationAffiliateResponse(updated, workspace)),
      portalUrl,
    });
  } catch (err: any) {
    if (claimedOrganizationId && claimedOrganizationAccountId !== null) {
      if (externalCreationDispatched) {
        // Uncertain external outcome: NEVER reset to unrestricted not_activated.
        try {
          const actorUserId = (req as AuthenticatedRequest).authUser?.id;
          const organizationId = claimedOrganizationId;
          const accountId = claimedOrganizationAccountId;

          if (!actorUserId || !organizationId || accountId === null) {
            throw new Error("Missing organization reconciliation identity.");
          }

          await db.transaction(async (tx) => {
            const [changed] = await tx.update(userAffiliateAccounts)
              .set({
                rewardfulState: "reconciliation_required",
                updatedAt: new Date(),
              })
              .where(and(
                eq(userAffiliateAccounts.id, accountId),
                affiliateAccountScope(organizationId),
                isNull(userAffiliateAccounts.rewardfulAffiliateId),
                eq(userAffiliateAccounts.rewardfulState, "setup_in_progress"),
              ))
              .returning({ id: userAffiliateAccounts.id });

            if (!changed) return;

            await tx.insert(partnerActivityLog).values({
              userId: actorUserId,
              actorId: actorUserId,
              action: "affiliate_activation_reconciliation_required",
              details: {
                scope: "organization",
                organizationId,
                accountId,
                externalAffiliateId,
                errorCode: "ACTIVATION_RECONCILIATION_REQUIRED",
              },
            });
          });
        } catch {
          console.error("[Affiliate] Organization reconciliation transaction failed.");
        }

        return res.status(err?.status ?? 502).json({
          error: "Organization Rewardful setup could not be confirmed and requires reconciliation before retrying.",
          code: err?.code === "REWARDFUL_CAMPAIGN_MISMATCH" ? "REWARDFUL_CAMPAIGN_MISMATCH" : "ACTIVATION_RECONCILIATION_REQUIRED",
        });
      }
    }
    console.error("[Affiliate] organization Rewardful setup error:", err);
    return res.status(err?.status ?? 500).json({ error: err?.message ?? "Could not start Rewardful setup.", code: err?.code });
  }
});

// ─── POST /api/affiliate/send-invite ─────────────────────────────────────────
// Active referral-management action: enforces current commercial eligibility,
// workspace manager role for organization scope, and active Rewardful account.
router.post("/send-invite", requireAuth, requireEmailService, async (req, res) => {
  try {
    const ctx = await resolveAffiliateContext(req);
    if (ctx.scope === "organization") {
      const { workspace } = ctx;
      requireOrganizationPartnerManager(workspace);
      const orgEligibility = await checkOrganizationCommercialEligibility(workspace.organizationId, {
        verifyLiveStripe: false,
      });
      if (!orgEligibility.eligible) {
        return res.status(403).json({ error: orgEligibility.reason, code: orgEligibility.code });
      }
    } else {
      const personalEligibility = await checkPersonalAffiliateCommercialEligibility(ctx.userId, {
        includeAcademy: false,
        verifyLiveStripe: false,
      });
      if (!personalEligibility.enrollmentEligible) {
        return res.status(403).json({ error: personalEligibility.reason, code: personalEligibility.code });
      }
    }
    const { userId, account } = ctx;
    const { name, email } = req.body as { name?: string; email?: string };

    if (!name?.trim() || !email?.trim()) {
      return res.status(400).json({ error: "name and email are required" });
    }

    // Basic email format check
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(email.trim())) {
      return res.status(400).json({ error: "Invalid email address" });
    }

    // Verify sender is an active affiliate (deleted/disconnected accounts cannot send invites)
    if (!account?.rewardfulAffiliateId || !account?.rewardfulReferralUrl || account.rewardfulState !== "active") {
      return res.status(403).json({ error: "Active affiliate account required to send invitations" });
    }

    // Get sender name
    const [sender] = await db
      .select({ firstName: users.firstName, lastName: users.lastName })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);

    const fromName = [sender?.firstName, sender?.lastName].filter(Boolean).join(" ") || "A My Perfect Meals Affiliate";

    const sent = await sendAffiliateReferralInvite({
      to: email.trim(),
      toName: name.trim(),
      fromName,
      referralUrl: account.rewardfulReferralUrl,
    });

    if (!sent) {
      return res.status(502).json({ error: "Failed to send invitation email" });
    }

    return res.json({ ok: true });
  } catch (err: any) {
    console.error("[Affiliate] send-invite error:", err);
    return res.status(err?.status ?? 500).json({ error: err?.message ?? "Failed to send invitation", code: err?.code });
  }
});

// ─── POST /api/webhooks/rewardful ─────────────────────────────────────────────
// Registered separately in routes.ts — handler exported for reuse
export async function handleRewardfulWebhook(req: any, res: any) {
  try {
    const { event, object } = req.body ?? {};
    if (!event?.type || !object?.email) {
      return res.status(200).json({ received: true });
    }

    // HMAC verification is mandatory because this callback is intentionally
    // exempt from browser Origin checks.
    const webhookSecret = process.env.REWARDFUL_WEBHOOK_SECRET;
    if (!webhookSecret) {
      console.error("[Rewardful Webhook] REWARDFUL_WEBHOOK_SECRET is not configured");
      return res.status(503).json({ error: "Webhook verification unavailable" });
    }
    {
      const signature = req.headers["x-rewardful-signature"] as string | undefined;
      if (!signature) {
        console.warn("[Rewardful Webhook] Missing signature header");
        return res.status(401).json({ error: "Missing signature" });
      }
      const crypto = await import("crypto");
      const expected = crypto
        .createHmac("sha256", webhookSecret)
        .update(JSON.stringify(req.body))
        .digest("hex");
      if (signature !== expected) {
        console.warn("[Rewardful Webhook] Invalid signature");
        return res.status(401).json({ error: "Invalid signature" });
      }
    }

    const email = object.email as string;
    const newState = object.state as string | undefined;

    // Look up user by Rewardful affiliate ID or email
    const affiliateId = object.id as string;
    const [account] = await db
      .select()
      .from(userAffiliateAccounts)
      .where(eq(userAffiliateAccounts.rewardfulAffiliateId, affiliateId))
      .limit(1);

    if (!account) {
      console.log(`[Rewardful Webhook] ${event.type} for unknown affiliate — ignored`);
      return res.status(200).json({ received: true });
    }

    switch (event.type) {
      case "affiliate.created":
        // MPM triggered this — log only
        console.log(`[Rewardful Webhook] affiliate.created for userId=${account.userId}`);
        break;

      case "affiliate.updated": {
        const updatedFields: Record<string, unknown> = { updatedAt: new Date() };
        if (newState) updatedFields.rewardfulState = newState;
        const webhookUrl = (object as any).links?.[0]?.url as string | undefined;
        const webhookToken = (object as any).links?.[0]?.token as string | undefined;
        if (webhookUrl && !account.rewardfulReferralUrl) updatedFields.rewardfulReferralUrl = webhookUrl;
        if (webhookToken && !account.rewardfulReferralToken) updatedFields.rewardfulReferralToken = webhookToken;

        if (Object.keys(updatedFields).length > 1) {
          await db.update(userAffiliateAccounts)
            .set(updatedFields as any)
            .where(eq(userAffiliateAccounts.id, account.id));
          console.log(`[Rewardful Webhook] affiliate.updated userId=${account.userId} state→${newState}`);

          // When Rewardful confirms active, send the MPM activation email with referral link
          if (newState === "active" && !account.welcomeEmailSentAt) {
            const [affiliateUser] = await db
              .select({ email: users.email, firstName: users.firstName, lastName: users.lastName })
              .from(users)
              .where(eq(users.id, account.userId))
              .limit(1);

            if (affiliateUser?.email) {
              if (!emailServiceAvailable()) {
                console.warn(`[Rewardful Webhook] Email service not configured — welcome email skipped for userId=${account.userId}`);
              } else {
                const name = [affiliateUser.firstName, affiliateUser.lastName].filter(Boolean).join(" ") || "Affiliate";
                // Prefer the URL from the webhook payload (just saved to DB) over the stale account snapshot
                const emailReferralUrl = webhookUrl ?? account.rewardfulReferralUrl ?? "";
                const emailReferralToken = webhookToken ?? account.rewardfulReferralToken ?? "";
                // @ts-ignore
                (sendAffiliateWelcomeEmail as any)({
                  to: affiliateUser.email,
                  name,
                  referralUrl: emailReferralUrl,
                  referralToken: emailReferralToken,
                  track: account.affiliateTrack ?? "social_affiliate",
                }).then((sent: boolean) => {
                  if (sent) {
                    db.update(userAffiliateAccounts)
                      .set({ welcomeEmailSentAt: new Date(), updatedAt: new Date() })
                      .where(eq(userAffiliateAccounts.id, account.id))
                      .catch(() => {});
                  }
                }).catch((e: unknown) => console.error("[Rewardful Webhook] Welcome email failed:", e));
              }
            }
          }
        }
        break;
      }

      case "affiliate.deleted":
        await db.update(userAffiliateAccounts)
          .set({
            rewardfulState: "deleted",
            rewardfulAffiliateId: null,
            rewardfulReferralUrl: null,
            rewardfulReferralToken: null,
            updatedAt: new Date(),
          })
          .where(eq(userAffiliateAccounts.id, account.id));
        console.log(`[Rewardful Webhook] affiliate.deleted userId=${account.userId}`);
        break;

      default:
        console.log(`[Rewardful Webhook] unhandled event: ${event.type}`);
    }

    return res.status(200).json({ received: true });
  } catch (err) {
    console.error("[Rewardful Webhook] error:", err);
    return res.status(500).json({ error: "Webhook processing failed" });
  }
}

export default router;
