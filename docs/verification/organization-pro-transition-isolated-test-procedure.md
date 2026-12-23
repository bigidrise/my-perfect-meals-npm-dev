# Isolated Verification Procedure: Organization Cancellation & Pro Continuation

This procedure verifies the complete organization cancellation and $29.99/month Pro continuation lifecycle using **disposable local PostgreSQL** and **Stripe Test Mode (`sk_test_`)** — with zero impact on shared Neon (`neondb`), live Stripe, or Rewardful.

## Prerequisites (Strictly Isolated)
1. **Isolated PostgreSQL:** Use a disposable local database (e.g., local PostgreSQL on `127.0.0.1:55432` or a fresh local cluster), NEVER `DATABASE_URL` pointing to shared Neon.
2. **Stripe Test Mode Only:** Set `STRIPE_SECRET_KEY=sk_test_...`, `STRIPE_WEBHOOK_SECRET=whsec_...` (Stripe CLI `stripe listen`), and `STRIPE_PRICE_PREMIUM=price_test_...` ($29.99/mo test price).
3. **Disposable Test Identities:** Create fresh synthetic accounts (e.g. `test-org-cancel-<ts>@example.invalid`). Never use real customer or founder emails.

## Migration Dependency Order (Exact Table Names)
1. Base Stripe billing schema (`runStripeBillingSchemaMigration` → `stripe_billing_events`, `stripe_identity_owners`, `users.stripe_*`, `businesses.stripe_*`, `client_links.stripe_*`).
2. `migrations/0019_studio_checkout_reservations.sql` (`studio_billing.stripe_checkout_reservation_id`, `stripe_checkout_session_id`, `studio_billing_checkout_session_id_uniq`) — **required by `assertStripeBillingSchema` whenever `SERVICE_BILLING_SNAPSHOTS_ENABLED=true`**.
3. `server/db/migrations/manual/service-billing-snapshots.sql` (`stripe_service_subscription_snapshots`).
4. `migrations/20261220_organization_membership_transitions.sql` (`organization_membership_transitions`).

## End-to-End Customer Journey Checklist (Stripe Test Clock)
1. **Cancel organization:** Call `POST /api/business/workspace/organization-access/:businessId/end` → confirm `state = "ending"`, `paidThrough` date, and remaining days in `OrganizationAccessCard`.
2. **Authorize Pro continuation:** Check explicit consent box (`$29.99/month`, `paidThrough`), click **Authorize $29.99/mo Pro Continuation** (`POST /api/business/workspace/organization-access/:businessId/pro-continuation`), complete Stripe Test Checkout `mode: "setup"` with test card `4242...` → confirm `$0` charged today, zero `trial_end`, and row becomes `authorized_scheduled` with durable `consent_accepted_at` and `authorized_payment_method_id`.
3. **Reverse cancellation:** Click **Keep Organization** (`POST /api/business/workspace/organization-access/:businessId/keep`) → confirm `state = "active"` and transition row flips to `cancelled_by_reversal` with zero personal subscription created.
4. **Re-cancel, re-authorize, and expire organization:** Re-end renewal, re-authorize setup, advance Stripe Test Clock past `current_period_end` → `customer.subscription.deleted` fires → confirm `businesses.status = "cancelled"`, new personal `mpm_premium` subscription created with `latest_invoice.status = "paid"`, and transition row becomes `completed`.
5. **Missed-webhook recovery:** Repeat with webhook listener paused, then invoke `reconcileDueOrganizationProTransitions` → confirm Stripe `status === "canceled"` verification executes the transition cleanly without early billing.
6. **Payment failure:** Authorize with Stripe test card that fails on charge (`4000 0000 0000 0341`), advance Test Clock → confirm `status = "payment_failed"`, `customer_notice_code = "PRO_PAYMENT_ACTION_REQUIRED"`, account reverts to Free (no unpaid Pro entitlement), and actionable banner renders in `OrganizationAccessCard`.
7. **Multi-organization / independent personal plan preservation:** Repeat with a second active paid organization or existing personal Pro/Clinical subscription → confirm transition marks `cancelled_superseded` with zero Stripe charge and existing entitlements remain intact.
