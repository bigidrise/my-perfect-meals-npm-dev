/**
 * Priority 1 Regression Suite:
 * - Deterministic multi-organization entitlement evaluation in `computeEffectiveAccess`
 * - Scoped ProCare coaching-relationship termination in `terminateDependentProCareRelationships`
 * - Preservation of remaining paid organizations, independent Studios, and personal subscriptions
 * - Development/Production parity verification
 */
import fs from "node:fs";
import path from "node:path";

const mockMembershipsWhere = jest.fn();
const mockStudiosWhere = jest.fn();
const mockStudioBillingWhere = jest.fn();
const mockUsersLimit = jest.fn();
const mockClientLinksWhere = jest.fn();
const mockDeactivateProCareClient = jest.fn();
const mockReadServiceBillingStatus = jest.fn();
const mockReadVerifiedServiceBillingStatus = jest.fn();

jest.mock("../db", () => {
  const { businessMembers } = jest.requireActual("../db/schema/business");
  const { studios, studioBilling } = jest.requireActual("../db/schema/studio");
  const { clientLinks } = jest.requireActual("../db/schema/procare");
  const { users } = jest.requireActual("../../shared/schema");
  return {
    db: {
      select: () => ({
        from: (table: any) => {
          if (table === businessMembers) {
            return {
              innerJoin: () => ({
                where: mockMembershipsWhere,
              }),
            };
          }
          if (table === studios) {
            return { where: mockStudiosWhere };
          }
          if (table === studioBilling) {
            return { where: mockStudioBillingWhere };
          }
          if (table === users) {
            return {
              where: () => ({
                limit: mockUsersLimit,
              }),
            };
          }
          if (table === clientLinks) {
            return { where: mockClientLinksWhere };
          }
          return {
            where: jest.fn().mockReturnValue({
              limit: jest.fn().mockResolvedValue([]),
            }),
          };
        },
      }),
    },
  };
});

