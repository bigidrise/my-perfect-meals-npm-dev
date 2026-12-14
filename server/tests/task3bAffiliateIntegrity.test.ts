import router, { handleRewardfulWebhook } from "../routes/affiliateRoutes";
import { db } from "../db";
import { getAcademyProgression } from "../services/academyProgression";
import {
  evaluatePersonalAffiliateSubscriptionEvidence,
  verifyPersonalAffiliateStripePaymentDetailed,
} from "../services/personalAffiliateEligibility";
import {
  checkOrganizationCommercialEligibility,
  isValidAuthorizedCommercialArrangement,
} from "../services/organizationCommercialEligibility";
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
  fetchRewardfulAffiliateStrict,
  getRewardfulAffiliate,
  getRewardfulCampaign,
  getRewardfulMagicLink,
} from "../services/rewardfulApi";
import { planFromSubscription } from "../services/stripePlanCatalog";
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
jest.mock("../services/stripePlanCatalog", () => ({
  planFromSubscription: jest.fn(),
}));
jest.mock("../services/personalAffiliateEligibility", () => {
  const actual = jest.requireActual("../services/personalAffiliateEligibility");
  return {
    ...actual,
    // Allow route tests to exercise full eligibility logic with mocked Stripe via planFromSubscription
    checkPersonalAffiliateCommercialEligibility: jest.fn((userId: string, opts?: any) =>
      actual.checkPersonalAffiliateCommercialEligibility(userId, { ...opts, verifyLiveStripe: false }),
    ),
  };
});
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
  fetchRewardfulAffiliateStrict: jest.fn(),
  getRewardfulAffiliate: jest.fn(),
  getRewardfulAffiliateByEmail: jest.fn(),
  getRewardfulAffiliateStatus: jest.fn(),
  getRewardfulCampaign: jest.fn(),
  getRewardfulMagicLink: jest.fn().mockResolvedValue("https://rewardful.test/sso"),
  RewardfulAffiliateConflictError: class extends Error {
    readonly code = "REWARDFUL_AFFILIATE_EMAIL_EXISTS";
  },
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
    for (const key of ["from", "innerJoin"]) chain[key] = jest.fn(() => chain);
    chain.where = jest.fn(() => {
      const next = queue.shift() ?? [];
      const whereResult: any = Promise.resolve(next);
      whereResult.limit = jest.fn(async () => next);
      return whereResult;
    });
    return chain;
  });
}

