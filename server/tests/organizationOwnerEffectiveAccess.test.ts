import { computeEffectiveAccess } from "../services/effectiveAccess";
import { resolveAccessTier } from "../lib/accessTier";
import { canAccessProCareStudio } from "../../shared/planFeatures";

const mockLimit = jest.fn();
jest.mock("../db", () => ({
  db: {
    select: () => ({
      from: () => ({
        innerJoin: () => ({
          where: () => ({
            limit: mockLimit,
          }),
        }),
      }),
    }),
  },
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

describe("Paid flat Organization owner effective access (single $44.99 payment)", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test("active paid $44.99 Organization grants its owner full Clinical app + ProCare Studio", async () => {
    mockLimit.mockResolvedValue([{
      businessId: "biz-dr-eric",
      businessName: "Dr. Eric Prime-X",
      businessOwnerUserId: "user-owner",
      plan: "clinical_business_monthly",
      commercialAccessMode: "paid",
      stripeSubscriptionId: "sub_paid_org_123",
      membershipRole: "owner",
    }]);

    const effective = await computeEffectiveAccess({ id: "user-owner", planLookupKey: null });
    const accessTier = resolveAccessTier({
      planLookupKey: effective.planLookupKey,
      hasTemporaryClinicalAccess: effective.temporaryClinicalAccess,
    });

    expect(effective.planLookupKey).toBe("clinical_business_monthly");
    expect(effective.tier).toBe("ultimate");
    expect(effective.entitlements).toEqual(expect.arrayContaining(["lab_metrics", "hydration_center"]));
    expect(effective.sponsoredByBusinessId).toBe("biz-dr-eric");
    expect(effective.sponsoredProCareAccess).toBe(true);
    expect(accessTier).toBe("PAID_FULL");
    expect(canAccessProCareStudio({
      billingEnforced: true,
      accessTier,
      planLookupKey: effective.planLookupKey,
      sponsoredByBusinessId: effective.sponsoredByBusinessId,
      sponsoredProCareAccess: effective.sponsoredProCareAccess,
      pilotProCareAccess: effective.pilotProCareAccess,
    })).toBe(true);
  });

  test("invited coach/member on the same paid $44.99 Organization does NOT get pooled sponsorship", async () => {
    mockLimit.mockResolvedValue([{
      businessId: "biz-dr-eric",
      businessName: "Dr. Eric Prime-X",
      businessOwnerUserId: "user-owner",
      plan: "clinical_business_monthly",
      commercialAccessMode: "paid",
      stripeSubscriptionId: "sub_paid_org_123",
      membershipRole: "coach",
    }]);

    const effective = await computeEffectiveAccess({ id: "user-invited-coach", planLookupKey: null });

    expect(effective.planLookupKey).toBeNull();
    expect(effective.tier).toBe("free");
    expect(effective.sponsoredByBusinessId).toBeNull();
    expect(effective.sponsoredProCareAccess).toBe(false);
  });

  test("unpaid 30-day onboarding_pilot owner does NOT get paid Studio or Clinical sponsorship", async () => {
    mockLimit.mockResolvedValue([{
      businessId: "biz-dr-eric",
      businessName: "Dr. Eric Prime-X",
      businessOwnerUserId: "user-owner",
      plan: "clinical_business_monthly",
      commercialAccessMode: "onboarding_pilot",
      stripeSubscriptionId: null,
      membershipRole: "owner",
    }]);

    const effective = await computeEffectiveAccess({ id: "user-owner", planLookupKey: null });

    expect(effective.planLookupKey).toBeNull();
    expect(effective.tier).toBe("free");
    expect(effective.sponsoredByBusinessId).toBeNull();
    expect(effective.sponsoredProCareAccess).toBe(false);
  });

  test("inactive/expired Organization falls back cleanly to the owner's personal plan", async () => {
    mockLimit.mockResolvedValue([]);

    const effective = await computeEffectiveAccess({ id: "user-owner", planLookupKey: "mpm_premium_monthly" });

    expect(effective.planLookupKey).toBe("mpm_premium_monthly");
    expect(effective.tier).toBe("premium");
    expect(effective.sponsoredByBusinessId).toBeNull();
    expect(effective.sponsoredProCareAccess).toBe(false);
  });
});
