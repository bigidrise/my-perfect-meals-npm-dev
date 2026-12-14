import { createHmac } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import router, { handleRewardfulWebhook } from "../routes/affiliateRoutes";
import { db } from "../db";
import { authorizeAffiliateCommercialAction } from "../services/affiliateAccessAuthorization";
import {
  getRewardfulMagicLink,
  getRewardfulAffiliateStatus,
  validateRewardfulSsoUrl,
} from "../services/rewardfulApi";
import { checkPersonalAffiliateCommercialEligibility } from "../services/personalAffiliateEligibility";
import { checkOrganizationCommercialEligibility } from "../services/organizationCommercialEligibility";
import { resolveActiveWorkspace } from "../services/organizationWorkspaceService";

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
jest.mock("../services/academyProgression", () => ({ getAcademyProgression: jest.fn().mockResolvedValue(null) }));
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
  resolveOrganizationPartnerLifecycle: jest.fn().mockResolvedValue({
    state: "active",
    setupAvailable: false,
    reason: "rewardful_active",
    commercialState: null,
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
  res.status = jest.fn(() => res);
  res.json = jest.fn(() => res);
  return res;
}

function signWebhook(body: unknown, secret = "mock-webhook-secret") {
  const rawBody = Buffer.from(JSON.stringify(body), "utf8");
  const sig = createHmac("sha256", secret).update(rawBody).digest("hex");
  return { rawBody, sig };
}

describe("Task 3B — Block 4C-8: Centralized Access, SSO Verification & Atomic Webhooks", () => {
  const originalFetch = global.fetch;
  const priorEnv = { ...process.env };

  beforeEach(() => {
    jest.clearAllMocks();
    process.env.REWARDFUL_API_SECRET = "mock-secret";
    process.env.REWARDFUL_WEBHOOK_SECRET = "mock-webhook-secret";
    delete process.env.REWARDFUL_PORTAL_ALLOWED_HOSTS;
  });

  afterAll(() => {
    global.fetch = originalFetch;
    process.env = priorEnv;
  });

  // ── 1. Centralized Commercial Access Authorization ─────────────────────────

  describe("1. Centralized commercial access authorization", () => {
    const basePersonalAccount: any = {
      id: 10,
      userId: "u-1",
      organizationId: null,
      rewardfulAffiliateId: "rf-10",
      rewardfulState: "active",
      rewardfulReferralUrl: "https://mpm.ref/u1",
      rewardfulReferralToken: "u1",
    };

    test("allows active commercially eligible personal account (paid Pro+ and Academy certified)", async () => {
      mock(checkPersonalAffiliateCommercialEligibility).mockResolvedValue({
        activationEligible: true,
        enrollmentEligible: true,
        code: "ELIGIBLE",
        reason: "Eligible",
      });

      const res = await authorizeAffiliateCommercialAction({
        scope: "personal",
        userId: "u-1",
        account: basePersonalAccount,
        action: "issue_sso_link",
      });
      expect(res.authorized).toBe(true);
      expect(checkPersonalAffiliateCommercialEligibility).toHaveBeenCalledWith(
        "u-1",
        expect.objectContaining({ includeAcademy: true }),
      );
    });

    test("blocks pending, disabled, suspicious, deleted, and reconciliation_required accounts even when linked", async () => {
      for (const [state, expectedCode] of [
        ["pending", "AFFILIATE_PENDING_CONFIRMATION"],
        ["disabled", "AFFILIATE_ACCOUNT_RESTRICTED"],
        ["suspicious", "AFFILIATE_ACCOUNT_RESTRICTED"],
        ["deleted", "AFFILIATE_ACCOUNT_DELETED"],
        ["reconciliation_required", "ACTIVATION_RECONCILIATION_REQUIRED"],
      ] as const) {
        const res = await authorizeAffiliateCommercialAction({
          scope: "personal",
          userId: "u-1",
          account: { ...basePersonalAccount, rewardfulState: state },
          action: "view_referral_credentials",
        });
        expect(res.authorized).toBe(false);
        expect(res.code).toBe(expectedCode);
      }
    });

    test("blocks linked active personal account when paid Pro subscription lapsed or Academy incomplete", async () => {
      mock(checkPersonalAffiliateCommercialEligibility).mockResolvedValue({
        activationEligible: false,
        enrollmentEligible: false,
        code: "PRO_REQUIRED",
        reason: "Active paid Pro subscription required.",
      });

      const res1 = await authorizeAffiliateCommercialAction({
        scope: "personal",
        userId: "u-1",
        account: basePersonalAccount,
        action: "sync_link",
      });
      expect(res1).toMatchObject({ authorized: false, status: 403, code: "PRO_REQUIRED" });

      mock(checkPersonalAffiliateCommercialEligibility).mockResolvedValue({
        activationEligible: false,
        enrollmentEligible: true,
        code: "ACADEMY_CERTIFICATION_REQUIRED",
        reason: "Complete Academy Phase 1 and Phase 2.",
      });
      const res2 = await authorizeAffiliateCommercialAction({
        scope: "personal",
        userId: "u-1",
        account: basePersonalAccount,
        action: "send_invite",
      });
      expect(res2).toMatchObject({ authorized: false, status: 403, code: "ACADEMY_CERTIFICATION_REQUIRED" });
    });

    test("enforces organization scope isolation and manager authorization (non-manager blocked, manager allowed)", async () => {
      const orgAccount: any = {
        id: 20,
        userId: "u-owner",
        organizationId: "org-1",
        rewardfulAffiliateId: "rf-org-1",
        rewardfulState: "active",
        rewardfulReferralUrl: "https://mpm.ref/org1",
        rewardfulReferralToken: "org1",
      };

      // Non-manager member blocked
      const memberRes = await authorizeAffiliateCommercialAction({
        scope: "organization",
        userId: "u-member",
        account: orgAccount,
        workspace: { organizationId: "org-1", organizationRole: "member" },
        action: "issue_sso_link",
      });
      expect(memberRes).toMatchObject({ authorized: false, status: 403, code: "ORGANIZATION_MANAGER_REQUIRED" });

      // Cross-organization account mismatch blocked
      const crossOrgRes = await authorizeAffiliateCommercialAction({
        scope: "organization",
        userId: "u-owner",
        account: { ...orgAccount, organizationId: "org-2" },
        workspace: { organizationId: "org-1", organizationRole: "owner" },
        action: "issue_sso_link",
      });
      expect(crossOrgRes).toMatchObject({ authorized: false, status: 404, code: "AFFILIATE_ACCOUNT_NOT_FOUND" });

      // Commercially eligible owner allowed (independent of personal subscription)
      mock(checkOrganizationCommercialEligibility).mockResolvedValue({
        eligible: true,
        basis: "organization_paid_activation",
      });
      const academyMock = jest.requireMock("../services/academyProgression").getAcademyProgression as jest.Mock;
      const ownerInput = { scope: "organization" as const, userId: "u-owner", account: orgAccount, workspace: { organizationId: "org-1", organizationRole: "owner" }, action: "issue_sso_link" as const };
      academyMock.mockResolvedValueOnce(null);
      expect(await authorizeAffiliateCommercialAction(ownerInput)).toMatchObject({ authorized: false, status: 403, code: "ACADEMY_INCOMPLETE" });
      academyMock.mockResolvedValueOnce({ summary: { coreComplete: false } });
      expect(await authorizeAffiliateCommercialAction(ownerInput)).toMatchObject({ authorized: false, status: 403, code: "ACADEMY_INCOMPLETE" });
      academyMock.mockResolvedValueOnce({ summary: { coreComplete: true } });
      expect(await authorizeAffiliateCommercialAction({ ...ownerInput, workspace: { ...ownerInput.workspace, organizationRole: "admin" } })).toMatchObject({ authorized: true });
      academyMock.mockResolvedValueOnce({ summary: { coreComplete: true } });
      const ownerRes = await authorizeAffiliateCommercialAction({
        scope: "organization",
        userId: "u-owner",
        account: orgAccount,
        workspace: { organizationId: "org-1", organizationRole: "owner" },
        action: "issue_sso_link",
      });
      expect(ownerRes.authorized).toBe(true);
      expect(checkPersonalAffiliateCommercialEligibility).not.toHaveBeenCalled();
    });
  });

  // ── 2. Rewardful SSO & Status Separation ───────────────────────────────────

  describe("2. Rewardful SSO validation & status separation", () => {
    test("validateRewardfulSsoUrl accepts trusted HTTPS Rewardful hosts and rejects http, untrusted domains, and embedded credentials", () => {
      expect(validateRewardfulSsoUrl("https://mpm.getrewardful.com/sso?token=abc")).toBe(
        "https://mpm.getrewardful.com/sso?token=abc",
      );
      expect(validateRewardfulSsoUrl("http://mpm.getrewardful.com/sso?token=abc")).toBeNull();
      expect(validateRewardfulSsoUrl("https://evil.example.com/sso?token=abc")).toBeNull();
      expect(validateRewardfulSsoUrl("https://user:pass@mpm.getrewardful.com/sso")).toBeNull();
      expect(validateRewardfulSsoUrl("javascript:alert(1)")).toBeNull();
    });

    test("getRewardfulMagicLink verifies active external identity BEFORE calling /sso and rejects mismatched affiliate ID or arbitrary url fallback", async () => {
      // Provider error on identity check -> never calls /sso
      const fetchErr = jest.fn().mockResolvedValueOnce({ ok: false, status: 500 });
      global.fetch = fetchErr as any;
      expect(await getRewardfulMagicLink("rf-1")).toBeNull();
      expect(fetchErr).toHaveBeenCalledTimes(1);

      // Pending external state -> never calls /sso
      const fetchPending = jest.fn().mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ id: "rf-1", state: "pending" }),
      });
      global.fetch = fetchPending as any;
      expect(await getRewardfulMagicLink("rf-1")).toBeNull();
      expect(fetchPending).toHaveBeenCalledTimes(1);

      // Mismatched affiliate.id in SSO response -> rejected
      global.fetch = jest.fn()
        .mockResolvedValueOnce({ ok: true, status: 200, json: async () => ({ id: "rf-1", state: "active" }) })
        .mockResolvedValueOnce({
          ok: true,
          status: 200,
          json: async () => ({
            sso: { url: "https://mpm.getrewardful.com/sso?token=ok" },
            affiliate: { id: "rf-OTHER" },
          }),
        }) as any;
      expect(await getRewardfulMagicLink("rf-1")).toBeNull();

      // Arbitrary fallback data.url without data.sso.url -> rejected
      global.fetch = jest.fn()
        .mockResolvedValueOnce({ ok: true, status: 200, json: async () => ({ id: "rf-1", state: "active" }) })
        .mockResolvedValueOnce({
          ok: true,
          status: 200,
          json: async () => ({
            url: "https://mpm.getrewardful.com/sso?token=fallback",
            affiliate: { id: "rf-1" },
          }),
        }) as any;
      expect(await getRewardfulMagicLink("rf-1")).toBeNull();

      // Valid active identity + matching affiliate.id + trusted sso.url -> succeeds
      global.fetch = jest.fn()
        .mockResolvedValueOnce({ ok: true, status: 200, json: async () => ({ id: "rf-1", state: "active" }) })
        .mockResolvedValueOnce({
          ok: true,
          status: 200,
          json: async () => ({
            sso: { url: "https://mpm.getrewardful.com/sso?token=valid" },
            affiliate: { id: "rf-1" },
          }),
        }) as any;
      expect(await getRewardfulMagicLink("rf-1")).toBe("https://mpm.getrewardful.com/sso?token=valid");
    });

    test("getRewardfulAffiliateStatus retrieves read-only status without ever calling /sso", async () => {
      const fetchMock = jest.fn().mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          id: "rf-1",
          state: "pending",
          confirmed_at: null,
          sign_in_count: 0,
        }),
      });
      global.fetch = fetchMock as any;

      const status = await getRewardfulAffiliateStatus("rf-1");
      expect(status).toEqual({
        id: "rf-1",
        emailConfirmed: false,
        signedIn: false,
        state: "pending",
        portalUrl: "",
      });
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(String(fetchMock.mock.calls[0][0])).not.toContain("/sso");
    });

    test("POST /sync-link returns 409 AFFILIATE_ACCOUNT_STATE_CHANGED on concurrent restriction", async () => {
      mock(resolveActiveWorkspace).mockRejectedValue(Object.assign(new Error("none"), { code: "NO_AUTHORIZED_WORKSPACE" }));
      mock(checkPersonalAffiliateCommercialEligibility).mockResolvedValue({ activationEligible: true });
      mock(db.select).mockImplementation(() => {
        const c: any = {
          from: () => c,
          where: () => c,
          limit: async () => [{ id: 10, userId: "u-1", organizationId: null, rewardfulAffiliateId: "rf-10", rewardfulState: "active" }],
        };
        return c;
      });
      global.fetch = jest.fn().mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ id: "rf-10", state: "active", links: [{ url: "https://mpm.ref/new", token: "new" }] }),
      }) as any;
      mock(db.update).mockImplementation(() => ({
        set: () => ({
          where: () => ({
            returning: async () => [], // Concurrent restriction caused 0 rows updated!
          }),
        }),
      }));

      const res = makeRes();
      await routeHandler("/sync-link", "post")({ authUser: { id: "u-1" }, query: { scope: "personal" } }, res);
      expect(res.status).toHaveBeenCalledWith(409);
      expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ code: "AFFILIATE_ACCOUNT_STATE_CHANGED" }));
    });
  });

  // ── 3. Atomic Webhook Processing & Event-Ordering Guards ───────────────────

  describe("3. Atomic webhook processing, missing state & restrictive-state preservation", () => {
    function mockWebhookTx(
      selectQueue: unknown[][],
      updateReturningQueue: unknown[][],
    ) {
      const sQueue = [...selectQueue];
      const uQueue = [...updateReturningQueue];
      const updates: any[] = [];
      const tx: any = {
        select: jest.fn(() => {
          const c: any = {
            from: () => c,
            where: () => ({
              for: async () => sQueue.shift() ?? [],
            }),
          };
          return c;
        }),
        update: jest.fn(() => ({
          set: (vals: any) => {
            updates.push(vals);
            return {
              where: () => ({
                returning: async () => uQueue.shift() ?? [],
              }),
            };
          },
        })),
      };
      mock(db.transaction).mockImplementation(async (cb: any) => cb(tx));
      return { tx, updates };
    }

    test("does NOT infer active state on affiliate.confirmed when object.state is missing", async () => {
      const body = { event: { type: "affiliate.confirmed" }, object: { id: "rf-1" } };
      const { rawBody, sig } = signWebhook(body);
      const { updates } = mockWebhookTx(
        [[{ id: 10, organizationId: null, rewardfulAffiliateId: "rf-1", rewardfulState: "pending" }]],
        [],
      );

      const res = makeRes();
      await handleRewardfulWebhook({ body, rawBody, headers: { "x-rewardful-signature": sig } }, res);
      expect(res.status).toHaveBeenCalledWith(200);
      expect(updates).toHaveLength(0);
    });

    test("preserves restrictive disabled/suspicious state against unordered active/pending webhook events", async () => {
      for (const restricted of ["disabled", "suspicious"]) {
        const body = { event: { type: "affiliate.updated" }, object: { id: "rf-1", state: "active", links: [{ url: "https://mpm.ref/x", token: "x" }] } };
        const { rawBody, sig } = signWebhook(body);
        const { updates } = mockWebhookTx(
          [[{ id: 10, organizationId: null, rewardfulAffiliateId: "rf-1", rewardfulState: restricted, rewardfulReferralUrl: null }]],
          [],
        );

        const res = makeRes();
        await handleRewardfulWebhook({ body, rawBody, headers: { "x-rewardful-signature": sig } }, res);
        expect(res.status).toHaveBeenCalledWith(200);
        expect(updates).toHaveLength(0);
      }
    });

    test("atomically updates organization affiliate AND partner_records; rolls back (HTTP 500) if partner update affects 0 rows", async () => {
      const body = { event: { type: "affiliate.updated" }, object: { id: "rf-org", state: "disabled" } };
      const { rawBody, sig } = signWebhook(body);

      // Success case: both affiliate and partner updated atomically
      const okTx = mockWebhookTx(
        [
          [{ id: 20, organizationId: "org-1", rewardfulAffiliateId: "rf-org", rewardfulState: "active", rewardfulReferralUrl: "https://mpm.ref/org", rewardfulReferralToken: "org" }],
          [{ id: 77 }],
        ],
        [
          [{ id: 20 }],
          [{ id: 77 }],
        ],
      );
      const okRes = makeRes();
      await handleRewardfulWebhook({ body, rawBody, headers: { "x-rewardful-signature": sig } }, okRes);
      expect(okRes.status).toHaveBeenCalledWith(200);
      expect(okTx.updates).toHaveLength(2);
      expect(okTx.updates[0]).toMatchObject({ rewardfulState: "disabled", rewardfulReferralUrl: null, rewardfulReferralToken: null });
      expect(okTx.updates[1]).toMatchObject({ status: "disabled" });

      // Failure case: partner update affects 0 rows -> throws inside transaction (rolls back affiliate update) -> HTTP 500
      mockWebhookTx(
        [
          [{ id: 20, organizationId: "org-1", rewardfulAffiliateId: "rf-org", rewardfulState: "active", rewardfulReferralUrl: "https://mpm.ref/org", rewardfulReferralToken: "org" }],
          [{ id: 77 }],
        ],
        [
          [{ id: 20 }],
          [], // Partner update affected 0 rows!
        ],
      );
      const failRes = makeRes();
      await handleRewardfulWebhook({ body, rawBody, headers: { "x-rewardful-signature": sig } }, failRes);
      expect(failRes.status).toHaveBeenCalledWith(500);
    });
  });

  // ── 4. EN/ES Error Handling Parity ─────────────────────────────────────────

  describe("4. English and Spanish error handling for Block 4C-8 codes", () => {
    test("en.json and es.json translate REWARDFUL_SSO_UNAVAILABLE and AFFILIATE_NOT_ACTIVE and AffiliateDashboard consumes affiliateErrors", () => {
      const en = JSON.parse(fs.readFileSync(path.resolve("client/src/i18n/locales/en.json"), "utf8"));
      const es = JSON.parse(fs.readFileSync(path.resolve("client/src/i18n/locales/es.json"), "utf8"));
      for (const key of ["REWARDFUL_SSO_UNAVAILABLE", "AFFILIATE_NOT_ACTIVE"]) {
        expect(en.affiliateErrors[key].length).toBeGreaterThan(10);
        expect(es.affiliateErrors[key].length).toBeGreaterThan(10);
        expect(es.affiliateErrors[key]).not.toBe(en.affiliateErrors[key]);
      }
      const dashSource = fs.readFileSync(path.resolve("client/src/pages/AffiliateDashboard.tsx"), "utf8");
      expect(dashSource).toContain("affiliateErrors.");
    });
  });
});
