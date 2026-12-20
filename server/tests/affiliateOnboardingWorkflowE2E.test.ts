/**
 * Isolated end-to-end onboarding workflow verification for both
 * Organization Partner (50%/48m Founding) and Personal Affiliate (30%/24m Standard)
 * plus unapproved legacy 40%/60m commission guard.
 *
 * Uses isolated synthetic test users/organizations and mocked external Stripe /
 * Rewardful providers — zero real customer records or external API calls.
 */
import router from "../routes/affiliateRoutes";
import { db } from "../db";
import { getAcademyProgression } from "../services/academyProgression";
import { checkPersonalAffiliateCommercialEligibility } from "../services/personalAffiliateEligibility";
import { resolveActiveWorkspace } from "../services/organizationWorkspaceService";
import { resolveOrganizationPartnerLifecycle } from "../services/organizationPartnerRevenueService";
import {
  createOrganizationRewardfulAffiliate,
  createRewardfulAffiliate,
  getRewardfulCampaign,
  getRewardfulMagicLink,
} from "../services/rewardfulApi";
import { FOUNDING_ORGANIZATION_CAMPAIGN } from "../services/organizationRewardfulPolicy";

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
jest.mock("../middleware/requireAdmin", () => ({ requireAdmin: jest.fn() }));
jest.mock("../middleware/requireEmailService", () => ({
  requireEmailService: jest.fn(),
  emailServiceAvailable: jest.fn().mockReturnValue(false),
}));
jest.mock("../services/emailService", () => ({
  sendAffiliateReferralInvite: jest.fn().mockResolvedValue(true),
  sendRewardfulConnectionConfirmationEmail: jest.fn(),
}));
jest.mock("../services/academyProgression", () => ({
  getAcademyProgression: jest.fn(),
}));
jest.mock("../services/personalAffiliateEligibility", () => ({
  checkPersonalAffiliateCommercialEligibility: jest.fn(),
}));
jest.mock("../services/organizationCommercialEligibility", () => ({
  checkOrganizationCommercialEligibility: jest.fn(),
}));
jest.mock("../services/organizationWorkspaceService", () => ({
  resolveActiveWorkspace: jest.fn(),
  WorkspaceContextError: class extends Error {
    code = "NO_AUTHORIZED_WORKSPACE";
  },
}));
jest.mock("../services/organizationPartnerRevenueService", () => ({
  affiliateAccountScope: (id: string) => id,
  partnerRecordScope: (id: string) => id,
  ensureOrganizationPartnerRevenueShell: jest.fn(),
  resolveOrganizationPartnerLifecycle: jest.fn(),
}));
jest.mock("../services/affiliateAccessAuthorization", () => ({
  authorizeAffiliateCommercialAction: jest.fn().mockResolvedValue({
    authorized: true,
    code: "AUTHORIZED",
  }),
  getAuthorizedAffiliatePortalLink: jest.fn().mockResolvedValue("https://app.getrewardful.com/sso/isolated-test"),
}));
jest.mock("../services/rewardfulApi", () => ({
  createOrganizationRewardfulAffiliate: jest.fn(),
  createRewardfulAffiliate: jest.fn(),
  getRewardfulCampaign: jest.fn(),
  getRewardfulMagicLink: jest.fn(),
  getRewardfulAffiliateStatus: jest.fn(),
  validateRewardfulSsoUrl: jest.fn((u: string) => u),
  assertFoundingOrganizationCampaign: jest.fn(),
  assertStandardAffiliateCampaign: jest.fn(),
}));
jest.mock("../services/affiliateAgreementService", () => ({
  recordAffiliateAgreementAcceptance: jest.fn().mockResolvedValue({
    acceptanceId: "acc-test-1",
    documentType: "affiliate_partner_terms",
    version: "2026-10",
    acceptedAt: new Date("2026-12-20T00:00:00.000Z"),
  }),
}));

const mock = (v: unknown) => v as jest.Mock;

