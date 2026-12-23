/**
 * Priority 2 (Option C) Regression Suite:
 * - Verified former organization owner read-only historical commissions & payouts
 * - Unauthorized non-owner / cross-user denial (403 OWNER_REQUIRED)
 * - Revoked/disabled Rewardful account handling
 * - Account isolation (personal vs organization, multi-organization, zero auto-creation)
 * - Fail-closed Rewardful ledger (never substitutes fabricated zero balances on error/mismatch)
 * - Zero referral URL / promo code / active SSO exposure
 * - Development and Production code parity
 */
import fs from "node:fs";
import path from "node:path";

const mockBusinessLimit = jest.fn();
const mockOrgLimit = jest.fn();
const mockAffiliateLimit = jest.fn();
const mockPartnerLimit = jest.fn();
const mockCheckOrgEligibility = jest.fn();
const mockGetRewardfulStatus = jest.fn();
const mockGetRewardfulLedger = jest.fn();

jest.mock("../db", () => {
  const { businesses } = jest.requireActual("../db/schema/business");
  const { organizations } = jest.requireActual("../db/schema/organizations");
  const { userAffiliateAccounts } = jest.requireActual("../db/schema/affiliateAccounts");
  const { partnerRecords } = jest.requireActual("../db/schema/partnerRecords");
  return {
    db: {
      select: () => ({
        from: (table: any) => ({
          where: () => ({
            limit:
              table === businesses
                ? mockBusinessLimit
                : table === organizations
                  ? mockOrgLimit
                  : table === userAffiliateAccounts
                    ? mockAffiliateLimit
                    : table === partnerRecords
                      ? mockPartnerLimit
                      : jest.fn().mockResolvedValue([]),
          }),
        }),
      }),
    },
  };
});

jest.mock("../services/organizationCommercialEligibility", () => ({
  checkOrganizationCommercialEligibility: (...args: any[]) => mockCheckOrgEligibility(...args),
}));

jest.mock("../services/rewardfulApi", () => {
  const actual = jest.requireActual("../services/rewardfulApi");
  return {
    ...actual,
    getRewardfulAffiliateStatus: (...args: any[]) => mockGetRewardfulStatus(...args),
    getRewardfulHistoricalLedger: (...args: any[]) => mockGetRewardfulLedger(...args),
  };
});

import {
  getHistoricalOrganizationRevenue,
  HistoricalOrganizationRevenueError,
  VERIFIED_PAYOUT_SUPPORT_EMAIL,
} from "../services/historicalOrganizationRevenueService";

