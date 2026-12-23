import type Stripe from "stripe";
import { HISTORICAL_STRIPE_PRICES } from "../config/stripePrices";
import {
  buildRecognizedPriceRegistry,
  getTrustedCheckoutPlan,
  resolveTrustedStripePlan,
} from "../services/stripePlanCatalog";
import { managedBillingPrices } from "../services/billingSafeguards/runtime";
import {
  confirmPersonalPlanChange,
  previewPersonalPlanChange,
  verifyWebhookPersonalPlanChangeOperation,
} from "../services/billingSafeguards/planChanges";

const PERIOD_START = Math.floor(Date.now() / 1000) - 10 * 24 * 60 * 60;
const PERIOD_END = PERIOD_START + 30 * 24 * 60 * 60;

describe("TASK 5-044 — Historical Stripe Price Compatibility", () => {
  const replacedCurrentPrices: Record<string, string> = {
    mpm_basic: "price_live_basic_new",
    mpm_premium: "price_live_premium_new",
    mpm_ultimate: "price_live_ultimate_new",
    mpm_family_base: "price_live_family_base_new",
    mpm_trainer_5: "price_live_trainer5_4499",
    mpm_trainer_10: "price_live_trainer10_new",
    mpm_trainer_25: "price_live_trainer25_new",
    mpm_trainer_50: "price_1Tb1n1Af3dfji9GPl8QEYIeI",
    clinical_business_monthly: "price_1TtJAnAf3dfji9GPKAZpAQuy",
  };

  test("1. All 6 verified historical LIVE prices remain recognized after current checkout price replacement", () => {
    expect(HISTORICAL_STRIPE_PRICES).toHaveLength(6);

    for (const entry of HISTORICAL_STRIPE_PRICES) {
      const resolved = resolveTrustedStripePlan({
        priceId: entry.priceId,
        livemode: true,
        currentPrices: replacedCurrentPrices,
      });
      expect(resolved).toEqual({
        planLookupKey: entry.planLookupKey,
        priceId: entry.priceId,
        isHistorical: true,
      });
    }

    const managed = managedBillingPrices(replacedCurrentPrices, { livemode: true });
    expect(managed.get("price_1T7N5TAf3dfji9GPx4u4ItaM")).toBe("mpm_trainer_5");
    expect(managed.get("price_1Tb1boAf3dfji9GPGlD8czK3")).toBe("mpm_trainer_5");
    expect(managed.get("price_1T7N5VAf3dfji9GP9BQbUCRz")).toBe("mpm_trainer_10");
    expect(managed.get("price_1T7N5QAf3dfji9GPmZwTrl8E")).toBe("mpm_trainer_25");
    expect(managed.get("price_1T7N5UAf3dfji9GPWEPbwynr")).toBe("mpm_trainer_50");
    expect(managed.get("price_1T7N5QAf3dfji9GPnxpLdJRl")).toBe("mpm_family_base");
    // New current checkout prices are also recognized
    expect(managed.get("price_1Tb1n1Af3dfji9GPl8QEYIeI")).toBe("mpm_trainer_50");
    expect(managed.get("price_1TtJAnAf3dfji9GPKAZpAQuy")).toBe("clinical_business_monthly");
  });

  test("2. Historical LIVE prices are strictly excluded in TEST mode (provider-mode isolation)", () => {
    for (const entry of HISTORICAL_STRIPE_PRICES) {
      const resolved = resolveTrustedStripePlan({
        priceId: entry.priceId,
        livemode: false,
        currentPrices: replacedCurrentPrices,
      });
      expect(resolved).toBeNull();
    }

    const testManaged = managedBillingPrices(replacedCurrentPrices, { livemode: false });
    expect(testManaged.has("price_1T7N5TAf3dfji9GPx4u4ItaM")).toBe(false);
    expect(testManaged.has("price_1T7N5QAf3dfji9GPnxpLdJRl")).toBe(false);
  });

  test("3. Historical-only prices are never selectable for new checkout via getTrustedCheckoutPlan", () => {
    const trainer5Checkout = getTrustedCheckoutPlan("mpm_trainer_5");
    if (trainer5Checkout) {
      expect(trainer5Checkout.priceId).not.toBe("price_1T7N5TAf3dfji9GPx4u4ItaM");
      expect(trainer5Checkout.isHistorical).toBe(false);
    }
    const familyBaseCheckout = getTrustedCheckoutPlan("mpm_family_base");
    if (familyBaseCheckout) {
      expect(familyBaseCheckout.priceId).not.toBe("price_1T7N5QAf3dfji9GPnxpLdJRl");
      expect(familyBaseCheckout.isHistorical).toBe(false);
    }
  });

  test("4. Rejects conflicting price mappings across current and historical catalogs", () => {
    const conflictingPrices = {
      ...replacedCurrentPrices,
      // Intentionally map historical Trainer 5 price to mpm_trainer_10 (conflict!)
      mpm_trainer_10: "price_1T7N5TAf3dfji9GPx4u4ItaM",
    };

    const { conflicts } = buildRecognizedPriceRegistry({
      currentPrices: conflictingPrices,
      livemode: true,
    });
    expect(conflicts).toHaveLength(1);
    expect(conflicts[0].priceId).toBe("price_1T7N5TAf3dfji9GPx4u4ItaM");

    expect(
      resolveTrustedStripePlan({
        priceId: "price_1T7N5TAf3dfji9GPx4u4ItaM",
        livemode: true,
        currentPrices: conflictingPrices,
      }),
    ).toBeNull();

    expect(() =>
      managedBillingPrices(conflictingPrices, { livemode: true }),
    ).toThrow(/conflict/i);
  });

  test("5. Deduplicates cleanly when a historical price still matches the same current SKU", () => {
    const preReplacementPrices = {
      ...replacedCurrentPrices,
      mpm_trainer_5: "price_1Tb1boAf3dfji9GPGlD8czK3",
    };
    const managed = managedBillingPrices(preReplacementPrices, { livemode: true });
    expect(managed.get("price_1Tb1boAf3dfji9GPGlD8czK3")).toBe("mpm_trainer_5");
  });
});