function routeHandler(routePath: string, method: "get" | "post") {
  const layer = (router as any).stack.find(
    (l: any) => l.route?.path === routePath && l.route?.methods?.[method],
  );
  if (!layer) throw new Error(`Route not found: ${method.toUpperCase()} ${routePath}`);
  return layer.route.stack.at(-1).handle;
}

function makeRes() {
  const res: any = {};
  res.statusCode = 200;
  res.status = jest.fn((code: number) => {
    res.statusCode = code;
    return res;
  });
  res.json = jest.fn((payload: unknown) => {
    res.body = payload;
    return res;
  });
  return res;
}

function makeSelectChain(rows: unknown[]) {
  return {
    from: jest.fn().mockReturnValue({
      where: jest.fn().mockReturnValue({
        limit: jest.fn().mockResolvedValue(rows),
        for: jest.fn().mockResolvedValue(rows),
      }),
    }),
  };
}

const completeProgression = {
  phase1: { complete: true, completed: 9, total: 9 },
  phase2: { complete: true, completed: 6, total: 6 },
  specialist: { eligible: true, complete: true },
  summary: { coreComplete: true },
};

describe("Isolated Partner & Affiliate onboarding E2E workflows", () => {
  const originalSecret = process.env.REWARDFUL_API_SECRET;
  const originalCampaign = process.env.REWARDFUL_CAMPAIGN_ID;

  beforeEach(() => {
    jest.clearAllMocks();
    process.env.REWARDFUL_API_SECRET = "test-rewardful-secret";
    process.env.REWARDFUL_CAMPAIGN_ID = "std-campaign-30-24";
    mock(getAcademyProgression).mockResolvedValue(completeProgression);
    mock(getRewardfulMagicLink).mockResolvedValue("https://app.getrewardful.com/sso/isolated-test");
  });

  afterAll(() => {
    process.env.REWARDFUL_API_SECRET = originalSecret;
    process.env.REWARDFUL_CAMPAIGN_ID = originalCampaign;
  });

  test("unapproved legacy 40%/60m partner_records row (not_activated, acceptedAt=null) stays pending_approval and never surfaces as verified", async () => {
    const orgId = "org-legacy-unapproved";
    mock(resolveActiveWorkspace).mockResolvedValue({
      organizationId: orgId,
      organizationName: "Isolated Legacy Clinic",
      organizationRole: "owner",
      organizationRelationshipType: "internal_staff",
    });
    mock(resolveOrganizationPartnerLifecycle).mockResolvedValue({
      state: "not_available",
      setupAvailable: false,
      reason: "stripe_verification_unavailable",
      commercialState: "paid",
    });

    const unactivatedAccount = {
      id: 9001,
      userId: "user-legacy-1",
      organizationId: orgId,
      affiliateTrack: "business_affiliate",
      requiredPhases: "phase_1_and_2",
      rewardfulAffiliateId: null,
      rewardfulState: "not_activated",
    };
    const legacyPartnerRow = {
      id: 9002,
      userId: "user-legacy-1",
      organizationId: orgId,
      partnerName: "Isolated Legacy Clinic",
      partnerTier: null,
      status: "not_activated",
      commissionRate: 40,
      commissionMonths: 60,
      customerDiscount: 10,
      acceptedAt: null,
      referralCampaignName: null,
      rewardfulAffiliateId: null,
    };

    mock(db.select)
      .mockReturnValueOnce(makeSelectChain([unactivatedAccount]))
      .mockReturnValueOnce(makeSelectChain([legacyPartnerRow]));

    const handler = routeHandler("/dashboard", "get");
    const req: any = {
      authUser: { id: "user-legacy-1" },
      query: { scope: "organization" },
      headers: {},
    };
    const res = makeRes();

    await handler(req, res);
    expect(res.statusCode).toBe(200);
    expect(res.body.commissionTermsStatus).toBe("pending_approval");
    expect(res.body.organizationRewardfulTerms).toBeNull();
  });

  test("genuinely accepted negotiated partner_records row (acceptedAt set) IS preserved as existing_negotiated", async () => {
    const orgId = "org-negotiated-accepted";
    mock(resolveActiveWorkspace).mockResolvedValue({
      organizationId: orgId,
      organizationName: "Negotiated Partner Org",
      organizationRole: "owner",
      organizationRelationshipType: "internal_staff",
    });
    mock(resolveOrganizationPartnerLifecycle).mockResolvedValue({
      state: "setup_available",
      setupAvailable: true,
      reason: "verified_paid_organization",
      commercialState: "paid",
    });

    const unactivatedAccount = {
      id: 9011,
      userId: "user-neg-1",
      organizationId: orgId,
      affiliateTrack: "business_affiliate",
      requiredPhases: "phase_1_and_2",
      rewardfulAffiliateId: null,
      rewardfulState: "not_activated",
    };
    const acceptedPartnerRow = {
      id: 9012,
      userId: "user-neg-1",
      organizationId: orgId,
      partnerName: "Negotiated Partner Org",
      partnerTier: null,
      status: "active",
      commissionRate: 40,
      commissionMonths: 60,
      customerDiscount: 10,
      acceptedAt: new Date("2026-09-01T00:00:00.000Z"),
      referralCampaignName: "Custom Enterprise Agreement",
      rewardfulAffiliateId: null,
    };

    mock(db.select)
      .mockReturnValueOnce(makeSelectChain([unactivatedAccount]))
      .mockReturnValueOnce(makeSelectChain([acceptedPartnerRow]));

    const handler = routeHandler("/dashboard", "get");
    const req: any = {
      authUser: { id: "user-neg-1" },
      query: { scope: "organization" },
      headers: {},
    };
    const res = makeRes();

    await handler(req, res);
    expect(res.statusCode).toBe(200);
    expect(res.body.commissionTermsStatus).toBe("existing_negotiated");
    expect(res.body.organizationRewardfulTerms).toEqual({
      name: "Custom Enterprise Agreement",
      commissionRate: 40,
      commissionMonths: 60,
    });
  });

  test("eligible Organization Partner completes Founding 50%/48m Rewardful setup end-to-end", async () => {
    const orgId = "org-founding-e2e";
    const userId = "user-founding-e2e";
    const workspace = {
      organizationId: orgId,
      organizationName: "Founding Clinic E2E",
      organizationRole: "owner",
      organizationRelationshipType: "internal_staff",
    };
    mock(resolveActiveWorkspace).mockResolvedValue(workspace);
    mock(resolveOrganizationPartnerLifecycle).mockResolvedValue({
      state: "setup_available",
      setupAvailable: true,
      reason: "verified_paid_organization",
      commercialState: "paid",
    });

    const orgAccount = {
      id: 9101,
      userId,
      organizationId: orgId,
      affiliateTrack: "business_affiliate",
      requiredPhases: "phase_1_and_2",
      rewardfulAffiliateId: null,
      rewardfulState: "not_activated",
    };
    const foundingPartner = {
      id: 9102,
      userId,
      organizationId: orgId,
      partnerName: "Founding Clinic E2E",
      partnerTier: "founding_partner",
      status: "not_activated",
      commissionRate: 50,
      commissionMonths: 48,
      referralCampaignName: FOUNDING_ORGANIZATION_CAMPAIGN.name,
      rewardfulAffiliateId: null,
    };

    mock(getRewardfulCampaign).mockResolvedValue({
      id: FOUNDING_ORGANIZATION_CAMPAIGN.id,
      name: FOUNDING_ORGANIZATION_CAMPAIGN.name,
      reward_type: "percent",
      commission_percent: 50,
      max_commission_period_months: 48,
    });
    mock(createOrganizationRewardfulAffiliate).mockResolvedValue({
      id: "rf-org-e2e-123",
      email: "owner@founding-e2e.test",
      state: "active",
      campaign: { id: FOUNDING_ORGANIZATION_CAMPAIGN.id },
      links: [{ url: "https://myperfectmeals.com/?via=founding-e2e", token: "founding-e2e" }],
    });

    // 1. Missing termsAccepted is rejected with 400 AFFILIATE_TERMS_REQUIRED
    mock(db.select)
      .mockReturnValueOnce(makeSelectChain([orgAccount]))
      .mockReturnValueOnce(makeSelectChain([foundingPartner]));
    const setupHandler = routeHandler("/organization/setup", "post");
    const badRes = makeRes();
    await setupHandler(
      {
        authUser: { id: userId },
        body: { contactName: "Jane Owner", email: "owner@founding-e2e.test" },
        headers: {},
      } as any,
      badRes,
    );
    expect(badRes.statusCode).toBe(400);
    expect(badRes.body.code).toBe("AFFILIATE_TERMS_REQUIRED");
    expect(createOrganizationRewardfulAffiliate).not.toHaveBeenCalled();

    // 2. Valid submission with termsAccepted: true claims, creates Rewardful affiliate, persists, returns active dashboard
    const activatedAccount = {
      ...orgAccount,
      rewardfulAffiliateId: "rf-org-e2e-123",
      rewardfulState: "active",
      rewardfulCampaignId: FOUNDING_ORGANIZATION_CAMPAIGN.id,
      rewardfulReferralUrl: "https://myperfectmeals.com/?via=founding-e2e",
      rewardfulReferralToken: "founding-e2e",
      activatedAt: new Date("2026-12-20T00:00:00.000Z"),
    };

    mock(db.select)
      .mockReturnValueOnce(makeSelectChain([orgAccount]))
      .mockReturnValue(makeSelectChain([foundingPartner]));

    const tx = {
      update: jest.fn().mockReturnValue({
        set: jest.fn().mockReturnValue({
          where: jest.fn().mockReturnValue({
            returning: jest.fn().mockResolvedValue([{ id: orgAccount.id }]),
          }),
        }),
      }),
      select: jest.fn().mockReturnValue(makeSelectChain([foundingPartner])),
      insert: jest.fn().mockReturnValue({
        values: jest.fn().mockResolvedValue(undefined),
      }),
    };
    mock(db.transaction)
      .mockImplementationOnce(async (fn: any) => fn(tx))
      .mockImplementationOnce(async (fn: any) => {
        const persistTx = {
          update: jest.fn().mockReturnValue({
            set: jest.fn().mockReturnValue({
              where: jest.fn().mockReturnValue({
                returning: jest.fn().mockResolvedValue([activatedAccount]),
              }),
            }),
          }),
          insert: jest.fn().mockReturnValue({
            values: jest.fn().mockResolvedValue(undefined),
          }),
        };
        return fn(persistTx);
      });
    mock(db.insert).mockReturnValue({
      values: jest.fn().mockResolvedValue(undefined),
    });

    const okRes = makeRes();
    await setupHandler(
      {
        authUser: { id: userId },
        body: {
          contactName: "Jane Owner",
          email: "owner@founding-e2e.test",
          termsAccepted: true,
        },
        headers: {},
      } as any,
      okRes,
    );

    expect(okRes.statusCode).toBe(201);
    expect(createOrganizationRewardfulAffiliate).toHaveBeenCalledWith({
      firstName: "Jane",
      lastName: "Owner",
      email: "owner@founding-e2e.test",
      campaignId: FOUNDING_ORGANIZATION_CAMPAIGN.id,
    });
    expect(okRes.body.hasLinkedRewardful).toBe(true);
    expect(okRes.body.isActive).toBe(true);
    expect(okRes.body.rewardfulReferralUrl).toBe("https://myperfectmeals.com/?via=founding-e2e");
  });

  test("eligible Personal Affiliate completes Standard 30%/24m Rewardful activation end-to-end", async () => {
    const userId = "user-personal-e2e";
    mock(checkPersonalAffiliateCommercialEligibility).mockResolvedValue({
      eligible: true,
      enrollmentEligible: true,
      activationEligible: true,
      academyComplete: true,
      academyProgression: completeProgression,
      requiresTermsAcceptance: true,
      code: "ELIGIBLE",
      reason: "verified_paid_personal_subscription",
    });
    mock(getRewardfulCampaign).mockResolvedValue({
      id: "std-campaign-30-24",
      name: "My Perfect Meals Affiliate Program",
      reward_type: "percent",
      commission_percent: 30,
      max_commission_period_months: 24,
    });
    mock(createRewardfulAffiliate).mockResolvedValue({
      id: "rf-personal-e2e-456",
      email: "pro@isolated-e2e.test",
      state: "active",
      campaign: { id: "std-campaign-30-24" },
      links: [{ url: "https://myperfectmeals.com/?via=personal-e2e", token: "personal-e2e" }],
    });

    const activateHandler = routeHandler("/personal/activate", "post");

    // 1. Missing termsAccepted is rejected with 400 AFFILIATE_TERMS_REQUIRED
    const badRes = makeRes();
    await activateHandler(
      { authUser: { id: userId }, body: {}, headers: {} } as any,
      badRes,
    );
    expect(badRes.statusCode).toBe(400);
    expect(badRes.body.code).toBe("AFFILIATE_TERMS_REQUIRED");
    expect(createRewardfulAffiliate).not.toHaveBeenCalled();

    // 2. Valid submission with termsAccepted: true activates personal affiliate on standard 30%/24m campaign
    const existingAccount = {
      id: 9201,
      userId,
      organizationId: null,
      affiliateTrack: "social_affiliate",
      requiredPhases: "phase_1_and_2",
      rewardfulAffiliateId: null,
      rewardfulState: "not_activated",
    };
    const activatedAccount = {
      ...existingAccount,
      rewardfulAffiliateId: "rf-personal-e2e-456",
      rewardfulState: "active",
      rewardfulCampaignId: "std-campaign-30-24",
      rewardfulReferralUrl: "https://myperfectmeals.com/?via=personal-e2e",
      rewardfulReferralToken: "personal-e2e",
      activatedAt: new Date("2026-12-20T00:00:00.000Z"),
    };

    mock(db.select).mockReturnValueOnce(
      makeSelectChain([{ email: "pro@isolated-e2e.test", firstName: "Alex", lastName: "Creator" }]),
    );
    mock(db.transaction)
      .mockImplementationOnce(async (fn: any) => {
        const claimTx = {
          execute: jest.fn().mockResolvedValue(undefined),
          select: jest.fn().mockReturnValue(makeSelectChain([existingAccount])),
          update: jest.fn().mockReturnValue({
            set: jest.fn().mockReturnValue({
              where: jest.fn().mockReturnValue({
                returning: jest.fn().mockResolvedValue([{ ...existingAccount, rewardfulState: "setup_in_progress" }]),
              }),
            }),
          }),
          insert: jest.fn().mockReturnValue({
            values: jest.fn().mockResolvedValue(undefined),
          }),
        };
        return fn(claimTx);
      })
      .mockImplementationOnce(async (fn: any) => {
        const persistTx = {
          update: jest.fn().mockReturnValue({
            set: jest.fn().mockReturnValue({
              where: jest.fn().mockReturnValue({
                returning: jest.fn().mockResolvedValue([activatedAccount]),
              }),
            }),
          }),
          insert: jest.fn().mockReturnValue({
            values: jest.fn().mockResolvedValue(undefined),
          }),
        };
        return fn(persistTx);
      });
    mock(db.insert).mockReturnValue({
      values: jest.fn().mockResolvedValue(undefined),
    });

    const okRes = makeRes();
    await activateHandler(
      { authUser: { id: userId }, body: { termsAccepted: true }, headers: {} } as any,
      okRes,
    );

    expect(okRes.statusCode).toBe(201);
    expect(createRewardfulAffiliate).toHaveBeenCalledWith({
      firstName: "Alex",
      lastName: "Creator",
      email: "pro@isolated-e2e.test",
      campaignId: "std-campaign-30-24",
    });
    expect(okRes.body.hasLinkedRewardful).toBe(true);
    expect(okRes.body.isActive).toBe(true);
    expect(okRes.body.rewardfulReferralUrl).toBe("https://myperfectmeals.com/?via=personal-e2e");
  });
});
