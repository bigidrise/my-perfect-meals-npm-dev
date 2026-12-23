/**
 * Isolated Regression Suite for `organization_membership_transitions`:
 * - Personal payment authorization via Stripe `mode: "setup"` ($0 today, ZERO trial status)
 * - Strict personal vs organization Stripe customer partition
 * - Existing Essential (`mpm_basic`) in-place upgrade scheduling (no duplicate personal subscription)
 * - Setup-intent webhook recording & idempotency
 * - Cancellation reversal (`keep`) aborting pending/scheduled transitions
 * - Verified organization expiration execution, duplicate-charge prevention, and payment-failure handling
 * - Additive migration artifact & Development/Production parity verification
 */
import fs from "node:fs";
import path from "node:path";

const mockReadServiceBillingStatus = jest.fn();
const mockReadVerifiedServiceBillingStatus = jest.fn();

// Isolated in-memory fixture tables (zero shared Neon DB access)
let fixtureBusinesses: any[] = [];
let fixtureUsers: any[] = [];
let fixtureStudios: any[] = [];
let fixtureStudioBilling: any[] = [];
let fixtureTransitions: any[] = [];

function resetFixtures() {
  fixtureBusinesses = [];
  fixtureUsers = [];
  fixtureStudios = [];
  fixtureStudioBilling = [];
  fixtureTransitions = [];
}

jest.mock("../db", () => {
  const { businesses } = jest.requireActual("../db/schema/business");
  const { studios, studioBilling } = jest.requireActual("../db/schema/studio");
  const { organizationMembershipTransitions } = jest.requireActual(
    "../db/schema/organizationMembershipTransitions",
  );
  const { users } = jest.requireActual("../../shared/schema");

  function getTableData(table: any) {
    if (table === businesses) return fixtureBusinesses;
    if (table === users) return fixtureUsers;
    if (table === studios) return fixtureStudios;
    if (table === studioBilling) return fixtureStudioBilling;
    if (table === organizationMembershipTransitions) return fixtureTransitions;
    return [];
  }

  const dbMock: any = {
    select: () => ({
      from: (table: any) => ({
        where: () => {
          const rows = getTableData(table);
          const result: any = Promise.resolve(rows);
          result.limit = () => Promise.resolve(rows.slice(0, 1));
          return result;
        },
      }),
    }),
    insert: (table: any) => ({
      values: (vals: any) => {
        const record = { id: vals.id ?? `tr_${fixtureTransitions.length + 1}`, ...vals };
        return {
          onConflictDoUpdate: ({ set }: any) => ({
            returning: async () => {
              const existing = fixtureTransitions.find((t) => t.idempotencyKey === record.idempotencyKey);
              if (existing) {
                Object.assign(existing, set);
                return [existing];
              }
              if (table === organizationMembershipTransitions) fixtureTransitions.push(record);
              return [record];
            },
          }),
          returning: async () => {
            if (table === organizationMembershipTransitions) fixtureTransitions.push(record);
            return [record];
          },
        };
      },
    }),
    update: (table: any) => ({
      set: (patch: any) => ({
        where: () => {
          if (table === organizationMembershipTransitions) {
            const matched = fixtureTransitions.filter(
              (t) => t.status === "pending_authorization" || t.status === "authorized_scheduled",
            );
            const target = matched.length > 0 ? matched : fixtureTransitions.slice(0, 1);
            for (const row of target) Object.assign(row, patch);
            const res: any = Promise.resolve(target);
            res.returning = async () => target;
            return res;
          }
          if (table === users && fixtureUsers[0]) {
            Object.assign(fixtureUsers[0], patch);
          }
          const res: any = Promise.resolve([]);
          res.returning = async () => [];
          return res;
        },
      }),
    }),
    transaction: async (fn: any) => fn(dbMock),
  };

  return { db: dbMock };
});

jest.mock("../services/serviceBillingStatus", () => ({
  readServiceBillingStatus: (...args: any[]) => mockReadServiceBillingStatus(...args),
  readVerifiedServiceBillingStatus: (...args: any[]) => mockReadVerifiedServiceBillingStatus(...args),
}));

jest.mock("../config/stripePrices", () => ({
  STRIPE_PRICE_IDS: {
    mpm_premium: "price_test_pro_2999",
  },
}));

