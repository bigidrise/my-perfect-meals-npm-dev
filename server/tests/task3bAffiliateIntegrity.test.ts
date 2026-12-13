import router, { handleRewardfulWebhook } from "../routes/affiliateRoutes";
import { db } from "../db";
import { getAcademyProgression } from "../services/academyProgression";
import {
  evaluatePersonalAffiliateSubscriptionEvidence,
  verifyPersonalAffiliateStripePayment,
} from "../services/personalAffiliateEligibility";
import { evaluateAffiliateActivation } from "../services/affiliateActivation";
import { checkBusinessAffiliateEligibility } from "../services/affiliateEligibility";
import {
  FOUNDING_ORGANIZATION_CAMPAIGN,
  STANDARD_AFFILIATE_CAMPAIGN_TERMS,
  organizationFoundingCampaignApproved,
  resolveOrganizationCommissionPolicy,
} from "../services/organizationRewardfulPolicy";
import {
  deriveOrganizationPartnerLifecycle,
  ensureOrganizationPartnerRevenueShell,
  resolveOrganizationPartnerLifecycle,
} from "../services/organizationPartnerRevenueService";
import {
  resolveActiveWorkspace,
  WorkspaceContextError,
} from "../services/organizationWorkspaceService";
import {
  createOrganizationRewardfulAffiliate,
  createRewardfulAffiliate,
  getRewardfulAffiliate,
  getRewardfulCampaign,
  getRewardfulMagicLink,
} from "../services/rewardfulApi";
import { loadOrgContext } from "../lib/orgContext";

jest.mock("../db", () => ({
  db: {
    select: jest.fn(),
    insert: jest.fn(),
    update: jest.fn(),
    transaction: jest.fn(),
  },
}));
jest.mock("../middleware/requireAuth", () => ({ requireAuth: jest.fn() }));
jest.mock("../middleware/requireProAccess", () => ({ requireProAccess: jest.fn() }));
jest.mock("../middleware/requireEmailService", () => ({
  requireEmailService: jest.fn(),
  emailServiceAvailable: jest.fn().mockReturnValue(false),
}));
jest.mock("../services/emailService", () => ({
  sendAffiliateReferralInvite: jest.fn().mockResolvedValue(true),
  sendRewardfulConnectionConfirmationEmail: jest.fn().mockResolvedValue(true),
}));
jest.mock("../services/academyProgression", () => ({ getAcademyProgression: jest.fn() }));
jest.mock("../services/organizationWorkspaceService", () => {
  const actual = jest.requireActual("../services/organizationWorkspaceService");
  return {
    ...actual,
    resolveActiveWorkspace: jest.fn(),
  };
});
jest.mock("../services/organizationPartnerRevenueService", () => {
  const actual = jest.requireActual("../services/organizationPartnerRevenueService");
  return {
    ...actual,
    ensureOrganizationPartnerRevenueShell: jest.fn(actual.ensureOrganizationPartnerRevenueShell),
    resolveOrganizationPartnerLifecycle: jest.fn(),
  };
});
jest.mock("../services/rewardfulApi", () => ({
  createOrganizationRewardfulAffiliate: jest.fn(),
  createRewardfulAffiliate: jest.fn(),
  getRewardfulAffiliate: jest.fn(),
  getRewardfulAffiliateByEmail: jest.fn(),
  getRewardfulAffiliateStatus: jest.fn(),
  getRewardfulCampaign: jest.fn(),
  getRewardfulMagicLink: jest.fn().mockResolvedValue("https://rewardful.test/sso"),
  RewardfulAffiliateConflictError: class extends Error {},
}));
jest.mock("../lib/orgContext", () => ({
  loadOrgContext: jest.fn(),
}));

const mock = (value: unknown) => value as jest.Mock;

function routeHandler(routePath: string, method: "get" | "post") {
  const layer = (router as any).stack.find(
    (l: any) => l.route?.path === routePath && l.route?.methods?.[method],
  );
  if (!layer) throw new Error(`Route not found: ${method.toUpperCase()} ${routePath}`);
  return layer.route.stack.at(-1).handle;
}

function makeRes() {
  const res: any = {};
  res.status = jest.fn(() => res);
  res.json = jest.fn(() => res);
  return res;
}

