import {
  PROFESSIONAL_STUDIO_PLAN_CATALOG,
  getStudioClientCapacityForPlan,
  getTrustedStudioPlan,
  isApprovedStudioPlanForType,
  resolveTrustedStudioSubscription,
} from "../services/studioStripePlanCatalog";
import { HISTORICAL_STRIPE_PRICES } from "../config/stripePrices";
import { computeEffectiveAccess } from "../services/effectiveAccess";

const mockBusinessMembershipLimit = jest.fn();
const mockStudiosWhere = jest.fn();
const mockStudioBillingWhere = jest.fn();

jest.mock("../db", () => {
  const { businessMembers } = jest.requireActual("../db/schema/business");
  const { studios, studioBilling } = jest.requireActual("../db/schema/studio");
  return {
    db: {
      select: () => ({
        from: (table: any) => {
          if (table === businessMembers) {
            return {
              innerJoin: () => ({
                where: () => ({
                  limit: mockBusinessMembershipLimit,
                }),
              }),
            };
          }
          if (table === studios) {
            return { where: mockStudiosWhere };
          }
          if (table === studioBilling) {
            return { where: mockStudioBillingWhere };
          }
          return { where: jest.fn().mockResolvedValue([]) };
        },
      }),
    },
  };
});

const mockReadServiceBillingStatus = jest.fn();
const mockReadVerifiedServiceBillingStatus = jest.fn();
jest.mock("../services/serviceBillingStatus", () => ({
  readServiceBillingStatus: (...args: any[]) => mockReadServiceBillingStatus(...args),
  readVerifiedServiceBillingStatus: (...args: any[]) =>
    mockReadVerifiedServiceBillingStatus(...args),
}));

jest.mock("../services/pilotProcareAccess", () => ({
  getActivePilotProCareGrant: jest.fn().mockResolvedValue(null),
  getPilotClientSponsorshipState: jest.fn().mockResolvedValue({ linked: false, active: false }),
}));
jest.mock("../services/pilotProgramAccess", () => ({
  getActivePilotFullAccess: jest.fn().mockResolvedValue(null),
}));
jest.mock("../services/clinicPilotEnrollmentService", () => ({
  getActiveClinicTrialEntitlement: jest.fn().mockResolvedValue(null),
  getActiveProfessionalTemporaryAccess: jest.fn().mockResolvedValue(null),
}));
jest.mock("../services/businessOfferLinkService", () => ({
  getActiveBusinessOfferEntitlement: jest.fn().mockResolvedValue(null),
}));
jest.mock("../services/businessPilotActivationService", () => ({
  getActiveBusinessPilotClinicalAccess: jest.fn().mockResolvedValue(null),
}));
jest.mock("../services/personalClinicalReconciliation", () => ({
  getActivePersonalClinicalReconciliation: jest.fn().mockResolvedValue(null),
}));