describe("TASK 5-044 — Durable Intent Before Mutation, Interrupted Recovery & Webhook Hardening", () => {
  const managedPrices = new Map<string, string>([
    ["price_basic_monthly", "mpm_basic"],
    ["price_premium_monthly", "mpm_premium"],
    ["price_ultimate_monthly", "mpm_ultimate"],
  ]);

  const prices: Record<string, any> = {
    price_basic_monthly: {
      id: "price_basic_monthly",
      active: true,
      currency: "usd",
      unit_amount: 999,
      recurring: { interval: "month", interval_count: 1, usage_type: "licensed" },
    },
    price_premium_monthly: {
      id: "price_premium_monthly",
      active: true,
      currency: "usd",
      unit_amount: 1999,
      recurring: { interval: "month", interval_count: 1, usage_type: "licensed" },
    },
    price_ultimate_monthly: {
      id: "price_ultimate_monthly",
      active: true,
      currency: "usd",
      unit_amount: 2999,
      recurring: { interval: "month", interval_count: 1, usage_type: "licensed" },
    },
  };

  function makeTransactionalPool() {
    const committedOps = new Map<string, any>();
    let txOps: Map<string, any> | null = null;
    const lockEvents: string[] = [];

    const activeStore = () => txOps ?? committedOps;

    const queryImpl = async (sql: string, params: any[] = []) => {
      const n = sql.replace(/\s+/g, " ").trim();
      if (n.startsWith("SELECT pg_advisory_lock")) {
        lockEvents.push("LOCK");
        return { rows: [], rowCount: 0 };
      }
      if (n.startsWith("SELECT pg_advisory_unlock")) {
        lockEvents.push("UNLOCK");
        return { rows: [], rowCount: 0 };
      }
      if (n === "BEGIN") {
        txOps = new Map(Array.from(committedOps.entries()).map(([k, v]) => [k, { ...v }]));
        return { rows: [], rowCount: 0 };
      }
      if (n === "COMMIT") {
        if (txOps) {
          committedOps.clear();
          for (const [k, v] of txOps.entries()) committedOps.set(k, v);
          txOps = null;
        }
        return { rows: [], rowCount: 0 };
      }
      if (n === "ROLLBACK") {
        txOps = null;
        return { rows: [], rowCount: 0 };
      }
      const store = activeStore();
      if (n.startsWith("UPDATE billing_plan_change_operations SET state='expired' WHERE subject_key=")) {
        return { rows: [], rowCount: 0 };
      }
      if (n.startsWith("INSERT INTO billing_plan_change_operations")) {
        const now = new Date();
        store.set(params[0], {
          operation_id: params[0],
          subject_key: params[1],
          owner_user_id: params[2],
          subscription_id: params[3],
          customer_id: params[4],
          previous_price_id: params[5],
          target_price_id: params[6],
          target_plan_key: params[7],
          quote: JSON.parse(params[8]),
          account_id: params[9],
          livemode: params[10],
          state: "pending",
          created_at: now,
          expires_at: new Date(now.getTime() + 15 * 60 * 1000),
        });
        return { rows: [], rowCount: 1 };
      }
      if (n.startsWith("SELECT operation_id,target_price_id,quote,state,expires_at FROM billing_plan_change_operations")) {
        const match = Array.from(store.values()).find(
          (o) => o.subject_key === params[0] && ["pending", "applying", "review_required"].includes(o.state),
        );
        return { rows: match ? [match] : [], rowCount: match ? 1 : 0 };
      }
      if (n.startsWith("SELECT * FROM billing_plan_change_operations WHERE operation_id=")) {
        const op = store.get(params[0]);
        return { rows: op ? [op] : [], rowCount: op ? 1 : 0 };
      }
      if (n.startsWith("SELECT operation_id, state, target_price_id, quote, livemode FROM billing_plan_change_operations")) {
        const op = store.get(params[0]);
        return { rows: op ? [op] : [], rowCount: op ? 1 : 0 };
      }
      if (n.startsWith("SELECT operation_id, previous_price_id, quote FROM billing_plan_change_operations")) {
        return { rows: [], rowCount: 0 };
      }
      if (n.startsWith("UPDATE billing_plan_change_operations SET state='applying'")) {
        const op = store.get(params[0]);
        if (op && (op.state === "pending" || op.state === "applying")) {
          op.state = "applying";
          return { rows: [{ operation_id: op.operation_id }], rowCount: 1 };
        }
        return { rows: [], rowCount: 0 };
      }
      if (n.startsWith("UPDATE billing_plan_change_operations SET state='applied'")) {
        const op = store.get(params[0]);
        if (op) op.state = "applied";
        return { rows: [], rowCount: 1 };
      }
      return { rows: [], rowCount: 0 };
    };

    const client = { query: jest.fn(queryImpl), release: jest.fn() };
    return {
      committedOps,
      lockEvents,
      pool: {
        query: jest.fn(queryImpl),
        connect: jest.fn(async () => client),
      } as any,
    };
  }

  test("6. Commits durable 'applying' intent BEFORE Stripe mutation so connection failure after Stripe success recovers without double-charging", async () => {
    const { pool, committedOps } = makeTransactionalPool();
    let currentSub: any = {
      id: "sub_syn_1",
      object: "subscription",
      livemode: false,
      status: "active",
      customer: "cus_syn_1",
      billing_cycle_anchor: PERIOD_START,
      cancel_at_period_end: false,
      cancel_at: null,
      pending_update: null,
      schedule: null,
      latest_invoice: "in_paid_current",
      metadata: { userId: "user_syn_1", sku: "mpm_basic" },
      items: {
        object: "list",
        data: [
          {
            id: "si_syn_1",
            quantity: 1,
            current_period_start: PERIOD_START,
            current_period_end: PERIOD_END,
            price: prices.price_basic_monthly,
          },
        ],
      },
    };

    let stateCommittedBeforeStripeUpdate: string | undefined;
    const upgradeInvoice = {
      id: "in_paid_upgrade",
      status: "paid",
      livemode: false,
      currency: "usd",
      customer: "cus_syn_1",
      parent: { subscription_details: { subscription: "sub_syn_1" } },
      amount_due: 667,
      amount_paid: 667,
      amount_remaining: 0,
      total: 667,
      lines: {
        data: [
          {
            amount: 667,
            pricing: { price_details: { price: "price_premium_monthly" } },
            parent: { subscription_item_details: { subscription_item: "si_syn_1", proration: true } },
          },
        ],
        has_more: false,
      },
    };

    const stripe: any = {
      accounts: { retrieve: jest.fn(async () => ({ id: "acct_test_1" })) },
      balance: { retrieve: jest.fn(async () => ({ livemode: false })) },
      prices: { retrieve: jest.fn(async (id: string) => prices[id]) },
      invoices: {
        createPreview: jest.fn(async () => ({
          id: "in_preview_1",
          currency: "usd",
          amount_due: 667,
          total: 667,
          lines: { data: [], has_more: false },
        })),
        retrieve: jest.fn(async (id: string) => (id === "in_paid_upgrade" ? upgradeInvoice : null)),
      },
      subscriptions: {
        list: jest.fn(() => ({
          async *[Symbol.asyncIterator]() {
            yield currentSub;
          },
        })),
        retrieve: jest.fn(async () => currentSub),
        update: jest.fn(async (_id: string, params: any) => {
          // Verify durable committed state BEFORE Stripe processes mutation!
          stateCommittedBeforeStripeUpdate = committedOps.get(params.metadata.mpmPlanChangeOperation)?.state;
          // Stripe succeeds...
          currentSub = {
            ...currentSub,
            latest_invoice: "in_paid_upgrade",
            metadata: params.metadata,
            items: {
              ...currentSub.items,
              data: [{ ...currentSub.items.data[0], price: prices.price_premium_monthly }],
            },
          };
          // ...then connection drops before response reaches app!
          throw new Error("ECONNRESET: socket hang up after Stripe processed mutation");
        }),
      },
    };

    const baseInput = {
      stripe: stripe as Stripe,
      pool,
      ownerUserId: "user_syn_1",
      customerId: "cus_syn_1",
      subscriptionId: "sub_syn_1",
      managedPrices,
    };

    const preview = await previewPersonalPlanChange({
      ...baseInput,
      targetPlanKey: "mpm_premium",
      targetPriceId: "price_premium_monthly",
    });

    await expect(
      confirmPersonalPlanChange({
        ...baseInput,
        operationId: preview.operationId,
        acceptedDisclosure: true,
      }),
    ).rejects.toThrow("ECONNRESET");

    // Durable 'applying' was committed BEFORE Stripe was called and survived the error!
    expect(stateCommittedBeforeStripeUpdate).toBe("applying");
    expect(committedOps.get(preview.operationId)?.state).toBe("applying");
    expect((stripe.subscriptions.update as jest.Mock)).toHaveBeenCalledTimes(1);

    // Recovery re-enters with same operationId, skips Stripe mutation (no duplicate charge!), and succeeds
    const syncSpy = jest.fn(async () => ({ updated: true }));
    const recovered = await confirmPersonalPlanChange({
      ...baseInput,
      operationId: preview.operationId,
      acceptedDisclosure: true,
      syncEntitlements: syncSpy,
    });
    expect(recovered.applied).toBe(true);
    expect((stripe.subscriptions.update as jest.Mock)).toHaveBeenCalledTimes(1);
    expect(syncSpy).toHaveBeenCalledTimes(1);
    expect(committedOps.get(preview.operationId)?.state).toBe("applied");
  });

  test("7. Renewal invoice (subscription_cycle) CANNOT bypass an unresolved upgrade operation in webhook guard", async () => {
    const { pool, committedOps } = makeTransactionalPool();
    const stripe: any = {
      invoices: { retrieve: jest.fn(async () => null) },
    };
    const opId = "11111111-1111-1111-1111-111111111111";
    committedOps.set(opId, {
      operation_id: opId,
      subscription_id: "sub_syn_1",
      customer_id: "cus_syn_1",
      target_price_id: "price_premium_monthly",
      livemode: false,
      state: "applying",
      quote: {
        changeType: "upgrade",
        amountDueNow: 667,
        currency: "usd",
        subscriptionItemId: "si_syn_1",
        priorLatestInvoiceId: "in_old",
      },
    });

    const result = await verifyWebhookPersonalPlanChangeOperation({
      stripe,
      pool,
      subscription: {
        id: "sub_syn_1",
        pending_update: null,
        metadata: { mpmPlanChangeOperation: opId },
        items: { data: [{ id: "si_syn_1", price: { id: "price_premium_monthly" } }] },
      } as any,
      customerId: "cus_syn_1",
      invoice: {
        id: "in_cycle_1",
        billing_reason: "subscription_cycle",
        status: "paid",
        livemode: false,
        currency: "usd",
        customer: "cus_syn_1",
        parent: { subscription_details: { subscription: "sub_syn_1" } },
        amount_due: 999,
        amount_paid: 999,
        amount_remaining: 0,
        lines: { data: [], has_more: false },
      } as any,
    });
    expect(result.allowed).toBe(false);
  });

  test("8. Mixed invoice lines (charge + credit on same item/period) and foreign currency do not inflate downgrade credit eligibility", async () => {
    const { pool } = makeTransactionalPool();
    const sub: any = {
      id: "sub_syn_1",
      object: "subscription",
      livemode: false,
      status: "active",
      customer: "cus_syn_1",
      billing_cycle_anchor: PERIOD_START,
      cancel_at_period_end: false,
      cancel_at: null,
      pending_update: null,
      schedule: null,
      latest_invoice: "in_mixed",
      metadata: { userId: "user_syn_1", sku: "mpm_ultimate" },
      items: {
        object: "list",
        data: [
          {
            id: "si_syn_1",
            quantity: 1,
            current_period_start: PERIOD_START,
            current_period_end: PERIOD_END,
            price: prices.price_ultimate_monthly,
          },
        ],
      },
    };
    const stripe: any = {
      accounts: { retrieve: jest.fn(async () => ({ id: "acct_test_1" })) },
      balance: { retrieve: jest.fn(async () => ({ livemode: false })) },
      prices: { retrieve: jest.fn(async (id: string) => prices[id]) },
      invoices: {
        list: jest.fn(async () => ({
          data: [
            {
              id: "in_mixed",
              status: "paid",
              livemode: false,
              currency: "usd",
              customer: "cus_syn_1",
              parent: { subscription_details: { subscription: "sub_syn_1" } },
              amount_paid: 500,
              amount_remaining: 0,
              total: 500,
              lines: {
                data: [
                  {
                    amount: 2000,
                    pricing: { price_details: { price: "price_ultimate_monthly" } },
                    period: { start: PERIOD_START, end: PERIOD_END },
                    parent: { subscription_item_details: { subscription_item: "si_syn_1", proration: false } },
                  },
                  {
                    amount: -1500,
                    pricing: { price_details: { price: "price_ultimate_monthly" } },
                    period: { start: PERIOD_START, end: PERIOD_END },
                    parent: { subscription_item_details: { subscription_item: "si_syn_1", proration: true } },
                  },
                ],
                has_more: false,
              },
            },
            {
              id: "in_foreign_eur",
              status: "paid",
              livemode: false,
              currency: "eur",
              customer: "cus_syn_1",
              parent: { subscription_details: { subscription: "sub_syn_1" } },
              amount_paid: 2999,
              amount_remaining: 0,
              total: 2999,
              lines: {
                data: [
                  {
                    amount: 2999,
                    pricing: { price_details: { price: "price_ultimate_monthly" } },
                    period: { start: PERIOD_START, end: PERIOD_END },
                    parent: { subscription_item_details: { subscription_item: "si_syn_1", proration: false } },
                  },
                ],
                has_more: false,
              },
            },
          ],
          has_more: false,
        })),
        createPreview: jest.fn(async () => ({
          id: "in_preview_dg",
          currency: "usd",
          amount_due: 0,
          total: -1000,
          lines: {
            data: [{ amount: -1000, parent: { subscription_item_details: { proration: true } } }],
            has_more: false,
          },
        })),
      },
      subscriptions: {
        list: jest.fn(() => ({
          async *[Symbol.asyncIterator]() {
            yield sub;
          },
        })),
      },
    };

    // Net USD paid value is 2000 + (-1500) = 500 (EUR invoice ignored); proposed credit 1000 MUST be blocked
    await expect(
      previewPersonalPlanChange({
        stripe: stripe as Stripe,
        pool,
        ownerUserId: "user_syn_1",
        customerId: "cus_syn_1",
        subscriptionId: "sub_syn_1",
        managedPrices,
        targetPlanKey: "mpm_premium",
        targetPriceId: "price_premium_monthly",
      }),
    ).rejects.toMatchObject({ code: "BILLING_CREDIT_EXCEEDS_PAID_VALUE", status: 409 });
  });
});
