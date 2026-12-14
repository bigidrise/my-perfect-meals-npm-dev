import { createHmac } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import router, { handleRewardfulWebhook } from "../routes/affiliateRoutes";
import { db } from "../db";
import { recoverAffiliateAccount } from "../services/affiliateRecoveryService";
import {
  createRewardfulAffiliate,
  createOrganizationRewardfulAffiliate,
  fetchRewardfulAffiliateStrict,
  getRewardfulAffiliateByEmail,
  getRewardfulCampaign,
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

const OP_UUID = "11111111-1111-4111-8111-111111111111";
const ACC_UUID = "22222222-2222-4222-8222-222222222222";
const ACCEPTED_AT = new Date("2026-12-13T10:59:00.000Z");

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

function mockRewardfulResponses(affiliate: any, campaign: any) {
  global.fetch = jest.fn(async (url: string) => {
    if (String(url).includes("/campaigns/")) {
      return { ok: true, status: 200, json: async () => campaign };
    }
    return { ok: true, status: 200, json: async () => affiliate };
  }) as any;
}

function setupTxMock(
  selectQueue: unknown[][],
  updateReturns: unknown[] = [{ id: 10, rewardfulAffiliateId: "rf-personal-1", rewardfulState: "active" }],
  options?: { failInsert?: boolean },
) {
  const queue = [...selectQueue];
  const inserted: any[] = [];
  const updated: any[] = [];

  const tx: any = {
    select: jest.fn(() => {
      const chain: any = {};
      chain.from = jest.fn(() => chain);
      chain.where = jest.fn(() => {
        const next = queue.shift() ?? [];
        const res: any = Promise.resolve(next);
        res.limit = jest.fn(async () => next);
        res.for = jest.fn(async () => next);
        return res;
      });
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
        if (options?.failInsert) throw new Error("Audit insert failed");
        inserted.push(vals);
      }),
    })),
  };
  mock(db.transaction).mockImplementation(async (cb: any) => cb(tx));
  return { tx, inserted, updated };
}

function personalEvidenceLogs(overrides: Partial<{
  accountId: number;
  actorId: string;
  opId: string;
  accId: string;
  extId: string;
  campaignId: string;
  email: string;
  acceptedAt: string;
  terms: any;
}> = {}) {
  const accountId = overrides.accountId ?? 10;
  const actorId = overrides.actorId ?? "u-creator";
  const opId = overrides.opId ?? OP_UUID;
  const accId = overrides.accId ?? ACC_UUID;
  const extId = overrides.extId ?? "rf-personal-1";
  const campaignId = overrides.campaignId ?? "std-30-24";
  const email = overrides.email ?? "creator@example.com";
  const acceptedAt = overrides.acceptedAt ?? ACCEPTED_AT.toISOString();
  const terms = overrides.terms ?? STANDARD_AFFILIATE_CAMPAIGN_TERMS;
  return [
    {
      id: 101,
      createdAt: new Date("2026-12-13T11:00:00.000Z"),
      action: "affiliate_activation_claimed",
      userId: actorId,
      actorId,
      details: {
        activationOperationId: opId,
        scope: "personal",
        accountId,
        organizationId: null,
        campaignId,
        contactEmail: email,
        agreementAcceptanceId: accId,
        agreementDocumentType: PERSONAL_AFFILIATE_AGREEMENT.documentType,
        agreementVersion: PERSONAL_AFFILIATE_AGREEMENT.version,
        agreementAcceptedAt: acceptedAt,
        commissionTerms: terms,
      },
    },
    {
      id: 102,
      createdAt: new Date("2026-12-13T11:00:05.000Z"),
      action: "affiliate_external_identity_received",
      userId: actorId,
      actorId,
      details: {
        activationOperationId: opId,
        scope: "personal",
        accountId,
        organizationId: null,
        externalAffiliateId: extId,
        expectedCampaignId: campaignId,
        returnedCampaignId: campaignId,
      },
    },
    {
      id: 103,
      createdAt: new Date("2026-12-13T11:00:10.000Z"),
      action: "affiliate_activation_reconciliation_required",
      userId: actorId,
      actorId,
      details: {
        activationOperationId: opId,
        scope: "personal",
        accountId,
        organizationId: null,
        externalAffiliateId: extId,
        errorCode: "ACTIVATION_RECONCILIATION_REQUIRED",
      },
    },
  ];
}

