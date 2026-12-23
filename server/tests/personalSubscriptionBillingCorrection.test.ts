import type Stripe from "stripe";
import {
  cancelPersonalSubscriptionAtPeriodEnd,
  confirmPersonalPlanChange,
  extractInvoiceSubscriptionId,
  previewPersonalPlanChange,
  verifyUpgradeInvoiceEvidence,
  verifyWebhookPersonalPlanChangeOperation,
} from "../services/billingSafeguards/planChanges";
import { resolveServiceBillingStatus } from "../services/serviceBillingStatus";
import { BillingSafetyError } from "../services/billingSafeguards/subjects";

const PERIOD_START = Math.floor(Date.now() / 1000) - 10 * 24 * 60 * 60;
const PERIOD_END = PERIOD_START + 30 * 24 * 60 * 60;
const ANCHOR = PERIOD_START;

const MANAGED_PRICES = new Map<string, string>([
  ["price_basic_monthly", "mpm_basic"],
  ["price_premium_monthly", "mpm_premium"],
  ["price_ultimate_monthly", "mpm_ultimate"],
  ["price_business_monthly", "clinical_business_monthly"],
  ["price_studio_monthly", "mpm_trainer_10"],
]);

const PRICE_OBJECTS: Record<string, any> = {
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

function makeSubscription(overrides: Partial<any> = {}): Stripe.Subscription {
  const priceId = overrides.priceId ?? "price_basic_monthly";
  const sku = overrides.sku ?? MANAGED_PRICES.get(priceId) ?? "mpm_basic";
  return {
    id: overrides.id ?? "sub_syn_1",
    object: "subscription",
    livemode: false,
    status: overrides.status ?? "active",
    customer: overrides.customer ?? "cus_syn_1",
    billing_cycle_anchor: overrides.billing_cycle_anchor ?? ANCHOR,
    cancel_at_period_end: overrides.cancel_at_period_end ?? false,
    cancel_at: overrides.cancel_at ?? null,
    pending_update: overrides.pending_update ?? null,
    schedule: overrides.schedule ?? null,
    latest_invoice: overrides.latest_invoice ?? "in_paid_current",
    metadata: {
      userId: "user_syn_1",
      sku,
      ...(overrides.metadata ?? {}),
    },
    items: {
      object: "list",
      data: [
        {
          id: "si_syn_1",
          quantity: 1,
          current_period_start: overrides.current_period_start ?? PERIOD_START,
          current_period_end: overrides.current_period_end ?? PERIOD_END,
          price: PRICE_OBJECTS[priceId] ?? {
            id: priceId,
            active: true,
            currency: "usd",
            unit_amount: 4499,
            recurring: { interval: "month", interval_count: 1, usage_type: "licensed" },
          },
        },
      ],
    },
  } as unknown as Stripe.Subscription;
}

function makeInMemoryPool() {
  const ops = new Map<string, any>();

  const queryImpl = async (sql: string, params: any[] = []) => {
    const normalized = sql.replace(/\s+/g, " ").trim();

    if (
      normalized.startsWith("BEGIN") ||
      normalized.startsWith("COMMIT") ||
      normalized.startsWith("ROLLBACK") ||
      normalized.startsWith("SELECT pg_advisory_xact_lock") ||
      normalized.startsWith("SELECT pg_advisory_lock") ||
      normalized.startsWith("SELECT pg_advisory_unlock")
    ) {
      return { rows: [], rowCount: 0 };
    }

    if (normalized.startsWith("UPDATE billing_plan_change_operations SET state='expired' WHERE subject_key=")) {
      const onlyExpired = normalized.includes("expires_at<now()");
      for (const op of ops.values()) {
        if (
          op.subject_key === params[0] &&
          op.state === "pending" &&
          (!onlyExpired || op.expires_at.getTime() < Date.now())
        ) {
          op.state = "expired";
        }
      }
      return { rows: [], rowCount: 0 };
    }

    if (normalized.startsWith("SELECT operation_id, state FROM billing_plan_change_operations")) {
      const matches = Array.from(ops.values()).filter(
        (o) => o.subject_key === params[0] && ["applying", "review_required"].includes(o.state),
      );
      return { rows: matches, rowCount: matches.length };
    }

    if (normalized.startsWith("SELECT operation_id, previous_price_id, quote FROM billing_plan_change_operations")) {
      const matches = Array.from(ops.values()).filter(
        (o) =>
          o.owner_user_id === params[0] &&
          o.subscription_id === params[1] &&
          o.state === "applied",
      );
      return { rows: matches, rowCount: matches.length };
    }

    if (normalized.startsWith("SELECT operation_id, state, target_price_id, quote, livemode FROM billing_plan_change_operations")) {
      const op = ops.get(params[0]);
      if (op && op.subscription_id === params[1] && op.customer_id === params[2]) {
        return { rows: [op], rowCount: 1 };
      }
      return { rows: [], rowCount: 0 };
    }

    if (normalized.startsWith("INSERT INTO billing_plan_change_operations")) {
      const hasOpen = Array.from(ops.values()).some(
        (o) => o.subject_key === params[1] && ["pending", "applying", "review_required"].includes(o.state),
      );
      if (!hasOpen) {
        const now = new Date();
        ops.set(params[0], {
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
      }
      return { rows: [], rowCount: 1 };
    }

    if (normalized.startsWith("SELECT operation_id,target_price_id,quote,state,expires_at FROM billing_plan_change_operations")) {
      const match = Array.from(ops.values()).find(
        (o) => o.subject_key === params[0] && ["pending", "applying", "review_required"].includes(o.state),
      );
      return { rows: match ? [match] : [], rowCount: match ? 1 : 0 };
    }

    if (normalized.startsWith("SELECT * FROM billing_plan_change_operations WHERE operation_id=")) {
      const op = ops.get(params[0]);
      if (
        op &&
        op.owner_user_id === params[1] &&
        op.subscription_id === params[2] &&
        op.customer_id === params[3] &&
        op.account_id === params[4] &&
        op.livemode === params[5]
      ) {
        return { rows: [op], rowCount: 1 };
      }
      return { rows: [], rowCount: 0 };
    }

    if (normalized.startsWith("UPDATE billing_plan_change_operations SET state='applying'")) {
      const op = ops.get(params[0]);
      if (op && ((op.state === "pending" && op.expires_at.getTime() > Date.now()) || op.state === "applying")) {
        op.state = "applying";
        return { rows: [{ operation_id: op.operation_id }], rowCount: 1 };
      }
      return { rows: [], rowCount: 0 };
    }

    if (normalized.startsWith("SELECT state FROM billing_plan_change_operations WHERE operation_id=")) {
      const op = ops.get(params[0]);
      return { rows: op ? [{ state: op.state }] : [], rowCount: op ? 1 : 0 };
    }

    if (normalized.startsWith("UPDATE billing_plan_change_operations SET state='applied'")) {
      const op = ops.get(params[0]);
      if (op) op.state = "applied";
      return { rows: [], rowCount: op ? 1 : 0 };
    }

    if (normalized.startsWith("UPDATE billing_plan_change_operations SET state='expired' WHERE operation_id=")) {
      const op = ops.get(params[0]);
      if (op && (op.state === "applying" || op.state === "pending")) op.state = "expired";
      return { rows: [], rowCount: 1 };
    }

    if (normalized.startsWith("UPDATE billing_plan_change_operations SET state='review_required'")) {
      const op = ops.get(params[0]);
      if (op && op.state === "applying") op.state = "review_required";
      return { rows: [], rowCount: 1 };
    }

    return { rows: [], rowCount: 0 };
  };

  const client = { query: jest.fn(queryImpl), release: jest.fn() };
  return {
    ops,
    pool: {
      query: jest.fn(queryImpl),
      connect: jest.fn(async () => client),
    } as any,
  };
}

function makeStripeMock(options: {
  subscriptions: Stripe.Subscription[];
  previewInvoice?: Partial<Stripe.Invoice>;
  invoices?: Record<string, Partial<Stripe.Invoice>>;
  listLines?: (invoiceId: string, params: any) => Promise<{ data: any[]; has_more: boolean }>;
  onUpdate?: (id: string, params: any, reqOpts: any) => Promise<void>;
}) {
  let currentSubs = [...options.subscriptions];
  const invoices: Record<string, any> = {
    in_paid_current: {
      id: "in_paid_current",
      status: "paid",
      livemode: false,
      currency: "usd",
      customer: "cus_syn_1",
      parent: { subscription_details: { subscription: "sub_syn_1" } },
      amount_paid: 999,
      amount_remaining: 0,
      total: 999,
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
    in_paid_upgrade: {
      id: "in_paid_upgrade",
      status: "paid",
      livemode: false,
      currency: "usd",
      customer: "cus_syn_1",
      parent: { subscription_details: { subscription: "sub_syn_1" } },
      amount_paid: 667,
      amount_due: 667,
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
    },
    ...(options.invoices ?? {}),
  };

  const stripe: any = {
    accounts: { retrieve: jest.fn(async () => ({ id: "acct_test_1" })) },
    balance: { retrieve: jest.fn(async () => ({ livemode: false })) },
    prices: { retrieve: jest.fn(async (id: string) => PRICE_OBJECTS[id]) },
    invoices: {
      createPreview: jest.fn(async () => ({
        id: "in_preview_1",
        currency: "usd",
        amount_due: 667,
        total: 667,
        lines: { data: [], has_more: false },
        ...(options.previewInvoice ?? {}),
      })),
      retrieve: jest.fn(async (id: string) => invoices[id] ?? null),
      list: jest.fn(async () => ({
        data: Object.values(invoices).filter((i: any) => i.id !== "in_paid_upgrade"),
      })),
      ...(options.listLines ? { listLines: jest.fn(options.listLines) } : {}),
    },
    subscriptions: {
      list: jest.fn(() => ({
        async *[Symbol.asyncIterator]() {
          for (const sub of currentSubs) {
            yield sub;
          }
        },
      })),
      retrieve: jest.fn(async (id: string) => currentSubs.find((s) => s.id === id)),
      update: jest.fn(async (id: string, params: any, reqOpts: any) => {
        if (options.onUpdate) {
          await options.onUpdate(id, params, reqOpts);
          return currentSubs.find((s) => s.id === id);
        }
        currentSubs = currentSubs.map((s) => {
          if (s.id !== id) return s;
          const nextPriceId = params.items?.[0]?.price ?? s.items.data[0].price.id;
          return {
            ...s,
            cancel_at_period_end:
              params.cancel_at_period_end !== undefined
                ? params.cancel_at_period_end
                : s.cancel_at_period_end,
            latest_invoice:
              params.proration_behavior === "always_invoice" ? "in_paid_upgrade" : s.latest_invoice,
            metadata: params.metadata ?? s.metadata,
            items: {
              ...s.items,
              data: [
                {
                  ...s.items.data[0],
                  price: PRICE_OBJECTS[nextPriceId] ?? s.items.data[0].price,
                },
              ],
            },
          };
        });
        return currentSubs.find((s) => s.id === id);
      }),
    },
  };

  return { stripe: stripe as Stripe, setSubs: (subs: Stripe.Subscription[]) => { currentSubs = subs; } };
}

describe("TASK 5-026 — Personal Subscription Billing Correction", () => {
  test("1. Successful prorated upgrade uses Stripe invoice preview, binds proration_date, preserves renewal date, verifies payment, and never creates a duplicate subscription", async () => {
    const { pool } = makeInMemoryPool();
    const { stripe } = makeStripeMock({
      subscriptions: [makeSubscription({ priceId: "price_basic_monthly" })],
      previewInvoice: { amount_due: 667, total: 667, currency: "usd" },
    });

    const baseInput = {
      stripe,
      pool,
      ownerUserId: "user_syn_1",
      customerId: "cus_syn_1",
      subscriptionId: "sub_syn_1",
      managedPrices: MANAGED_PRICES,
    };

    const preview = await previewPersonalPlanChange({
      ...baseInput,
      targetPlanKey: "mpm_premium",
      targetPriceId: "price_premium_monthly",
    });

    expect(preview.changeType).toBe("upgrade");
    expect(preview.amountDueNow).toBe(667);
    expect(preview.creditToNextInvoice).toBe(0);
    expect(preview.monthlyAmount).toBe(1999);
    expect(preview.nextRenewalAt).toBe(PERIOD_END);
    expect(preview.disclosure).toContain("$6.67");
    expect(preview.disclosureEs).toContain("$6.67");
    expect((stripe.invoices.createPreview as jest.Mock)).toHaveBeenCalledWith(
      expect.objectContaining({
        customer: "cus_syn_1",
        subscription: "sub_syn_1",
        subscription_details: expect.objectContaining({
          proration_behavior: "always_invoice",
          proration_date: preview.prorationDate,
          billing_cycle_anchor: "unchanged",
        }),
      }),
    );

    const confirmed = await confirmPersonalPlanChange({
      ...baseInput,
      operationId: preview.operationId,
      acceptedDisclosure: true,
    });

    expect(confirmed.applied).toBe(true);
    expect(confirmed.targetPlanKey).toBe("mpm_premium");
    expect(confirmed.nextRenewalAt).toBe(PERIOD_END);
    expect((stripe.subscriptions.update as jest.Mock)).toHaveBeenCalledWith(
      "sub_syn_1",
      expect.objectContaining({
        proration_behavior: "always_invoice",
        proration_date: preview.prorationDate,
        billing_cycle_anchor: "unchanged",
        payment_behavior: "error_if_incomplete",
      }),
      expect.objectContaining({ idempotencyKey: `mpm-plan-change:acct_test_1:${preview.operationId}` }),
    );
  });

  test("2. Failed upgrade payment preserves previously paid subscription and returns BILLING_UPGRADE_PAYMENT_FAILED", async () => {
    const { pool, ops } = makeInMemoryPool();
    const { stripe } = makeStripeMock({
      subscriptions: [makeSubscription({ priceId: "price_basic_monthly" })],
      onUpdate: async () => {
        const err: any = new Error("Your card was declined.");
        err.type = "StripeCardError";
        err.code = "card_declined";
        throw err;
      },
    });

    const baseInput = {
      stripe,
      pool,
      ownerUserId: "user_syn_1",
      customerId: "cus_syn_1",
      subscriptionId: "sub_syn_1",
      managedPrices: MANAGED_PRICES,
    };

    const preview = await previewPersonalPlanChange({
      ...baseInput,
      targetPlanKey: "mpm_premium",
      targetPriceId: "price_premium_monthly",
    });

    await expect(
      confirmPersonalPlanChange({ ...baseInput, operationId: preview.operationId, acceptedDisclosure: true }),
    ).rejects.toMatchObject({ code: "BILLING_UPGRADE_PAYMENT_FAILED", status: 402 });

    // Operation was cleanly released to expired so customer is not stuck
    expect(ops.get(preview.operationId)?.state).toBe("expired");
  });

  test("3. Authentication-required (3DS/SCA) upgrade preserves previously paid subscription and returns BILLING_UPGRADE_AUTHENTICATION_REQUIRED", async () => {
    const { pool } = makeInMemoryPool();
    const { stripe } = makeStripeMock({
      subscriptions: [makeSubscription({ priceId: "price_basic_monthly" })],
      onUpdate: async () => {
        const err: any = new Error("Authentication required");
        err.code = "payment_intent_authentication_required";
        throw err;
      },
    });

    const baseInput = {
      stripe,
      pool,
      ownerUserId: "user_syn_1",
      customerId: "cus_syn_1",
      subscriptionId: "sub_syn_1",
      managedPrices: MANAGED_PRICES,
    };

    const preview = await previewPersonalPlanChange({
      ...baseInput,
      targetPlanKey: "mpm_premium",
      targetPriceId: "price_premium_monthly",
    });

    await expect(
      confirmPersonalPlanChange({ ...baseInput, operationId: preview.operationId, acceptedDisclosure: true }),
    ).rejects.toMatchObject({ code: "BILLING_UPGRADE_AUTHENTICATION_REQUIRED", status: 402 });
  });

  test("4. Downgrade applies immediately with Stripe-generated credit toward next invoice and unchanged renewal date", async () => {
    const { pool } = makeInMemoryPool();
    const { stripe } = makeStripeMock({
      subscriptions: [makeSubscription({ priceId: "price_ultimate_monthly" })],
      invoices: {
        in_paid_current: {
          id: "in_paid_current",
          status: "paid",
          livemode: false,
          currency: "usd",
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
        } as any,
      },
      previewInvoice: {
        currency: "usd",
        amount_due: 0,
        total: -667,
        lines: {
          data: [
            { amount: -2000, parent: { subscription_item_details: { proration: true } } },
            { amount: 1333, parent: { subscription_item_details: { proration: true } } },
          ],
        } as any,
      },
    });

    const baseInput = {
      stripe,
      pool,
      ownerUserId: "user_syn_1",
      customerId: "cus_syn_1",
      subscriptionId: "sub_syn_1",
      managedPrices: MANAGED_PRICES,
    };

    const preview = await previewPersonalPlanChange({
      ...baseInput,
      targetPlanKey: "mpm_premium",
      targetPriceId: "price_premium_monthly",
    });

    expect(preview.changeType).toBe("downgrade");
    expect(preview.amountDueNow).toBe(0);
    expect(preview.creditToNextInvoice).toBe(667);
    expect(preview.nextRenewalAt).toBe(PERIOD_END);
    expect(preview.disclosure).toContain("$6.67");
    expect(preview.disclosureEs).toContain("$6.67");

    const confirmed = await confirmPersonalPlanChange({
      ...baseInput,
      operationId: preview.operationId,
      acceptedDisclosure: true,
    });
    expect(confirmed.applied).toBe(true);
    expect(confirmed.changeType).toBe("downgrade");
    expect(confirmed.creditToNextInvoice).toBe(667);
    expect((stripe.subscriptions.update as jest.Mock)).toHaveBeenCalledWith(
      "sub_syn_1",
      expect.objectContaining({
        proration_behavior: "create_prorations",
        proration_date: preview.prorationDate,
        billing_cycle_anchor: "unchanged",
      }),
      expect.anything(),
    );
  });

  test("5. Prevents downgrade credits for unpaid or $0-paid billing periods", async () => {
    const { pool } = makeInMemoryPool();
    const { stripe } = makeStripeMock({
      subscriptions: [makeSubscription({ priceId: "price_ultimate_monthly", latest_invoice: "in_unpaid" })],
      invoices: {
        in_unpaid: { id: "in_unpaid", status: "open", amount_paid: 0, total: 2999 },
      },
    });

    await expect(
      previewPersonalPlanChange({
        stripe,
        pool,
        ownerUserId: "user_syn_1",
        customerId: "cus_syn_1",
        subscriptionId: "sub_syn_1",
        managedPrices: MANAGED_PRICES,
        targetPlanKey: "mpm_premium",
        targetPriceId: "price_premium_monthly",
      }),
    ).rejects.toMatchObject({ code: "BILLING_UNPAID_PERIOD_CREDIT_BLOCKED", status: 409 });
  });

  test("6. Cancellation at period end preserves active access through period end and is idempotent", async () => {
    const { pool } = makeInMemoryPool();
    const { stripe } = makeStripeMock({
      subscriptions: [makeSubscription({ priceId: "price_premium_monthly" })],
    });

    const input = {
      stripe,
      pool,
      ownerUserId: "user_syn_1",
      customerId: "cus_syn_1",
      subscriptionId: "sub_syn_1",
      managedPrices: MANAGED_PRICES,
      acceptedCancellation: true,
    };

    const first = await cancelPersonalSubscriptionAtPeriodEnd(input);
    expect(first).toMatchObject({
      canceledAtPeriodEnd: true,
      alreadyScheduled: false,
      subscriptionId: "sub_syn_1",
      accessThroughAt: PERIOD_END,
    });

    const second = await cancelPersonalSubscriptionAtPeriodEnd(input);
    expect(second.alreadyScheduled).toBe(true);
    expect((stripe.subscriptions.update as jest.Mock)).toHaveBeenCalledTimes(1);
  });

  test("7. Duplicate confirmation returns idempotently without re-charging Stripe", async () => {
    const { pool } = makeInMemoryPool();
    const { stripe } = makeStripeMock({
      subscriptions: [makeSubscription({ priceId: "price_basic_monthly" })],
    });

    const baseInput = {
      stripe,
      pool,
      ownerUserId: "user_syn_1",
      customerId: "cus_syn_1",
      subscriptionId: "sub_syn_1",
      managedPrices: MANAGED_PRICES,
    };

    const preview = await previewPersonalPlanChange({
      ...baseInput,
      targetPlanKey: "mpm_premium",
      targetPriceId: "price_premium_monthly",
    });

    const first = await confirmPersonalPlanChange({
      ...baseInput,
      operationId: preview.operationId,
      acceptedDisclosure: true,
    });
    const second = await confirmPersonalPlanChange({
      ...baseInput,
      operationId: preview.operationId,
      acceptedDisclosure: true,
    });

    expect(first.applied).toBe(true);
    expect(second.applied).toBe(true);
    expect((stripe.subscriptions.update as jest.Mock)).toHaveBeenCalledTimes(1);
  });

  test("8. Rejects stale/expired previews and changed renewal dates", async () => {
    const { pool, ops } = makeInMemoryPool();
    const { stripe, setSubs } = makeStripeMock({
      subscriptions: [makeSubscription({ priceId: "price_basic_monthly" })],
    });

    const baseInput = {
      stripe,
      pool,
      ownerUserId: "user_syn_1",
      customerId: "cus_syn_1",
      subscriptionId: "sub_syn_1",
      managedPrices: MANAGED_PRICES,
    };

    const preview = await previewPersonalPlanChange({
      ...baseInput,
      targetPlanKey: "mpm_premium",
      targetPriceId: "price_premium_monthly",
    });

    // Simulate renewal moving current_period_end forward
    setSubs([makeSubscription({ priceId: "price_basic_monthly", current_period_end: PERIOD_END + 86400 })]);
    await expect(
      confirmPersonalPlanChange({ ...baseInput, operationId: preview.operationId, acceptedDisclosure: true }),
    ).rejects.toMatchObject({ code: "BILLING_RENEWAL_CHANGED" });

    // Restore period end but expire the operation
    setSubs([makeSubscription({ priceId: "price_basic_monthly" })]);
    ops.get(preview.operationId).expires_at = new Date(Date.now() - 1000);
    await expect(
      confirmPersonalPlanChange({ ...baseInput, operationId: preview.operationId, acceptedDisclosure: true }),
    ).rejects.toMatchObject({ code: "BILLING_PLAN_CHANGE_EXPIRED" });
  });

  test("9. Rejects wrong ownership and isolates Studio & Organization subscriptions", async () => {
    const { pool } = makeInMemoryPool();
    const studioSub = makeSubscription({
      id: "sub_studio_1",
      priceId: "price_studio_monthly",
      sku: "mpm_trainer_10",
      metadata: { userId: "user_syn_1", serviceType: "studio", studioId: "studio_1" },
    });
    const orgSub = makeSubscription({
      id: "sub_org_1",
      priceId: "price_business_monthly",
      sku: "clinical_business_monthly",
      metadata: { userId: "user_syn_1", businessId: "biz_1" },
    });
    const otherOwnerSub = makeSubscription({
      id: "sub_other_1",
      priceId: "price_basic_monthly",
      metadata: { userId: "other_user_999" },
    });

    const { stripe } = makeStripeMock({ subscriptions: [studioSub, orgSub, otherOwnerSub] });

    // Cannot target Organization price via personal plan-change
    await expect(
      previewPersonalPlanChange({
        stripe,
        pool,
        ownerUserId: "user_syn_1",
        customerId: "cus_syn_1",
        subscriptionId: "sub_org_1",
        managedPrices: MANAGED_PRICES,
        targetPlanKey: "clinical_business_monthly",
        targetPriceId: "price_business_monthly",
      }),
    ).rejects.toBeInstanceOf(BillingSafetyError);

    // Cannot cancel Studio or Organization or another user's subscription via personal cancel
    await expect(
      cancelPersonalSubscriptionAtPeriodEnd({
        stripe,
        pool,
        ownerUserId: "user_syn_1",
        customerId: "cus_syn_1",
        subscriptionId: "sub_studio_1",
        managedPrices: MANAGED_PRICES,
        acceptedCancellation: true,
      }),
    ).rejects.toMatchObject({ code: "BILLING_PLAN_CHANGE_REVIEW_REQUIRED" });

    await expect(
      cancelPersonalSubscriptionAtPeriodEnd({
        stripe,
        pool,
        ownerUserId: "user_syn_1",
        customerId: "cus_syn_1",
        subscriptionId: "sub_other_1",
        managedPrices: MANAGED_PRICES,
        acceptedCancellation: true,
      }),
    ).rejects.toMatchObject({ code: "BILLING_PLAN_CHANGE_REVIEW_REQUIRED" });
  });

  test("10. Stripe SDK 19.3.0 extractInvoiceSubscriptionId resolves parent.subscription_details, legacy subscription, and line-level subscription", () => {
    expect(
      extractInvoiceSubscriptionId({
        parent: { subscription_details: { subscription: "sub_v19_str" } },
      } as any),
    ).toBe("sub_v19_str");

    expect(
      extractInvoiceSubscriptionId({
        parent: { subscription_details: { subscription: { id: "sub_v19_obj" } } },
      } as any),
    ).toBe("sub_v19_obj");

    expect(extractInvoiceSubscriptionId({ subscription: "sub_legacy" } as any)).toBe("sub_legacy");

    expect(
      extractInvoiceSubscriptionId({
        lines: { data: [{ parent: { subscription_item_details: { subscription: "sub_line_1" } } }] },
      } as any),
    ).toBe("sub_line_1");
  });

  test("11. Rejects upgrade verification when Stripe only has the previously paid invoice", async () => {
    const { pool, ops } = makeInMemoryPool();
    const { stripe, setSubs } = makeStripeMock({
      subscriptions: [makeSubscription({ priceId: "price_basic_monthly", latest_invoice: "in_paid_current" })],
      onUpdate: async (_id, params) => {
        // Simulate subscription switching price while latest_invoice STILL points to prior invoice
        setSubs([
          makeSubscription({
            priceId: "price_premium_monthly",
            latest_invoice: "in_paid_current",
            metadata: params.metadata,
          }),
        ]);
      },
    });

    const baseInput = {
      stripe,
      pool,
      ownerUserId: "user_syn_1",
      customerId: "cus_syn_1",
      subscriptionId: "sub_syn_1",
      managedPrices: MANAGED_PRICES,
    };

    const preview = await previewPersonalPlanChange({
      ...baseInput,
      targetPlanKey: "mpm_premium",
      targetPriceId: "price_premium_monthly",
    });

    await expect(
      confirmPersonalPlanChange({ ...baseInput, operationId: preview.operationId, acceptedDisclosure: true }),
    ).rejects.toMatchObject({ code: "BILLING_UPGRADE_PAYMENT_UNVERIFIED", status: 409 });
    expect(ops.get(preview.operationId)?.state).toBe("review_required");
  });

  test("12. Revalidates quote before mutation and rejects with BILLING_QUOTE_CHANGED when amount drifts", async () => {
    const { pool, ops } = makeInMemoryPool();
    const { stripe } = makeStripeMock({
      subscriptions: [makeSubscription({ priceId: "price_basic_monthly" })],
      previewInvoice: { amount_due: 667, total: 667, currency: "usd" },
    });

    const baseInput = {
      stripe,
      pool,
      ownerUserId: "user_syn_1",
      customerId: "cus_syn_1",
      subscriptionId: "sub_syn_1",
      managedPrices: MANAGED_PRICES,
    };

    const preview = await previewPersonalPlanChange({
      ...baseInput,
      targetPlanKey: "mpm_premium",
      targetPriceId: "price_premium_monthly",
    });

    // Next createPreview call during confirm returns a different prorated amount
    (stripe.invoices.createPreview as jest.Mock).mockResolvedValueOnce({
      id: "in_preview_2",
      currency: "usd",
      amount_due: 850,
      total: 850,
      lines: { data: [], has_more: false },
    });

    await expect(
      confirmPersonalPlanChange({ ...baseInput, operationId: preview.operationId, acceptedDisclosure: true }),
    ).rejects.toMatchObject({ code: "BILLING_QUOTE_CHANGED", status: 409 });
    expect((stripe.subscriptions.update as jest.Mock)).not.toHaveBeenCalled();
    expect(ops.get(preview.operationId)?.state).toBe("expired");
  });

  test("13. Accepts legitimate $0 upgrade from verified credits/discounts with new paid $0 invoice", async () => {
    const { pool } = makeInMemoryPool();
    const { stripe } = makeStripeMock({
      subscriptions: [makeSubscription({ priceId: "price_basic_monthly" })],
      previewInvoice: { amount_due: 0, total: 0, currency: "usd" },
      invoices: {
        in_paid_upgrade: {
          id: "in_paid_upgrade",
          status: "paid",
          livemode: false,
          currency: "usd",
          customer: "cus_syn_1",
          parent: { subscription_details: { subscription: "sub_syn_1" } },
          amount_due: 0,
          amount_paid: 0,
          amount_remaining: 0,
          total: 0,
          starting_balance: -1000,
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
        } as any,
      },
    });

    const baseInput = {
      stripe,
      pool,
      ownerUserId: "user_syn_1",
      customerId: "cus_syn_1",
      subscriptionId: "sub_syn_1",
      managedPrices: MANAGED_PRICES,
    };

    const preview = await previewPersonalPlanChange({
      ...baseInput,
      targetPlanKey: "mpm_premium",
      targetPriceId: "price_premium_monthly",
    });
    expect(preview.amountDueNow).toBe(0);

    const confirmed = await confirmPersonalPlanChange({
      ...baseInput,
      operationId: preview.operationId,
      acceptedDisclosure: true,
    });
    expect(confirmed.applied).toBe(true);
    expect(confirmed.alreadyApplied).toBe(false);
  });

  test("14. Fails closed with BILLING_PREVIEW_INCOMPLETE when downgrade preview lines are truncated", async () => {
    const { pool } = makeInMemoryPool();
    const { stripe } = makeStripeMock({
      subscriptions: [makeSubscription({ priceId: "price_ultimate_monthly" })],
      previewInvoice: {
        id: undefined as any,
        currency: "usd",
        amount_due: 0,
        total: 0,
        lines: {
          data: [{ id: "il_1", amount: -1000, parent: { subscription_item_details: { proration: true } } }],
          has_more: true,
        } as any,
      },
    });

    await expect(
      previewPersonalPlanChange({
        stripe,
        pool,
        ownerUserId: "user_syn_1",
        customerId: "cus_syn_1",
        subscriptionId: "sub_syn_1",
        managedPrices: MANAGED_PRICES,
        targetPlanKey: "mpm_premium",
        targetPriceId: "price_premium_monthly",
      }),
    ).rejects.toMatchObject({ code: "BILLING_PREVIEW_INCOMPLETE", status: 409 });
  });

  test("15. Paginates multi-page downgrade preview lines with discount/tax and blocks duplicate period credits", async () => {
    const { pool } = makeInMemoryPool();
    const { stripe } = makeStripeMock({
      subscriptions: [makeSubscription({ priceId: "price_ultimate_monthly" })],
      previewInvoice: {
        id: "in_preview_paginated",
        currency: "usd",
        amount_due: 0,
        total: -700,
        lines: {
          data: [
            {
              id: "il_1",
              amount: -2000,
              discount_amounts: [{ amount: -200 }],
              parent: { subscription_item_details: { proration: true } },
            },
          ],
          has_more: true,
        } as any,
      },
      listLines: async () => ({
        data: [
          {
            id: "il_2",
            amount: 1100,
            parent: { subscription_item_details: { proration: true } },
          },
        ],
        has_more: false,
      }),
    });

    const baseInput = {
      stripe,
      pool,
      ownerUserId: "user_syn_1",
      customerId: "cus_syn_1",
      subscriptionId: "sub_syn_1",
      managedPrices: MANAGED_PRICES,
    };

    const preview = await previewPersonalPlanChange({
      ...baseInput,
      targetPlanKey: "mpm_premium",
      targetPriceId: "price_premium_monthly",
    });
    // (-2000 - (-200)) + 1100 = -700 → credit 700 cents
    expect(preview.creditToNextInvoice).toBe(700);

    const confirmed = await confirmPersonalPlanChange({
      ...baseInput,
      operationId: preview.operationId,
      acceptedDisclosure: true,
    });
    expect(confirmed.applied).toBe(true);
    expect(confirmed.alreadyApplied).toBe(false);

    // Replayed confirmation returns alreadyApplied: true (never overwrites later plans)
    const replayed = await confirmPersonalPlanChange({
      ...baseInput,
      operationId: preview.operationId,
      acceptedDisclosure: true,
    });
    expect(replayed.alreadyApplied).toBe(true);
  });

  test("16. Blocks cancellation while another billing operation is applying or needs review", async () => {
    const { pool, ops } = makeInMemoryPool();
    const { stripe } = makeStripeMock({
      subscriptions: [makeSubscription({ priceId: "price_premium_monthly" })],
    });

    const baseInput = {
      stripe,
      pool,
      ownerUserId: "user_syn_1",
      customerId: "cus_syn_1",
      subscriptionId: "sub_syn_1",
      managedPrices: MANAGED_PRICES,
    };

    const preview = await previewPersonalPlanChange({
      ...baseInput,
      targetPlanKey: "mpm_ultimate",
      targetPriceId: "price_ultimate_monthly",
    });

    // Simulate an in-flight applying operation
    ops.get(preview.operationId).state = "applying";

    await expect(
      cancelPersonalSubscriptionAtPeriodEnd({ ...baseInput, acceptedCancellation: true }),
    ).rejects.toMatchObject({ code: "BILLING_PLAN_CHANGE_PENDING", status: 409 });
    expect((stripe.subscriptions.update as jest.Mock)).not.toHaveBeenCalled();

    // When only a pending preview exists, cancellation succeeds and expires the stale preview
    ops.get(preview.operationId).state = "pending";
    const canceled = await cancelPersonalSubscriptionAtPeriodEnd({
      ...baseInput,
      acceptedCancellation: true,
    });
    expect(canceled.canceledAtPeriodEnd).toBe(true);
    expect(ops.get(preview.operationId)?.state).toBe("expired");
  });

  test("17. Rejects upgrade invoice with missing identity or missing line evidence (fail closed)", async () => {
    const { stripe } = makeStripeMock({
      subscriptions: [makeSubscription({ priceId: "price_premium_monthly" })],
    });
    const baseQuote: any = {
      changeType: "upgrade",
      amountDueNow: 667,
      creditToNextInvoice: 0,
      currency: "usd",
      subscriptionItemId: "si_syn_1",
      priorLatestInvoiceId: "in_paid_current",
    };
    const sub = makeSubscription({ priceId: "price_premium_monthly" });

    // Missing invoice ID
    await expect(
      verifyUpgradeInvoiceEvidence({
        stripe,
        afterSubscription: sub,
        invoiceOverride: { status: "paid", amount_due: 667, amount_paid: 667, amount_remaining: 0 } as any,
        expectedCustomerId: "cus_syn_1",
        expectedLivemode: false,
        quote: baseQuote,
        targetPriceId: "price_premium_monthly",
      }),
    ).rejects.toMatchObject({ code: "BILLING_UPGRADE_PAYMENT_UNVERIFIED", status: 409 });

    // Missing line items
    await expect(
      verifyUpgradeInvoiceEvidence({
        stripe,
        afterSubscription: sub,
        invoiceOverride: {
          id: "in_no_lines",
          status: "paid",
          livemode: false,
          currency: "usd",
          customer: "cus_syn_1",
          parent: { subscription_details: { subscription: "sub_syn_1" } },
          amount_due: 667,
          amount_paid: 667,
          amount_remaining: 0,
          lines: { data: [], has_more: false },
        } as any,
        expectedCustomerId: "cus_syn_1",
        expectedLivemode: false,
        quote: baseQuote,
        targetPriceId: "price_premium_monthly",
      }),
    ).rejects.toMatchObject({ code: "BILLING_UPGRADE_PAYMENT_UNVERIFIED", status: 409 });
  });

  test("18. Rejects overcharged upgrade invoice and refuses to double-count prior credits", async () => {
    const { stripe } = makeStripeMock({
      subscriptions: [makeSubscription({ priceId: "price_premium_monthly" })],
    });
    const sub = makeSubscription({ priceId: "price_premium_monthly" });
    const baseQuote: any = {
      changeType: "upgrade",
      amountDueNow: 667,
      creditToNextInvoice: 0,
      currency: "usd",
      subscriptionItemId: "si_syn_1",
      priorLatestInvoiceId: "in_paid_current",
    };

    // Overcharge (charged 999 instead of authorized 667)
    await expect(
      verifyUpgradeInvoiceEvidence({
        stripe,
        afterSubscription: sub,
        invoiceOverride: {
          id: "in_overcharge",
          status: "paid",
          livemode: false,
          currency: "usd",
          customer: "cus_syn_1",
          parent: { subscription_details: { subscription: "sub_syn_1" } },
          amount_due: 999,
          amount_paid: 999,
          amount_remaining: 0,
          lines: {
            data: [
              {
                amount: 999,
                pricing: { price_details: { price: "price_premium_monthly" } },
                parent: { subscription_item_details: { subscription_item: "si_syn_1", proration: true } },
              },
            ],
            has_more: false,
          },
        } as any,
        expectedCustomerId: "cus_syn_1",
        expectedLivemode: false,
        quote: baseQuote,
        targetPriceId: "price_premium_monthly",
      }),
    ).rejects.toMatchObject({ code: "BILLING_UPGRADE_PAYMENT_UNVERIFIED", status: 409 });

    // Underpaid invoice with starting_balance must NOT double-count credit
    await expect(
      verifyUpgradeInvoiceEvidence({
        stripe,
        afterSubscription: sub,
        invoiceOverride: {
          id: "in_underpaid_credit",
          status: "paid",
          livemode: false,
          currency: "usd",
          customer: "cus_syn_1",
          parent: { subscription_details: { subscription: "sub_syn_1" } },
          amount_due: 667,
          amount_paid: 200,
          amount_remaining: 0,
          starting_balance: -500,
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
        } as any,
        expectedCustomerId: "cus_syn_1",
        expectedLivemode: false,
        quote: baseQuote,
        targetPriceId: "price_premium_monthly",
      }),
    ).rejects.toMatchObject({ code: "BILLING_UPGRADE_PAYMENT_UNVERIFIED", status: 409 });
  });

  test("19. Rejects downgrade credit for unrelated billing period or excessive credit above paid value", async () => {
    const { pool } = makeInMemoryPool();
    // Invoice only covers an OLD billing period before PERIOD_START
    const { stripe: oldPeriodStripe } = makeStripeMock({
      subscriptions: [makeSubscription({ priceId: "price_ultimate_monthly" })],
      invoices: {
        in_paid_current: {
          id: "in_old_period",
          status: "paid",
          livemode: false,
          currency: "usd",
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
                period: { start: PERIOD_START - 60 * 86400, end: PERIOD_START - 30 * 86400 },
                parent: { subscription_item_details: { subscription_item: "si_syn_1", proration: false } },
              },
            ],
            has_more: false,
          },
        } as any,
      },
    });

    await expect(
      previewPersonalPlanChange({
        stripe: oldPeriodStripe,
        pool,
        ownerUserId: "user_syn_1",
        customerId: "cus_syn_1",
        subscriptionId: "sub_syn_1",
        managedPrices: MANAGED_PRICES,
        targetPlanKey: "mpm_premium",
        targetPriceId: "price_premium_monthly",
      }),
    ).rejects.toMatchObject({ code: "BILLING_UNPAID_PERIOD_CREDIT_BLOCKED", status: 409 });

    // Excessive credit (preview credit 1500 > verified paid value 500)
    const { stripe: excessiveStripe } = makeStripeMock({
      subscriptions: [makeSubscription({ priceId: "price_ultimate_monthly" })],
      invoices: {
        in_paid_current: {
          id: "in_partial_paid",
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
                amount: 500,
                pricing: { price_details: { price: "price_ultimate_monthly" } },
                period: { start: PERIOD_START, end: PERIOD_END },
                parent: { subscription_item_details: { subscription_item: "si_syn_1", proration: false } },
              },
            ],
            has_more: false,
          },
        } as any,
      },
      previewInvoice: {
        currency: "usd",
        amount_due: 0,
        total: -1500,
        lines: {
          data: [{ amount: -1500, parent: { subscription_item_details: { proration: true } } }],
          has_more: false,
        } as any,
      },
    });

    await expect(
      previewPersonalPlanChange({
        stripe: excessiveStripe,
        pool,
        ownerUserId: "user_syn_1",
        customerId: "cus_syn_1",
        subscriptionId: "sub_syn_1",
        managedPrices: MANAGED_PRICES,
        targetPlanKey: "mpm_premium",
        targetPriceId: "price_premium_monthly",
      }),
    ).rejects.toMatchObject({ code: "BILLING_CREDIT_EXCEEDS_PAID_VALUE", status: 409 });
  });

  test("20. Webhook guard blocks unverified upgrade promotion and allows verified payment", async () => {
    const { pool, ops } = makeInMemoryPool();
    const { stripe } = makeStripeMock({
      subscriptions: [makeSubscription({ priceId: "price_basic_monthly" })],
    });
    const baseInput = {
      stripe,
      pool,
      ownerUserId: "user_syn_1",
      customerId: "cus_syn_1",
      subscriptionId: "sub_syn_1",
      managedPrices: MANAGED_PRICES,
    };
    const preview = await previewPersonalPlanChange({
      ...baseInput,
      targetPlanKey: "mpm_premium",
      targetPriceId: "price_premium_monthly",
    });

    const subWithOp = makeSubscription({
      priceId: "price_premium_monthly",
      latest_invoice: "in_paid_current", // prior invoice — MUST be rejected!
      metadata: { userId: "user_syn_1", sku: "mpm_premium", mpmPlanChangeOperation: preview.operationId },
    });

    // Rejected when invoice is prior invoice
    const blocked = await verifyWebhookPersonalPlanChangeOperation({
      stripe,
      pool,
      subscription: subWithOp,
      customerId: "cus_syn_1",
    });
    expect(blocked.allowed).toBe(false);

    // Rejected when pending_update is present
    const pendingBlocked = await verifyWebhookPersonalPlanChangeOperation({
      stripe,
      pool,
      subscription: makeSubscription({ pending_update: { expires_at: PERIOD_END } }),
      customerId: "cus_syn_1",
    });
    expect(pendingBlocked.allowed).toBe(false);

    // Allowed when exact new paid upgrade invoice is verified
    const subVerified = makeSubscription({
      priceId: "price_premium_monthly",
      latest_invoice: "in_paid_upgrade",
      metadata: { userId: "user_syn_1", sku: "mpm_premium", mpmPlanChangeOperation: preview.operationId },
    });
    const allowed = await verifyWebhookPersonalPlanChangeOperation({
      stripe,
      pool,
      subscription: subVerified,
      customerId: "cus_syn_1",
    });
    expect(allowed.allowed).toBe(true);
    expect(ops.get(preview.operationId)?.state).toBe("pending");
  });

  test("21. Failed entitlement sync keeps operation in 'applying' and recovery succeeds without re-charging Stripe", async () => {
    const { pool, ops } = makeInMemoryPool();
    const { stripe } = makeStripeMock({
      subscriptions: [makeSubscription({ priceId: "price_basic_monthly" })],
    });
    const baseInput = {
      stripe,
      pool,
      ownerUserId: "user_syn_1",
      customerId: "cus_syn_1",
      subscriptionId: "sub_syn_1",
      managedPrices: MANAGED_PRICES,
    };

    const preview = await previewPersonalPlanChange({
      ...baseInput,
      targetPlanKey: "mpm_premium",
      targetPriceId: "price_premium_monthly",
    });

    // First attempt: Stripe succeeds, but local entitlement sync returns STALE_EVENT without verifiedCurrentState
    await expect(
      confirmPersonalPlanChange({
        ...baseInput,
        operationId: preview.operationId,
        acceptedDisclosure: true,
        syncEntitlements: async () => ({ updated: false, verifiedCurrentState: false, reason: "STALE_EVENT" }),
      }),
    ).rejects.toMatchObject({ code: "BILLING_ENTITLEMENT_SYNC_PENDING", status: 409 });

    // Operation MUST remain in 'applying', NOT 'applied'
    expect(ops.get(preview.operationId)?.state).toBe("applying");
    expect((stripe.subscriptions.update as jest.Mock)).toHaveBeenCalledTimes(1);

    // Recovery retry: skips stripe.subscriptions.update (no double charge!) and completes once sync succeeds
    const syncSpy = jest.fn(async () => ({ updated: true }));
    const recovered = await confirmPersonalPlanChange({
      ...baseInput,
      operationId: preview.operationId,
      acceptedDisclosure: true,
      syncEntitlements: syncSpy,
    });
    expect(recovered.applied).toBe(true);
    expect(recovered.alreadyApplied).toBe(false);
    expect((stripe.subscriptions.update as jest.Mock)).toHaveBeenCalledTimes(1);
    expect(syncSpy).toHaveBeenCalledTimes(1);
    expect(ops.get(preview.operationId)?.state).toBe("applied");

    // Replayed historical confirmation does NOT re-run syncEntitlements or Stripe update
    const replay = await confirmPersonalPlanChange({
      ...baseInput,
      operationId: preview.operationId,
      acceptedDisclosure: true,
      syncEntitlements: syncSpy,
    });
    expect(replay.alreadyApplied).toBe(true);
    expect(syncSpy).toHaveBeenCalledTimes(1);
    expect((stripe.subscriptions.update as jest.Mock)).toHaveBeenCalledTimes(1);
  });

  test("22. Unverified billing records resolve to needs_review and are never presented as active", () => {
    const missingSnapshot = resolveServiceBillingStatus(
      {
        serviceType: "personal",
        ownerUserId: "user_syn_1",
        stripeCustomerId: "cus_syn_1",
        stripeSubscriptionId: "sub_syn_1",
        trustedPlanKey: "mpm_premium",
      },
      null,
    );
    expect(missingSnapshot).toEqual({ state: "needs_review", paidThrough: null });

    const missingSubId = resolveServiceBillingStatus(
      {
        serviceType: "professional",
        ownerUserId: "user_syn_1",
        studioId: "studio_1",
        stripeCustomerId: "cus_studio_1",
        stripeSubscriptionId: null,
        trustedPlanKey: "mpm_trainer_10",
      },
      null,
    );
    expect(missingSubId).toEqual({ state: "needs_review", paidThrough: null });
  });
});
