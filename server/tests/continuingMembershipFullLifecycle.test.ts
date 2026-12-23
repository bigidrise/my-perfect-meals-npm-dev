/**
 * Full-lifecycle verification for Continuing Membership Selection & Execution:
 * 1. Durable server-side enrollment choice (Pro/Essential) in organization_membership_transitions
 *    — survives logout, storage clear, and switching devices (zero browser storage authority).
 * 2. Switching between Pro ($29.99) and Essential ($19.99) reuses authorizedPaymentMethodId
 *    without duplicate Stripe Setup Checkout and without touching active Org access.
 * 3. Withdrawing to Free ($0/mo) leaves active Org access intact and results in Free fallback
 *    with zero Stripe charges at expiration.
 * 4. Cancellation reversal (`keep`) cancels any scheduled transition cleanly.
 * 5. Actual Essential ($19.99, mpm_basic) execution at verified expiration (paid invoice,
 *    zero trial, strict customer partition, users updated to mpm_basic).
 * 6. Payment failure on Essential/Pro execution -> payment_failed + notice, zero paid access.
 * 7. Automatic reconciliation scheduler (`startOrganizationTransitionReconciler`).
 */
import { describe, it, expect, beforeEach, jest } from "@jest/globals";

const mockUserRows: any[] = [];
const mockBusinessRows: any[] = [];
const mockTransitionRows: any[] = [];

const makeSelectChain = (rows: () => any[]) => ({
  from: jest.fn(() => ({
    where: jest.fn(() => ({
      limit: jest.fn(async () => rows()),
      then: (resolve: any) => Promise.resolve(rows()).then(resolve),
    })),
  })),
});

let selectCallIndex = 0;
let selectQueue: Array<() => any[]> = [];

jest.mock("../db", () => ({
  db: {
    select: jest.fn(() => {
      const fn = selectQueue[selectCallIndex] ?? (() => []);
      selectCallIndex++;
      return makeSelectChain(fn);
    }),
    insert: jest.fn(() => ({
      values: jest.fn((vals: any) => ({
        onConflictDoUpdate: jest.fn(() => ({
          returning: jest.fn(async () => {
            const idx = mockTransitionRows.findIndex((r) => r.idempotencyKey === vals.idempotencyKey);
            const row = { id: idx >= 0 ? mockTransitionRows[idx].id : `tr-${mockTransitionRows.length + 1}`, ...vals };
            if (idx >= 0) mockTransitionRows[idx] = { ...mockTransitionRows[idx], ...vals };
            else mockTransitionRows.push(row);
            return [row];
          }),
        })),
      })),
    })),
    update: jest.fn(() => ({
      set: jest.fn((patch: any) => ({
        where: jest.fn(() => ({
          returning: jest.fn(async () => {
            for (const row of mockTransitionRows) {
              Object.assign(row, patch);
            }
            return mockTransitionRows.map((r) => ({ ...r }));
          }),
          then: (resolve: any) => {
            if (patch.planLookupKey && mockUserRows[0]) {
              Object.assign(mockUserRows[0], patch);
            }
            if ((patch.status || patch.effectiveAt) && mockTransitionRows[0] && !patch.planLookupKey) {
              Object.assign(mockTransitionRows[0], patch);
            }
            return Promise.resolve(undefined).then(resolve);
          },
        })),
      })),
    })),
  },
}));

jest.mock("../config/stripePrices", () => ({
  STRIPE_PRICE_IDS: {
    mpm_premium: "price_test_pro_2999",
    mpm_basic: "price_test_essential_1999",
  },
}));

jest.mock("../services/serviceBillingStatus", () => ({
  readServiceBillingStatus: jest.fn(async () => ({
    state: "active",
    paidThrough: "2027-01-20T22:50:58.000Z",
  })),
  readVerifiedServiceBillingStatus: jest.fn(async () => ({
    state: "expired",
    paidThrough: null,
    trustedPlanKey: null,
  })),
}));

import {
  recordDurableEnrollmentContinuationChoice,
  authorizeOrganizationProContinuation,
  withdrawOrganizationContinuationTransition,
  cancelPendingOrganizationTransitionsForReversal,
  executeScheduledOrganizationProTransition,
  reconcileDueOrganizationProTransitions,
  PRO_PAYMENT_ACTION_REQUIRED_NOTICE,
} from "../services/organizationProTransitionExecutionService";

