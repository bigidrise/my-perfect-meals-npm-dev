import router from "../routes/affiliateRoutes";
import { db } from "../db";
import {
  recoverAffiliateAccount,
  INTERRUPTED_ACTIVATION_MIN_AGE_MS,
} from "../services/affiliateRecoveryService";
import {
  createRewardfulAffiliate,
  createOrganizationRewardfulAffiliate,
  fetchRewardfulAffiliateStrict,
  getRewardfulCampaign,
  RewardfulApiError,
  RewardfulAffiliateConflictError,
} from "../services/rewardfulApi";
import {
  FOUNDING_ORGANIZATION_CAMPAIGN,
  STANDARD_AFFILIATE_CAMPAIGN_TERMS,
} from "../services/organizationRewardfulPolicy";
import {
  PERSONAL_AFFILIATE_AGREEMENT,
  ORGANIZATION_AFFILIATE_AGREEMENT,
} from "../services/affiliateAgreementService";
import { requireAdmin } from "../middleware/requireAdmin";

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
  sendAffiliateReferralInvite: jest.fn(),
  sendRewardfulConnectionConfirmationEmail: jest.fn(),
}));
jest.mock("../services/academyProgression", () => ({ getAcademyProgression: jest.fn() }));
jest.mock("../services/organizationWorkspaceService", () => ({
  resolveActiveWorkspace: jest.fn(),
  WorkspaceContextError: class extends Error {},
}));
jest.mock("../services/organizationPartnerRevenueService", () => ({
  affiliateAccountScope: (id: string) => id,
  partnerRecordScope: (id: string) => id,
  ensureOrganizationPartnerRevenueShell: jest.fn(),
  resolveOrganizationPartnerLifecycle: jest.fn(),
}));

const mock = (v: unknown) => v as jest.Mock;

function routeLayer(routePath: string, method: "get" | "post") {
  const layer = (router as any).stack.find(
    (l: any) => l.route?.path === routePath && l.route?.methods?.[method],
  );
  if (!layer) throw new Error(`Route not found: ${method.toUpperCase()} ${routePath}`);
  return layer;
}

function makeRes() {
  const res: any = {};
  res.status = jest.fn(() => res);
  res.json = jest.fn(() => res);
  return res;
}

