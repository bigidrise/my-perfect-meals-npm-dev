import {
  PAID_ORGANIZATION_CLIENT_CAPACITY,
  ClientCapacityError,
  assertProfessionalClientCapacityInTx,
  resolveProfessionalCapacityScope,
} from "../services/professionalClientCapacity";
import {
  PROFESSIONAL_STUDIO_PLAN_CATALOG,
  getStudioClientCapacityForPlan,
} from "../services/studioStripePlanCatalog";

const mockReadServiceBillingStatus = jest.fn();
const mockReadVerifiedServiceBillingStatus = jest.fn();
const mockGetActivePilotProCareGrant = jest.fn();
const mockGetActivePilotFullAccess = jest.fn();

jest.mock("../services/serviceBillingStatus", () => ({
  readServiceBillingStatus: (...args: any[]) => mockReadServiceBillingStatus(...args),
  readVerifiedServiceBillingStatus: (...args: any[]) =>
    mockReadVerifiedServiceBillingStatus(...args),
}));

jest.mock("../services/pilotProcareAccess", () => ({
  getActivePilotProCareGrant: (...args: any[]) => mockGetActivePilotProCareGrant(...args),
}));

jest.mock("../services/pilotProgramAccess", () => ({
  getActivePilotFullAccess: (...args: any[]) => mockGetActivePilotFullAccess(...args),
}));

interface MockState {
  proUser: { id: string; isFounder?: boolean; isSandbox?: boolean; isTester?: boolean };
  studioBillingRow?: any;
  businessRow?: any;
  businessMemberRows?: Array<{ userId: string }>;
  orgStudioRows?: Array<{ id: string }>;
  activeMemberships: Array<{
    studioId: string;
    clientUserId: string;
    status: string;
    isArchived: boolean;
    organizationId?: string | null;
    sourceBusinessId?: string | null;
  }>;
  locksAcquired: string[];
}

function makeMockTx(state: MockState) {
  const { users } = jest.requireActual("@shared/schema");
  const { studios, studioBilling, studioMemberships } = jest.requireActual("../db/schema/studio");
  const { businesses, businessMembers } = jest.requireActual("../db/schema/business");

  const filterActive = () =>
    state.activeMemberships.filter((m) => m.status === "active" && !m.isArchived);

  return {
    execute: jest.fn(async (queryObj: any) => {
      // Extract lock key from Drizzle sql template chunks/params
      const str = JSON.stringify(queryObj);
      state.locksAcquired.push(str);
      return { rows: [] };
    }),
    select: () => ({
      from: (table: any) => {
        if (table === users) {
          return {
            where: () => ({
              limit: async () => [state.proUser],
            }),
          };
        }
        if (table === studioBilling) {
          return {
            where: () => ({
              limit: async () => (state.studioBillingRow ? [state.studioBillingRow] : []),
            }),
          };
        }
        if (table === businesses) {
          return {
            where: () => ({
              limit: async () => (state.businessRow ? [state.businessRow] : []),
            }),
          };
        }
        if (table === businessMembers) {
          return {
            innerJoin: () => ({
              where: () => ({
                limit: async () => (state.businessRow ? [state.businessRow] : []),
              }),
            }),
            where: async () => state.businessMemberRows ?? [],
          };
        }
        if (table === studios) {
          return {
            where: async () => state.orgStudioRows ?? [],
          };
        }
        if (table === studioMemberships) {
          return {
            where: async () => filterActive(),
          };
        }
        return { where: async () => [] };
      },
    }),
  };
}

