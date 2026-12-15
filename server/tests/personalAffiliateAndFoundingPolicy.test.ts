import fs from "fs";
import path from "path";
import router from "../routes/affiliateRoutes";
import { db } from "../db";
import { getAcademyProgression } from "../services/academyProgression";
import {
  createRewardfulAffiliate,
  getRewardfulCampaign,
  getRewardfulMagicLink,
} from "../services/rewardfulApi";
import {
  FOUNDING_ORGANIZATION_CAMPAIGN,
  STANDARD_AFFILIATE_CAMPAIGN_TERMS,
  assertStandardAffiliateCampaign,
  isFounderApprovedFoundingPartner,
  organizationFoundingCampaignApproved,
  organizationRewardfulCampaignId,
} from "../services/organizationRewardfulPolicy";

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
  emailServiceAvailable: jest.fn(),
}));
jest.mock("../services/emailService", () => ({
  sendAffiliateReferralInvite: jest.fn(),
  sendRewardfulConnectionConfirmationEmail: jest.fn(),
}));
jest.mock("../services/affiliateEligibility", () => ({ checkBusinessAffiliateEligibility: jest.fn() }));
jest.mock("../services/personalAffiliateEligibility", () => {
  const actual = jest.requireActual("../services/personalAffiliateEligibility");
  return {
    ...actual,
    verifyPersonalAffiliateStripePaymentDetailed: jest.fn().mockResolvedValue({ verified: true, trustedPlanKey: "mpm_premium" }),
    checkPersonalAffiliateCommercialEligibility: jest.fn(async (userId: string, opts?: any) =>
      actual.checkPersonalAffiliateCommercialEligibility(userId, { ...opts, verifyLiveStripe: false }),
    ),
  };
});
jest.mock("../services/academyProgression", () => ({ getAcademyProgression: jest.fn() }));
jest.mock("../services/organizationWorkspaceService", () => ({
  resolveActiveWorkspace: jest.fn().mockRejectedValue(new Error("No active workspace")),
}));
jest.mock("../services/organizationPartnerRevenueService", () => ({
  affiliateAccountScope: (id: string) => id,
  partnerRecordScope: (id: string) => id,
  ensureOrganizationPartnerRevenueShell: jest.fn(),
  resolveOrganizationPartnerLifecycle: jest.fn(),
}));
jest.mock("../services/rewardfulApi", () => ({
  createOrganizationRewardfulAffiliate: jest.fn(),
  createRewardfulAffiliate: jest.fn(),
  getRewardfulCampaign: jest.fn(),
  getRewardfulMagicLink: jest.fn().mockResolvedValue("https://rewardful.test/sso"),
  RewardfulAffiliateConflictError: class extends Error {},
}));

const mock = (value: unknown) => value as jest.Mock;
const root = process.cwd();
const read = (file: string) => fs.readFileSync(path.join(root, file), "utf8");

function routeLayer(routePath: string, method: "get" | "post") {
  return (router as any).stack.find(
    (layer: any) => layer.route?.path === routePath && layer.route?.methods?.[method],
  );
}

