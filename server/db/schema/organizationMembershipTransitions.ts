import { index, integer, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";

export type OrganizationTransitionMode =
  | "new_personal_setup"
  | "in_place_essential_upgrade";

export type OrganizationTransitionStatus =
  | "pending_authorization"
  | "authorized_scheduled"
  | "cancelled_by_reversal"
  | "cancelled_superseded"
  | "completed"
  | "payment_failed";

/**
 * Persistent record for optional $29.99/month Pro continuation scheduled when an
 * owner ends their final paid organization.
 *
 * Design invariants:
 * - Never uses Stripe trial status (`trial_end` / `trialing`) to delay billing.
 * - Uses explicit personal `mode: "setup"` authorization on `users.stripe_customer_id`
 *   (strictly separate from `businesses.stripe_customer_id`).
 * - Executes billing ONLY upon verified organization expiration (`customer.subscription.deleted`),
 *   after re-evaluating all remaining entitlements to prevent duplicate charges.
 * - Additive migration (`migrations/20261220_organization_membership_transitions.sql`)
 *   is NOT mounted in boot startup and requires explicit approval before applying to Neon.
 */
export const organizationMembershipTransitions = pgTable(
  "organization_membership_transitions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: text("user_id").notNull(),
    businessId: uuid("business_id").notNull(),
    sourceOrgSubscriptionId: text("source_org_subscription_id").notNull(),
    personalStripeCustomerId: text("personal_stripe_customer_id").notNull(),
    targetPlanKey: text("target_plan_key").notNull().default("mpm_premium"),
    recurringPriceCents: integer("recurring_price_cents").notNull().default(2999),
    transitionMode: text("transition_mode").$type<OrganizationTransitionMode>().notNull(),
    effectiveAt: timestamp("effective_at", { withTimezone: true }).notNull(),
    status: text("status")
      .$type<OrganizationTransitionStatus>()
      .notNull()
      .default("pending_authorization"),
    stripeCheckoutSessionId: text("stripe_checkout_session_id"),
    stripeSetupIntentId: text("stripe_setup_intent_id"),
    authorizedPaymentMethodId: text("authorized_payment_method_id"),
    existingPersonalSubscriptionId: text("existing_personal_subscription_id"),
    executedStripeSubscriptionId: text("executed_stripe_subscription_id"),
    failureCode: text("failure_code"),
    customerNoticeCode: text("customer_notice_code"),
    consentAcceptedAt: timestamp("consent_accepted_at", { withTimezone: true }).notNull(),
    consentVersion: text("consent_version").notNull().default("org_pro_continuation_v1"),
    consentRecurringPriceCents: integer("consent_recurring_price_cents").notNull().default(2999),
    consentEffectiveAt: timestamp("consent_effective_at", { withTimezone: true }).notNull(),
    idempotencyKey: text("idempotency_key").notNull().unique(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => ({
    userBizIdx: index("org_membership_transitions_user_biz_idx").on(
      table.userId,
      table.businessId,
      table.status,
    ),
    sourceSubIdx: index("org_membership_transitions_source_sub_idx").on(
      table.sourceOrgSubscriptionId,
      table.status,
    ),
  }),
);

export type OrganizationMembershipTransition =
  typeof organizationMembershipTransitions.$inferSelect;
