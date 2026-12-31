# Billing and payout: known gaps

Recorded 31 December 2026 from source review. Nothing here has been changed, and
none of it was exercised against Stripe.

## Payment method and invoice management

**Missing:** members can change or cancel a plan on `/pricing`, but no screen
lets them update a payment card or view invoices and receipts.

**What exists**

- `POST /api/stripe/create-portal-session` (`server/routes/stripe.ts`) creates a
  Stripe customer portal session for the signed-in user's personal
  `stripeCustomerId`.
- `openCustomerPortal()` (`client/src/lib/checkout.ts`) calls it. **Nothing calls
  `openCustomerPortal()`.**

**Does the Stripe portal support it?** Stripe's customer portal offers payment
method updates and invoice history when those features are switched on in the
Stripe Dashboard portal settings. The live account's portal settings were **not
inspected**.

**Decide before adding a button**

- If the portal also allows plan changes or cancellation, members could bypass
  the app's own plan-change safeguards. Limit the portal to payment methods and
  invoices, or confirm the webhooks handle portal changes safely.
- The endpoint accepts any `returnUrl` from the caller. Restrict it to the app's
  own address.
- It covers the personal customer only, not Studio or Organization billing.
- The iOS app must keep using Apple's subscription management.
- Any new button needs English and Spanish text.

## Professional payout return destination

`POST /api/pro/onboard` (`server/routes/procareRoutes.ts`) starts Stripe Connect
onboarding. It requires sign-in, MFA and ProCare access.

- Default return address `/pro/onboarding/complete` is not a page in the app.
- Refresh address `/pro/onboarding/refresh` is not a page either. Stripe uses it
  when the onboarding link has expired or was already used.
- The base address is `APP_URL`, then `RAILWAY_STATIC_URL`, then
  `http://localhost:5000`. `APP_URL` is unset in Development. The published value
  was not checked.
- A caller-supplied `returnUrl` is accepted without checking it.

No caller was found in the app's client code, so it is unknown whether any
professional reaches this today.

**Suggested fix, pending a decision:** retire the route if unused. Otherwise use
the app's trusted public address, return to an existing professional page that
shows payout status, and have the refresh address request a new link.