function mockSelectQueue(rows: unknown[][]) {
  const queue = [...rows];
  mock(db.select).mockImplementation(() => {
    const chain: any = {};
    for (const key of ["from", "innerJoin", "where"]) chain[key] = jest.fn(() => chain);
    chain.limit = jest.fn(async () => queue.shift() ?? []);
    return chain;
  });
}

const completeProgression = {
  phase1: { complete: true, completed: 9, total: 9 },
  phase2: { complete: true, completed: 6, total: 6 },
  specialist: { eligible: true, complete: true },
  proCare: { eligible: false, complete: false, optional: true },
  summary: { coreComplete: true, allCertificationsComplete: true },
  nextStep: { kind: "view_specialist", route: "/business-center/affiliate", label: "Activate" },
};

const paidProUser = {
  planLookupKey: "mpm_premium",
  subscriptionStatus: "active",
  stripeCustomerId: "cus_pro_123",
  stripeSubscriptionId: "sub_pro_123",
};

const paidClinicalUser = {
  planLookupKey: "mpm_ultimate",
  subscriptionStatus: "active",
  stripeCustomerId: "cus_clin_123",
  stripeSubscriptionId: "sub_clin_123",
};

describe("Task 3B — Affiliate Eligibility, Account Isolation & Commission Integrity", () => {
  const priorEnv = { ...process.env };

  beforeEach(() => {
    jest.clearAllMocks();
    process.env.NODE_ENV = "development";
    process.env.BILLING_ENFORCED = "false";
    process.env.REWARDFUL_CAMPAIGN_ID = "std-30-24";
    process.env.REWARDFUL_API_SECRET = "mock-secret";
    process.env.REWARDFUL_WEBHOOK_SECRET = "mock-webhook-secret";
    mock(getAcademyProgression).mockResolvedValue(completeProgression);
    mock(getRewardfulCampaign).mockResolvedValue({
      id: "std-30-24",
      name: STANDARD_AFFILIATE_CAMPAIGN_TERMS.name,
      reward_type: "percent",
      commission_percent: 30,
      max_commission_period_months: 24,
    });
  });

  afterAll(() => {
    process.env = priorEnv;
  });

  // ── 1. Personal Affiliate Commercial Eligibility ─────────────────────────────

  describe("1. Personal Affiliate Commercial Eligibility", () => {
    test("denies Free and Essential users even when BILLING_ENFORCED=false", async () => {
      process.env.BILLING_ENFORCED = "false";
      expect(evaluatePersonalAffiliateSubscriptionEvidence({ planLookupKey: null })).toMatchObject({
        eligible: false,
        code: "QUALIFYING_PAID_SUBSCRIPTION_REQUIRED",
      });
      expect(evaluatePersonalAffiliateSubscriptionEvidence({
        planLookupKey: "mpm_free",
        subscriptionStatus: "active",
        stripeCustomerId: "cus_1",
        stripeSubscriptionId: "sub_1",
      })).toMatchObject({ eligible: false, code: "QUALIFYING_PAID_SUBSCRIPTION_REQUIRED" });
      expect(evaluatePersonalAffiliateSubscriptionEvidence({
        planLookupKey: "mpm_basic",
        subscriptionStatus: "active",
        stripeCustomerId: "cus_1",
        stripeSubscriptionId: "sub_1",
      })).toMatchObject({ eligible: false, code: "QUALIFYING_PAID_SUBSCRIPTION_REQUIRED" });

      // Route-level enforcement on POST /personal/activate
      mockSelectQueue([[{ planLookupKey: "mpm_basic", subscriptionStatus: "active", stripeCustomerId: "cus_1", stripeSubscriptionId: "sub_1" }]]);
      const res = makeRes();
      await routeHandler("/personal/activate", "post")(
        { authUser: { id: "u-essential", accessTier: "PAID_FULL" }, body: { termsAccepted: true } },
        res,
      );
      expect(res.status).toHaveBeenCalledWith(403);
      expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ code: "QUALIFYING_PAID_SUBSCRIPTION_REQUIRED" }));
      expect(createRewardfulAffiliate).not.toHaveBeenCalled();
    });

    test("qualifies verified paid Pro and Clinical subscriptions", async () => {
      expect(evaluatePersonalAffiliateSubscriptionEvidence(paidProUser)).toMatchObject({
        eligible: true,
        tier: "pro",
      });
      expect(evaluatePersonalAffiliateSubscriptionEvidence(paidClinicalUser)).toMatchObject({
        eligible: true,
        tier: "clinical",
      });

      const stripeMock = {
        subscriptions: {
          retrieve: jest.fn().mockResolvedValue({
            status: "active",
            customer: "cus_pro_123",
            trial_end: null,
            latest_invoice: "in_paid_1",
          }),
        },
        invoices: {
          retrieve: jest.fn().mockResolvedValue({ status: "paid", amount_paid: 1999 }),
        },
      };
      await expect(verifyPersonalAffiliateStripePayment(paidProUser, stripeMock as any)).resolves.toBe(true);
    });

    test("temporary, pilot, sponsored, Family, and internal special-access users do NOT automatically qualify", () => {
      // Pilot / temporary / sponsored without Stripe customer & subscription IDs
      expect(evaluatePersonalAffiliateSubscriptionEvidence({
        planLookupKey: "mpm_premium",
        subscriptionStatus: "active",
        stripeCustomerId: null,
        stripeSubscriptionId: null,
      })).toMatchObject({ eligible: false, code: "BILLING_EVIDENCE_REQUIRED" });

      // Paid Family plan is unresolved policy — not silently granted
      expect(evaluatePersonalAffiliateSubscriptionEvidence({
        planLookupKey: "mpm_family_premium",
        subscriptionStatus: "active",
        stripeCustomerId: "cus_fam_1",
        stripeSubscriptionId: "sub_fam_1",
      })).toMatchObject({ eligible: false, code: "FAMILY_PLAN_POLICY_PENDING" });

      // Internal contributor / special access — not silently granted
      expect(evaluatePersonalAffiliateSubscriptionEvidence({
        planLookupKey: "mpm_contributor",
        subscriptionStatus: "active",
        stripeCustomerId: "cus_int_1",
        stripeSubscriptionId: "sub_int_1",
      })).toMatchObject({ eligible: false, code: "INTERNAL_EXCEPTION_NOT_ESTABLISHED" });
    });

    test("distinguishes enrollment eligibility from activation eligibility on GET /eligibility", async () => {
      mock(resolveActiveWorkspace).mockRejectedValue(
        new WorkspaceContextError("No active workspace", "NO_AUTHORIZED_WORKSPACE", 404),
      );
      mock(getAcademyProgression).mockResolvedValue({
        ...completeProgression,
        phase2: { complete: false, completed: 1, total: 6 },
        summary: { coreComplete: false, allCertificationsComplete: false },
      });
      mockSelectQueue([[paidProUser], [null]]);

      const res = makeRes();
      await routeHandler("/eligibility", "get")({ authUser: { id: "u-pro" }, query: {} }, res);
      expect(res.json).toHaveBeenCalledWith(expect.objectContaining({
        social: expect.objectContaining({
          eligible: true,
          enrollmentEligible: true,
          activationEligible: false,
          academyComplete: false,
          code: "ACADEMY_INCOMPLETE",
        }),
      }));
    });
  });

  // ── 2. Canonical Academy & Personal Activation Integrity ───────────────────

  describe("2. Personal Activation Integrity & Retired Auto-Activation", () => {
    test("retired evaluateAffiliateActivation never calls Rewardful or mutates DB", async () => {
      await evaluateAffiliateActivation("u-any");
      expect(createRewardfulAffiliate).not.toHaveBeenCalled();
      expect(db.update).not.toHaveBeenCalled();
      expect(db.insert).not.toHaveBeenCalled();
    });

    test("denies missing terms acceptance before any DB or Rewardful calls", async () => {
      const res = makeRes();
      await routeHandler("/personal/activate", "post")(
        { authUser: { id: "u-pro" }, body: { termsAccepted: false } },
        res,
      );
      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ code: "AFFILIATE_TERMS_REQUIRED" }));
      expect(createRewardfulAffiliate).not.toHaveBeenCalled();
    });

    test("rejects mismatched Rewardful campaign returned by provider and resets claim", async () => {
      mockSelectQueue([
        [paidClinicalUser],
        [{ id: 77, userId: "u-clin", organizationId: null, affiliateTrack: "social_affiliate", requiredPhases: "phase_1_and_2", rewardfulAffiliateId: null, rewardfulState: "not_activated" }],
        [{ email: "clin@example.com", firstName: "Dr", lastName: "Lee" }],
      ]);
      const updateStates: any[] = [];
      mock(db.update).mockImplementation(() => ({
        set: (vals: any) => {
          updateStates.push(vals);
          return {
            where: () => ({
              returning: async () => [{ id: 77 }],
              catch: () => {},
            }),
          };
        },
      }));
      mock(createRewardfulAffiliate).mockResolvedValue({
        id: "rf-wrong",
        state: "active",
        links: [],
        campaign: { id: "wrong-50-campaign" },
      });

      const res = makeRes();
      await routeHandler("/personal/activate", "post")(
        { authUser: { id: "u-clin" }, body: { termsAccepted: true } },
        res,
      );
      expect(res.status).toHaveBeenCalledWith(502);
      expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ code: "REWARDFUL_CAMPAIGN_MISMATCH" }));
      // Claim was reset back to not_activated
      expect(updateStates.some((u) => u.rewardfulState === "not_activated")).toBe(true);
    });

    test("protects against duplicate / concurrent personal activation", async () => {
      mockSelectQueue([
        [paidProUser],
        [{ id: 88, userId: "u-pro", organizationId: null, affiliateTrack: "social_affiliate", requiredPhases: "phase_1_and_2", rewardfulAffiliateId: null, rewardfulState: "setup_in_progress" }],
        [{ email: "pro@example.com", firstName: "Sam", lastName: "Kim" }],
      ]);
      // Atomic claim returns empty because row is already setup_in_progress
      mock(db.update).mockImplementation(() => ({
        set: () => ({ where: () => ({ returning: async () => [] }) }),
      }));

      const res = makeRes();
      await routeHandler("/personal/activate", "post")(
        { authUser: { id: "u-pro" }, body: { termsAccepted: true } },
        res,
      );
      expect(res.status).toHaveBeenCalledWith(409);
      expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ code: "PERSONAL_AFFILIATE_ACTIVATION_IN_PROGRESS" }));
      expect(createRewardfulAffiliate).not.toHaveBeenCalled();
    });
  });

  // ── 3. Personal & Organization Account Isolation ───────────────────────────

  describe("3. Personal & Organization Account Isolation", () => {
    test("rejects invalid scope with 400 INVALID_AFFILIATE_SCOPE", async () => {
      const res = makeRes();
      await routeHandler("/account", "get")(
        { authUser: { id: "u-1" }, query: { scope: "invalid_scope" } },
        res,
      );
      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ code: "INVALID_AFFILIATE_SCOPE" }));
    });

    test("explicit scope=organization NEVER falls back to personal account", async () => {
      mock(resolveActiveWorkspace).mockRejectedValue(
        new WorkspaceContextError("No active org", "NO_AUTHORIZED_WORKSPACE", 404),
      );
      const res = makeRes();
      await routeHandler("/account", "get")(
        { authUser: { id: "u-personal-only" }, query: { scope: "organization" } },
        res,
      );
      expect(res.status).toHaveBeenCalledWith(404);
      expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ code: "NO_AUTHORIZED_WORKSPACE" }));
    });

    test("read-only organization requests NEVER provision shells and redact credentials for non-managers", async () => {
      mock(resolveActiveWorkspace).mockResolvedValue({
        organizationId: "org-1",
        organizationName: "Clinic One",
        organizationRole: "member",
        organizationRelationshipType: "internal_staff",
        locationId: "loc-1",
        locationName: "Main",
        locationRole: "member",
        autoSelected: true,
      });
      mock(resolveOrganizationPartnerLifecycle).mockResolvedValue({
        state: "active",
        setupAvailable: true,
        reason: "rewardful_active",
        commercialState: null,
      });
      mockSelectQueue([
        [{
          id: 9,
          userId: "owner-1",
          organizationId: "org-1",
          affiliateTrack: "business_affiliate",
          requiredPhases: "phase_1_and_2",
          rewardfulAffiliateId: "rf-org-1",
          rewardfulState: "active",
          rewardfulReferralUrl: "https://mpm.ref/secret-org",
          rewardfulReferralToken: "secret-tok",
          rewardfulCampaignId: "legacy-camp",
        }],
        [{ commissionRate: 40, commissionMonths: 60, referralCampaignName: "Legacy 40% Partner" }],
      ]);

      const res = makeRes();
      await routeHandler("/dashboard", "get")(
        { authUser: { id: "u-staff" }, query: { scope: "organization" } },
        res,
      );
      expect(ensureOrganizationPartnerRevenueShell).not.toHaveBeenCalled();
      expect(res.json).toHaveBeenCalledWith(expect.objectContaining({
        scope: "organization",
        canManage: false,
        rewardfulReferralUrl: null,
        rewardfulReferralToken: null,
        commissionTermsStatus: "existing_negotiated",
        organizationRewardfulTerms: expect.objectContaining({ commissionRate: 40, commissionMonths: 60 }),
      }));

      // Unauthorized member is blocked from management actions (send-invite, dashboard-link)
      const inviteRes = makeRes();
      await routeHandler("/send-invite", "post")(
        { authUser: { id: "u-staff" }, query: { scope: "organization" }, body: { name: "Alex", email: "alex@example.com" } },
        inviteRes,
      );
      expect(inviteRes.status).toHaveBeenCalledWith(403);
    });
  });

  // ── 4. Organization Commission Policy & Payment Evidence ───────────────────

  describe("4. Organization Commission Policy & Payment Evidence", () => {
    test("never auto-approves founding campaign in Development; requires explicit founding_partner in Dev & Prod", () => {
      for (const env of ["development", "production"]) {
        process.env.NODE_ENV = env;
        expect(organizationFoundingCampaignApproved(null)).toBe(false);
        expect(organizationFoundingCampaignApproved({ partnerTier: null })).toBe(false);
        expect(organizationFoundingCampaignApproved({ partnerTier: "standard" })).toBe(false);
        expect(organizationFoundingCampaignApproved({ partnerTier: "founding_partner" })).toBe(true);

        expect(resolveOrganizationCommissionPolicy({ partnerTier: null })).toMatchObject({
          approved: false,
          status: "pending_approval",
          campaignId: null,
          terms: null,
        });
        expect(resolveOrganizationCommissionPolicy({ partnerTier: "founding_partner" })).toMatchObject({
          approved: true,
          status: "approved_founding",
          campaignId: FOUNDING_ORGANIZATION_CAMPAIGN.id,
        });
      }
    });

    test("unapproved organization setup is blocked with COMMISSION_TERMS_PENDING_APPROVAL", async () => {
      mock(resolveActiveWorkspace).mockResolvedValue({
        organizationId: "org-unapproved",
        organizationName: "New Clinic",
        organizationRole: "owner",
        organizationRelationshipType: "internal_staff",
        locationId: "loc-1",
        locationName: "Main",
        locationRole: "owner",
        autoSelected: true,
      });
      mock(resolveOrganizationPartnerLifecycle).mockResolvedValue({
        state: "setup_available",
        setupAvailable: true,
        reason: "organization_paid_activation",
        commercialState: "commercially_active",
      });
      mock(ensureOrganizationPartnerRevenueShell).mockResolvedValue(undefined);
      mockSelectQueue([
        [{ id: 12, organizationId: "org-unapproved", rewardfulAffiliateId: null, rewardfulState: "not_activated" }],
        [{ organizationId: "org-unapproved", partnerTier: null, rewardfulAffiliateId: null }],
      ]);

      const res = makeRes();
      await routeHandler("/organization/setup", "post")(
        { authUser: { id: "u-owner" }, body: { contactName: "Jane Doe", email: "clinic@example.com" } },
        res,
      );
      expect(res.status).toHaveBeenCalledWith(403);
      expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ code: "COMMISSION_TERMS_PENDING_APPROVAL" }));
      expect(createOrganizationRewardfulAffiliate).not.toHaveBeenCalled();
    });

    test("new organization revenue shell stores null commission terms (pending_approval), never unapproved 40%/50%", async () => {
      const inserted: any[] = [];
      const fakeExecutor = {
        insert: () => ({
          values: (vals: any) => {
            inserted.push(vals);
            return { onConflictDoNothing: async () => {} };
          },
        }),
      };
      const actualService = jest.requireActual("../services/organizationPartnerRevenueService");
      await actualService.ensureOrganizationPartnerRevenueShell(fakeExecutor, {
        userId: "owner-1",
        organizationId: "org-new",
        organizationName: "New Practice",
      });
      expect(inserted[1]).toMatchObject({
        organizationId: "org-new",
        commissionRate: null,
        commissionMonths: null,
        status: "pending_approval",
      });
    });

    test("expired unpaid pilot never qualifies an organization for commercial activation", () => {
      process.env.NODE_ENV = "production";
      delete process.env.ORGANIZATION_PAID_CONTINUATION_ENABLED;
      const result = deriveOrganizationPartnerLifecycle({
        rewardfulAffiliateId: null,
        rewardfulState: "not_activated",
        business: {
          status: "active",
          commercialAccessMode: "onboarding_pilot",
          commercialAccessStartedAt: new Date("2026-01-01"),
          commercialAccessEndsAt: new Date("2026-01-31"),
          stripeCustomerId: null,
          stripeSubscriptionId: null,
          stripeLastEventCreatedAt: null,
          createdAt: new Date("2026-01-01"),
        },
        now: new Date("2026-03-01"),
      });
      expect(result.setupAvailable).toBe(false);
    });
  });

  // ── 5. Cross-Organization Credential Exception Isolation ───────────────────

  describe("5. Cross-Organization Credential Exception Isolation", () => {
    test("waiver in Org A does NOT waive physician verification in Org B or outside an org", async () => {
      mock(loadOrgContext).mockImplementation(async (orgId: string) => ({
        featureFlags: {
          requireProfessionalVerification: orgId === "org-a" ? false : true,
        },
      }));

      // Unverified physician in Org B → denied
      mockSelectQueue([
        [{ id: "doc-1", isProCare: true, professionalRole: "physician" }],
        [{ id: "studio-1", ownerUserId: "doc-1", status: "active", verificationStatus: "pending" }],
      ]);
      expect(await checkBusinessAffiliateEligibility("doc-1", "org-b")).toEqual({
        eligible: false,
        reason: "license_not_verified",
      });

      // Same physician with no org specified → fails closed (denied)
      mockSelectQueue([
        [{ id: "doc-1", isProCare: true, professionalRole: "physician" }],
        [{ id: "studio-1", ownerUserId: "doc-1", status: "active", verificationStatus: "pending" }],
      ]);
      expect(await checkBusinessAffiliateEligibility("doc-1", null)).toEqual({
        eligible: false,
        reason: "license_not_verified",
      });

      // Same physician in Org A where waiver is explicitly set → allowed for Org A only
      mockSelectQueue([
        [{ id: "doc-1", isProCare: true, professionalRole: "physician" }],
        [{ id: "studio-1", ownerUserId: "doc-1", status: "active", verificationStatus: "pending" }],
      ]);
      expect(await checkBusinessAffiliateEligibility("doc-1", "org-a")).toEqual({ eligible: true });
    });
  });

  // ── 6. Rewardful Attachment Security & Historical Access ───────────────────

  describe("6. Rewardful Attachment Security & Historical / Deleted Access", () => {
    test("blocks attaching another user's personal Rewardful account to an organization", async () => {
      mock(resolveActiveWorkspace).mockResolvedValue({
        organizationId: "org-1",
        organizationName: "Org 1",
        organizationRole: "owner",
        organizationRelationshipType: "internal_staff",
        locationId: "loc-1",
        locationName: "Main",
        locationRole: "owner",
        autoSelected: true,
      });
      mock(ensureOrganizationPartnerRevenueShell).mockResolvedValue(undefined);
      mock(resolveOrganizationPartnerLifecycle).mockResolvedValue({
        state: "setup_available",
        setupAvailable: true,
        reason: "organization_paid_activation",
        commercialState: "commercially_active",
      });
      mockSelectQueue([
        [{ id: 20, organizationId: "org-1", rewardfulAffiliateId: null, rewardfulState: "not_activated" }],
        [{ userId: "other-personal-user", organizationId: null }], // Personal account owns rf-personal-99!
      ]);

      const res = makeRes();
      await routeHandler("/organization/attach-existing", "post")(
        { authUser: { id: "u-owner", isAdmin: false }, body: { rewardfulAffiliateId: "rf-personal-99" } },
        res,
      );
      expect(res.status).toHaveBeenCalledWith(409);
      expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ code: "REWARDFUL_AFFILIATE_ALREADY_ASSIGNED" }));
    });

    test("blocks attaching an unverified Rewardful affiliate ID when email ownership does not match", async () => {
      mock(resolveActiveWorkspace).mockResolvedValue({
        organizationId: "org-1",
        organizationName: "Org 1",
        organizationRole: "owner",
        organizationRelationshipType: "internal_staff",
        locationId: "loc-1",
        locationName: "Main",
        locationRole: "owner",
        autoSelected: true,
      });
      mock(ensureOrganizationPartnerRevenueShell).mockResolvedValue(undefined);
      mock(resolveOrganizationPartnerLifecycle).mockResolvedValue({
        state: "setup_available",
        setupAvailable: true,
        reason: "organization_paid_activation",
        commercialState: "commercially_active",
      });
      mock(getRewardfulAffiliate).mockResolvedValue({
        id: "rf-stranger",
        email: "stranger@otherclinic.com",
        state: "active",
        links: [],
      });
      mockSelectQueue([
        [{ id: 20, organizationId: "org-1", rewardfulAffiliateId: null, rewardfulState: "not_activated" }],
        [], // not yet in DB
        [{ email: "owner@myclinic.com" }],
        [{ contactEmail: "billing@myclinic.com" }],
      ]);

      const res = makeRes();
      await routeHandler("/organization/attach-existing", "post")(
        { authUser: { id: "u-owner", isAdmin: false }, body: { rewardfulAffiliateId: "rf-stranger" } },
        res,
      );
      expect(res.status).toHaveBeenCalledWith(403);
      expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ code: "REWARDFUL_OWNERSHIP_VERIFICATION_REQUIRED" }));
    });

    test("preserves historical personal affiliate account & portal access even after subscription change", async () => {
      mockSelectQueue([
        [{
          id: 44,
          userId: "u-former-pro",
          organizationId: null,
          affiliateTrack: "social_affiliate",
          requiredPhases: "phase_1_and_2",
          rewardfulAffiliateId: "rf-historical",
          rewardfulState: "active",
          rewardfulReferralUrl: "https://mpm.ref/hist",
          rewardfulReferralToken: "hist",
        }],
      ]);

      const res = makeRes();
      await routeHandler("/dashboard-link", "get")(
        { authUser: { id: "u-former-pro", accessTier: "FREE" }, query: { scope: "personal" } },
        res,
      );
      expect(res.json).toHaveBeenCalledWith({ url: "https://rewardful.test/sso" });
      expect(getRewardfulMagicLink).toHaveBeenCalledWith("rf-historical");
    });

    test("affiliate.deleted webhook clears stale referral URL and token so deleted accounts cannot appear active", async () => {
      const crypto = await import("crypto");
      const body = { event: { type: "affiliate.deleted" }, object: { id: "rf-del-1", email: "del@example.com" } };
      const sig = crypto.createHmac("sha256", "mock-webhook-secret").update(JSON.stringify(body)).digest("hex");

      mockSelectQueue([[{ id: 99, userId: "u-del", rewardfulAffiliateId: "rf-del-1" }]]);
      const updatedPayloads: any[] = [];
      mock(db.update).mockImplementation(() => ({
        set: (vals: any) => {
          updatedPayloads.push(vals);
          return { where: async () => {} };
        },
      }));

      const res = makeRes();
      await handleRewardfulWebhook({ body, headers: { "x-rewardful-signature": sig } }, res);
      expect(res.status).toHaveBeenCalledWith(200);
      expect(updatedPayloads[0]).toMatchObject({
        rewardfulState: "deleted",
        rewardfulAffiliateId: null,
        rewardfulReferralUrl: null,
        rewardfulReferralToken: null,
      });
    });
  });
});
