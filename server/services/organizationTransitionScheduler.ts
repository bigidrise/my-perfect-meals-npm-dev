/**
 * Background scheduler for missed/delayed `customer.subscription.deleted` webhooks
 * on scheduled Organization-to-Personal continuing membership transitions.
 *
 * - Runs automatically in Production (and in the verified isolated Billing Sandbox)
 *   every 10 minutes using `.unref()` so it never blocks graceful shutdown.
 * - Strictly skipped when `developmentStripeIsolated()` is true or `STRIPE_SECRET_KEY`
 *   is missing.
 * - Single-flight guarded so overlapping ticks cannot run concurrently.
 */
import Stripe from "./isolatedStripeClient";
import { sql } from "drizzle-orm";
import { db } from "../db";
import { developmentStripeIsolated } from "./developmentStripeIsolation";
import { reconcileDueOrganizationProTransitions } from "./organizationProTransitionExecutionService";

export const ORGANIZATION_TRANSITION_RECONCILE_INTERVAL_MS = 10 * 60 * 1000;
const RECONCILER_ADVISORY_LOCK_KEY = 884210913;

let schedulerHandle: NodeJS.Timeout | null = null;
let running = false;

export function startOrganizationTransitionReconciler(): NodeJS.Timeout | null {
  if (schedulerHandle) return schedulerHandle;
  if (developmentStripeIsolated()) return null;
  const stripeKey = process.env.STRIPE_SECRET_KEY?.trim();
  if (!stripeKey) return null;

  const stripe = new Stripe(stripeKey, { apiVersion: "2025-10-29.clover" });

  const tick = async () => {
    if (running) return;
    running = true;
    let lockAcquired = false;
    try {
      // Cross-process PostgreSQL advisory lock ensures that even if both Published
      // Development and Published Production (or multiple replicas) connect to the
      // same shared Neon database, only one instance executes a reconciliation tick
      // at a time. Deterministic Stripe idempotency keys provide a second layer of
      // duplicate-charge protection.
      const lockRes: any = await db.execute(
        sql`SELECT pg_try_advisory_lock(${RECONCILER_ADVISORY_LOCK_KEY}) AS locked`,
      );
      lockAcquired = Boolean(lockRes?.rows?.[0]?.locked);
      if (!lockAcquired) return;

      const stats = await reconcileDueOrganizationProTransitions({ stripe });
      if (stats.checked > 0) {
        console.log("[org-transition-reconciler] cycle completed:", stats);
      }
    } catch (err: any) {
      console.error("[org-transition-reconciler] tick failed:", err?.message || err);
    } finally {
      if (lockAcquired) {
        await db
          .execute(sql`SELECT pg_advisory_unlock(${RECONCILER_ADVISORY_LOCK_KEY})`)
          .catch(() => undefined);
      }
      running = false;
    }
  };

  schedulerHandle = setInterval(() => {
    void tick();
  }, ORGANIZATION_TRANSITION_RECONCILE_INTERVAL_MS);
  schedulerHandle.unref();
  console.log(
    `⏰ [org-transition-reconciler] Scheduled missed-webhook reconciliation every ${ORGANIZATION_TRANSITION_RECONCILE_INTERVAL_MS / 60000}m`,
  );
  return schedulerHandle;
}

export function stopOrganizationTransitionReconciler(): void {
  if (schedulerHandle) {
    clearInterval(schedulerHandle);
    schedulerHandle = null;
  }
}