describe("TASK 3B-112 — Final Affiliate Security Corrections", () => {
  const priorEnv = { ...process.env };
  const originalFetch = global.fetch;
  const now = new Date("2026-12-13T12:00:00Z");

  beforeEach(() => {
    jest.clearAllMocks();
    process.env.NODE_ENV = "development";
    process.env.REWARDFUL_CAMPAIGN_ID = "std-30-24";
    process.env.REWARDFUL_API_SECRET = "mock-secret";
    process.env.REWARDFUL_WEBHOOK_SECRET = "mock-webhook-secret";
  });

  afterAll(() => {
    process.env = priorEnv;
    global.fetch = originalFetch;
  });

  // ── 1. Administrative Endpoints & MFA Restrictions ─────────────────────────

  describe("1. Administrative endpoint restrictions & no SSO link exposure", () => {
    test("POST /admin/recover requires canonical requireAdmin and never returns portalUrl SSO link", async () => {
      const recoverStack = routeLayer("/admin/recover", "post").route.stack.map((s: any) => s.handle);
      expect(recoverStack).toContain(requireAdmin);

      mockRewardfulResponses(
        { id: "rf-personal-1", email: "creator@example.com", state: "active", links: [{ url: "https://mpm.ref/c1", token: "c1" }], campaign: { id: "std-30-24", name: STANDARD_AFFILIATE_CAMPAIGN_TERMS.name } },
        { id: "std-30-24", name: STANDARD_AFFILIATE_CAMPAIGN_TERMS.name, reward_type: "percent", commission_percent: 30, max_commission_period_months: 24 },
      );

      setupTxMock([
        [{ id: 10, userId: "u-creator", organizationId: null, rewardfulAffiliateId: null, rewardfulState: "reconciliation_required", activatedAt: null }],
        [],
        personalEvidenceLogs(),
        [], // no conflicting account logs
        [{ id: ACC_UUID, userId: "u-creator", documentType: PERSONAL_AFFILIATE_AGREEMENT.documentType, version: 1, acceptedAt: ACCEPTED_AT }],
        [{ id: 100, createdAt: ACCEPTED_AT, action: "affiliate_agreement_accepted", userId: "u-creator", actorId: "u-creator", details: { scope: "personal", organizationId: null, agreementAcceptanceId: ACC_UUID, documentType: PERSONAL_AFFILIATE_AGREEMENT.documentType, agreementVersion: 1, acceptedAt: ACCEPTED_AT.toISOString(), commissionTerms: STANDARD_AFFILIATE_CAMPAIGN_TERMS } }],
      ]);

      const res = makeRes();
      await routeLayer("/admin/recover", "post").route.stack.at(-1).handle(
        {
          authUser: { id: "admin-1" },
          body: {
            accountId: 10,
            scope: "personal",
            ownerUserId: "u-creator",
            mode: "interrupted_activation",
            activationOperationId: OP_UUID,
            agreementAcceptanceId: ACC_UUID,
            rewardfulAffiliateId: "rf-personal-1",
            recoveryReason: "Post-create DB failure verified with exact operation UUID.",
          },
        },
        res,
      );

      expect(res.json).toHaveBeenCalledWith(expect.objectContaining({
        ok: true,
        rewardfulAffiliateId: "rf-personal-1",
        newState: "active",
      }));
      const payload = res.json.mock.calls[0][0];
      expect(payload.portalUrl).toBeUndefined();
    });

    test("keeps historical_repair, legacy /organization/attach-existing, and email-confirmation routes suspended", async () => {
      await expect(
        recoverAffiliateAccount({
          actorUserId: "admin-1",
          accountId: 10,
          scope: "personal",
          ownerUserId: "u-creator",
          mode: "historical_repair",
          activationOperationId: OP_UUID,
          agreementAcceptanceId: ACC_UUID,
          rewardfulAffiliateId: "rf-1",
          recoveryReason: "Attempting suspended historical recovery mode.",
          now,
        }),
      ).rejects.toMatchObject({ code: "HISTORICAL_RECOVERY_SUSPENDED", status: 409 });

      const attachRes = makeRes();
      await routeLayer("/organization/attach-existing", "post").route.stack.at(-1).handle(
        { authUser: { id: "admin-1" }, body: { rewardfulAffiliateId: "rf-1" } },
        attachRes,
      );
      expect(attachRes.status).toHaveBeenCalledWith(409);

      const confirmRes = makeRes();
      await routeLayer("/organization/attach-existing/confirm", "post").route.stack.at(-1).handle(
        { body: { token: "legacy-token" } },
        confirmRes,
      );
      expect(confirmRes.status).toHaveBeenCalledWith(409);
    });
  });

  // ── 2. Personal & Organization Recovery Evidence, States & Concurrency ─────

  describe("2. Strict reconciliation recovery (personal & organization)", () => {
    test("organization recovery succeeds when accepting manager differs from account owner, preserving pending state and negotiated terms", async () => {
      mockRewardfulResponses(
        { id: "rf-org-1", email: "billing@clinic.org", state: "pending", links: [], campaign: { id: FOUNDING_ORGANIZATION_CAMPAIGN.id, name: FOUNDING_ORGANIZATION_CAMPAIGN.name } },
        { id: FOUNDING_ORGANIZATION_CAMPAIGN.id, name: FOUNDING_ORGANIZATION_CAMPAIGN.name, reward_type: "percent", commission_percent: 50, max_commission_period_months: 48 },
      );

      const { updated, inserted } = setupTxMock(
        [
          // 1. org affiliate account owned by u-owner
          [{ id: 20, userId: "u-owner", organizationId: "org-1", rewardfulAffiliateId: null, rewardfulState: "reconciliation_required", activatedAt: null }],
          // 2. global uniqueness
          [],
          // 3. operation logs accepted by org admin manager u-manager (!== u-owner!)
          [
            {
              id: 201,
              createdAt: new Date("2026-12-13T11:00:00.000Z"),
              action: "affiliate_activation_claimed",
              userId: "u-manager",
              actorId: "u-manager",
              details: {
                activationOperationId: OP_UUID,
                scope: "organization",
                accountId: 20,
                organizationId: "org-1",
                partnerRecordId: 77,
                campaignId: FOUNDING_ORGANIZATION_CAMPAIGN.id,
                contactEmail: "billing@clinic.org",
                agreementAcceptanceId: ACC_UUID,
                agreementDocumentType: ORGANIZATION_AFFILIATE_AGREEMENT.documentType,
                agreementVersion: 1,
                agreementAcceptedAt: ACCEPTED_AT.toISOString(),
                commissionTerms: FOUNDING_ORGANIZATION_CAMPAIGN,
              },
            },
            {
              id: 202,
              createdAt: new Date("2026-12-13T11:00:05.000Z"),
              action: "affiliate_external_identity_received",
              userId: "u-manager",
              actorId: "u-manager",
              details: {
                activationOperationId: OP_UUID,
                scope: "organization",
                accountId: 20,
                organizationId: "org-1",
                externalAffiliateId: "rf-org-1",
                expectedCampaignId: FOUNDING_ORGANIZATION_CAMPAIGN.id,
                returnedCampaignId: FOUNDING_ORGANIZATION_CAMPAIGN.id,
              },
            },
            {
              id: 203,
              createdAt: new Date("2026-12-13T11:00:10.000Z"),
              action: "affiliate_activation_reconciliation_required",
              userId: "u-manager",
              actorId: "u-manager",
              details: {
                activationOperationId: OP_UUID,
                scope: "organization",
                accountId: 20,
                organizationId: "org-1",
                externalAffiliateId: "rf-org-1",
              },
            },
          ],
          // 3b. no conflicting account logs
          [],
          // 4. exact legal acceptance UUID signed by u-manager
          [{ id: ACC_UUID, userId: "u-manager", documentType: ORGANIZATION_AFFILIATE_AGREEMENT.documentType, version: 1, acceptedAt: ACCEPTED_AT }],
          // 5. affiliate_agreement_accepted audit row
          [{
            id: 200,
            createdAt: ACCEPTED_AT,
            action: "affiliate_agreement_accepted",
            userId: "u-manager",
            actorId: "u-manager",
            details: {
              scope: "organization",
              organizationId: "org-1",
              agreementAcceptanceId: ACC_UUID,
              documentType: ORGANIZATION_AFFILIATE_AGREEMENT.documentType,
              agreementVersion: 1,
              acceptedAt: ACCEPTED_AT.toISOString(),
              commissionTerms: FOUNDING_ORGANIZATION_CAMPAIGN,
            },
          }],
          // 6. locked exact partnerRecord #77
          [{ id: 77, organizationId: "org-1", partnerTier: "founding_partner", rewardfulAffiliateId: null, commissionRate: null, commissionMonths: null, referralCampaignName: null }],
        ],
        [{ id: 77 }],
      );
      // Adjust mock so first update (partnerRecords) returns [{ id: 77 }] and second (userAffiliateAccounts) returns updated account
      let updCall = 0;
      const orgUpdated: any[] = [];
      mock(db.transaction).mockImplementationOnce(async (cb: any) => {
        const selectQ: unknown[][] = [
          [{ id: 20, userId: "u-owner", organizationId: "org-1", rewardfulAffiliateId: null, rewardfulState: "reconciliation_required", activatedAt: null }],
          [],
          [
            { id: 201, createdAt: new Date("2026-12-13T11:00:00.000Z"), action: "affiliate_activation_claimed", userId: "u-manager", actorId: "u-manager", details: { activationOperationId: OP_UUID, scope: "organization", accountId: 20, organizationId: "org-1", partnerRecordId: 77, campaignId: FOUNDING_ORGANIZATION_CAMPAIGN.id, contactEmail: "billing@clinic.org", agreementAcceptanceId: ACC_UUID, agreementDocumentType: ORGANIZATION_AFFILIATE_AGREEMENT.documentType, agreementVersion: 1, agreementAcceptedAt: ACCEPTED_AT.toISOString(), commissionTerms: FOUNDING_ORGANIZATION_CAMPAIGN } },
            { id: 202, createdAt: new Date("2026-12-13T11:00:05.000Z"), action: "affiliate_external_identity_received", userId: "u-manager", actorId: "u-manager", details: { activationOperationId: OP_UUID, scope: "organization", accountId: 20, organizationId: "org-1", externalAffiliateId: "rf-org-1", expectedCampaignId: FOUNDING_ORGANIZATION_CAMPAIGN.id, returnedCampaignId: FOUNDING_ORGANIZATION_CAMPAIGN.id } },
            { id: 203, createdAt: new Date("2026-12-13T11:00:10.000Z"), action: "affiliate_activation_reconciliation_required", userId: "u-manager", actorId: "u-manager", details: { activationOperationId: OP_UUID, scope: "organization", accountId: 20, organizationId: "org-1", externalAffiliateId: "rf-org-1" } },
          ],
          [],
          [{ id: ACC_UUID, userId: "u-manager", documentType: ORGANIZATION_AFFILIATE_AGREEMENT.documentType, version: 1, acceptedAt: ACCEPTED_AT }],
          [{ id: 200, createdAt: ACCEPTED_AT, action: "affiliate_agreement_accepted", userId: "u-manager", actorId: "u-manager", details: { scope: "organization", organizationId: "org-1", agreementAcceptanceId: ACC_UUID, documentType: ORGANIZATION_AFFILIATE_AGREEMENT.documentType, agreementVersion: 1, acceptedAt: ACCEPTED_AT.toISOString(), commissionTerms: FOUNDING_ORGANIZATION_CAMPAIGN } }],
          [{ id: 77, organizationId: "org-1", partnerTier: "founding_partner", rewardfulAffiliateId: null, commissionRate: null, commissionMonths: null, referralCampaignName: null }],
        ];
        const tx: any = {
          select: jest.fn(() => {
            const c: any = { from: () => c, where: () => { const next = selectQ.shift() ?? []; const r: any = Promise.resolve(next); r.limit = async () => next; r.for = async () => next; return r; } };
            return c;
          }),
          update: jest.fn(() => ({
            set: (vals: any) => {
              orgUpdated.push(vals);
              const idx = updCall++;
              return {
                where: () => ({
                  returning: async () =>
                    idx === 0
                      ? [{ id: 77 }]
                      : [{ id: 20, userId: "u-owner", organizationId: "org-1", rewardfulAffiliateId: "rf-org-1", rewardfulState: "pending" }],
                }),
              };
            },
          })),
          insert: jest.fn(() => ({ values: async (v: any) => { inserted.push(v); } })),
        };
        return cb(tx);
      });

      const res = await recoverAffiliateAccount({
        actorUserId: "admin-1",
        accountId: 20,
        scope: "organization",
        ownerUserId: "u-owner",
        organizationId: "org-1",
        mode: "interrupted_activation",
        activationOperationId: OP_UUID,
        agreementAcceptanceId: ACC_UUID,
        rewardfulAffiliateId: "rf-org-1",
        recoveryReason: "Verified organization post-create DB failure with matching UUIDs.",
        now,
      });

      // Pending state preserved (NOT promoted to active) and activatedAt not fabricated
      expect(res.newState).toBe("pending");
      expect(orgUpdated[1].rewardfulState).toBe("pending");
      expect(orgUpdated[1].activatedAt).toBeUndefined();
      expect(inserted[0].details.recoveredAt).toBe(now.toISOString());
      expect(inserted[0].details.acceptingActorUserId).toBe("u-manager");
    });

    test("rejects setup_in_progress recovery regardless of age (even 24 hours old)", async () => {
      mockRewardfulResponses(
        { id: "rf-1", email: "creator@example.com", state: "active", links: [], campaign: { id: "std-30-24", name: STANDARD_AFFILIATE_CAMPAIGN_TERMS.name } },
        { id: "std-30-24", name: STANDARD_AFFILIATE_CAMPAIGN_TERMS.name, reward_type: "percent", commission_percent: 30, max_commission_period_months: 24 },
      );

      setupTxMock([
        [{ id: 11, userId: "u-creator", organizationId: null, rewardfulAffiliateId: null, rewardfulState: "setup_in_progress", updatedAt: new Date("2026-12-12T00:00:00Z") }],
      ]);

      await expect(
        recoverAffiliateAccount({
          actorUserId: "admin-1",
          accountId: 11,
          scope: "personal",
          ownerUserId: "u-creator",
          mode: "interrupted_activation",
          activationOperationId: OP_UUID,
          agreementAcceptanceId: ACC_UUID,
          rewardfulAffiliateId: "rf-1",
          recoveryReason: "Attempting recovery on 24h-old setup_in_progress row.",
          now,
        }),
      ).rejects.toMatchObject({ code: "ACCOUNT_NOT_IN_RECOVERABLE_STATE", status: 409 });
    });

    test("rejects missing/invalid operation UUID, acceptance UUID, disabled/suspicious/unknown states, and conflicting evidence", async () => {
      // Missing/invalid operation UUID
      await expect(
        recoverAffiliateAccount({
          actorUserId: "admin-1",
          accountId: 10,
          scope: "personal",
          ownerUserId: "u-creator",
          mode: "interrupted_activation",
          activationOperationId: "not-a-uuid",
          agreementAcceptanceId: ACC_UUID,
          rewardfulAffiliateId: "rf-1",
          recoveryReason: "Testing missing operation UUID rejection.",
          now,
        }),
      ).rejects.toMatchObject({ code: "ACTIVATION_OPERATION_ID_REQUIRED", status: 400 });

      // Disabled / suspicious / unknown Rewardful states rejected
      for (const badState of ["disabled", "suspicious", "unknown_state"]) {
        mockRewardfulResponses(
          { id: "rf-1", email: "creator@example.com", state: badState, links: [], campaign: { id: "std-30-24", name: STANDARD_AFFILIATE_CAMPAIGN_TERMS.name } },
          { id: "std-30-24", name: STANDARD_AFFILIATE_CAMPAIGN_TERMS.name, reward_type: "percent", commission_percent: 30, max_commission_period_months: 24 },
        );
        await expect(
          recoverAffiliateAccount({
            actorUserId: "admin-1",
            accountId: 10,
            scope: "personal",
            ownerUserId: "u-creator",
            mode: "interrupted_activation",
            activationOperationId: OP_UUID,
            agreementAcceptanceId: ACC_UUID,
            rewardfulAffiliateId: "rf-1",
            recoveryReason: "Testing disallowed external Rewardful account state.",
            now,
          }),
        ).rejects.toMatchObject({ code: "REWARDFUL_INVALID_ACCOUNT_STATE", status: 409 });
      }

      // Cross-account evidence rejected
      mockRewardfulResponses(
        { id: "rf-personal-1", email: "creator@example.com", state: "active", links: [], campaign: { id: "std-30-24", name: STANDARD_AFFILIATE_CAMPAIGN_TERMS.name } },
        { id: "std-30-24", name: STANDARD_AFFILIATE_CAMPAIGN_TERMS.name, reward_type: "percent", commission_percent: 30, max_commission_period_months: 24 },
      );
      setupTxMock([
        [{ id: 10, userId: "u-creator", organizationId: null, rewardfulAffiliateId: null, rewardfulState: "reconciliation_required" }],
        [],
        personalEvidenceLogs({ accountId: 999 }), // Evidence belongs to different account #999!
        [],
      ]);
      await expect(
        recoverAffiliateAccount({
          actorUserId: "admin-1",
          accountId: 10,
          scope: "personal",
          ownerUserId: "u-creator",
          mode: "interrupted_activation",
          activationOperationId: OP_UUID,
          agreementAcceptanceId: ACC_UUID,
          rewardfulAffiliateId: "rf-personal-1",
          recoveryReason: "Testing cross-account evidence conflict rejection.",
          now,
        }),
      ).rejects.toMatchObject({ code: "REWARDFUL_RECOVERY_EVIDENCE_CONFLICT", status: 409 });

      // Timestamp mismatch on legal acceptance rejected
      setupTxMock([
        [{ id: 10, userId: "u-creator", organizationId: null, rewardfulAffiliateId: null, rewardfulState: "reconciliation_required" }],
        [],
        personalEvidenceLogs(),
        [],
        [{ id: ACC_UUID, userId: "u-creator", documentType: PERSONAL_AFFILIATE_AGREEMENT.documentType, version: 1, acceptedAt: new Date("2020-01-01T00:00:00Z") }],
      ]);
      await expect(
        recoverAffiliateAccount({
          actorUserId: "admin-1",
          accountId: 10,
          scope: "personal",
          ownerUserId: "u-creator",
          mode: "interrupted_activation",
          activationOperationId: OP_UUID,
          agreementAcceptanceId: ACC_UUID,
          rewardfulAffiliateId: "rf-personal-1",
          recoveryReason: "Testing mismatched acceptance timestamp rejection.",
          now,
        }),
      ).rejects.toMatchObject({ code: "AFFILIATE_AGREEMENT_EVIDENCE_REQUIRED", status: 409 });

      // Concurrent recovery conflict (conditional UPDATE returns 0 rows)
      setupTxMock(
        [
          [{ id: 10, userId: "u-creator", organizationId: null, rewardfulAffiliateId: null, rewardfulState: "reconciliation_required" }],
          [],
          personalEvidenceLogs(),
          [],
          [{ id: ACC_UUID, userId: "u-creator", documentType: PERSONAL_AFFILIATE_AGREEMENT.documentType, version: 1, acceptedAt: ACCEPTED_AT }],
          [{ id: 100, createdAt: ACCEPTED_AT, action: "affiliate_agreement_accepted", userId: "u-creator", actorId: "u-creator", details: { scope: "personal", organizationId: null, agreementAcceptanceId: ACC_UUID, documentType: PERSONAL_AFFILIATE_AGREEMENT.documentType, agreementVersion: 1, acceptedAt: ACCEPTED_AT.toISOString(), commissionTerms: STANDARD_AFFILIATE_CAMPAIGN_TERMS } }],
        ],
        [], // 0 rows updated concurrently!
      );
      await expect(
        recoverAffiliateAccount({
          actorUserId: "admin-1",
          accountId: 10,
          scope: "personal",
          ownerUserId: "u-creator",
          mode: "interrupted_activation",
          activationOperationId: OP_UUID,
          agreementAcceptanceId: ACC_UUID,
          rewardfulAffiliateId: "rf-personal-1",
          recoveryReason: "Testing concurrent recovery update conflict.",
          now,
        }),
      ).rejects.toMatchObject({ code: "AFFILIATE_ACCOUNT_STATE_CHANGED", status: 409 });

      // Atomic transaction rollback when audit log insert fails
      setupTxMock(
        [
          [{ id: 10, userId: "u-creator", organizationId: null, rewardfulAffiliateId: null, rewardfulState: "reconciliation_required" }],
          [],
          personalEvidenceLogs(),
          [],
          [{ id: ACC_UUID, userId: "u-creator", documentType: PERSONAL_AFFILIATE_AGREEMENT.documentType, version: 1, acceptedAt: ACCEPTED_AT }],
          [{ id: 100, createdAt: ACCEPTED_AT, action: "affiliate_agreement_accepted", userId: "u-creator", actorId: "u-creator", details: { scope: "personal", organizationId: null, agreementAcceptanceId: ACC_UUID, documentType: PERSONAL_AFFILIATE_AGREEMENT.documentType, agreementVersion: 1, acceptedAt: ACCEPTED_AT.toISOString(), commissionTerms: STANDARD_AFFILIATE_CAMPAIGN_TERMS } }],
        ],
        [{ id: 10, rewardfulAffiliateId: "rf-personal-1", rewardfulState: "active" }],
        { failInsert: true },
      );
      await expect(
        recoverAffiliateAccount({
          actorUserId: "admin-1",
          accountId: 10,
          scope: "personal",
          ownerUserId: "u-creator",
          mode: "interrupted_activation",
          activationOperationId: OP_UUID,
          agreementAcceptanceId: ACC_UUID,
          rewardfulAffiliateId: "rf-personal-1",
          recoveryReason: "Testing atomic transaction rollback on audit failure.",
          now,
        }),
      ).rejects.toThrow("Audit insert failed");

      // Out-of-order chronology rejected (Block 4C-7A/7B)
      const badOrderLogs = personalEvidenceLogs();
      badOrderLogs[0].id = 500; // claimLog.id > identityLog.id!
      setupTxMock([
        [{ id: 10, userId: "u-creator", organizationId: null, rewardfulAffiliateId: null, rewardfulState: "reconciliation_required" }],
        [],
        badOrderLogs,
        [],
      ]);
      await expect(
        recoverAffiliateAccount({
          actorUserId: "admin-1",
          accountId: 10,
          scope: "personal",
          ownerUserId: "u-creator",
          mode: "interrupted_activation",
          activationOperationId: OP_UUID,
          agreementAcceptanceId: ACC_UUID,
          rewardfulAffiliateId: "rf-personal-1",
          recoveryReason: "Testing chronology violation rejection.",
          now,
        }),
      ).rejects.toMatchObject({ code: "REWARDFUL_RECOVERY_EVIDENCE_CONFLICT", status: 409 });

      // Conflicting completed activation on same account rejected (Block 4C-8)
      setupTxMock([
        [{ id: 10, userId: "u-creator", organizationId: null, rewardfulAffiliateId: null, rewardfulState: "reconciliation_required" }],
        [],
        personalEvidenceLogs(),
        [{ id: 99, action: "personal_rewardful_created", details: { accountId: 10, activationOperationId: "99999999-9999-4999-8999-999999999999" } }],
      ]);
      await expect(
        recoverAffiliateAccount({
          actorUserId: "admin-1",
          accountId: 10,
          scope: "personal",
          ownerUserId: "u-creator",
          mode: "interrupted_activation",
          activationOperationId: OP_UUID,
          agreementAcceptanceId: ACC_UUID,
          rewardfulAffiliateId: "rf-personal-1",
          recoveryReason: "Testing conflicting completed activation rejection.",
          now,
        }),
      ).rejects.toMatchObject({ code: "REWARDFUL_RECOVERY_EVIDENCE_CONFLICT", status: 409 });

      // Missing REWARDFUL_CAMPAIGN_ID rejected on personal recovery
      delete process.env.REWARDFUL_CAMPAIGN_ID;
      setupTxMock([
        [{ id: 10, userId: "u-creator", organizationId: null, rewardfulAffiliateId: null, rewardfulState: "reconciliation_required" }],
        [],
        personalEvidenceLogs(),
        [],
        [{ id: ACC_UUID, userId: "u-creator", documentType: PERSONAL_AFFILIATE_AGREEMENT.documentType, version: 1, acceptedAt: ACCEPTED_AT }],
        [{ id: 100, createdAt: ACCEPTED_AT, action: "affiliate_agreement_accepted", userId: "u-creator", actorId: "u-creator", details: { scope: "personal", organizationId: null, agreementAcceptanceId: ACC_UUID, documentType: PERSONAL_AFFILIATE_AGREEMENT.documentType, agreementVersion: 1, acceptedAt: ACCEPTED_AT.toISOString(), commissionTerms: STANDARD_AFFILIATE_CAMPAIGN_TERMS } }],
      ]);
      await expect(
        recoverAffiliateAccount({
          actorUserId: "admin-1",
          accountId: 10,
          scope: "personal",
          ownerUserId: "u-creator",
          mode: "interrupted_activation",
          activationOperationId: OP_UUID,
          agreementAcceptanceId: ACC_UUID,
          rewardfulAffiliateId: "rf-personal-1",
          recoveryReason: "Testing missing configured personal campaign rejection.",
          now,
        }),
      ).rejects.toMatchObject({ code: "REWARDFUL_CAMPAIGN_MISMATCH", status: 409 });
      process.env.REWARDFUL_CAMPAIGN_ID = "std-30-24";
    });
  });

  // ── 3. Rewardful API Hardening (Ambiguous Email, Pagination, Timeouts, 422) ─

  describe("3. Rewardful API hardening", () => {
    test("rejects ambiguous multi-match email lookup, paginated email lookup, and throws on provider error (never returns null)", async () => {
      // Multiple matching accounts -> REWARDFUL_AMBIGUOUS_EMAIL_LOOKUP
      global.fetch = jest.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({
          data: [
            { id: "rf-1", email: "dup@example.com" },
            { id: "rf-2", email: "dup@example.com" },
          ],
        }),
      }) as any;
      await expect(getRewardfulAffiliateByEmail("dup@example.com")).rejects.toMatchObject({
        code: "REWARDFUL_AMBIGUOUS_EMAIL_LOOKUP",
        status: 409,
      });

      // Paginated incomplete results -> REWARDFUL_AMBIGUOUS_EMAIL_LOOKUP
      global.fetch = jest.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({
          data: [{ id: "rf-1", email: "paged@example.com" }],
          pagination: { next_page: 2, total_pages: 2 },
        }),
      }) as any;
      await expect(getRewardfulAffiliateByEmail("paged@example.com")).rejects.toMatchObject({
        code: "REWARDFUL_AMBIGUOUS_EMAIL_LOOKUP",
        status: 409,
      });

      // Provider 500 -> throws RewardfulApiError (never silently returns null)
      global.fetch = jest.fn().mockResolvedValue({ ok: false, status: 500 }) as any;
      await expect(getRewardfulAffiliateByEmail("err@example.com")).rejects.toMatchObject({
        code: "REWARDFUL_PROVIDER_ERROR",
        status: 500,
      });

      // Legitimate 404 -> null
      global.fetch = jest.fn().mockResolvedValue({ ok: false, status: 404 }) as any;
      await expect(getRewardfulAffiliateByEmail("missing@example.com")).resolves.toBeNull();
    });

    test("HTTP 422 throws RewardfulAffiliateConflictError and never retries; timeouts throw REWARDFUL_TIMEOUT without raw bodies", async () => {
      const fetch422 = jest.fn().mockResolvedValue({ ok: false, status: 422 });
      global.fetch = fetch422 as any;
      await expect(
        createRewardfulAffiliate({ firstName: "A", lastName: "B", email: "a@b.com", campaignId: "c1" }),
      ).rejects.toBeInstanceOf(RewardfulAffiliateConflictError);
      await expect(
        createOrganizationRewardfulAffiliate({ firstName: "A", lastName: "B", email: "a@b.com", campaignId: "c1" }),
      ).rejects.toBeInstanceOf(RewardfulAffiliateConflictError);
      expect(fetch422).toHaveBeenCalledTimes(2); // Zero automatic retries

      const timeoutErr = Object.assign(new Error("timed out"), { name: "TimeoutError" });
      global.fetch = jest.fn().mockRejectedValue(timeoutErr) as any;
      await expect(fetchRewardfulAffiliateStrict("aff-1")).rejects.toMatchObject({ code: "REWARDFUL_TIMEOUT" });
      await expect(getRewardfulCampaign("camp-1")).rejects.toMatchObject({ code: "REWARDFUL_TIMEOUT" });
    });
  });

  // ── 4. Rewardful Webhook Security, Stale/Duplicate Events & Deletion ───────

  describe("4. Rewardful webhook security, stale/duplicate protection & deletion", () => {
    function sign(body: unknown, secret = "mock-webhook-secret") {
      const rawBody = Buffer.from(JSON.stringify(body), "utf8");
      const sig = createHmac("sha256", secret).update(rawBody).digest("hex");
      return { rawBody, sig };
    }

    test("fails closed on missing secret, missing rawBody, malformed signature, or signature mismatch", async () => {
      const body = { event: { type: "affiliate.updated" }, object: { id: "rf-1", state: "active" } };
      const { rawBody, sig } = sign(body);

      // Missing secret -> 503
      delete process.env.REWARDFUL_WEBHOOK_SECRET;
      const res503 = makeRes();
      await handleRewardfulWebhook({ body, rawBody, headers: { "x-rewardful-signature": sig } }, res503);
      expect(res503.status).toHaveBeenCalledWith(503);

      // Missing rawBody -> 400 (never falls back to reconstructed JSON.stringify)
      process.env.REWARDFUL_WEBHOOK_SECRET = "mock-webhook-secret";
      const res400 = makeRes();
      await handleRewardfulWebhook({ body, headers: { "x-rewardful-signature": sig } }, res400);
      expect(res400.status).toHaveBeenCalledWith(400);

      // Malformed / short signature -> 401
      const res401a = makeRes();
      await handleRewardfulWebhook({ body, rawBody, headers: { "x-rewardful-signature": "not-hex" } }, res401a);
      expect(res401a.status).toHaveBeenCalledWith(401);

      // Wrong 64-char hex signature -> 401
      const res401b = makeRes();
      await handleRewardfulWebhook({ body, rawBody, headers: { "x-rewardful-signature": "0".repeat(64) } }, res401b);
      expect(res401b.status).toHaveBeenCalledWith(401);
    });

    test("prevents deleted accounts from being reactivated by stale affiliate.updated events and ignores duplicate deletes", async () => {
      const body = { event: { type: "affiliate.updated" }, object: { id: "rf-del", state: "active" } };
      const { rawBody, sig } = sign(body);

      const txUpdates = jest.fn();
      mock(db.transaction).mockImplementation(async (cb: any) =>
        cb({
          select: () => ({
            from: () => ({
              where: () => ({
                for: async () => [{ id: 50, userId: "u-1", organizationId: null, rewardfulAffiliateId: "rf-del", rewardfulState: "deleted" }],
              }),
            }),
          }),
          update: txUpdates,
        }),
      );

      const res = makeRes();
      await handleRewardfulWebhook({ body, rawBody, headers: { "x-rewardful-signature": sig } }, res);
      expect(res.status).toHaveBeenCalledWith(200);
      expect(txUpdates).not.toHaveBeenCalled();

      // Duplicate affiliate.deleted is also a no-op
      const delBody = { event: { type: "affiliate.deleted" }, object: { id: "rf-del" } };
      const delSigned = sign(delBody);
      const delRes = makeRes();
      await handleRewardfulWebhook({ body: delBody, rawBody: delSigned.rawBody, headers: { "x-rewardful-signature": delSigned.sig } }, delRes);
      expect(delRes.status).toHaveBeenCalledWith(200);
      expect(txUpdates).not.toHaveBeenCalled();
    });

    test("restricts sync-link for deleted, disabled, and suspicious accounts", async () => {
      for (const [state, expectedCode] of [
        ["deleted", "AFFILIATE_ACCOUNT_DELETED"],
        ["disabled", "AFFILIATE_ACCOUNT_RESTRICTED"],
        ["suspicious", "AFFILIATE_ACCOUNT_RESTRICTED"],
      ] as const) {
        const queue = [
          [{ id: 60, userId: "u-1", organizationId: null, rewardfulAffiliateId: "rf-60", rewardfulState: state }],
        ];
        mock(db.select).mockImplementation(() => {
          const c: any = { from: () => c, where: () => c, limit: async () => queue.shift() ?? [] };
          return c;
        });

        const res = makeRes();
        await routeLayer("/sync-link", "post").route.stack.at(-1).handle(
          { authUser: { id: "u-1" }, query: { scope: "personal" } },
          res,
        );
        expect(res.status).toHaveBeenCalledWith(403);
        expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ code: expectedCode }));
      }
    });
  });

  // ── 5. English & Spanish Customer-Facing Error Parity ──────────────────────

  describe("5. English and Spanish localization parity", () => {
    test("en.json and es.json contain non-empty translated messages for all required affiliate states", () => {
      const en = JSON.parse(fs.readFileSync(path.resolve("client/src/i18n/locales/en.json"), "utf8"));
      const es = JSON.parse(fs.readFileSync(path.resolve("client/src/i18n/locales/es.json"), "utf8"));
      const requiredKeys = [
        "PERSONAL_AFFILIATE_ACTIVATION_IN_PROGRESS",
        "ORGANIZATION_REWARDFUL_SETUP_ALREADY_STARTED",
        "AFFILIATE_PENDING_CONFIRMATION",
        "ACTIVATION_RECONCILIATION_REQUIRED",
        "AFFILIATE_RECOVERY_REVIEW_REQUIRED",
        "HISTORICAL_RECOVERY_SUSPENDED",
        "AFFILIATE_ACCOUNT_DELETED",
        "AFFILIATE_ACCOUNT_RESTRICTED",
        "COMMISSION_TERMS_PENDING_APPROVAL",
        "AFFILIATE_ACTIVATED_SUCCESS",
      ];
      for (const key of requiredKeys) {
        expect(typeof en.affiliateErrors[key]).toBe("string");
        expect(en.affiliateErrors[key].length).toBeGreaterThan(10);
        expect(typeof es.affiliateErrors[key]).toBe("string");
        expect(es.affiliateErrors[key].length).toBeGreaterThan(10);
        expect(es.affiliateErrors[key]).not.toBe(en.affiliateErrors[key]);
      }
    });
  });
});