describe("Standard Affiliate & Creator pathway (30% / 24 months) and Founder-Approved 50% / 48-month policy", () => {
  const priorEnv = process.env.NODE_ENV;
  const priorCampaign = process.env.REWARDFUL_CAMPAIGN_ID;
  let secretWasAbsent = false;

  beforeAll(() => {
    secretWasAbsent = !process.env.REWARDFUL_API_SECRET;
    if (secretWasAbsent) process.env.REWARDFUL_API_SECRET = "mock-secret";
  });

  afterAll(() => {
    process.env.NODE_ENV = priorEnv;
    if (priorCampaign === undefined) delete process.env.REWARDFUL_CAMPAIGN_ID;
    else process.env.REWARDFUL_CAMPAIGN_ID = priorCampaign;
    if (secretWasAbsent) delete process.env.REWARDFUL_API_SECRET;
  });

  beforeEach(() => {
    jest.clearAllMocks();
    process.env.NODE_ENV = "development";
    process.env.REWARDFUL_CAMPAIGN_ID = "standard-30-campaign";
  });

  test("register-track enforces requireAuth (scope-specific commercial gates) and personal/activate enforces requireProAccess", () => {
    const registerLayer = routeLayer("/register-track", "post");
    const activateLayer = routeLayer("/personal/activate", "post");
    expect(registerLayer.route.stack.length).toBeGreaterThanOrEqual(2);
    expect(activateLayer.route.stack.length).toBeGreaterThanOrEqual(3);
    const routesSrc = read("server/routes/affiliateRoutes.ts");
    expect(routesSrc).toContain('router.post("/register-track", requireAuth,');
    expect(routesSrc).toContain('router.post("/personal/activate", requireAuth, requireProAccess,');
  });

  test("individual social_affiliate registers without an Organization or ProCare and does not duplicate", async () => {
    const insertedValues: unknown[] = [];
    let existingRow: any = null;
    const paidUserRow = {
      planLookupKey: "mpm_premium",
      subscriptionStatus: "active",
      stripeCustomerId: "cus_creator_1",
      stripeSubscriptionId: "sub_creator_1",
    };
    let selectCount = 0;
    mock(db.select).mockImplementation(() => {
      const idx = selectCount++;
      const chain: any = {
        from: () => chain,
        where: () => chain,
        limit: async () => (idx % 2 === 0 ? [paidUserRow] : existingRow ? [existingRow] : []),
      };
      return chain;
    });
    mock(db.transaction).mockImplementation(async (callback: any) =>
      callback({
        execute: jest.fn().mockResolvedValue(undefined),
        select: db.select,
        insert: db.insert,
        update: db.update,
      }),
    );
    mock(db.insert).mockImplementation(() => ({
      values: (vals: unknown) => {
        insertedValues.push(vals);
        existingRow = { id: 101, ...(vals as any) };
        return Promise.resolve();
      },
    }));

    const handler = routeLayer("/register-track", "post").route.stack.at(-1).handle;
    const res1: any = { status: jest.fn(() => res1), json: jest.fn(() => res1) };
    await handler({ authUser: { id: "creator-1" }, body: { track: "social_affiliate" } }, res1);
    expect(res1.json).toHaveBeenCalledWith({
      ok: true,
      track: "social_affiliate",
      requiredPhases: "phase_1_and_2",
    });
    expect(insertedValues).toHaveLength(1);
    expect(insertedValues[0]).toMatchObject({
      userId: "creator-1",
      organizationId: null,
      affiliateTrack: "social_affiliate",
      requiredPhases: "phase_1_and_2",
    });

    // Second registration (e.g. after adding ProCare) reuses existing personal row without duplicating
    const res2: any = { status: jest.fn(() => res2), json: jest.fn(() => res2) };
    await handler({ authUser: { id: "creator-1" }, body: { track: "social_affiliate" } }, res2);
    expect(insertedValues).toHaveLength(1);
    expect(res2.json).toHaveBeenCalledWith(expect.objectContaining({
      ok: true,
      track: "social_affiliate",
      note: "already_registered",
    }));
  });

  test("personal/activate blocks incomplete Academy (Phase 1 + Phase 2 required, ProCare optional)", async () => {
    mock(db.select).mockImplementation(() => {
      const chain: any = {
        from: () => chain,
        where: () => chain,
        limit: async () => [{
          planLookupKey: "mpm_premium",
          subscriptionStatus: "active",
          stripeCustomerId: "cus_creator_1",
          stripeSubscriptionId: "sub_creator_1",
        }],
      };
      return chain;
    });
    mock(getAcademyProgression).mockResolvedValue({
      phase1: { complete: true, completed: 9, total: 9 },
      phase2: { complete: false, completed: 2, total: 6 },
      specialist: { eligible: false, complete: false },
      proCare: { eligible: false, complete: false, optional: true },
      summary: { coreComplete: false, allCertificationsComplete: false },
      nextStep: { kind: "continue_marketing", route: "/business-center/affiliate/marketing/certification", label: "Continue" },
    });

    const handler = routeLayer("/personal/activate", "post").route.stack.at(-1).handle;
    const res: any = { status: jest.fn(() => res), json: jest.fn(() => res) };
    await handler({ authUser: { id: "creator-1" }, body: { termsAccepted: true } }, res);
    expect(res.status).toHaveBeenCalledWith(403);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ code: "ACADEMY_INCOMPLETE" }));
    expect(createRewardfulAffiliate).not.toHaveBeenCalled();
  });

  test("personal/activate creates 30% / 24-month Rewardful affiliate once Phase 1 + Phase 2 are complete", async () => {
    mock(getAcademyProgression).mockResolvedValue({
      phase1: { complete: true, completed: 9, total: 9 },
      phase2: { complete: true, completed: 6, total: 6 },
      specialist: { eligible: true, complete: true },
      proCare: { eligible: false, complete: false, optional: true },
      summary: { coreComplete: true, allCertificationsComplete: true },
      nextStep: { kind: "view_specialist", route: "/business-center/affiliate/marketing/certification/view", label: "View" },
    });

    const selections = [
      [{ planLookupKey: "mpm_premium", subscriptionStatus: "active", stripeCustomerId: "cus_creator_1", stripeSubscriptionId: "sub_creator_1" }],
      [{ email: "creator@example.com", firstName: "Maya", lastName: "Lin" }],
      [{ id: 55, userId: "creator-1", organizationId: null, affiliateTrack: "social_affiliate", requiredPhases: "phase_1_and_2", rewardfulAffiliateId: null, rewardfulState: "not_activated" }],
      [{ id: 55, userId: "creator-1", organizationId: null, rewardfulAffiliateId: "rf-creator-1", rewardfulState: "active", rewardfulCampaignId: "standard-30-campaign", rewardfulReferralUrl: "https://myperfectmeals.com/?via=maya", rewardfulReferralToken: "maya" }],
      [{ id: "creator-1", planLookupKey: "mpm_premium", subscriptionStatus: "active", stripeCustomerId: "cus_creator_1", stripeSubscriptionId: "sub_creator_1" }],
      [{ id: 55, userId: "creator-1", organizationId: null, rewardfulAffiliateId: "rf-creator-1", rewardfulState: "active", rewardfulCampaignId: "standard-30-campaign", rewardfulReferralUrl: "https://myperfectmeals.com/?via=maya", rewardfulReferralToken: "maya" }],
      [{ id: "creator-1", planLookupKey: "mpm_premium", subscriptionStatus: "active", stripeCustomerId: "cus_creator_1", stripeSubscriptionId: "sub_creator_1" }],
    ];
    mock(db.select).mockImplementation(() => {
      const chain: any = { from: () => chain, where: () => chain, limit: async () => selections.shift() ?? [] };
      return chain;
    });
    mock(db.insert).mockImplementation(() => ({
      values: jest.fn(() => {
        const res: any = Promise.resolve(undefined);
        res.returning = jest.fn(async () => [{ id: "22222222-2222-4222-8222-222222222222" }]);
        return res;
      }),
    }));
    mock(db.transaction).mockImplementation(async (callback: any) =>
      callback({
        execute: jest.fn().mockResolvedValue(undefined),
        select: db.select,
        insert: db.insert,
        update: db.update,
      }),
    );
    mock(db.update).mockImplementation(() => ({
      set: (values: Record<string, unknown>) => ({
        where: () => ({
          returning: async () => [{
            id: 55, userId: "creator-1", organizationId: null, affiliateTrack: "social_affiliate",
            requiredPhases: "phase_1_and_2", ...values,
          }],
        }),
      }),
    }));
    mock(getRewardfulCampaign).mockResolvedValue({
      id: "standard-30-campaign",
      name: STANDARD_AFFILIATE_CAMPAIGN_TERMS.name,
      reward_type: "percent",
      commission_percent: 30,
      max_commission_period_months: 24,
    });
    mock(createRewardfulAffiliate).mockResolvedValue({
      id: "rf-creator-1",
      email: "creator@example.com",
      state: "active",
      links: [{ id: "l1", url: "https://myperfectmeals.com/?via=maya", token: "maya" }],
      campaign: { id: "standard-30-campaign", name: STANDARD_AFFILIATE_CAMPAIGN_TERMS.name },
    });

    const handler = routeLayer("/personal/activate", "post").route.stack.at(-1).handle;
    const res: any = { status: jest.fn(() => res), json: jest.fn(() => res) };
    await handler({ authUser: { id: "creator-1" }, body: { termsAccepted: true } }, res);

    expect(res.status).toHaveBeenCalledWith(201);
    expect(createRewardfulAffiliate).toHaveBeenCalledWith({
      firstName: "Maya",
      lastName: "Lin",
      email: "creator@example.com",
      campaignId: "standard-30-campaign",
    });
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({
      scope: "personal",
      isActive: true,
      hasLinkedRewardful: true,
      organizationRewardfulTerms: STANDARD_AFFILIATE_CAMPAIGN_TERMS,
    }));
    expect(getRewardfulMagicLink).toHaveBeenCalledWith("rf-creator-1");
  });

  test("founder-approved 50% / 48-month policy works in Development and Production only when explicitly approved", () => {
    process.env.NODE_ENV = "production";
    process.env.REWARDFUL_CAMPAIGN_ID = "standard-30-campaign";

    expect(isFounderApprovedFoundingPartner({ partnerTier: "founding_partner" })).toBe(true);
    expect(organizationFoundingCampaignApproved({ partnerTier: "founding_partner" })).toBe(true);
    expect(organizationRewardfulCampaignId({ partnerTier: "founding_partner" })).toBe(FOUNDING_ORGANIZATION_CAMPAIGN.id);

    // Unapproved orgs never receive 50% automatically and never silently substitute standard 30%
    expect(organizationFoundingCampaignApproved({ partnerTier: null })).toBe(false);
    expect(organizationFoundingCampaignApproved({ partnerTier: "standard" })).toBe(false);
    expect(organizationRewardfulCampaignId({ partnerTier: "standard" })).toBe("");

    // Standard campaign validator enforces 30% / 24 months
    expect(() => assertStandardAffiliateCampaign({
      id: "standard-30-campaign",
      name: STANDARD_AFFILIATE_CAMPAIGN_TERMS.name,
      reward_type: "percent",
      commission_percent: 30,
      max_commission_period_months: 24,
    })).not.toThrow();
    expect(() => assertStandardAffiliateCampaign({
      id: "wrong",
      name: "Wrong",
      reward_type: "percent",
      commission_percent: 40,
      max_commission_period_months: 24,
    })).toThrow();
  });

  test("Business Suite exposes Affiliate Program to all users and removes outdated 40% defaults", () => {
    const businessCenter = read("client/src/pages/BusinessCenter.tsx");
    const overview = read("client/src/pages/AffiliateProgramOverview.tsx");
    const hub = read("client/src/pages/PartnerProgramsHub.tsx");
    const foundingAffiliate = read("client/src/pages/FoundingAffiliatePage.tsx");
    const foundingPartner = read("client/src/pages/FoundingPartnerProgram.tsx");

    expect(businessCenter).not.toContain("const affiliatePillar = isProfessional ?");
    expect(overview).toContain('track: "social_affiliate"');
    expect(overview).toContain("/api/affiliate/personal/activate");
    expect(overview).toContain("if (!hasPro)");
    expect(hub).not.toContain("40% recurring commission");
    expect(foundingAffiliate).not.toContain("40%");
    expect(foundingPartner).not.toContain("40%");
    expect(foundingPartner).toContain('commission: "businessCommission"');
    expect(foundingPartner).toContain('requirement: "approval"');

    const fs = require("node:fs");

    const en = JSON.parse(
      fs.readFileSync("client/src/i18n/locales/en.json", "utf8")
    ).foundingPartnerProgram;

    const es = JSON.parse(
      fs.readFileSync("client/src/i18n/locales/es.json", "utf8")
    ).foundingPartnerProgram;

    expect(en.businessCommission).toBe(
      "50% recurring commission for 48 months"
    );
    expect(es.businessCommission).toBe(
      "Comisión recurrente del 50% durante 48 meses"
    );
    expect(en.standardCommission).toBe(
      "30% recurring commission for 24 months"
    );
    expect(es.standardCommission).toBe(
      "Comisión recurrente del 30% durante 24 meses"
    );
    expect(en.approval).toContain("founder approval");
    expect(es.approval).toContain("aprobación del fundador");
    expect(JSON.stringify(en)).not.toContain("40%");
    expect(JSON.stringify(es)).not.toContain("40%");
    expect(Object.keys(en).sort()).toEqual(Object.keys(es).sort());
  });
});
