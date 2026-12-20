/**
 * Unified Complimentary Access Policy
 *
 * Single source of truth enforcing founder-approved complimentary trial rules
 * across standard introductory trials, Business Offer Links (7/14/30d),
 * clinic invitations (7/14/30d), business invitations, and promotions.
 *
 * Policy invariants:
 * - Authorized physician/organization offers replace an ordinary introductory
 *   trial rather than stacking additional days onto it.
 * - Legacy `trial_source IS NULL` rows are strictly verified before being
 *   classified as ordinary introductory trials (requires `trial_access_type IS NULL`,
 *   original window <= 7 days + 1h tolerance, and never shortens a window that
 *   already extends beyond the new sponsored offer's end date).
 * - Independently authorized complimentary periods (`pilot_program`, `client_access`,
 *   physician/business invites, promotions) and all existing paid entitlements
 *   (`planLookupKey` or `personalPlanLookupKey`) are strictly preserved.
 * - Zero parallel trial tables or migrations: reuses `users.trial_*` and existing
 *   entitlement tables.
 */
import { sql } from "drizzle-orm";

const MS_PER_DAY = 24 * 60 * 60 * 1000;
const INTRO_TRIAL_MAX_MS = 7 * MS_PER_DAY + 60 * 60 * 1000; // 7 days + 1h tolerance for clock skew

export interface UserTrialClassificationInput {
  trialSource?: string | null;
  trialAccessType?: string | null;
  trialStartedAt?: Date | string | null;
  trialEndsAt?: Date | string | null;
  createdAt?: Date | string | null;
}