describe("Priority 2 (Option C): Historical organization commissions & payouts", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockBusinessLimit.mockResolvedValue([]);
    mockOrgLimit.mockResolvedValue([]);
    mockAffiliateLimit.mockResolvedValue([]);
    mockPartnerLimit.mockResolvedValue([]);
    mockCheckOrgEligibility.mockResolvedValue({
      eligible: false,
      code: "ORGANIZATION_SUBSCRIPTION_INACTIVE",
      reason: "Organization subscription has expired.",
    });
    mockGetRewardfulStatus.mockResolvedValue({
      id: "aff-org-1",
      emailConfirmed: true,
      signedIn: true,
      state: "active",
      portalUrl: "",
    });
    mockGetRewardfulLedger.mockResolvedValue({
      available: true,
      currency: "USD",
      totals: {
        earnedCents: 12500,
        pendingCents: 2500,
        dueCents: 0,
        paidCents: 10000,
        totalPaidOutCents: 10000,
      },
      commissions: [
        { id: "com-1", amountCents: 10000, currency: "USD", state: "paid", createdAt: "2026-09-01T00:00:00Z", paidAt: "2026-10-01T00:00:00Z", dueAt: null },
        { id: "com-2", amountCents: 2500, currency: "USD", state: "pending", createdAt: "2026-11-01T00:00:00Z", paidAt: null, dueAt: null },
      ],
      payouts: [
        { id: "pay-1", amountCents: 10000, currency: "USD", state: "paid", createdAt: "2026-10-01T00:00:00Z", paidAt: "2026-10-01T00:00:00Z" },
      ],
    });
  });

  test("authorized former organization owner can read historical commissions, payouts, and agreement without referral/SSO exposure", async () => {
    mockBusinessLimit.mockResolvedValueOnce([{
      id: "biz-expired-1",
      name: "Former Clinic",
      ownerUserId: "owner-1",
      organizationId: "org-expired-1",
      status: "cancelled",
    }]);
    mockOrgLimit.mockResolvedValueOnce([{ id: "org-expired-1", name: "Former Clinic" }]);
    mockAffiliateLimit.mockResolvedValueOnce([{
      id: 42,
      organizationId: "org-expired-1",
      rewardfulAffiliateId: "aff-org-1",
      rewardfulState: "active",
      activatedAt: new Date("2026-06-01T00:00:00Z"),
    }]);
    mockPartnerLimit.mockResolvedValueOnce([{
      acceptedAt: new Date("2026-06-01T00:00:00Z"),
      commissionRate: 25,
      commissionMonths: 12,
      referralCampaignName: "Partner Clinic Program",
      status: "active",
    }]);

    const res = await getHistoricalOrganizationRevenue("owner-1", "biz-expired-1");

    expect(res.businessId).toBe("biz-expired-1");
    expect(res.organizationId).toBe("org-expired-1");
    expect(res.businessStatus).toBe("cancelled");
    expect(res.commercialEligible).toBe(false);
    expect(res.referralToolsAllowed).toBe(false);
    expect(res.accountRevoked).toBe(false);
    expect(res.agreement).toEqual({
      acceptedAt: "2026-06-01T00:00:00.000Z",
      commissionRate: 25,
      commissionMonths: 12,
      campaignName: "Partner Clinic Program",
      status: "active",
    });
    expect(res.ledger.available).toBe(true);
    if (res.ledger.available) {
      expect(res.ledger.totals.earnedCents).toBe(12500);
      expect(res.ledger.totals.totalPaidOutCents).toBe(10000);
    }
    expect(res.supportContact).toEqual({
      email: VERIFIED_PAYOUT_SUPPORT_EMAIL,
      collectsBankingInApp: false,
    });

    // Strict zero-bypass verification: no referral link, token, promo code, or SSO URL anywhere in response
    const serialized = JSON.stringify(res);
    expect(serialized).not.toMatch(/rewardfulReferralUrl|rewardfulReferralToken|portalUrl|promoCode|sso/i);
  });

  test("unauthorized user (non-owner admin/staff/other account) is denied with 403 OWNER_REQUIRED", async () => {
    mockBusinessLimit.mockResolvedValueOnce([{
      id: "biz-expired-1",
      name: "Former Clinic",
      ownerUserId: "real-owner",
      organizationId: "org-expired-1",
      status: "cancelled",
    }]);

    await expect(getHistoricalOrganizationRevenue("non-owner-admin", "biz-expired-1"))
      .rejects.toMatchObject({
        name: "HistoricalOrganizationRevenueError",
        status: 403,
        code: "OWNER_REQUIRED",
      });
    expect(mockGetRewardfulLedger).not.toHaveBeenCalled();
  });

  test("revoked/disabled Rewardful account is flagged while preserving agreement terms and never minting SSO", async () => {
    mockBusinessLimit.mockResolvedValueOnce([{
      id: "biz-revoked",
      name: "Revoked Clinic",
      ownerUserId: "owner-rev",
      organizationId: "org-revoked",
      status: "cancelled",
    }]);
    mockOrgLimit.mockResolvedValueOnce([{ id: "org-revoked", name: "Revoked Clinic" }]);
    mockAffiliateLimit.mockResolvedValueOnce([{
      id: 77,
      organizationId: "org-revoked",
      rewardfulAffiliateId: "aff-revoked",
      rewardfulState: "disabled",
      activatedAt: new Date("2026-05-01T00:00:00Z"),
    }]);
    mockPartnerLimit.mockResolvedValueOnce([{
      acceptedAt: new Date("2026-05-01T00:00:00Z"),
      commissionRate: 20,
      commissionMonths: 12,
      referralCampaignName: "Clinic Partner",
      status: "disabled",
    }]);
    mockGetRewardfulStatus.mockResolvedValueOnce({
      id: "aff-revoked",
      emailConfirmed: true,
      signedIn: true,
      state: "disabled",
      portalUrl: "",
    });

    const res = await getHistoricalOrganizationRevenue("owner-rev", "biz-revoked");
    expect(res.accountRevoked).toBe(true);
    expect(res.rewardfulState).toBe("disabled");
    expect(res.referralToolsAllowed).toBe(false);
    expect(res.agreement.commissionRate).toBe(20);
  });

  test("organization without linked Rewardful account returns unavailable state and never creates an account", async () => {
    mockBusinessLimit.mockResolvedValueOnce([{
      id: "biz-unlinked",
      name: "Unlinked Clinic",
      ownerUserId: "owner-2",
      organizationId: "org-unlinked",
      status: "cancelled",
    }]);
    mockOrgLimit.mockResolvedValueOnce([{ id: "org-unlinked", name: "Unlinked Clinic" }]);
    mockAffiliateLimit.mockResolvedValueOnce([]);
    mockPartnerLimit.mockResolvedValueOnce([]);

    const res = await getHistoricalOrganizationRevenue("owner-2", "biz-unlinked");
    expect(res.rewardfulAccountLinked).toBe(false);
    expect(res.ledger.available).toBe(false);
    if (!res.ledger.available) {
      expect(res.ledger.code).toBe("NO_REWARDFUL_ACCOUNT_LINKED");
    }
    expect(mockGetRewardfulLedger).not.toHaveBeenCalled();
  });

  test("real getRewardfulHistoricalLedger fails closed on provider error or affiliate mismatch and never fabricates zero balances", async () => {
    const { getRewardfulHistoricalLedger } = jest.requireActual("../services/rewardfulApi");
    const originalSecret = process.env.REWARDFUL_API_SECRET;
    const originalFetch = global.fetch;
    process.env.REWARDFUL_API_SECRET = "rf_test_secret";

    try {
      // 1. Provider HTTP 500 -> available: false (no fabricated $0 totals)
      global.fetch = jest.fn().mockResolvedValue({ ok: false, status: 500 }) as any;
      const errResult = await getRewardfulHistoricalLedger("aff-123");
      expect(errResult.available).toBe(false);
      expect(errResult).not.toHaveProperty("totals");

      // 2. Affiliate identity mismatch in expanded payout -> available: false
      global.fetch = jest.fn()
        .mockResolvedValueOnce({
          ok: true,
          status: 200,
          json: async () => ({ data: [] }),
        })
        .mockResolvedValueOnce({
          ok: true,
          status: 200,
          json: async () => ({
            data: [{ id: "pay-other", amount: 5000, currency: "USD", state: "paid", affiliate: { id: "aff-DIFFERENT" } }],
          }),
        }) as any;
      const mismatchResult = await getRewardfulHistoricalLedger("aff-123");
      expect(mismatchResult.available).toBe(false);
      expect(mismatchResult.code).toBe("REWARDFUL_IDENTITY_MISMATCH");

      // 3. Valid affiliate-filtered commissions & payouts -> accurate totals (voided excluded from earned)
      global.fetch = jest.fn()
        .mockResolvedValueOnce({
          ok: true,
          status: 200,
          json: async () => ({
            data: [
              { id: "c1", amount: 3000, currency: "USD", state: "paid", created_at: "2026-08-01T00:00:00Z", sale: { referral: { affiliate: { id: "aff-123" } } } },
              { id: "c2", amount: 1500, currency: "USD", state: "pending", created_at: "2026-09-01T00:00:00Z", sale: { referral: { affiliate: { id: "aff-123" } } } },
              { id: "c3", amount: 9999, currency: "USD", state: "voided", created_at: "2026-09-02T00:00:00Z", sale: { referral: { affiliate: { id: "aff-123" } } } },
            ],
          }),
        })
        .mockResolvedValueOnce({
          ok: true,
          status: 200,
          json: async () => ({
            data: [
              { id: "p1", amount: 3000, currency: "USD", state: "paid", paid_at: "2026-08-15T00:00:00Z", affiliate: { id: "aff-123" } },
            ],
          }),
        }) as any;
      const okResult = await getRewardfulHistoricalLedger("aff-123");
      expect(okResult.available).toBe(true);
      if (okResult.available) {
        expect(okResult.totals).toEqual({
          earnedCents: 4500,
          pendingCents: 1500,
          dueCents: 0,
          paidCents: 3000,
          totalPaidOutCents: 3000,
        });
      }
    } finally {
      global.fetch = originalFetch;
      if (originalSecret === undefined) delete process.env.REWARDFUL_API_SECRET;
      else process.env.REWARDFUL_API_SECRET = originalSecret;
    }
  });

  test("Development and Production code parity: no NODE_ENV or REPLIT_DEPLOYMENT gates in historical revenue service", () => {
    const svcSrc = fs.readFileSync(
      path.join(process.cwd(), "server/services/historicalOrganizationRevenueService.ts"),
      "utf8",
    );
    expect(svcSrc).not.toMatch(/NODE_ENV|REPLIT_DEPLOYMENT/);
  });
});