describe("Block 4C-6 — Authorized Affiliate Recovery, Suspended Confirmation & Rewardful API Hardening", () => {
  const priorEnv = { ...process.env };
  const originalFetch = global.fetch;

  beforeEach(() => {
    jest.clearAllMocks();
    process.env.NODE_ENV = "development";
    process.env.REWARDFUL_CAMPAIGN_ID = "std-30-24";
    process.env.REWARDFUL_API_SECRET = "mock-secret";
  });

  afterAll(() => {
    process.env = priorEnv;
    global.fetch = originalFetch;
  });

  describe("1. Canonical requireAdmin + MFA middleware enforcement", () => {
    test("POST /admin/recover and POST /organization/attach-existing both mount canonical requireAdmin middleware", () => {
      const recoverStack = routeLayer("/admin/recover", "post").route.stack.map((s: any) => s.handle);
      const attachStack = routeLayer("/organization/attach-existing", "post").route.stack.map((s: any) => s.handle);
      expect(recoverStack).toContain(requireAdmin);
      expect(attachStack).toContain(requireAdmin);
    });
  });

  describe("2. Suspended email-confirmation routes", () => {
    test("returns 409 REWARDFUL_CONNECTION_REVIEW_REQUIRED in Development and 404 in Production", async () => {
      const requestHandler = routeLayer("/organization/attach-existing/request-confirmation", "post").route.stack.at(-1).handle;
      const confirmHandler = routeLayer("/organization/attach-existing/confirm", "post").route.stack.at(-1).handle;

      process.env.NODE_ENV = "development";
      const devReqRes = makeRes();
      await requestHandler({ authUser: { id: "u-1" }, body: { email: "a@b.com" } }, devReqRes);
      expect(devReqRes.status).toHaveBeenCalledWith(409);
      expect(devReqRes.json).toHaveBeenCalledWith(expect.objectContaining({ code: "REWARDFUL_CONNECTION_REVIEW_REQUIRED" }));

      const devConfRes = makeRes();
      await confirmHandler({ body: { token: "legacy-token-123" } }, devConfRes);
      expect(devConfRes.status).toHaveBeenCalledWith(409);
      expect(devConfRes.json).toHaveBeenCalledWith(expect.objectContaining({ code: "REWARDFUL_CONNECTION_REVIEW_REQUIRED" }));

      process.env.NODE_ENV = "production";
      const prodConfRes = makeRes();
      await confirmHandler({ body: { token: "legacy-token-123" } }, prodConfRes);
      expect(prodConfRes.status).toHaveBeenCalledWith(404);
    });
  });

  describe("3. Rewardful API hardening (no raw bodies, bounded timeouts, encoded IDs, distinct error codes)", () => {
    test("createRewardfulAffiliate omits raw external body from exceptions and throws RewardfulApiError", async () => {
      global.fetch = jest.fn().mockResolvedValue({
        ok: false,
        status: 500,
        text: jest.fn().mockResolvedValue("SECRET_UPSTREAM_STACK_TRACE_PII"),
      }) as any;

      await expect(
        createRewardfulAffiliate({
          firstName: "A",
          lastName: "B",
          email: "a@b.com",
          campaignId: "camp-1",
        }),
      ).rejects.toMatchObject({
        name: "RewardfulApiError",
        code: "REWARDFUL_PROVIDER_ERROR",
        status: 500,
      });

      try {
        await createRewardfulAffiliate({ firstName: "A", lastName: "B", email: "a@b.com", campaignId: "camp-1" });
      } catch (err: any) {
        expect(err.message).not.toContain("SECRET_UPSTREAM_STACK_TRACE_PII");
      }
    });

    test("createRewardfulAffiliate and createOrganizationRewardfulAffiliate throw RewardfulAffiliateConflictError on 422", async () => {
      global.fetch = jest.fn().mockResolvedValue({ ok: false, status: 422 }) as any;
      await expect(
        createRewardfulAffiliate({ firstName: "A", lastName: "B", email: "a@b.com", campaignId: "camp-1" }),
      ).rejects.toBeInstanceOf(RewardfulAffiliateConflictError);
      await expect(
        createOrganizationRewardfulAffiliate({ firstName: "A", lastName: "B", email: "a@b.com", campaignId: "camp-1" }),
      ).rejects.toBeInstanceOf(RewardfulAffiliateConflictError);
    });

    test("encodes external identifiers, rejects path traversal IDs, and distinguishes 404 vs 401 vs 429 vs timeout", async () => {
      // Path traversal rejected before fetch
      const fetchSpy = jest.fn();
      global.fetch = fetchSpy as any;
      await expect(fetchRewardfulAffiliateStrict("../admin/secret")).rejects.toMatchObject({
        code: "REWARDFUL_INVALID_IDENTIFIER",
      });
      expect(fetchSpy).not.toHaveBeenCalled();

      // 404 returns null
      global.fetch = jest.fn().mockResolvedValue({ ok: false, status: 404 }) as any;
      await expect(fetchRewardfulAffiliateStrict("aff 123?x=1")).resolves.toBeNull();
      expect((global.fetch as jest.Mock).mock.calls[0][0]).toContain("/affiliates/aff%20123%3Fx%3D1");

      // 401 -> REWARDFUL_AUTH_ERROR
      global.fetch = jest.fn().mockResolvedValue({ ok: false, status: 401 }) as any;
      await expect(fetchRewardfulAffiliateStrict("aff-1")).rejects.toMatchObject({ code: "REWARDFUL_AUTH_ERROR", status: 401 });

      // 429 -> REWARDFUL_RATE_LIMITED
      global.fetch = jest.fn().mockResolvedValue({ ok: false, status: 429 }) as any;
      await expect(getRewardfulCampaign("camp-1")).rejects.toMatchObject({ code: "REWARDFUL_RATE_LIMITED", status: 429 });

      // Timeout -> REWARDFUL_TIMEOUT
      const timeoutErr = Object.assign(new Error("aborted"), { name: "TimeoutError" });
      global.fetch = jest.fn().mockRejectedValue(timeoutErr) as any;
      await expect(fetchRewardfulAffiliateStrict("aff-1")).rejects.toMatchObject({ code: "REWARDFUL_TIMEOUT" });
      expect((global.fetch as jest.Mock).mock.calls[0][1].signal).toBeDefined();
    });
  });

  describe("4. Authorized Affiliate Recovery Service (personal & organization)", () => {
    const now = new Date("2026-12-13T12:00:00Z");

    function setupTxMock(selectQueue: unknown[][], updateReturns: unknown[] = [{ id: 10, rewardfulAffiliateId: "rf-ok", rewardfulState: "active" }]) {
      const queue = [...selectQueue];
      const inserted: any[] = [];
      const updated: any[] = [];
      const executeSpy = jest.fn().mockResolvedValue(undefined);

      const tx: any = {
        execute: executeSpy,
        select: jest.fn(() => {
          const chain: any = {};
          chain.from = jest.fn(() => chain);
          chain.where = jest.fn(() => chain);
          chain.orderBy = jest.fn(() => chain);
          chain.limit = jest.fn(async () => queue.shift() ?? []);
          chain.for = jest.fn(async () => queue.shift() ?? []);
          return chain;
        }),
        update: jest.fn(() => ({
          set: (vals: any) => {
            updated.push(vals);
            return {
              where: () => ({
                returning: async () => updateReturns,
              }),
            };
          },
        })),
        insert: jest.fn(() => ({
          values: jest.fn(async (vals: any) => {
            inserted.push(vals);
          }),
        })),
      };
      mock(db.transaction).mockImplementation(async (cb: any) => cb(tx));
      return { tx, inserted, updated, executeSpy };
    }

    test("recovers personal interrupted_activation from reconciliation_required with verified external evidence and audit log", async () => {
      global.fetch = jest.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({
          id: "rf-personal-1",
          email: "creator@example.com",
          state: "active",
          links: [{ id: "l1", url: "https://mpm.ref/c1", token: "c1" }],
          campaign: { id: "std-30-24", name: STANDARD_AFFILIATE_CAMPAIGN_TERMS.name },
        }),
      }) as any;

      const { inserted, updated, executeSpy } = setupTxMock(
        [
          // 1. locked userAffiliateAccounts row
          [{ id: 10, userId: "u-creator", organizationId: null, rewardfulAffiliateId: null, rewardfulState: "reconciliation_required", activatedAt: null, updatedAt: new Date("2026-12-13T11:00:00Z") }],
          // 2. global uniqueness check
          [],
          // 3. partnerActivityLog entries
          [
            {
              action: "affiliate_external_identity_received",
              details: { scope: "personal", accountId: 10, organizationId: null, externalAffiliateId: "rf-personal-1" },
            },
            {
              action: "affiliate_activation_claimed",
              details: {
                scope: "personal",
                accountId: 10,
                organizationId: null,
                campaignId: "std-30-24",
                contactEmail: "creator@example.com",
                agreementDocumentType: PERSONAL_AFFILIATE_AGREEMENT.documentType,
                agreementVersion: PERSONAL_AFFILIATE_AGREEMENT.version,
                agreementAcceptedAt: "2026-12-13T10:59:00.000Z",
                commissionTerms: STANDARD_AFFILIATE_CAMPAIGN_TERMS,
              },
            },
          ],
          // 4. userDocumentAcceptance row
          [{ id: "doc-1", acceptedAt: new Date("2026-12-13T10:59:00.000Z") }],
        ],
        [{ id: 10, userId: "u-creator", organizationId: null, rewardfulAffiliateId: "rf-personal-1", rewardfulState: "active", rewardfulReferralUrl: "https://mpm.ref/c1" }],
      );

      const res = await recoverAffiliateAccount({
        actorUserId: "admin-1",
        accountId: 10,
        scope: "personal",
        ownerUserId: "u-creator",
        mode: "interrupted_activation",
        rewardfulAffiliateId: "rf-personal-1",
        recoveryReason: "Verified post-create DB timeout recovery from Rewardful ID log.",
        now,
      });

      expect(executeSpy).toHaveBeenCalledTimes(2); // account + rewardfulId advisory locks
      expect(res.rewardfulAffiliateId).toBe("rf-personal-1");
      expect(res.previousState).toBe("reconciliation_required");
      expect(updated[0]).toMatchObject({
        rewardfulAffiliateId: "rf-personal-1",
        rewardfulState: "active",
        rewardfulCampaignId: "std-30-24",
      });
      expect(inserted[0]).toMatchObject({
        action: "affiliate_account_recovered",
        actorId: "admin-1",
        userId: "u-creator",
      });
    });

    test("rejects setup_in_progress recovery when activation may still be running (< 2 min old)", async () => {
      global.fetch = jest.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({
          id: "rf-1",
          email: "creator@example.com",
          state: "active",
          links: [],
          campaign: { id: "std-30-24", name: STANDARD_AFFILIATE_CAMPAIGN_TERMS.name },
        }),
      }) as any;

      setupTxMock([
        [{
          id: 11,
          userId: "u-creator",
          organizationId: null,
          rewardfulAffiliateId: null,
          rewardfulState: "setup_in_progress",
          updatedAt: new Date(now.getTime() - (INTERRUPTED_ACTIVATION_MIN_AGE_MS - 30_000)),
        }],
        [],
      ]);

      await expect(
        recoverAffiliateAccount({
          actorUserId: "admin-1",
          accountId: 11,
          scope: "personal",
          ownerUserId: "u-creator",
          mode: "interrupted_activation",
          rewardfulAffiliateId: "rf-1",
          recoveryReason: "Attempting early recovery while request may still be in flight.",
          now,
        }),
      ).rejects.toMatchObject({ code: "ACTIVATION_STILL_IN_PROGRESS", status: 409 });
    });

    test("rejects interrupted_activation without external identity log unless explicit externalEvidenceReference is provided", async () => {
      global.fetch = jest.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({
          id: "rf-timeout-1",
          email: "creator@example.com",
          state: "active",
          links: [],
          campaign: { id: "std-30-24", name: STANDARD_AFFILIATE_CAMPAIGN_TERMS.name },
        }),
      }) as any;

      setupTxMock([
        [{ id: 12, userId: "u-creator", organizationId: null, rewardfulAffiliateId: null, rewardfulState: "reconciliation_required", updatedAt: new Date("2026-12-13T10:00:00Z") }],
        [],
        [
          {
            action: "affiliate_activation_claimed",
            details: {
              scope: "personal",
              accountId: 12,
              organizationId: null,
              campaignId: "std-30-24",
              contactEmail: "creator@example.com",
              agreementDocumentType: PERSONAL_AFFILIATE_AGREEMENT.documentType,
              agreementVersion: PERSONAL_AFFILIATE_AGREEMENT.version,
              agreementAcceptedAt: "2026-12-13T10:00:00.000Z",
            },
          },
        ],
        [{ id: "doc-1", acceptedAt: new Date("2026-12-13T10:00:00.000Z") }],
      ]);

      await expect(
        recoverAffiliateAccount({
          actorUserId: "admin-1",
          accountId: 12,
          scope: "personal",
          ownerUserId: "u-creator",
          mode: "interrupted_activation",
          rewardfulAffiliateId: "rf-timeout-1",
          recoveryReason: "Email matched in Rewardful without external evidence reference.",
          now,
        }),
      ).rejects.toMatchObject({ code: "REWARDFUL_RECOVERY_EVIDENCE_REQUIRED", status: 409 });
    });

    test("historical_repair preserves existing negotiated 40% / 60-month organization terms and original dates untouched", async () => {
      const legacyAcceptedAt = new Date("2025-04-01T00:00:00Z");
      const legacyCreatedAt = new Date("2025-04-02T00:00:00Z");

      global.fetch = jest.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({
          id: "rf-legacy-40",
          email: "founder@clinic.org",
          state: "active",
          links: [{ id: "l2", url: "https://mpm.ref/clinic", token: "clinic" }],
          campaign: { id: "legacy-40-campaign", name: "Legacy 40% Partner Program" },
        }),
      }) as any;

      const { inserted, updated } = setupTxMock(
        [
          // 1. unlinked organization shell
          [{ id: 25, userId: "u-org-owner", organizationId: "org-legacy-40", rewardfulAffiliateId: null, rewardfulState: "not_activated", activatedAt: null, rewardfulCampaignId: null }],
          // 2. global uniqueness check
          [],
          // 3. locked partnerRecords row with 40% / 60m negotiated terms
          [{
            id: 99,
            organizationId: "org-legacy-40",
            rewardfulAffiliateId: "rf-legacy-40",
            acceptedAt: legacyAcceptedAt,
            rewardfulCreatedAt: legacyCreatedAt,
            commissionRate: 40,
            commissionMonths: 60,
            referralCampaignName: "Legacy 40% Partner Program",
            contactEmail: "founder@clinic.org",
          }],
        ],
        [{ id: 25, userId: "u-org-owner", organizationId: "org-legacy-40", rewardfulAffiliateId: "rf-legacy-40", rewardfulState: "active", activatedAt: legacyCreatedAt }],
      );

      const res = await recoverAffiliateAccount({
        actorUserId: "admin-1",
        accountId: 25,
        scope: "organization",
        ownerUserId: "u-org-owner",
        organizationId: "org-legacy-40",
        mode: "historical_repair",
        rewardfulAffiliateId: "rf-legacy-40",
        recoveryReason: "Re-linking historical 40% clinic partner shell after migration audit.",
        now,
      });

      expect(res.mode).toBe("historical_repair");
      // Only userAffiliateAccounts was updated — partnerRecords (40%/60m & dates) was NOT mutated!
      expect(updated).toHaveLength(1);
      expect(updated[0].activatedAt).toEqual(legacyCreatedAt);
      expect(inserted[0].details).toMatchObject({
        mode: "historical_repair",
        preservedAcceptedAt: legacyAcceptedAt.toISOString(),
        preservedCommissionRate: 40,
        preservedCommissionMonths: 60,
      });
    });

    test("rejects duplicate Rewardful ID already assigned to another personal or organization account", async () => {
      global.fetch = jest.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({
          id: "rf-taken",
          email: "org@example.com",
          state: "active",
          links: [],
          campaign: { id: FOUNDING_ORGANIZATION_CAMPAIGN.id, name: FOUNDING_ORGANIZATION_CAMPAIGN.name },
        }),
      }) as any;

      setupTxMock([
        [{ id: 30, userId: "u-org", organizationId: "org-b", rewardfulAffiliateId: null, rewardfulState: "reconciliation_required" }],
        [{ id: 5, organizationId: null }], // Already owned by personal account #5!
      ]);

      await expect(
        recoverAffiliateAccount({
          actorUserId: "admin-1",
          accountId: 30,
          scope: "organization",
          ownerUserId: "u-org",
          organizationId: "org-b",
          mode: "interrupted_activation",
          rewardfulAffiliateId: "rf-taken",
          recoveryReason: "Attempting to recover duplicate Rewardful ID across scopes.",
          now,
        }),
      ).rejects.toMatchObject({ code: "REWARDFUL_AFFILIATE_ALREADY_ASSIGNED", status: 409 });
    });
  });
});