describe("TASK 5-048 — Professional Subscription Tier Recognition", () => {
  const originalSnapshotFlag = process.env.SERVICE_BILLING_SNAPSHOTS_ENABLED;

  beforeEach(() => {
    jest.clearAllMocks();
    process.env.SERVICE_BILLING_SNAPSHOTS_ENABLED = "true";
    mockBusinessMembershipLimit.mockResolvedValue([]);
    mockStudiosWhere.mockResolvedValue([]);
    mockStudioBillingWhere.mockResolvedValue([]);
    mockReadServiceBillingStatus.mockResolvedValue({ state: "needs_review", paidThrough: null });
    mockReadVerifiedServiceBillingStatus.mockResolvedValue({
      state: "needs_review",
      paidThrough: null,
      trustedPlanKey: null,
      priceId: null,
    });
  });

  afterAll(() => {
    if (originalSnapshotFlag === undefined) {
      delete process.env.SERVICE_BILLING_SNAPSHOTS_ENABLED;
    } else {
      process.env.SERVICE_BILLING_SNAPSHOTS_ENABLED = originalSnapshotFlag;
    }
  });

  test("1. Supports all 6 approved professional SKUs with exact Studio-type boundaries and purchased client capacity", () => {
    expect(PROFESSIONAL_STUDIO_PLAN_CATALOG.map((s) => s.planLookupKey)).toEqual([
      "mpm_trainer_5",
      "mpm_trainer_10",
      "mpm_trainer_25",
      "mpm_trainer_50",
      "mpm_physician_50",
      "mpm_physician_150",
    ]);

    // Capacity matches each verified plan
    expect(getStudioClientCapacityForPlan("mpm_trainer_5")).toBe(5);
    expect(getStudioClientCapacityForPlan("mpm_trainer_10")).toBe(10);
    expect(getStudioClientCapacityForPlan("mpm_trainer_25")).toBe(25);
    expect(getStudioClientCapacityForPlan("mpm_trainer_50")).toBe(50);
    expect(getStudioClientCapacityForPlan("mpm_physician_50")).toBe(50);
    expect(getStudioClientCapacityForPlan("mpm_physician_150")).toBe(150);
    expect(getStudioClientCapacityForPlan("mpm_premium")).toBeNull();

    // Default entry-level checkout selection remains separate from higher-tier selection
    expect(getTrustedStudioPlan("studio")?.planLookupKey).toBe("mpm_trainer_5");
    expect(getTrustedStudioPlan("clinic")?.planLookupKey).toBe("mpm_physician_50");
    expect(getTrustedStudioPlan("studio", "mpm_trainer_25")?.planLookupKey).toBe("mpm_trainer_25");
    expect(getTrustedStudioPlan("clinic", "mpm_physician_150")?.planLookupKey).toBe("mpm_physician_150");

    // Incorrect Studio types are strictly rejected
    expect(getTrustedStudioPlan("studio", "mpm_physician_50")).toBeNull();
    expect(getTrustedStudioPlan("studio", "mpm_physician_150")).toBeNull();
    expect(getTrustedStudioPlan("clinic", "mpm_trainer_5")).toBeNull();
    expect(getTrustedStudioPlan("clinic", "mpm_trainer_25")).toBeNull();
    expect(isApprovedStudioPlanForType("mpm_trainer_10", "clinic")).toBe(false);
    expect(isApprovedStudioPlanForType("mpm_physician_150", "studio")).toBe(false);
    expect(isApprovedStudioPlanForType("mpm_basic", "studio")).toBe(false);
  });

  test("2. Recognizes historical LIVE professional prices for existing Studio subscriptions and enforces LIVE/TEST mode + Studio type isolation", () => {
    const proHistorical = HISTORICAL_STRIPE_PRICES.filter((e) =>
      e.planLookupKey.startsWith("mpm_trainer_"),
    );
    expect(proHistorical).toHaveLength(5);

    for (const entry of proHistorical) {
      const liveSub: any = {
        livemode: true,
        metadata: { sku: entry.planLookupKey },
        items: { data: [{ price: { id: entry.priceId, lookup_key: null } }] },
      };
      // Recognized on matching "studio" type with ACTUAL purchased SKU (never substituted!)
      const resolved = resolveTrustedStudioSubscription(liveSub, "studio");
      expect(resolved).toMatchObject({
        planLookupKey: entry.planLookupKey,
        priceId: entry.priceId,
      });

      // Rejected on wrong Studio type ("clinic")
      expect(resolveTrustedStudioSubscription(liveSub, "clinic")).toBeNull();

      // Historical-only LIVE prices are rejected in TEST mode (provider-mode isolation)
      if (resolved?.isHistorical) {
        const testSub: any = { ...liveSub, livemode: false };
        expect(resolveTrustedStudioSubscription(testSub, "studio")).toBeNull();
      }
    }
  });

  test("3. Verified paid Studio subscribers across all 6 professional SKUs receive full personal Clinical access with their ACTUAL purchased SKU", async () => {
    for (const spec of PROFESSIONAL_STUDIO_PLAN_CATALOG) {
      mockStudiosWhere.mockResolvedValue([{ id: `studio-${spec.planLookupKey}`, type: spec.studioType }]);
      mockStudioBillingWhere.mockResolvedValue([
        {
          studioId: `studio-${spec.planLookupKey}`,
          stripeCustomerId: `cus_${spec.planLookupKey}`,
          stripeSubscriptionId: `sub_${spec.planLookupKey}`,
          planCode: spec.planLookupKey,
        },
      ]);
      mockReadVerifiedServiceBillingStatus.mockResolvedValue({
        state: "active",
        paidThrough: "2027-01-15T00:00:00.000Z",
        trustedPlanKey: spec.planLookupKey,
        priceId: `price_${spec.planLookupKey}`,
      });

      const access = await computeEffectiveAccess({ id: `pro-${spec.planLookupKey}`, planLookupKey: null });
      expect(access.tier).toBe("ultimate");
      expect(access.planLookupKey).toBe(spec.planLookupKey);
      expect(access.entitlements).toEqual(expect.arrayContaining(["lab_metrics", "hydration_center"]));
    }
  });

  test("4. Paid-through cancellation ('ending') retains full personal Clinical access; expired/unverified/wrong-Studio-type do NOT", async () => {
    mockStudiosWhere.mockResolvedValue([{ id: "studio-1", type: "studio" }]);
    mockStudioBillingWhere.mockResolvedValue([
      {
        studioId: "studio-1",
        stripeCustomerId: "cus_studio_1",
        stripeSubscriptionId: "sub_studio_1",
        planCode: "mpm_trainer_50",
      },
    ]);

    // Paid-through cancellation ('ending')
    mockReadVerifiedServiceBillingStatus.mockResolvedValue({
      state: "ending",
      paidThrough: "2027-01-15T00:00:00.000Z",
      trustedPlanKey: "mpm_trainer_50",
      priceId: "price_1Tb1n1Af3dfji9GPl8QEYIeI",
    });
    const endingAccess = await computeEffectiveAccess({ id: "pro-ending", planLookupKey: null });
    expect(endingAccess.tier).toBe("ultimate");
    expect(endingAccess.planLookupKey).toBe("mpm_trainer_50");

    // Wrong Studio type (physician SKU on trainer "studio") -> rejected
    mockReadVerifiedServiceBillingStatus.mockResolvedValue({
      state: "active",
      paidThrough: "2027-01-15T00:00:00.000Z",
      trustedPlanKey: "mpm_physician_150",
      priceId: "price_phys_150",
    });
    const wrongTypeAccess = await computeEffectiveAccess({ id: "pro-wrong-type", planLookupKey: null });
    expect(wrongTypeAccess.tier).toBe("free");
    expect(wrongTypeAccess.planLookupKey).toBeNull();

    // Expired Studio -> no paid access
    mockReadVerifiedServiceBillingStatus.mockResolvedValue({
      state: "expired",
      paidThrough: null,
      trustedPlanKey: null,
      priceId: null,
    });
    const expiredAccess = await computeEffectiveAccess({ id: "pro-expired", planLookupKey: null });
    expect(expiredAccess.tier).toBe("free");

    // Unverified Studio -> no paid access solely from stored stripeSubscriptionId
    mockReadVerifiedServiceBillingStatus.mockResolvedValue({
      state: "needs_review",
      paidThrough: null,
      trustedPlanKey: null,
      priceId: null,
    });
    const unverifiedAccess = await computeEffectiveAccess({ id: "pro-unverified", planLookupKey: null });
    expect(unverifiedAccess.tier).toBe("free");
  });

  test("5. Combined Studio + Organization membership: independent verified paid Studio owner keeps full personal Clinical access", async () => {
    // User is an invited coach on an Organization (does NOT get pooled Org sponsorship)
    mockBusinessMembershipLimit.mockResolvedValue([
      {
        businessId: "biz-1",
        businessName: "Clinic Org",
        businessOwnerUserId: "someone-else",
        plan: "clinical_business_monthly",
        commercialAccessMode: "paid",
        stripeCustomerId: "cus_org_1",
        stripeSubscriptionId: "sub_org_1",
        membershipRole: "coach",
      },
    ]);
    // User independently owns a verified paid Trainer 25 Studio
    mockStudiosWhere.mockResolvedValue([{ id: "studio-coach", type: "studio" }]);
    mockStudioBillingWhere.mockResolvedValue([
      {
        studioId: "studio-coach",
        stripeCustomerId: "cus_coach_studio",
        stripeSubscriptionId: "sub_coach_studio",
        planCode: "mpm_trainer_25",
      },
    ]);
    mockReadVerifiedServiceBillingStatus.mockResolvedValue({
      state: "active",
      paidThrough: "2027-01-15T00:00:00.000Z",
      trustedPlanKey: "mpm_trainer_25",
      priceId: "price_trainer_25",
    });

    const access = await computeEffectiveAccess({ id: "user-coach", planLookupKey: null });
    expect(access.tier).toBe("ultimate");
    expect(access.planLookupKey).toBe("mpm_trainer_25");
    expect(access.sponsoredByBusinessId).toBeNull();
    expect(access.entitlements).toEqual(expect.arrayContaining(["lab_metrics", "hydration_center"]));
  });

  test("6. Expired/unverified Organization cannot regain paid access via stale clinical_business_monthly fallback, while independent personal subscription is preserved", async () => {
    mockBusinessMembershipLimit.mockResolvedValue([
      {
        businessId: "biz-expired",
        businessName: "Expired Clinic Org",
        businessOwnerUserId: "user-org-owner",
        plan: "clinical_business_monthly",
        commercialAccessMode: "paid",
        stripeCustomerId: "cus_org_exp",
        stripeSubscriptionId: "sub_org_exp",
        membershipRole: "owner",
      },
    ]);
    mockReadServiceBillingStatus.mockResolvedValue({ state: "expired", paidThrough: null });

    // Stale clinical_business_monthly on user.planLookupKey must NOT grant paid access
    const staleFallback = await computeEffectiveAccess({
      id: "user-org-owner",
      planLookupKey: "clinical_business_monthly",
      personalPlanLookupKey: null,
    });
    expect(staleFallback.tier).toBe("free");
    expect(staleFallback.planLookupKey).toBeNull();
    expect(staleFallback.sponsoredByBusinessId).toBeNull();

    // Legitimate independent personal subscription is preserved untouched
    const personalPreserved = await computeEffectiveAccess({
      id: "user-org-owner",
      planLookupKey: "clinical_business_monthly",
      personalPlanLookupKey: "mpm_premium_monthly",
    });
    expect(personalPreserved.tier).toBe("premium");
    expect(personalPreserved.planLookupKey).toBe("mpm_premium_monthly");
  });
});