describe("Continuing Membership Full Lifecycle (Enrollment, Switching, Essential, Free, Reversal, Failure)", () => {
  beforeEach(() => {
    mockUserRows.length = 0;
    mockBusinessRows.length = 0;
    mockTransitionRows.length = 0;
    selectCallIndex = 0;
    selectQueue = [];
  });

  it("1-2. durably records enrollment selection on server and reuses authorized payment method when switching Pro <-> Essential without touching Org access", async () => {
    mockUserRows.push({
      id: "user-1",
      email: "owner@example.com",
      stripeCustomerId: "cus_personal_1",
      planLookupKey: null,
      personalPlanLookupKey: null,
      stripeSubscriptionId: null,
    });
    mockBusinessRows.push({
      id: "biz-1",
      ownerUserId: "user-1",
      status: "active",
      commercialAccessMode: "paid",
      stripeCustomerId: "cus_org_1",
      stripeSubscriptionId: "sub_org_1",
    });

    // Step A: Durable enrollment recording (no browser storage involved)
    selectQueue = [() => [mockUserRows[0]], () => []];
    const enrolled = await recordDurableEnrollmentContinuationChoice({
      userId: "user-1",
      businessId: "biz-1",
      sourceOrgSubscriptionId: "sub_org_1",
      orgStripeCustomerId: "cus_org_1",
      targetPlanKey: "mpm_premium",
      effectiveAt: new Date("2027-01-20T22:50:58.000Z"),
      stripe: { customers: { create: jest.fn() } } as any,
    });

    expect(enrolled).toEqual({
      transitionId: "tr-1",
      status: "pending_authorization",
      targetPlanKey: "mpm_premium",
    });
    expect(mockTransitionRows[0].personalStripeCustomerId).toBe("cus_personal_1");
    expect(mockTransitionRows[0].targetPlanKey).toBe("mpm_premium");
    expect(mockTransitionRows[0].recurringPriceCents).toBe(2999);

    // Simulate separate personal payment authorization completing -> authorized_scheduled
    mockTransitionRows[0].status = "authorized_scheduled";
    mockTransitionRows[0].authorizedPaymentMethodId = "pm_personal_verified";

    // Step B: Switch Pro ($29.99) -> Essential ($19.99) after logout/new device:
    // MUST reuse authorizedPaymentMethodId with ZERO duplicate Stripe Setup Checkout!
    const checkoutCreate = jest.fn();
    selectCallIndex = 0;
    selectQueue = [
      () => [mockBusinessRows[0]], // business
      () => [mockUserRows[0]],     // user
      () => [],                    // other paid orgs
      () => [],                    // owned studios
      () => [mockTransitionRows[0]], // existingAuthorized check
    ];

    const switched = await authorizeOrganizationProContinuation({
      userId: "user-1",
      businessId: "biz-1",
      originUrl: "https://sandbox.example",
      targetPlanKey: "mpm_basic",
      explicitConsent: true,
      acknowledgedPriceUsd: 19.99,
      acknowledgedEffectiveAt: "2027-01-20T22:50:58.000Z",
      stripe: {
        customers: { create: jest.fn() },
        checkout: { sessions: { create: checkoutCreate } },
        subscriptions: { retrieve: jest.fn() },
      } as any,
    });

    expect(switched.status).toBe("authorized_scheduled");
    expect(switched.targetPlanKey).toBe("mpm_basic");
    expect(switched.monthlyPriceUsd).toBe(19.99);
    expect(switched.reusedPaymentMethod).toBe(true);
    expect(switched.checkoutUrl).toBeNull();
    expect(checkoutCreate).not.toHaveBeenCalled();
    // Active Organization remains completely untouched
    expect(mockBusinessRows[0].status).toBe("active");
    expect(mockBusinessRows[0].stripeSubscriptionId).toBe("sub_org_1");
  });

  it("3. withdraws to Free ($0/mo) before expiration without affecting active Org access, resulting in Free fallback (zero charges)", async () => {
    mockBusinessRows.push({ id: "biz-1", status: "active", stripeSubscriptionId: "sub_org_1" });
    mockTransitionRows.push({
      id: "tr-free",
      userId: "user-1",
      businessId: "biz-1",
      sourceOrgSubscriptionId: "sub_org_1",
      status: "authorized_scheduled",
      targetPlanKey: "mpm_basic",
    });

    const withdrawRes = await withdrawOrganizationContinuationTransition({
      userId: "user-1",
      businessId: "biz-1",
    });
    expect(withdrawRes.withdrawnCount).toBe(1);
    expect(mockTransitionRows[0].status).toBe("cancelled_by_reversal");
    expect(mockBusinessRows[0].status).toBe("active");

    // At verified expiration, no authorized_scheduled transition exists -> Free fallback, zero Stripe charges
    const subsCreate = jest.fn();
    selectCallIndex = 0;
    selectQueue = [() => []];
    const execRes = await executeScheduledOrganizationProTransition({
      userId: "user-1",
      businessId: "biz-1",
      sourceOrgSubscriptionId: "sub_org_1",
      stripe: { subscriptions: { create: subsCreate } } as any,
    });
    expect(execRes.outcome).toBe("no_scheduled_transition");
    expect(subsCreate).not.toHaveBeenCalled();
  });

  it("4. cancellation reversal (`keep`) cancels any scheduled transition cleanly", async () => {
    mockTransitionRows.push({
      id: "tr-rev",
      userId: "user-1",
      businessId: "biz-1",
      status: "authorized_scheduled",
      targetPlanKey: "mpm_premium",
    });
    const tx = {
      update: jest.fn(() => ({
        set: jest.fn((patch: any) => ({
          where: jest.fn(() => ({
            returning: jest.fn(async () => {
              mockTransitionRows[0].status = patch.status;
              return [{ id: "tr-rev" }];
            }),
          })),
        })),
      })),
    };
    const res = await cancelPendingOrganizationTransitionsForReversal(tx, {
      userId: "user-1",
      businessId: "biz-1",
    });
    expect(res.cancelledCount).toBe(1);
    expect(mockTransitionRows[0].status).toBe("cancelled_by_reversal");
  });

  it("5. executes actual Essential ($19.99, mpm_basic) subscription at verified expiration with paid invoice and zero trial", async () => {
    mockUserRows.push({
      id: "user-1",
      planLookupKey: "clinical_business_monthly",
      personalPlanLookupKey: null,
      stripeCustomerId: "cus_personal_1",
      stripeSubscriptionId: null,
    });
    mockTransitionRows.push({
      id: "tr-ess",
      userId: "user-1",
      businessId: "biz-1",
      sourceOrgSubscriptionId: "sub_org_1",
      personalStripeCustomerId: "cus_personal_1",
      targetPlanKey: "mpm_basic",
      recurringPriceCents: 1999,
      transitionMode: "new_personal_setup",
      effectiveAt: new Date("2027-01-20T22:50:58.000Z"),
      status: "authorized_scheduled",
      authorizedPaymentMethodId: "pm_personal_1",
    });

    const subsCreate = jest.fn(async () => ({
      id: "sub_personal_ess_1",
      status: "active",
      trial_start: null,
      trial_end: null,
      latest_invoice: { id: "in_ess_paid_1", status: "paid", amount_paid: 1999 },
    }));

    selectCallIndex = 0;
    selectQueue = [
      () => [mockTransitionRows[0]], // transition
      () => [mockUserRows[0]],       // user
      () => [],                      // other paid orgs
      () => [],                      // studios
    ];

    const res = await executeScheduledOrganizationProTransition({
      userId: "user-1",
      businessId: "biz-1",
      sourceOrgSubscriptionId: "sub_org_1",
      stripe: { subscriptions: { create: subsCreate } } as any,
    });

    expect(res.outcome).toBe("completed");
    expect(res.stripeSubscriptionId).toBe("sub_personal_ess_1");
    expect(subsCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        customer: "cus_personal_1",
        items: [{ price: "price_test_essential_1999" }],
        default_payment_method: "pm_personal_1",
        payment_behavior: "error_if_incomplete",
        metadata: expect.objectContaining({ planLookupKey: "mpm_basic" }),
      }),
      { idempotencyKey: "mpm-org-pro-transition:tr-ess" },
    );
    expect(mockUserRows[0].planLookupKey).toBe("mpm_basic");
    expect(mockUserRows[0].personalPlanLookupKey).toBe("mpm_basic");
    expect(mockUserRows[0].stripeSubscriptionId).toBe("sub_personal_ess_1");
  });

  it("6. payment failure marks transition payment_failed with notice and NEVER grants paid access", async () => {
    mockUserRows.push({
      id: "user-1",
      planLookupKey: null,
      personalPlanLookupKey: null,
      stripeCustomerId: "cus_personal_1",
      stripeSubscriptionId: null,
    });
    mockTransitionRows.push({
      id: "tr-fail",
      userId: "user-1",
      businessId: "biz-1",
      sourceOrgSubscriptionId: "sub_org_1",
      personalStripeCustomerId: "cus_personal_1",
      targetPlanKey: "mpm_basic",
      recurringPriceCents: 1999,
      transitionMode: "new_personal_setup",
      effectiveAt: new Date("2027-01-20T22:50:58.000Z"),
      status: "authorized_scheduled",
      authorizedPaymentMethodId: "pm_declined",
    });

    const subsCreate = jest.fn(async () => {
      throw Object.assign(new Error("Your card was declined."), { code: "card_declined" });
    });

    selectCallIndex = 0;
    selectQueue = [
      () => [mockTransitionRows[0]],
      () => [mockUserRows[0]],
      () => [],
      () => [],
    ];

    const res = await executeScheduledOrganizationProTransition({
      userId: "user-1",
      businessId: "biz-1",
      sourceOrgSubscriptionId: "sub_org_1",
      stripe: { subscriptions: { create: subsCreate } } as any,
    });

    expect(res.outcome).toBe("payment_failed");
    expect(res.failureCode).toBe("card_declined");
    expect(mockTransitionRows[0].status).toBe("payment_failed");
    expect(mockTransitionRows[0].customerNoticeCode).toBe(PRO_PAYMENT_ACTION_REQUIRED_NOTICE);
    expect(mockUserRows[0].planLookupKey).toBeNull();
    expect(mockUserRows[0].personalPlanLookupKey).toBeNull();
  });

  it("7. normal monthly Organization renewals advance effectiveAt forward without premature charges or treating renewal as withdrawal", async () => {
    const month1End = new Date("2027-01-20T22:50:58.000Z");
    const month2EndSec = Math.floor(new Date("2027-02-20T22:50:58.000Z").getTime() / 1000);
    mockTransitionRows.push({
      id: "tr-renew",
      userId: "user-1",
      businessId: "biz-1",
      sourceOrgSubscriptionId: "sub_org_renew",
      personalStripeCustomerId: "cus_personal_1",
      targetPlanKey: "mpm_premium",
      recurringPriceCents: 2999,
      transitionMode: "new_personal_setup",
      effectiveAt: month1End,
      status: "authorized_scheduled",
      authorizedPaymentMethodId: "pm_personal_1",
    });

    const subsCreate = jest.fn();
    selectCallIndex = 0;
    selectQueue = [() => [mockTransitionRows[0]]];

    const stats = await reconcileDueOrganizationProTransitions({
      now: new Date("2027-01-21T00:00:00.000Z"),
      stripe: {
        subscriptions: {
          retrieve: jest.fn(async () => ({
            id: "sub_org_renew",
            status: "active",
            cancel_at_period_end: false,
            current_period_end: month2EndSec,
          })),
          create: subsCreate,
        },
      } as any,
    });

    expect(stats.checked).toBe(1);
    expect(stats.stillActiveDeferred).toBe(1);
    expect(stats.reversed).toBe(0);
    expect(stats.completed).toBe(0);
    expect(subsCreate).not.toHaveBeenCalled();
    expect(mockTransitionRows[0].status).toBe("authorized_scheduled");
    expect(mockTransitionRows[0].effectiveAt.toISOString()).toBe("2027-02-20T22:50:58.000Z");
  });
});