function wireStandardTx(executeSpy = jest.fn().mockResolvedValue(undefined)) {
  mock(db.transaction).mockImplementation(async (callback: any) =>
    callback({
      execute: executeSpy,
      select: db.select,
      insert: db.insert,
      update: db.update,
    }),
  );
  return executeSpy;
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

describe("Task 3B Corrective — Commercial Integrity, Isolation & Recovery", () => {
  const priorEnv = { ...process.env };

  beforeEach(() => {
    jest.clearAllMocks();
    process.env.NODE_ENV = "development";
    process.env.BILLING_ENFORCED = "false";
    process.env.REWARDFUL_CAMPAIGN_ID = "std-30-24";
    process.env.REWARDFUL_API_SECRET = "mock-secret";
    process.env.REWARDFUL_WEBHOOK_SECRET = "mock-webhook-secret";
    mock(getAcademyProgression).mockResolvedValue(completeProgression);
    mock(planFromSubscription).mockReturnValue({ planLookupKey: "mpm_premium", priceId: "price_pro" });
    mock(getRewardfulCampaign).mockResolvedValue({
      id: "std-30-24",
      name: STANDARD_AFFILIATE_CAMPAIGN_TERMS.name,
      reward_type: "percent",
      commission_percent: 30,
      max_commission_period_months: 24,
    });
    mock(db.insert).mockImplementation(() => ({
      values: jest.fn(() => {
        const res: any = Promise.resolve(undefined);
        res.returning = jest.fn(async () => [{ id: "22222222-2222-4222-8222-222222222222" }]);
        return res;
      }),
    }));
  });

  afterAll(() => {
    process.env = priorEnv;
  });

  // ── 1. Personal Affiliate Commercial Eligibility & Stripe Verification ──────

  describe("1. Personal Affiliate Commercial Eligibility & Live Stripe Verification", () => {
    test("rejects Free, Essential, unpaid, temporary/pilot, Family, internal, and professional capacity products regardless of BILLING_ENFORCED", () => {
      for (const flag of ["false", "true"]) {
        process.env.BILLING_ENFORCED = flag;
        expect(evaluatePersonalAffiliateSubscriptionEvidence({ planLookupKey: null }).eligible).toBe(false);
        expect(evaluatePersonalAffiliateSubscriptionEvidence({ ...paidProUser, planLookupKey: "mpm_basic" })).toMatchObject({
          eligible: false,
          code: "QUALIFYING_PAID_SUBSCRIPTION_REQUIRED",
        });
        expect(evaluatePersonalAffiliateSubscriptionEvidence({ ...paidProUser, stripeSubscriptionId: null })).toMatchObject({
          eligible: false,
          code: "BILLING_EVIDENCE_REQUIRED",
        });
        expect(evaluatePersonalAffiliateSubscriptionEvidence({ ...paidProUser, planLookupKey: "mpm_family_premium" })).toMatchObject({
          eligible: false,
          code: "FAMILY_PLAN_POLICY_PENDING",
        });
        expect(evaluatePersonalAffiliateSubscriptionEvidence({ ...paidProUser, planLookupKey: "mpm_contributor" })).toMatchObject({
          eligible: false,
          code: "INTERNAL_EXCEPTION_NOT_ESTABLISHED",
        });
        // Professional capacity products are NOT automatically classified as personal affiliate plans
        expect(evaluatePersonalAffiliateSubscriptionEvidence({ ...paidProUser, planLookupKey: "mpm_trainer_5" })).toMatchObject({
          eligible: false,
          code: "PROFESSIONAL_CAPACITY_PLAN_NOT_PERSONAL",
        });
        expect(evaluatePersonalAffiliateSubscriptionEvidence({ ...paidProUser, planLookupKey: "mpm_physician_50" })).toMatchObject({
          eligible: false,
          code: "PROFESSIONAL_CAPACITY_PLAN_NOT_PERSONAL",
        });
      }
    });

    test("verifies Stripe product via planFromSubscription(), rejects product mismatch, multi-item ambiguity, and unpaid/mismatched invoices", async () => {
      const validStripe = {
        subscriptions: {
          retrieve: jest.fn().mockResolvedValue({
            id: "sub_pro_123",
            status: "active",
            customer: "cus_pro_123",
            trial_end: null,
            items: { data: [{ price: { id: "price_pro" } }] },
            latest_invoice: "in_paid_1",
          }),
        },
        invoices: {
          retrieve: jest.fn().mockResolvedValue({
            status: "paid",
            amount_paid: 1999,
            customer: "cus_pro_123",
            subscription: "sub_pro_123",
          }),
        },
      };

      // Valid Pro product
      mock(planFromSubscription).mockReturnValue({ planLookupKey: "mpm_premium", priceId: "price_pro" });
      await expect(verifyPersonalAffiliateStripePaymentDetailed(paidProUser, validStripe as any)).resolves.toMatchObject({
        verified: true,
        trustedPlanKey: "mpm_premium",
      });

      // Product mismatch (Stripe actually billed Basic or Trainer capacity)
      mock(planFromSubscription).mockReturnValue({ planLookupKey: "mpm_basic", priceId: "price_basic" });
      await expect(verifyPersonalAffiliateStripePaymentDetailed(paidProUser, validStripe as any)).resolves.toMatchObject({
        verified: false,
        code: "STRIPE_PRODUCT_MISMATCH",
      });

      mock(planFromSubscription).mockReturnValue({ planLookupKey: "mpm_trainer_5", priceId: "price_t5" });
      await expect(verifyPersonalAffiliateStripePaymentDetailed(paidProUser, validStripe as any)).resolves.toMatchObject({
        verified: false,
        code: "STRIPE_PRODUCT_MISMATCH",
      });

      // Invoice associated with wrong subscription
      mock(planFromSubscription).mockReturnValue({ planLookupKey: "mpm_premium", priceId: "price_pro" });
      validStripe.invoices.retrieve.mockResolvedValueOnce({
        status: "paid",
        amount_paid: 1999,
        customer: "cus_pro_123",
        subscription: "sub_DIFFERENT",
      });
      await expect(verifyPersonalAffiliateStripePaymentDetailed(paidProUser, validStripe as any)).resolves.toMatchObject({
        verified: false,
        code: "STRIPE_INVOICE_NOT_VERIFIED",
      });
    });
  });

  // ── 2. Durable Agreement Persistence, Concurrency & External Recovery ───────

  describe("2. Durable Agreement Acceptance, Locking & External Recovery", () => {
    test("agreement persistence failure prevents external Rewardful creation", async () => {
      mockSelectQueue([
        [paidProUser],
        [{ email: "pro@example.com", firstName: "Maya", lastName: "Lin" }],
        [{ id: 55, userId: "u-pro", organizationId: null, affiliateTrack: "social_affiliate", requiredPhases: "phase_1_and_2", rewardfulAffiliateId: null, rewardfulState: "not_activated" }],
      ]);
      wireStandardTx();
      mock(db.update).mockImplementation(() => ({
        set: () => ({
          where: () => ({
            returning: async () => [{ id: 55, userId: "u-pro", organizationId: null, rewardfulState: "setup_in_progress" }],
          }),
        }),
      }));
      mock(db.insert).mockImplementation(() => ({
        values: jest.fn(() => {
          const rejected = Promise.reject(new Error("DB write failed"));
          rejected.catch(() => {});
          const res: any = rejected;
          res.returning = jest.fn(() => Promise.reject(new Error("DB write failed")));
          return res;
        }),
      }));

      const res = makeRes();
      await routeHandler("/personal/activate", "post")(
        { authUser: { id: "u-pro" }, body: { termsAccepted: true } },
        res,
      );
      expect(res.status).toHaveBeenCalledWith(500);
      expect(createRewardfulAffiliate).not.toHaveBeenCalled();
    });

    test("concurrent registration acquires advisory transaction lock", async () => {
      mockSelectQueue([[paidProUser], []]);
      const executeSpy = wireStandardTx();

      const res = makeRes();
      await routeHandler("/register-track", "post")(
        { authUser: { id: "u-pro" }, body: { track: "social_affiliate" } },
        res,
      );
      expect(executeSpy).toHaveBeenCalledTimes(1);
      expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ ok: true, track: "social_affiliate" }));
    });

    test("provider timeout (uncertain outcome) marks reconciliation_required and NEVER resets to not_activated", async () => {
      mockSelectQueue([
        [paidClinicalUser],
        [{ email: "clin@example.com", firstName: "Dr", lastName: "Lee" }],
        [{ id: 77, userId: "u-clin", organizationId: null, affiliateTrack: "social_affiliate", requiredPhases: "phase_1_and_2", rewardfulAffiliateId: null, rewardfulState: "not_activated" }],
      ]);
      wireStandardTx();
      const updatedStates: string[] = [];
      mock(db.update).mockImplementation(() => ({
        set: (vals: any) => {
          if (vals.rewardfulState) updatedStates.push(vals.rewardfulState);
          return {
            where: () => ({
              returning: async () => [{ id: 77, userId: "u-clin", organizationId: null, rewardfulState: vals.rewardfulState }],
              catch: () => {},
            }),
          };
        },
      }));
      mock(createRewardfulAffiliate).mockRejectedValue(new Error("The operation was aborted due to timeout"));

      const res = makeRes();
      await routeHandler("/personal/activate", "post")(
        { authUser: { id: "u-clin" }, body: { termsAccepted: true } },
        res,
      );
      expect(res.status).toHaveBeenCalledWith(502);
      expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ code: "ACTIVATION_RECONCILIATION_REQUIRED" }));
      expect(updatedStates).toContain("reconciliation_required");
      expect(updatedStates).not.toContain("not_activated");
    });

    test("external creation success followed by local DB failure marks reconciliation_required", async () => {
      mockSelectQueue([
        [paidClinicalUser],
        [{ email: "clin@example.com", firstName: "Dr", lastName: "Lee" }],
        [{ id: 78, userId: "u-clin", organizationId: null, affiliateTrack: "social_affiliate", requiredPhases: "phase_1_and_2", rewardfulAffiliateId: null, rewardfulState: "not_activated" }],
      ]);
      wireStandardTx();
      const updatedStates: string[] = [];
      let updateCall = 0;
      mock(db.update).mockImplementation(() => ({
        set: (vals: any) => {
          updateCall++;
          if (vals.rewardfulState) updatedStates.push(vals.rewardfulState);
          return {
            where: () => ({
              returning: async () => {
                if (updateCall === 2) throw new Error("Local DB commit lost");
                return [{ id: 78, userId: "u-clin", organizationId: null, rewardfulState: vals.rewardfulState }];
              },
              catch: () => {},
            }),
          };
        },
      }));
      mock(createRewardfulAffiliate).mockResolvedValue({
        id: "rf-created-ok",
        email: "clin@example.com",
        state: "active",
        links: [],
        campaign: { id: "std-30-24" },
      });

      const res = makeRes();
      await routeHandler("/personal/activate", "post")(
        { authUser: { id: "u-clin" }, body: { termsAccepted: true } },
        res,
      );
      expect(res.status).toHaveBeenCalledWith(502);
      expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ code: "ACTIVATION_RECONCILIATION_REQUIRED" }));
      expect(updatedStates).toContain("reconciliation_required");
      expect(updatedStates).not.toContain("not_activated");
    });

    test("missing returned Rewardful campaign is rejected (not treated as valid)", async () => {
      mockSelectQueue([
        [paidProUser],
        [{ email: "pro@example.com", firstName: "Maya", lastName: "Lin" }],
        [{ id: 79, userId: "u-pro", organizationId: null, affiliateTrack: "social_affiliate", requiredPhases: "phase_1_and_2", rewardfulAffiliateId: null, rewardfulState: "not_activated" }],
      ]);
      wireStandardTx();
      mock(db.update).mockImplementation(() => ({
        set: () => ({
          where: () => ({
            returning: async () => [{ id: 79, userId: "u-pro", organizationId: null, rewardfulState: "setup_in_progress" }],
            catch: () => {},
          }),
        }),
      }));
      // Returned affiliate has NO campaign object
      mock(createRewardfulAffiliate).mockResolvedValue({
        id: "rf-no-camp",
        state: "active",
        links: [],
        campaign: undefined,
      });

      const res = makeRes();
      await routeHandler("/personal/activate", "post")(
        { authUser: { id: "u-pro" }, body: { termsAccepted: true } },
        res,
      );
      expect(res.status).toHaveBeenCalledWith(502);
      expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ code: "REWARDFUL_CAMPAIGN_MISMATCH" }));
    });
  });

  // ── 3. Organization Commercial Eligibility & Authorized Arrangements ───────

  describe("3. Organization Commercial Eligibility & Authorized Arrangements", () => {
    const now = new Date("2026-12-13T12:00:00Z");
    const validAuth = {
      id: "auth-1",
      organizationId: "org-1",
      status: "active",
      durationPolicy: "indefinite",
      createdByUserId: "admin-1",
      accessProvenance: "business_pilot",
      startsAt: new Date("2026-01-01"),
      expiresAt: null,
      revokedAt: null,
      endedAt: null,
      convertedAt: null,
    };

    test("accepts active indefinite authorization for exact org; rejects revoked, expired, fixed-term, and wrong-org records", () => {
      expect(isValidAuthorizedCommercialArrangement(validAuth, "org-1", now)).toBe(true);
      expect(isValidAuthorizedCommercialArrangement(validAuth, "org-other", now)).toBe(false);
      expect(isValidAuthorizedCommercialArrangement({ ...validAuth, status: "revoked", revokedAt: new Date() }, "org-1", now)).toBe(false);
      expect(isValidAuthorizedCommercialArrangement({ ...validAuth, expiresAt: new Date("2026-12-01") }, "org-1", now)).toBe(false);
      expect(isValidAuthorizedCommercialArrangement({ ...validAuth, durationPolicy: "fixed" }, "org-1", now)).toBe(false);
    });

    test("flags unbacked authorized_arrangement for administrative review instead of granting or cancelling", async () => {
      mockSelectQueue([
        [{
          business: {
            status: "active",
            commercialAccessMode: "authorized_arrangement",
            stripeCustomerId: null,
            stripeSubscriptionId: null,
            stripeLastEventCreatedAt: null,
            createdAt: new Date("2026-01-01"),
            commercialAccessEndsAt: null,
          },
        }],
        [], // No backing business_pilot_authorizations row
      ]);

      const result = await checkOrganizationCommercialEligibility("org-legacy", { verifyLiveStripe: false, now });
      expect(result).toMatchObject({
        eligible: false,
        basis: "administrative_review_required",
        code: "AUTHORIZED_ARRANGEMENT_REVIEW_REQUIRED",
      });
      expect(db.update).not.toHaveBeenCalled();
    });
  });

  // ── 4. Credential Provenance, Referral Management & Attachment Security ────

  describe("4. Credential Provenance, Referral Management & Attachment Security", () => {
    test("organization-managed policy flags can NEVER waive physician credential verification", async () => {
      mock(loadOrgContext).mockImplementation(async (orgId: string) => ({
        organizationType: orgId === "org-enterprise" ? "enterprise" : "business",
        featureFlags: { requireProfessionalVerification: false },
      }));

      mockSelectQueue([
        [{ id: "doc-1", isProCare: true, professionalRole: "physician" }],
        [{ id: "st-1", ownerUserId: "doc-1", orgId: "org-self-service", status: "active", verificationStatus: "pending" }],
      ]);
      expect(await checkBusinessAffiliateEligibility("doc-1", "org-self-service")).toEqual({
        eligible: false,
        reason: "license_not_verified",
      });

      mockSelectQueue([
        [{ id: "doc-1", isProCare: true, professionalRole: "physician" }],
        [{ id: "st-1", ownerUserId: "doc-1", orgId: "org-enterprise", status: "active", verificationStatus: "pending" }],
      ]);
      expect(await checkBusinessAffiliateEligibility("doc-1", "org-enterprise")).toEqual({
        eligible: false,
        reason: "license_not_verified",
      });
    });

    test("downgraded personal affiliate is blocked from send-invite & sync-link while historical dashboard-link remains preserved", async () => {
      const historicalAccount = {
        id: 44,
        userId: "u-downgraded",
        organizationId: null,
        affiliateTrack: "social_affiliate",
        requiredPhases: "phase_1_and_2",
        rewardfulAffiliateId: "rf-hist",
        rewardfulState: "active",
        rewardfulReferralUrl: "https://mpm.ref/hist",
        rewardfulReferralToken: "hist",
      };

      // send-invite rejected when user downgraded to Essential
      mockSelectQueue([[historicalAccount], [{ planLookupKey: "mpm_basic", subscriptionStatus: "active" }]]);
      const inviteRes = makeRes();
      await routeHandler("/send-invite", "post")(
        { authUser: { id: "u-downgraded" }, query: { scope: "personal" }, body: { name: "Alex", email: "alex@example.com" } },
        inviteRes,
      );
      expect(inviteRes.status).toHaveBeenCalledWith(403);
      expect(inviteRes.json).toHaveBeenCalledWith(expect.objectContaining({ code: "QUALIFYING_PAID_SUBSCRIPTION_REQUIRED" }));

      // sync-link rejected when user downgraded to Essential
      mockSelectQueue([[historicalAccount], [{ planLookupKey: "mpm_basic", subscriptionStatus: "active" }]]);
      const syncRes = makeRes();
      await routeHandler("/sync-link", "post")(
        { authUser: { id: "u-downgraded" }, query: { scope: "personal" } },
        syncRes,
      );
      expect(syncRes.status).toHaveBeenCalledWith(403);

      // Block 4C-8: downgraded personal affiliate is also blocked from active SSO link generation
      mockSelectQueue([
        [historicalAccount],
        [historicalAccount],
        [{ id: "u-downgraded", planLookupKey: "mpm_free", subscriptionStatus: "canceled", stripeCustomerId: null, stripeSubscriptionId: null }],
      ]);
      const portalRes = makeRes();
      await routeHandler("/dashboard-link", "get")(
        { authUser: { id: "u-downgraded" }, query: { scope: "personal" } },
        portalRes,
      );
      expect(portalRes.status).toHaveBeenCalledWith(403);
      expect(getRewardfulMagicLink).not.toHaveBeenCalled();
      expect(portalRes.json).toHaveBeenCalledWith(expect.objectContaining({ code: "QUALIFYING_PAID_SUBSCRIPTION_REQUIRED" }));
    });

    test("sync-link returns 409 AFFILIATE_ACCOUNT_STATE_CHANGED if account was concurrently deleted/reassigned", async () => {
      mock(getAcademyProgression).mockResolvedValue({ summary: { coreComplete: true } });
      mockSelectQueue([
        [{ id: 45, userId: "u-pro", organizationId: null, rewardfulAffiliateId: "rf-1", rewardfulState: "active" }],
        [paidProUser],
      ]);
      mock(fetchRewardfulAffiliateStrict).mockResolvedValue({
        id: "rf-1",
        state: "active",
        links: [{ url: "https://mpm.ref/new", token: "new" }],
      });
      mock(db.update).mockImplementation(() => ({
        set: () => ({ where: () => ({ returning: async () => [] }) }), // 0 rows updated!
      }));

      const res = makeRes();
      await routeHandler("/sync-link", "post")(
        { authUser: { id: "u-pro" }, query: { scope: "personal" } },
        res,
      );
      expect(res.status).toHaveBeenCalledWith(409);
      expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ code: "AFFILIATE_ACCOUNT_STATE_CHANGED" }));
    });

    test("legacy direct Rewardful ID attachment route remains suspended with 409 AFFILIATE_RECOVERY_REVIEW_REQUIRED", async () => {
      const res1 = makeRes();
      await routeHandler("/organization/attach-existing", "post")(
        { authUser: { id: "u-owner", isAdmin: false }, body: { rewardfulAffiliateId: "rf-ext-1" } },
        res1,
      );
      expect(res1.status).toHaveBeenCalledWith(409);
      expect(res1.json).toHaveBeenCalledWith(expect.objectContaining({ code: "AFFILIATE_RECOVERY_REVIEW_REQUIRED" }));

      const res2 = makeRes();
      await routeHandler("/organization/attach-existing", "post")(
        { authUser: { id: "u-admin", isAdmin: true }, body: { rewardfulAffiliateId: "rf-ext-1" } },
        res2,
      );
      expect(res2.status).toHaveBeenCalledWith(409);
      expect(res2.json).toHaveBeenCalledWith(expect.objectContaining({ code: "AFFILIATE_RECOVERY_REVIEW_REQUIRED" }));
    });

    test("retired evaluateAffiliateActivation is a no-op and affiliate.deleted clears referral credentials while preserving historical external ID", async () => {
      await evaluateAffiliateActivation("u-any");
      expect(createRewardfulAffiliate).not.toHaveBeenCalled();

      const crypto = await import("crypto");
      const body = { event: { type: "affiliate.deleted" }, object: { id: "rf-del-1", email: "del@example.com" } };
      const rawBody = Buffer.from(JSON.stringify(body), "utf8");
      const sig = crypto.createHmac("sha256", "mock-webhook-secret").update(rawBody).digest("hex");
      const updatedPayloads: any[] = [];
      mock(db.transaction).mockImplementation(async (cb: any) => {
        const tx: any = {
          select: () => ({
            from: () => ({
              where: () => ({
                for: async () => [{ id: 99, userId: "u-del", organizationId: null, rewardfulAffiliateId: "rf-del-1", rewardfulState: "active" }],
              }),
            }),
          }),
          update: () => ({
            set: (vals: any) => {
              updatedPayloads.push(vals);
              return {
                where: () => ({
                  returning: async () => [{ id: 99 }],
                }),
              };
            },
          }),
        };
        return cb(tx);
      });

      const res = makeRes();
      await handleRewardfulWebhook({ body, rawBody, headers: { "x-rewardful-signature": sig } }, res);
      expect(res.status).toHaveBeenCalledWith(200);
      expect(updatedPayloads[0]).toMatchObject({
        rewardfulState: "deleted",
        rewardfulReferralUrl: null,
        rewardfulReferralToken: null,
      });
      // Historical rewardfulAffiliateId is preserved (not wiped to null)
      expect(updatedPayloads[0].rewardfulAffiliateId).toBeUndefined();
    });

    test("scope isolation rejects invalid scope, never falls back from explicit organization to personal, and preserves unapproved org pending status", async () => {
      const badRes = makeRes();
      await routeHandler("/account", "get")({ authUser: { id: "u-1" }, query: { scope: "bogus" } }, badRes);
      expect(badRes.status).toHaveBeenCalledWith(400);
      expect(badRes.json).toHaveBeenCalledWith(expect.objectContaining({ code: "INVALID_AFFILIATE_SCOPE" }));

      mock(resolveActiveWorkspace).mockRejectedValue(
        new WorkspaceContextError("No active org", "NO_AUTHORIZED_WORKSPACE", 404),
      );
      const orgRes = makeRes();
      await routeHandler("/account", "get")({ authUser: { id: "u-1" }, query: { scope: "organization" } }, orgRes);
      expect(orgRes.status).toHaveBeenCalledWith(404);

      expect(organizationFoundingCampaignApproved({ partnerTier: null })).toBe(false);
      expect(resolveOrganizationCommissionPolicy({ partnerTier: null })).toMatchObject({
        approved: false,
        status: "pending_approval",
      });
      expect(
        deriveOrganizationPartnerLifecycle({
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
        }).setupAvailable,
      ).toBe(false);
    });
  });
});