function toDate(value: Date | string | null | undefined): Date | null {
  if (!value) return null;
  const d = value instanceof Date ? value : new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

/**
 * Conservatively classifies whether a user's `users.trial_*` record represents
 * an ordinary introductory 7-day trial that should be replaced when an authorized
 * organization/physician offer is activated.
 *
 * Fail-safe: returns `false` (preserve existing window) whenever the record is
 * ambiguous, represents a >7-day window, has a non-introductory `trialSource`
 * or `trialAccessType`, or already extends past the new sponsored offer's end date.
 */
export function isSupersedeableIntroductoryTrial(
  record: UserTrialClassificationInput,
  now: Date,
  newSponsoredEndsAt: Date,
): boolean {
  const trialEndsAt = toDate(record.trialEndsAt);
  if (!trialEndsAt || trialEndsAt <= now) {
    return false;
  }

  // Never shorten an existing valid commitment that lasts longer than the new offer.
  if (trialEndsAt.getTime() > newSponsoredEndsAt.getTime()) {
    return false;
  }

  // Never supersede explicit pilot/client pre-registration grants.
  if (record.trialAccessType != null && String(record.trialAccessType).trim() !== "") {
    return false;
  }

  const normalizedSource =
    typeof record.trialSource === "string" ? record.trialSource.trim().toLowerCase() : null;

  if (normalizedSource === "signup_trial") {
    return true;
  }

  // Any explicit non-introductory source (pilot_program, client_access, promotion,
  // business_client_invite, business_staff_invite, etc.) is preserved.
  if (normalizedSource !== null && normalizedSource !== "") {
    return false;
  }

  // Legacy `trial_source IS NULL` verification: only classify as an ordinary
  // introductory trial when we have a verified anchor (`trialStartedAt` or `createdAt`)
  // and the original total window length is <= 7 days (+1h tolerance).
  const anchor = toDate(record.trialStartedAt) ?? toDate(record.createdAt);
  if (!anchor) {
    return false;
  }
  const originalDurationMs = trialEndsAt.getTime() - anchor.getTime();
  return originalDurationMs > 0 && originalDurationMs <= INTRO_TRIAL_MAX_MS;
}

/**
 * Pure non-stacking trial end calculation:
 * Computes `now + durationDays` (never `existingTrialEndsAt + durationDays`),
 * and preserves an existing valid commitment if it already extends further.
 */
export function computeNonStackingTrialEnd(input: {
  existingTrialEndsAt?: Date | string | null;
  durationDays: number;
  now: Date;
}): Date {
  const candidateEnd = new Date(input.now.getTime() + input.durationDays * MS_PER_DAY);
  const existingEnd = toDate(input.existingTrialEndsAt);
  if (existingEnd && existingEnd.getTime() > candidateEnd.getTime()) {
    return existingEnd;
  }
  return candidateEnd;
}

/**
 * Checks both `planLookupKey` and `personalPlanLookupKey` when protecting
 * existing paid personal memberships from trial mutations.
 */
export function hasExistingPaidPersonalPlan(user: {
  planLookupKey?: string | null;
  personalPlanLookupKey?: string | null;
}): boolean {
  const personal = typeof user.personalPlanLookupKey === "string" ? user.personalPlanLookupKey.trim() : "";
  const primary = typeof user.planLookupKey === "string" ? user.planLookupKey.trim() : "";
  return Boolean(personal || primary);
}

/**
 * Called inside an existing DB transaction when a user activates an authorized
 * organization/physician sponsored entitlement (e.g. Business Offer Link or Clinic
 * Pilot Enrollment Link). Clamps a verified ordinary introductory trial on
 * `users.trial_ends_at` to `now` so the sponsored entitlement replaces it rather
 * than running in parallel or stacking.
 *
 * Strictly preserves legacy >7-day physician/promo trials, explicit non-intro
 * sources, paid plans, `attribution_organization_id`, and Rewardful attribution.
 */
export async function supersedeStandardIntroductoryTrial(
  tx: any,
  userId: string,
  now: Date,
  newSponsoredEndsAt: Date,
): Promise<{ superseded: boolean }> {
  const result = await tx.execute(sql`
    SELECT trial_source, trial_access_type, trial_started_at, trial_ends_at, created_at
    FROM users
    WHERE id = ${userId}
    LIMIT 1
  `);
  const row = (result?.rows?.[0] ?? null) as Record<string, any> | null;
  if (!row) return { superseded: false };

  const shouldSupersede = isSupersedeableIntroductoryTrial(
    {
      trialSource: row.trial_source,
      trialAccessType: row.trial_access_type,
      trialStartedAt: row.trial_started_at,
      trialEndsAt: row.trial_ends_at,
      createdAt: row.created_at,
    },
    now,
    newSponsoredEndsAt,
  );

  if (!shouldSupersede) {
    return { superseded: false };
  }

  await tx.execute(sql`
    UPDATE users
    SET trial_ends_at = LEAST(trial_ends_at, ${now})
    WHERE id = ${userId}
      AND trial_ends_at > ${now}
  `);
  return { superseded: true };
}

/**
 * Applies a non-stacking complimentary trial window anchored at `now + durationDays`
 * (never adding days onto an existing `trial_ends_at` and never shortening a
 * longer existing valid commitment). Protects existing paid personal plans by
 * checking both `plan_lookup_key` and `personal_plan_lookup_key`.
 */
export async function applyNonStackingTrialWindow(
  tx: any,
  input: {
    userId: string;
    durationDays: number;
    source: "business_client_invite" | "business_staff_invite" | "promotion";
    now?: Date;
    resetRemindersIfGt7Days?: boolean;
  },
): Promise<{ applied: boolean; trialEndsAt: Date | null }> {
  const now = input.now ?? new Date();
  const result = await tx.execute(sql`
    SELECT plan_lookup_key, personal_plan_lookup_key, trial_ends_at, trial_source
    FROM users
    WHERE id = ${input.userId}
    LIMIT 1
  `);
  const row = (result?.rows?.[0] ?? null) as Record<string, any> | null;
  if (!row) return { applied: false, trialEndsAt: null };

  if (
    hasExistingPaidPersonalPlan({
      planLookupKey: row.plan_lookup_key,
      personalPlanLookupKey: row.personal_plan_lookup_key,
    })
  ) {
    return { applied: false, trialEndsAt: null };
  }

  const nextEndsAt = computeNonStackingTrialEnd({
    existingTrialEndsAt: row.trial_ends_at,
    durationDays: input.durationDays,
    now,
  });

  const shouldResetReminders = Boolean(input.resetRemindersIfGt7Days && input.durationDays > 7);

  await tx.execute(sql`
    UPDATE users
    SET trial_ends_at = ${nextEndsAt},
        trial_started_at = COALESCE(trial_started_at, ${now}),
        trial_source = CASE
          WHEN trial_source IS NULL OR trial_source = 'signup_trial' THEN ${input.source}
          ELSE trial_source
        END,
        trial_reminders_sent = CASE WHEN ${shouldResetReminders} THEN '{}'::text[] ELSE trial_reminders_sent END,
        updated_at = ${now}
    WHERE id = ${input.userId}
  `);

  return { applied: true, trialEndsAt: nextEndsAt };
}
