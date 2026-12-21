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
import { developmentStripeIsolated } from "./developmentStripeIsolation";
import { reconcileDueOrganizationProTransitions } from "./organizationProTransitionExecutionService";

export const ORGANIZATION_TRANSITION_RECONCILE_INTERVAL_MS = 10 * 60 * 1000;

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
    try {
      const stats = await reconcileDueOrganizationProTransitions({ stripe });
      if (stats.checked > 0) {
        console.log("[org-transition-reconciler] cycle completed:", stats);
      }
    } catch (err: any) {
      console.error("[org-transition-reconciler] tick failed:", err?.message || err);
    } finally {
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