jest.mock("../services/serviceBillingStatus", () => ({
  readServiceBillingStatus: (...args: any[]) => mockReadServiceBillingStatus(...args),
  readVerifiedServiceBillingStatus: (...args: any[]) => mockReadVerifiedServiceBillingStatus(...args),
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
jest.mock("../services/procareActivation", () => ({
  deactivateProCareClient: (...args: any[]) => mockDeactivateProCareClient(...args),
}));

import { computeEffectiveAccess } from "../services/effectiveAccess";
import { terminateDependentProCareRelationships } from "../routes/stripeWebhook";

describe("Priority 1: Multi-organization entitlement evaluation & scoped cancellation", () => {
  const originalSnapshotFlag = process.env.SERVICE_BILLING_SNAPSHOTS_ENABLED;

  beforeEach(() => {
    jest.clearAllMocks();
    delete process.env.SERVICE_BILLING_SNAPSHOTS_ENABLED;
    mockMembershipsWhere.mockResolvedValue([]);
    mockStudiosWhere.mockResolvedValue([]);
    mockStudioBillingWhere.mockResolvedValue([]);
    mockUsersLimit.mockResolvedValue([]);
    mockClientLinksWhere.mockResolvedValue([]);
    mockDeactivateProCareClient.mockResolvedValue(undefined);
    mockReadServiceBillingStatus.mockResolvedValue({ state: "active", paidThrough: "2027-01-20T00:00:00Z" });
    mockReadVerifiedServiceBillingStatus.mockResolvedValue({ state: "needs_review", trustedPlanKey: null });
  });

  afterAll(() => {
    if (originalSnapshotFlag === undefined) delete process.env.SERVICE_BILLING_SNAPSHOTS_ENABLED;
    else process.env.SERVICE_BILLING_SNAPSHOTS_ENABLED = originalSnapshotFlag;
  });

  describe("1. Deterministic multi-organization entitlement evaluation", () => {
    test("non-owner membership listed before owned paid organization still resolves the owned paid organization", async () => {
      const nonOwnerOrg = {
        businessId: "biz-aaa-non-owner",
        businessName: "Partner Clinic (Admin)",
        businessOwnerUserId: "other-owner",
        plan: "clinical_business_monthly",
        commercialAccessMode: "paid",
        stripeCustomerId: "cus_other",
        stripeSubscriptionId: "sub_other",
        membershipRole: "admin",
      };
      const ownedPaidOrg = {
        businessId: "biz-zzz-owned-paid",
        businessName: "Owner Clinic",
        businessOwnerUserId: "user-owner",
        plan: "clinical_business_monthly",
        commercialAccessMode: "paid",
        stripeCustomerId: "cus_owner",
        stripeSubscriptionId: "sub_owner",
        membershipRole: "owner",
      };

      // Regardless of DB row order, the owned paid org wins deterministically
      for (const order of [[nonOwnerOrg, ownedPaidOrg], [ownedPaidOrg, nonOwnerOrg]]) {
        mockMembershipsWhere.mockResolvedValueOnce(order);
        const access = await computeEffectiveAccess({ id: "user-owner", planLookupKey: null });
        expect(access.planLookupKey).toBe("clinical_business_monthly");
        expect(access.tier).toBe("ultimate");
        expect(access.sponsoredByBusinessId).toBe("biz-zzz-owned-paid");
        expect(access.sponsoredProCareAccess).toBe(true);
      }
    });

    test("owner with two paid organizations gets deterministic selection and keeps full access when one is cancelled", async () => {
      const orgA = {
        businessId: "biz-001",
        businessName: "Clinic One",
        businessOwnerUserId: "user-multi",
        plan: "clinical_business_monthly",
        commercialAccessMode: "paid",
        stripeCustomerId: "cus_1",
        stripeSubscriptionId: "sub_1",
        membershipRole: "owner",
      };
      const orgB = {
        businessId: "biz-002",
        businessName: "Clinic Two",
        businessOwnerUserId: "user-multi",
        plan: "clinical_business_monthly",
        commercialAccessMode: "paid",
        stripeCustomerId: "cus_2",
        stripeSubscriptionId: "sub_2",
        membershipRole: "owner",
      };

      // Both active: deterministic tie-break selects biz-001 regardless of input order
      mockMembershipsWhere.mockResolvedValueOnce([orgB, orgA]);
      const bothActive = await computeEffectiveAccess({ id: "user-multi", planLookupKey: null });
      expect(bothActive.sponsoredByBusinessId).toBe("biz-001");
      expect(bothActive.tier).toBe("ultimate");
      expect(bothActive.sponsoredProCareAccess).toBe(true);

      // After orgA is cancelled (no longer status='active'), orgB continues full entitlement
      mockMembershipsWhere.mockResolvedValueOnce([orgB]);
      const afterCancel = await computeEffectiveAccess({ id: "user-multi", planLookupKey: null });
      expect(afterCancel.sponsoredByBusinessId).toBe("biz-002");
      expect(afterCancel.tier).toBe("ultimate");
      expect(afterCancel.sponsoredProCareAccess).toBe(true);
    });

    test("unpaid onboarding pilot org does not shadow a second active paid org", async () => {
      const pilotOrg = {
        businessId: "biz-000-pilot",
        businessName: "Pilot Org",
        businessOwnerUserId: "user-multi",
        plan: "clinical_business_monthly",
        commercialAccessMode: "onboarding_pilot",
        stripeCustomerId: null,
        stripeSubscriptionId: null,
        membershipRole: "owner",
      };
      const paidOrg = {
        businessId: "biz-999-paid",
        businessName: "Paid Org",
        businessOwnerUserId: "user-multi",
        plan: "clinical_business_monthly",
        commercialAccessMode: "paid",
        stripeCustomerId: "cus_paid",
        stripeSubscriptionId: "sub_paid",
        membershipRole: "owner",
      };

      mockMembershipsWhere.mockResolvedValueOnce([pilotOrg, paidOrg]);
      const access = await computeEffectiveAccess({ id: "user-multi", planLookupKey: null });
      expect(access.sponsoredByBusinessId).toBe("biz-999-paid");
      expect(access.tier).toBe("ultimate");
      expect(access.sponsoredProCareAccess).toBe(true);
    });

    test("single-organization cancellation preserves existing independent personal Pro subscription", async () => {
      mockMembershipsWhere.mockResolvedValueOnce([]);
      const access = await computeEffectiveAccess({
        id: "user-personal-pro",
        planLookupKey: "mpm_premium_monthly",
        personalPlanLookupKey: "mpm_premium_monthly",
      });
      expect(access.planLookupKey).toBe("mpm_premium_monthly");
      expect(access.tier).toBe("premium");
      expect(access.sponsoredByBusinessId).toBeNull();
      expect(access.sponsoredProCareAccess).toBe(false);
    });

    test("non-owner membership preserves independent verified paid Studio access without stale org fallback", async () => {
      mockMembershipsWhere.mockResolvedValueOnce([{
        businessId: "biz-other",
        businessName: "Other Clinic",
        businessOwnerUserId: "someone-else",
        plan: "clinical_business_monthly",
        commercialAccessMode: "paid",
        stripeCustomerId: "cus_other",
        stripeSubscriptionId: "sub_other",
        membershipRole: "admin",
      }]);
      mockStudiosWhere.mockResolvedValueOnce([{ id: "studio-1", type: "clinic" }]);
      mockStudioBillingWhere.mockResolvedValueOnce([{
        studioId: "studio-1",
        stripeCustomerId: "cus_studio",
        stripeSubscriptionId: "sub_studio",
        planCode: "mpm_physician_50",
      }]);
      mockReadVerifiedServiceBillingStatus.mockResolvedValueOnce({
        state: "active",
        trustedPlanKey: "mpm_physician_50",
      });

      const access = await computeEffectiveAccess({
        id: "user-studio-owner",
        planLookupKey: "clinical_business_monthly", // stale org key must be stripped
      });
      expect(access.planLookupKey).toBe("mpm_physician_50");
      expect(access.tier).toBe("ultimate");
      expect(access.sponsoredByBusinessId).toBeNull();
      expect(access.sponsoredProCareAccess).toBe(false);
    });
  });

  describe("2. Scoped webhook ProCare relationship termination", () => {
    test("single-organization cancellation terminates cancelled-org and unscoped links, preserving unrelated org links", async () => {
      mockUsersLimit.mockResolvedValueOnce([{ id: "coach-1", planLookupKey: null, personalPlanLookupKey: null }]);
      mockMembershipsWhere.mockResolvedValueOnce([]); // no remaining active orgs
      mockClientLinksWhere.mockResolvedValueOnce([
        { clientUserId: "client-cancelled-org", sourceBusinessId: "biz-cancelled" },
        { clientUserId: "client-unscoped", sourceBusinessId: null },
        { clientUserId: "client-other-org", sourceBusinessId: "biz-unrelated" },
      ]);

      const result = await terminateDependentProCareRelationships({
        userId: "coach-1",
        planKey: "clinical_business_monthly",
        cancelledBusinessId: "biz-cancelled",
      });

      expect(result).toEqual({ deactivatedCount: 2, preservedCount: 1 });
      expect(mockDeactivateProCareClient).toHaveBeenCalledWith("client-cancelled-org", "coach-1", "coach-1", "provider_revoke");
      expect(mockDeactivateProCareClient).toHaveBeenCalledWith("client-unscoped", "coach-1", "coach-1", "provider_revoke");
      expect(mockDeactivateProCareClient).not.toHaveBeenCalledWith("client-other-org", expect.anything(), expect.anything(), expect.anything());
    });

    test("multi-organization owner cancelling 1 of 2 paid orgs terminates ONLY cancelled-org links and preserves remaining org & unscoped links", async () => {
      mockUsersLimit.mockResolvedValueOnce([{ id: "coach-multi", planLookupKey: null, personalPlanLookupKey: null }]);
      // Remaining active paid organization still grants sponsoredProCareAccess
      mockMembershipsWhere.mockResolvedValueOnce([{
        businessId: "biz-remaining",
        businessName: "Remaining Clinic",
        businessOwnerUserId: "coach-multi",
        plan: "clinical_business_monthly",
        commercialAccessMode: "paid",
        stripeCustomerId: "cus_rem",
        stripeSubscriptionId: "sub_rem",
        membershipRole: "owner",
      }]);
      mockClientLinksWhere.mockResolvedValueOnce([
        { clientUserId: "client-cancelled", sourceBusinessId: "biz-cancelled" },
        { clientUserId: "client-remaining", sourceBusinessId: "biz-remaining" },
        { clientUserId: "client-studio", sourceBusinessId: null },
      ]);

      const result = await terminateDependentProCareRelationships({
        userId: "coach-multi",
        planKey: "clinical_business_monthly",
        cancelledBusinessId: "biz-cancelled",
      });

      expect(result).toEqual({ deactivatedCount: 1, preservedCount: 2 });
      expect(mockDeactivateProCareClient).toHaveBeenCalledTimes(1);
      expect(mockDeactivateProCareClient).toHaveBeenCalledWith("client-cancelled", "coach-multi", "coach-multi", "provider_revoke");
    });

    test("owner cancelling organization while holding independent paid Studio preserves Studio unscoped links", async () => {
      mockUsersLimit.mockResolvedValueOnce([{ id: "coach-studio", planLookupKey: null, personalPlanLookupKey: null }]);
      mockMembershipsWhere.mockResolvedValueOnce([]); // cancelled org is gone
      mockStudiosWhere.mockResolvedValueOnce([{ id: "studio-ind", type: "studio" }]);
      mockStudioBillingWhere.mockResolvedValueOnce([{
        studioId: "studio-ind",
        stripeCustomerId: "cus_ind",
        stripeSubscriptionId: "sub_ind",
        planCode: "mpm_trainer_10",
      }]);
      mockReadVerifiedServiceBillingStatus.mockResolvedValueOnce({
        state: "active",
        trustedPlanKey: "mpm_trainer_10",
      });
      mockClientLinksWhere.mockResolvedValueOnce([
        { clientUserId: "client-cancelled", sourceBusinessId: "biz-cancelled" },
        { clientUserId: "client-ind-studio", sourceBusinessId: null },
      ]);

      const result = await terminateDependentProCareRelationships({
        userId: "coach-studio",
        planKey: "clinical_business_monthly",
        cancelledBusinessId: "biz-cancelled",
      });

      expect(result).toEqual({ deactivatedCount: 1, preservedCount: 1 });
      expect(mockDeactivateProCareClient).toHaveBeenCalledWith("client-cancelled", "coach-studio", "coach-studio", "provider_revoke");
      expect(mockDeactivateProCareClient).not.toHaveBeenCalledWith("client-ind-studio", expect.anything(), expect.anything(), expect.anything());
    });

    test("cancelling personal Clinical subscription preserves client ProCare links when remaining paid org provides ultimate tier", async () => {
      mockUsersLimit.mockResolvedValueOnce([{ id: "user-dual", planLookupKey: null, personalPlanLookupKey: null }]);
      mockMembershipsWhere.mockResolvedValueOnce([{
        businessId: "biz-active",
        businessName: "Active Org",
        businessOwnerUserId: "user-dual",
        plan: "clinical_business_monthly",
        commercialAccessMode: "paid",
        stripeCustomerId: "cus_act",
        stripeSubscriptionId: "sub_act",
        membershipRole: "owner",
      }]);

      const result = await terminateDependentProCareRelationships({
        userId: "user-dual",
        planKey: "mpm_ultimate_monthly",
        isProCare: true,
      });

      expect(result).toEqual({ deactivatedCount: 0, preservedCount: 0 });
      expect(mockDeactivateProCareClient).not.toHaveBeenCalled();
    });
  });

  describe("3. Development and Production code parity", () => {
    test("multi-org entitlement evaluation and scoped cancellation contain no Development-only runtime gates", () => {
      const effectiveAccessSrc = fs.readFileSync(
        path.join(process.cwd(), "server/services/effectiveAccess.ts"),
        "utf8",
      );
      const webhookSrc = fs.readFileSync(
        path.join(process.cwd(), "server/routes/stripeWebhook.ts"),
        "utf8",
      );
      const terminateFnSrc = webhookSrc.slice(
        webhookSrc.indexOf("export async function terminateDependentProCareRelationships"),
        webhookSrc.indexOf("router.post(\"/\""),
      );
      expect(effectiveAccessSrc).not.toMatch(/NODE_ENV|REPLIT_DEPLOYMENT/);
      expect(terminateFnSrc).not.toMatch(/NODE_ENV|REPLIT_DEPLOYMENT/);
    });
  });
});
