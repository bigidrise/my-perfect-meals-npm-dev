-- Additive migration for Priority 3: Organization-to-Pro membership transitions.
-- NOT automatically executed on boot and NOT applied to shared Neon without explicit approval.
-- Preserves separate introductory and physician-sponsored trial lifecycles (no trial status used to delay billing).

CREATE TABLE IF NOT EXISTS organization_membership_transitions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id text NOT NULL,
  business_id uuid NOT NULL,
  source_org_subscription_id text NOT NULL,
  personal_stripe_customer_id text NOT NULL,
  target_plan_key text NOT NULL DEFAULT 'mpm_premium',
  recurring_price_cents integer NOT NULL DEFAULT 2999,
  transition_mode text NOT NULL,
  effective_at timestamptz NOT NULL,
  status text NOT NULL DEFAULT 'pending_authorization',
  stripe_checkout_session_id text,
  stripe_setup_intent_id text,
  authorized_payment_method_id text,
  existing_personal_subscription_id text,
  executed_stripe_subscription_id text,
  failure_code text,
  customer_notice_code text,
  consent_accepted_at timestamptz NOT NULL,
  consent_version text NOT NULL DEFAULT 'org_pro_continuation_v1',
  consent_recurring_price_cents integer NOT NULL DEFAULT 2999,
  consent_effective_at timestamptz NOT NULL,
  idempotency_key text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS org_membership_transitions_user_biz_idx
  ON organization_membership_transitions (user_id, business_id, status);

CREATE INDEX IF NOT EXISTS org_membership_transitions_source_sub_idx
  ON organization_membership_transitions (source_org_subscription_id, status);