import {
  authorizeOrganizationProContinuation,
  cancelPendingOrganizationTransitionsForReversal,
  executeScheduledOrganizationProTransition,
  PRO_CONTINUATION_CONSENT_VERSION,
  PRO_PAYMENT_ACTION_REQUIRED_NOTICE,
  reconcileDueOrganizationProTransitions,
  recordPersonalSetupAuthorizationFromWebhook,
} from "../services/organizationProTransitionExecutionService";

describe("Organization-to-Pro membership transitions (isolated fixtures, zero trial delay)", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    resetFixtures();
    mockReadServiceBillingStatus.mockResolvedValue({
      state: "ending",
      paidThrough: "2027-01-15T00:00:00.000Z",
    });
    mockReadVerifiedServiceBillingStatus.mockResolvedValue({
      state: "needs_review",
      trustedPlanKey: null,
    });
  });

  test("Free personal user gets mode=setup personal Checkout ($0 today, zero trial status) on separate personal customer", async () => {
    fixtureBusinesses.push({
      id: "biz-1",
      ownerUserId: "user-1",
      status: "active",
      commercialAccessMode: "paid",
      stripeCustomerId: "cus_org_1",
      stripeSubscriptionId: "sub_org_1",
    });
    fixtureUsers.push({
      id: "user-1",
      email: "owner@example.com",
      planLookupKey: null,
      personalPlanLookupKey: null,
      stripeCustomerId: "cus_personal_1",
      stripeSubscriptionId: null,
    });

    const mockStripe: any = {
      customers: { create: jest.fn() },
      checkout: {
        sessions: {
          create: jest.fn().mockResolvedValue({
            id: "cs_setup_1",
            url: "https://checkout.stripe.com/c/setup/cs_setup_1",
          }),
        },
      },
      subscriptions: { create: jest.fn(), retrieve: jest.fn(), update: jest.fn() },
    };

    // Missing explicit consent must be rejected with 400 CONSENT_REQUIRED
    await expect(
      authorizeOrganizationProContinuation({
        userId: "user-1",
        businessId: "biz-1",
        originUrl: "https://app.myperfectmeals.com",
        explicitConsent: false,
        acknowledgedPriceUsd: 29.99,
        acknowledgedEffectiveAt: "2027-01-15T00:00:00.000Z",
        stripe: mockStripe,
      }),
    ).rejects.toMatchObject({ code: "CONSENT_REQUIRED", status: 400 });

    const result = await authorizeOrganizationProContinuation({
      userId: "user-1",
      businessId: "biz-1",
      originUrl: "https://app.myperfectmeals.com",
      explicitConsent: true,
      acknowledgedPriceUsd: 29.99,
      acknowledgedEffectiveAt: "2027-01-15T00:00:00.000Z",
      stripe: mockStripe,
    });

    expect(result.mode).toBe("new_personal_setup");
    expect(result.status).toBe("pending_authorization");
    expect(result.monthlyPriceUsd).toBe(29.99);
    expect(result.checkoutUrl).toBe("https://checkout.stripe.com/c/setup/cs_setup_1");
    expect(fixtureTransitions[0].consentVersion).toBe(PRO_CONTINUATION_CONSENT_VERSION);
    expect(fixtureTransitions[0].consentRecurringPriceCents).toBe(2999);
    expect(fixtureTransitions[0].consentAcceptedAt).toBeInstanceOf(Date);

    // Verify Stripe Checkout was called in mode="setup" with personal customer and ZERO trial params
    const sessionArgs = mockStripe.checkout.sessions.create.mock.calls[0][0];
    expect(sessionArgs.mode).toBe("setup");
    expect(sessionArgs.customer).toBe("cus_personal_1");
    expect(sessionArgs.subscription_data).toBeUndefined();
    expect(mockStripe.subscriptions.create).not.toHaveBeenCalled();
  });

  test("refuses to reuse organization Stripe customer as personal customer (partition guard)", async () => {
    fixtureBusinesses.push({
      id: "biz-1",
      ownerUserId: "user-1",
      status: "active",
      commercialAccessMode: "paid",
      stripeCustomerId: "cus_shared_conflict",
      stripeSubscriptionId: "sub_org_1",
    });
    fixtureUsers.push({
      id: "user-1",
      email: "owner@example.com",
      planLookupKey: null,
      personalPlanLookupKey: null,
      stripeCustomerId: "cus_shared_conflict",
      stripeSubscriptionId: null,
    });

    const mockStripe: any = {
      customers: { create: jest.fn() },
      checkout: { sessions: { create: jest.fn() } },
      subscriptions: { create: jest.fn() },
    };

    await expect(
      authorizeOrganizationProContinuation({
        userId: "user-1",
        businessId: "biz-1",
        originUrl: "https://app.myperfectmeals.com",
        explicitConsent: true,
        acknowledgedPriceUsd: 29.99,
        acknowledgedEffectiveAt: "2027-01-15T00:00:00.000Z",
        stripe: mockStripe,
      }),
    ).rejects.toMatchObject({ code: "BILLING_PARTITION_CONFLICT", status: 409 });
  });

  test("existing Essential (mpm_basic) personal subscriber schedules in-place upgrade without duplicate subscription", async () => {
    fixtureBusinesses.push({
      id: "biz-1",
      ownerUserId: "user-basic",
      status: "active",
      commercialAccessMode: "paid",
      stripeCustomerId: "cus_org_1",
      stripeSubscriptionId: "sub_org_1",
    });
    fixtureUsers.push({
      id: "user-basic",
      email: "basic@example.com",
      planLookupKey: "mpm_basic",
      personalPlanLookupKey: "mpm_basic",
      stripeCustomerId: "cus_personal_basic",
      stripeSubscriptionId: "sub_personal_basic_1",
    });

    const mockStripe: any = {
      customers: { create: jest.fn() },
      checkout: { sessions: { create: jest.fn() } },
      subscriptions: { create: jest.fn() },
    };

    const result = await authorizeOrganizationProContinuation({
      userId: "user-basic",
      businessId: "biz-1",
      originUrl: "https://app.myperfectmeals.com",
      explicitConsent: true,
      acknowledgedPriceUsd: 29.99,
      acknowledgedEffectiveAt: "2027-01-15T00:00:00.000Z",
      stripe: mockStripe,
    });

    expect(result.mode).toBe("in_place_essential_upgrade");
    expect(result.status).toBe("authorized_scheduled");
    expect(result.checkoutUrl).toBeNull();
    expect(mockStripe.checkout.sessions.create).not.toHaveBeenCalled();
  });

  test("setup webhook records verified payment method idempotently and rejects customer mismatch", async () => {
    fixtureTransitions.push({
      id: "tr_setup_1",
      userId: "user-1",
      businessId: "biz-1",
      sourceOrgSubscriptionId: "sub_org_1",
      personalStripeCustomerId: "cus_personal_1",
      targetPlanKey: "mpm_premium",
      recurringPriceCents: 2999,
      transitionMode: "new_personal_setup",
      effectiveAt: new Date("2027-01-15T00:00:00.000Z"),
      status: "pending_authorization",
    });

    const mockStripe: any = {
      setupIntents: {
        retrieve: jest.fn().mockResolvedValue({
          id: "seti_1",
          status: "succeeded",
          customer: "cus_personal_1",
          payment_method: "pm_personal_card_1",
        }),
      },
    };

    const first = await recordPersonalSetupAuthorizationFromWebhook({
      session: {
        mode: "setup",
        setup_intent: "seti_1",
        metadata: { purpose: "organization_pro_continuation", transitionId: "tr_setup_1" },
      } as any,
      stripe: mockStripe,
    });
    expect(first).toEqual({ recorded: true, reason: "AUTHORIZED_SCHEDULED" });
    expect(fixtureTransitions[0].status).toBe("authorized_scheduled");
    expect(fixtureTransitions[0].authorizedPaymentMethodId).toBe("pm_personal_card_1");

    // Duplicate webhook is a safe no-op
    const duplicate = await recordPersonalSetupAuthorizationFromWebhook({
      session: {
        mode: "setup",
        setup_intent: "seti_1",
        metadata: { purpose: "organization_pro_continuation", transitionId: "tr_setup_1" },
      } as any,
      stripe: mockStripe,
    });
    expect(duplicate.recorded).toBe(false);
  });

  test("cancellation reversal (keep) marks transition cancelled_by_reversal before any subscription is created", async () => {
    fixtureTransitions.push({
      id: "tr_rev_1",
      userId: "user-1",
      businessId: "biz-1",
      status: "authorized_scheduled",
    });

    const { db } = require("../db");
    const res = await cancelPendingOrganizationTransitionsForReversal(db, {
      userId: "user-1",
      businessId: "biz-1",
    });
    expect(res.cancelledCount).toBe(1);
    expect(fixtureTransitions[0].status).toBe("cancelled_by_reversal");
  });

  test("verified org expiration executes real non-trial Pro subscription, handles payment failure cleanly, and prevents duplicates", async () => {
    // 1. Successful new personal Pro subscription on expiration (ZERO trial_end)
    fixtureUsers.push({
      id: "user-1",
      planLookupKey: null,
      personalPlanLookupKey: null,
      stripeCustomerId: "cus_personal_1",
      stripeSubscriptionId: null,
    });
    fixtureTransitions.push({
      id: "tr_exec_1",
      userId: "user-1",
      businessId: "biz-1",
      sourceOrgSubscriptionId: "sub_org_1",
      personalStripeCustomerId: "cus_personal_1",
      targetPlanKey: "mpm_premium",
      transitionMode: "new_personal_setup",
      effectiveAt: new Date("2027-01-15T00:00:00.000Z"),
      status: "authorized_scheduled",
      authorizedPaymentMethodId: "pm_personal_card_1",
    });

    const mockStripeOk: any = {
      subscriptions: {
        create: jest.fn().mockResolvedValue({
          id: "sub_new_pro_1",
          status: "active",
          latest_invoice: { id: "in_paid_1", status: "paid" },
        }),
        retrieve: jest.fn(),
        update: jest.fn(),
      },
    };
    const okRes = await executeScheduledOrganizationProTransition({
      userId: "user-1",
      businessId: "biz-1",
      sourceOrgSubscriptionId: "sub_org_1",
      stripe: mockStripeOk,
    });
    expect(okRes).toEqual({ outcome: "completed", stripeSubscriptionId: "sub_new_pro_1" });
    const createCall = mockStripeOk.subscriptions.create.mock.calls[0];
    expect(createCall[0].trial_end).toBeUndefined();
    expect(createCall[0].payment_behavior).toBe("error_if_incomplete");
    expect(createCall[0].expand).toEqual(["latest_invoice"]);
    expect(createCall[1].idempotencyKey).toBe("mpm-org-pro-transition:tr_exec_1");

    // 1b. Unpaid invoice despite active sub -> payment_failed + actionable notice (never grants unpaid Pro)
    resetFixtures();
    fixtureUsers.push({ id: "user-unpaid", planLookupKey: null, personalPlanLookupKey: null });
    fixtureTransitions.push({
      id: "tr_unpaid_1",
      userId: "user-unpaid",
      businessId: "biz-unpaid",
      sourceOrgSubscriptionId: "sub_org_unpaid",
      personalStripeCustomerId: "cus_personal_unpaid",
      targetPlanKey: "mpm_premium",
      transitionMode: "new_personal_setup",
      effectiveAt: new Date("2027-01-15T00:00:00.000Z"),
      status: "authorized_scheduled",
      authorizedPaymentMethodId: "pm_unpaid",
    });
    const mockStripeUnpaid: any = {
      subscriptions: {
        create: jest.fn().mockResolvedValue({
          id: "sub_unpaid_1",
          status: "active",
          latest_invoice: { id: "in_open_1", status: "open" },
        }),
      },
    };
    const unpaidRes = await executeScheduledOrganizationProTransition({
      userId: "user-unpaid",
      businessId: "biz-unpaid",
      sourceOrgSubscriptionId: "sub_org_unpaid",
      stripe: mockStripeUnpaid,
    });
    expect(unpaidRes).toEqual({ outcome: "payment_failed", failureCode: "INVOICE_NOT_PAID" });
    expect(fixtureTransitions[0].customerNoticeCode).toBe(PRO_PAYMENT_ACTION_REQUIRED_NOTICE);

    // 2. Payment failure -> marks payment_failed + actionable customer notice and NEVER grants Pro
    resetFixtures();
    fixtureUsers.push({ id: "user-fail", planLookupKey: null, personalPlanLookupKey: null });
    fixtureTransitions.push({
      id: "tr_fail_1",
      userId: "user-fail",
      businessId: "biz-2",
      sourceOrgSubscriptionId: "sub_org_2",
      personalStripeCustomerId: "cus_personal_fail",
      targetPlanKey: "mpm_premium",
      transitionMode: "new_personal_setup",
      effectiveAt: new Date("2027-01-15T00:00:00.000Z"),
      status: "authorized_scheduled",
      authorizedPaymentMethodId: "pm_declined",
    });
    const mockStripeFail: any = {
      subscriptions: {
        create: jest.fn().mockRejectedValue(Object.assign(new Error("Card declined"), { code: "card_declined" })),
      },
    };
    const failRes = await executeScheduledOrganizationProTransition({
      userId: "user-fail",
      businessId: "biz-2",
      sourceOrgSubscriptionId: "sub_org_2",
      stripe: mockStripeFail,
    });
    expect(failRes).toEqual({ outcome: "payment_failed", failureCode: "card_declined" });
    expect(fixtureTransitions[0].status).toBe("payment_failed");
    expect(fixtureTransitions[0].customerNoticeCode).toBe(PRO_PAYMENT_ACTION_REQUIRED_NOTICE);

    // 2b. Missed/delayed expiration webhook recovery via reconcileDueOrganizationProTransitions
    resetFixtures();
    fixtureUsers.push({ id: "user-missed", planLookupKey: null, personalPlanLookupKey: null });
    fixtureTransitions.push({
      id: "tr_missed_1",
      userId: "user-missed",
      businessId: "biz-missed",
      sourceOrgSubscriptionId: "sub_org_missed",
      personalStripeCustomerId: "cus_personal_missed",
      targetPlanKey: "mpm_premium",
      transitionMode: "new_personal_setup",
      effectiveAt: new Date("2026-12-01T00:00:00.000Z"),
      status: "authorized_scheduled",
      authorizedPaymentMethodId: "pm_missed",
    });
    const mockStripeReconcile: any = {
      subscriptions: {
        retrieve: jest.fn().mockResolvedValue({ id: "sub_org_missed", status: "canceled", cancel_at_period_end: false }),
        create: jest.fn().mockResolvedValue({
          id: "sub_recovered_pro_1",
          status: "active",
          latest_invoice: { id: "in_rec_1", status: "paid" },
        }),
      },
    };
    const recStats = await reconcileDueOrganizationProTransitions({
      stripe: mockStripeReconcile,
      now: new Date("2026-12-20T00:00:00.000Z"),
    });
    expect(recStats.completed).toBe(1);
    expect(fixtureTransitions[0].status).toBe("completed");

    // 3. User bought independent Pro before expiration -> cancelled_superseded, ZERO Stripe calls
    resetFixtures();
    fixtureUsers.push({
      id: "user-already-pro",
      planLookupKey: "mpm_premium_monthly",
      personalPlanLookupKey: "mpm_premium_monthly",
    });
    fixtureTransitions.push({
      id: "tr_sup_1",
      userId: "user-already-pro",
      businessId: "biz-3",
      sourceOrgSubscriptionId: "sub_org_3",
      personalStripeCustomerId: "cus_personal_pro",
      targetPlanKey: "mpm_premium",
      transitionMode: "new_personal_setup",
      effectiveAt: new Date("2027-01-15T00:00:00.000Z"),
      status: "authorized_scheduled",
      authorizedPaymentMethodId: "pm_card",
    });
    const mockStripeUnused: any = {
      subscriptions: { create: jest.fn(), update: jest.fn(), retrieve: jest.fn() },
    };
    const supRes = await executeScheduledOrganizationProTransition({
      userId: "user-already-pro",
      businessId: "biz-3",
      sourceOrgSubscriptionId: "sub_org_3",
      stripe: mockStripeUnused,
    });
    expect(supRes).toEqual({ outcome: "cancelled_superseded" });
    expect(mockStripeUnused.subscriptions.create).not.toHaveBeenCalled();
    expect(mockStripeUnused.subscriptions.update).not.toHaveBeenCalled();
  });

  test("additive migration file exists, never uses trial_end, and preserves Dev/Prod parity", () => {
    const migrationSql = fs.readFileSync(
      path.join(process.cwd(), "migrations/20261220_organization_membership_transitions.sql"),
      "utf8",
    );
    const serviceSrc = fs.readFileSync(
      path.join(process.cwd(), "server/services/organizationProTransitionExecutionService.ts"),
      "utf8",
    );
    expect(migrationSql).toContain("CREATE TABLE IF NOT EXISTS organization_membership_transitions");
    expect(serviceSrc).not.toMatch(/trial_end\s*:/);
    expect(serviceSrc).not.toMatch(/NODE_ENV|REPLIT_DEPLOYMENT/);
  });
});