describe("TASK 5-052 — Existing Professional Client Capacity Enforcement", () => {
  const originalSnapshotFlag = process.env.SERVICE_BILLING_SNAPSHOTS_ENABLED;

  beforeEach(() => {
    jest.clearAllMocks();
    process.env.SERVICE_BILLING_SNAPSHOTS_ENABLED = "true";
    mockGetActivePilotProCareGrant.mockResolvedValue(null);
    mockGetActivePilotFullAccess.mockResolvedValue(null);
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

  test("1. All 7 commercial capacity configurations resolve to exact approved limits", async () => {
    const expectedStudioLimits: Record<string, number> = {
      mpm_trainer_5: 5,
      mpm_trainer_10: 10,
      mpm_trainer_25: 25,
      mpm_trainer_50: 50,
      mpm_physician_50: 50,
      mpm_physician_150: 150,
    };

    for (const spec of PROFESSIONAL_STUDIO_PLAN_CATALOG) {
      expect(getStudioClientCapacityForPlan(spec.planLookupKey)).toBe(
        expectedStudioLimits[spec.planLookupKey],
      );
      mockReadVerifiedServiceBillingStatus.mockResolvedValue({
        state: "active",
        paidThrough: "2027-02-01T00:00:00.000Z",
        trustedPlanKey: spec.planLookupKey,
        priceId: `price_${spec.planLookupKey}`,
      });
      const state: MockState = {
        proUser: { id: `pro-${spec.planLookupKey}` },
        studioBillingRow: {
          studioId: `studio-${spec.planLookupKey}`,
          stripeCustomerId: `cus_${spec.planLookupKey}`,
          stripeSubscriptionId: `sub_${spec.planLookupKey}`,
          planCode: spec.planLookupKey,
          status: "active",
        },
        activeMemberships: [],
        locksAcquired: [],
      };
      const resolved = await resolveProfessionalCapacityScope({
        tx: makeMockTx(state),
        studioId: `studio-${spec.planLookupKey}`,
        studioType: spec.studioType,
        proUserId: `pro-${spec.planLookupKey}`,
      });
      expect(resolved).toMatchObject({
        enforced: true,
        scopeType: "studio",
        capacity: expectedStudioLimits[spec.planLookupKey],
        planLookupKey: spec.planLookupKey,
      });
    }

    // 7th configuration: Paid entry-level Organization (5 actively managed clients)
    expect(PAID_ORGANIZATION_CLIENT_CAPACITY).toBe(5);
    mockReadServiceBillingStatus.mockResolvedValue({
      state: "active",
      paidThrough: "2027-02-01T00:00:00.000Z",
    });
    const orgState: MockState = {
      proUser: { id: "org-owner-1" },
      businessRow: {
        id: "biz-1",
        ownerUserId: "org-owner-1",
        plan: "clinical_business_monthly",
        commercialAccessMode: "paid",
        stripeCustomerId: "cus_org_1",
        stripeSubscriptionId: "sub_org_1",
        status: "active",
      },
      activeMemberships: [],
      locksAcquired: [],
    };
    const orgResolved = await resolveProfessionalCapacityScope({
      tx: makeMockTx(orgState),
      studioId: "studio-org-1",
      studioType: "clinic",
      proUserId: "org-owner-1",
      attribution: { organizationId: "biz-1", sourceBusinessId: "biz-1" },
    });
    expect(orgResolved).toMatchObject({
      enforced: true,
      scopeType: "organization",
      scopeId: "biz-1",
      capacity: 5,
      planLookupKey: "clinical_business_monthly",
    });
  });

  test("2. Enforces exact boundary limits (N-1 allowed, N allowed, N+1 rejected with EN/ES message; existing clients untouched)", async () => {
    mockReadVerifiedServiceBillingStatus.mockResolvedValue({
      state: "active",
      paidThrough: "2027-02-01T00:00:00.000Z",
      trustedPlanKey: "mpm_trainer_5",
      priceId: "price_trainer_5",
    });

    const state: MockState = {
      proUser: { id: "pro-1" },
      studioBillingRow: {
        studioId: "studio-1",
        stripeCustomerId: "cus_1",
        stripeSubscriptionId: "sub_1",
        planCode: "mpm_trainer_5",
        status: "active",
      },
      // 4 active clients + 2 pending invitations + 1 archived client (pending & archived do NOT consume slots!)
      activeMemberships: [
        { studioId: "studio-1", clientUserId: "c1", status: "active", isArchived: false },
        { studioId: "studio-1", clientUserId: "c2", status: "active", isArchived: false },
        { studioId: "studio-1", clientUserId: "c3", status: "active", isArchived: false },
        { studioId: "studio-1", clientUserId: "c4", status: "active", isArchived: false },
        { studioId: "studio-1", clientUserId: "c_invited_1", status: "invited", isArchived: false },
        { studioId: "studio-1", clientUserId: "c_invited_2", status: "invited", isArchived: false },
        { studioId: "studio-1", clientUserId: "c_archived", status: "revoked", isArchived: true },
      ],
      locksAcquired: [],
    };

    // 5th active client succeeds (4 < 5)
    const tx = makeMockTx(state);
    const fifth = await assertProfessionalClientCapacityInTx({
      tx,
      studioId: "studio-1",
      studioType: "studio",
      proUserId: "pro-1",
      clientUserId: "c5",
    });
    expect(fifth.enforced).toBe(true);
    expect(fifth.activeCount).toBe(4);
    expect(state.locksAcquired.some((l) => l.includes("procare-capacity:studio:studio-1"))).toBe(true);

    // Activate 5th client; now at 5/5
    state.activeMemberships.push({
      studioId: "studio-1",
      clientUserId: "c5",
      status: "active",
      isArchived: false,
    });

    // 6th active client MUST be rejected with English + Spanish message
    let caught: any;
    try {
      await assertProfessionalClientCapacityInTx({
        tx,
        studioId: "studio-1",
        studioType: "studio",
        proUserId: "pro-1",
        clientUserId: "c6",
      });
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeInstanceOf(ClientCapacityError);
    expect(caught.code).toBe("CLIENT_CAPACITY_REACHED");
    expect(caught.activeCount).toBe(5);
    expect(caught.capacity).toBe(5);
    expect(caught.message).toContain("(5/5)");
    expect(caught.messageEs).toContain("(5/5)");
    // Existing 5 active clients remain completely untouched
    expect(state.activeMemberships.filter((m) => m.status === "active" && !m.isArchived)).toHaveLength(5);

    // Archiving one client frees a slot so restoration/new enrollment succeeds
    state.activeMemberships[0].status = "revoked";
    state.activeMemberships[0].isArchived = true;
    const afterArchive = await assertProfessionalClientCapacityInTx({
      tx,
      studioId: "studio-1",
      studioType: "studio",
      proUserId: "pro-1",
      clientUserId: "c_archived",
    });
    expect(afterArchive.activeCount).toBe(4);
  });

  test("3. Organization capacity counts across ALL locations & providers covered by the same subscription (never multiplies)", async () => {
    mockReadServiceBillingStatus.mockResolvedValue({
      state: "active",
      paidThrough: "2027-02-01T00:00:00.000Z",
    });

    const orgState: MockState = {
      proUser: { id: "provider-location-b" },
      businessRow: {
        id: "biz-multi-loc",
        ownerUserId: "org-owner",
        plan: "clinical_business_monthly",
        commercialAccessMode: "paid",
        stripeCustomerId: "cus_org_ml",
        stripeSubscriptionId: "sub_org_ml",
        status: "active",
      },
      businessMemberRows: [{ userId: "org-owner" }, { userId: "provider-location-b" }],
      orgStudioRows: [{ id: "studio-loc-a" }, { id: "studio-loc-b" }],
      // 3 clients at Location A + 2 clients at Location B = 5 total across the Organization
      activeMemberships: [
        { studioId: "studio-loc-a", clientUserId: "oc1", status: "active", isArchived: false, organizationId: "biz-multi-loc" },
        { studioId: "studio-loc-a", clientUserId: "oc2", status: "active", isArchived: false, organizationId: "biz-multi-loc" },
        { studioId: "studio-loc-a", clientUserId: "oc3", status: "active", isArchived: false, organizationId: "biz-multi-loc" },
        { studioId: "studio-loc-b", clientUserId: "oc4", status: "active", isArchived: false, organizationId: "biz-multi-loc" },
        { studioId: "studio-loc-b", clientUserId: "oc5", status: "active", isArchived: false, organizationId: "biz-multi-loc" },
      ],
      locksAcquired: [],
    };

    const tx = makeMockTx(orgState);
    await expect(
      assertProfessionalClientCapacityInTx({
        tx,
        studioId: "studio-loc-b",
        studioType: "clinic",
        proUserId: "provider-location-b",
        clientUserId: "oc6",
        attribution: { organizationId: "biz-multi-loc", sourceBusinessId: "biz-multi-loc" },
      }),
    ).rejects.toMatchObject({
      code: "CLIENT_CAPACITY_REACHED",
      scopeType: "organization",
      activeCount: 5,
      capacity: 5,
    });
    expect(orgState.locksAcquired.some((l) => l.includes("procare-capacity:org:biz-multi-loc"))).toBe(true);
  });

  test("4. Unverified or expired commercial Studio/Organization billing fails closed with CLIENT_CAPACITY_BILLING_UNVERIFIED", async () => {
    mockReadVerifiedServiceBillingStatus.mockResolvedValue({
      state: "expired",
      paidThrough: null,
      trustedPlanKey: null,
      priceId: null,
    });
    const studioState: MockState = {
      proUser: { id: "pro-exp" },
      studioBillingRow: {
        studioId: "studio-exp",
        stripeCustomerId: "cus_exp",
        stripeSubscriptionId: "sub_exp",
        planCode: "mpm_trainer_10",
        status: "canceled",
      },
      activeMemberships: [],
      locksAcquired: [],
    };
    await expect(
      assertProfessionalClientCapacityInTx({
        tx: makeMockTx(studioState),
        studioId: "studio-exp",
        studioType: "studio",
        proUserId: "pro-exp",
        clientUserId: "c1",
      }),
    ).rejects.toMatchObject({ code: "CLIENT_CAPACITY_BILLING_UNVERIFIED" });

    mockReadServiceBillingStatus.mockResolvedValue({ state: "needs_review", paidThrough: null });
    const orgState: MockState = {
      proUser: { id: "org-unverified" },
      businessRow: {
        id: "biz-unv",
        ownerUserId: "org-unverified",
        plan: "clinical_business_monthly",
        commercialAccessMode: "paid",
        stripeCustomerId: "cus_unv",
        stripeSubscriptionId: "sub_unv",
        status: "active",
      },
      activeMemberships: [],
      locksAcquired: [],
    };
    await expect(
      assertProfessionalClientCapacityInTx({
        tx: makeMockTx(orgState),
        studioId: "studio-org-unv",
        studioType: "clinic",
        proUserId: "org-unverified",
        clientUserId: "c1",
        attribution: { organizationId: "biz-unv" },
      }),
    ).rejects.toMatchObject({ code: "CLIENT_CAPACITY_BILLING_UNVERIFIED" });
  });

  test("5. Preserves founder/internal, authorized pilot, and onboarding_pilot Organization exemptions", async () => {
    // Founder exempt
    const founderRes = await assertProfessionalClientCapacityInTx({
      tx: makeMockTx({
        proUser: { id: "founder-1", isFounder: true },
        activeMemberships: [],
        locksAcquired: [],
      }),
      studioId: "studio-founder",
      studioType: "studio",
      proUserId: "founder-1",
      clientUserId: "c1",
    });
    expect(founderRes.enforced).toBe(false);
    expect(founderRes.exemptReason).toBe("internal_or_founder");

    // Pilot ProCare grant exempt
    mockGetActivePilotProCareGrant.mockResolvedValue({ id: "grant-1", seatLimit: 25 });
    const pilotRes = await assertProfessionalClientCapacityInTx({
      tx: makeMockTx({
        proUser: { id: "pilot-pro" },
        activeMemberships: [],
        locksAcquired: [],
      }),
      studioId: "studio-pilot",
      studioType: "studio",
      proUserId: "pilot-pro",
      clientUserId: "c1",
    });
    expect(pilotRes.enforced).toBe(false);
    expect(pilotRes.exemptReason).toBe("pilot_arrangement");

    // Onboarding pilot Organization exempt
    mockGetActivePilotProCareGrant.mockResolvedValue(null);
    const orgPilotRes = await assertProfessionalClientCapacityInTx({
      tx: makeMockTx({
        proUser: { id: "pilot-org-owner" },
        businessRow: {
          id: "biz-pilot",
          ownerUserId: "pilot-org-owner",
          plan: "clinical_business_monthly",
          commercialAccessMode: "onboarding_pilot",
          stripeCustomerId: null,
          stripeSubscriptionId: null,
          status: "active",
        },
        activeMemberships: [],
        locksAcquired: [],
      }),
      studioId: "studio-org-pilot",
      studioType: "clinic",
      proUserId: "pilot-org-owner",
      clientUserId: "c1",
      attribution: { organizationId: "biz-pilot" },
    });
    expect(orgPilotRes.enforced).toBe(false);
    expect(orgPilotRes.exemptReason).toBe("pilot_arrangement");
  });

  test("6. Paid-through cancellation ('ending') retains purchased capacity through end of paid period", async () => {
    mockReadVerifiedServiceBillingStatus.mockResolvedValue({
      state: "ending",
      paidThrough: "2027-02-01T00:00:00.000Z",
      trustedPlanKey: "mpm_physician_50",
      priceId: "price_phys_50",
    });
    const endingState: MockState = {
      proUser: { id: "doc-ending" },
      studioBillingRow: {
        studioId: "clinic-ending",
        stripeCustomerId: "cus_doc",
        stripeSubscriptionId: "sub_doc",
        planCode: "mpm_physician_50",
        status: "active",
      },
      activeMemberships: [],
      locksAcquired: [],
    };
    const res = await assertProfessionalClientCapacityInTx({
      tx: makeMockTx(endingState),
      studioId: "clinic-ending",
      studioType: "clinic",
      proUserId: "doc-ending",
      clientUserId: "p1",
    });
    expect(res).toMatchObject({
      enforced: true,
      scopeType: "studio",
      capacity: 50,
      activeCount: 0,
    });
  });

  test("7. Simultaneous competing enrollments serialize under the shared billing-scope lock so only one fills the final slot", async () => {
    mockReadVerifiedServiceBillingStatus.mockResolvedValue({
      state: "active",
      paidThrough: "2027-02-01T00:00:00.000Z",
      trustedPlanKey: "mpm_trainer_5",
      priceId: "price_trainer_5",
    });

    const sharedState: MockState = {
      proUser: { id: "pro-race" },
      studioBillingRow: {
        studioId: "studio-race",
        stripeCustomerId: "cus_race",
        stripeSubscriptionId: "sub_race",
        planCode: "mpm_trainer_5",
        status: "active",
      },
      activeMemberships: [
        { studioId: "studio-race", clientUserId: "c1", status: "active", isArchived: false },
        { studioId: "studio-race", clientUserId: "c2", status: "active", isArchived: false },
        { studioId: "studio-race", clientUserId: "c3", status: "active", isArchived: false },
        { studioId: "studio-race", clientUserId: "c4", status: "active", isArchived: false },
      ],
      locksAcquired: [],
    };

    // Simulate PostgreSQL pg_advisory_xact_lock serialization queue
    let lockChain = Promise.resolve();
    const runSerializedEnrollment = (clientId: string) => {
      const next = lockChain.then(async () => {
        const tx = makeMockTx(sharedState);
        await assertProfessionalClientCapacityInTx({
          tx,
          studioId: "studio-race",
          studioType: "studio",
          proUserId: "pro-race",
          clientUserId: clientId,
        });
        sharedState.activeMemberships.push({
          studioId: "studio-race",
          clientUserId: clientId,
          status: "active",
          isArchived: false,
        });
        return "enrolled";
      });
      lockChain = next.then(
        () => undefined,
        () => undefined,
      );
      return next;
    };

    const results = await Promise.allSettled([
      runSerializedEnrollment("c5_a"),
      runSerializedEnrollment("c5_b"),
    ]);

    const fulfilled = results.filter((r) => r.status === "fulfilled");
    const rejected = results.filter((r) => r.status === "rejected") as PromiseRejectedResult[];
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect(rejected[0].reason).toBeInstanceOf(ClientCapacityError);
    expect(rejected[0].reason.code).toBe("CLIENT_CAPACITY_REACHED");
    expect(sharedState.activeMemberships.filter((m) => m.status === "active")).toHaveLength(5);
  });
});
