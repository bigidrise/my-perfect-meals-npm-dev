/**
 * Priority 3 Regression Suite:
 * - Organization cancellation preview & post-cancellation transition evaluator
 * - Paid-through date, remaining days, current vs resulting membership
 * - Multi-organization, independent Studio, existing Pro/Clinical, Essential, and Free accounts
 * - Reversal before expiration & transition-time re-evaluation (duplicate-billing prevention)
 * - Development and Production code parity
 */
import fs from "node:fs";
import path from "node:path";
import {
  computeDaysRemaining,
  evaluateOrganizationCancellationTransition,
  PRO_CONTINUATION_MONTHLY_PRICE_USD,
  PRO_CONTINUATION_PLAN_KEY,
} from "../services/organizationTransitionService";

describe("Priority 3: Organization cancellation & membership transition lifecycle", () => {
  const fixedNow = new Date("2026-12-20T12:00:00.000Z");
  const paidThrough = "2027-01-04T12:00:00.000Z"; // 15 days remaining

  test("computeDaysRemaining calculates exact remaining days and handles past/invalid dates safely", () => {
    expect(computeDaysRemaining(paidThrough, fixedNow)).toBe(15);
    expect(computeDaysRemaining("2026-12-19T12:00:00.000Z", fixedNow)).toBe(0);
    expect(computeDaysRemaining(null, fixedNow)).toBeNull();
    expect(computeDaysRemaining("not-a-date", fixedNow)).toBeNull();
  });

  test("final organization with Free personal account offers optional $29.99/mo Pro continuation starting at paidThrough", () => {
    const decision = evaluateOrganizationCancellationTransition({
      targetBusinessId: "biz-final",
      paidThrough,
      otherActivePaidOrganizationsCount: 0,
      hasIndependentPaidStudio: false,
      personalPlanLookupKey: null,
      now: fixedNow,
    });

    expect(decision.shouldExecuteProTransition).toBe(true);
    expect(decision.reason).toBe("PRO_TRANSITION_ELIGIBLE_NEW_PERSONAL");
    expect(decision.preview.daysRemaining).toBe(15);
    expect(decision.preview.resultingOutcome).toBe("pro_continuation_eligible");
    expect(decision.preview.existingPersonalTier).toBe("free");
    expect(decision.preview.existingPersonalRequiresInPlaceUpgrade).toBe(false);
    expect(decision.preview.proContinuationOffer).toEqual({
      planLookupKey: PRO_CONTINUATION_PLAN_KEY,
      planLabel: "Pro",
      monthlyPriceUsd: PRO_CONTINUATION_MONTHLY_PRICE_USD,
      billingStartDate: paidThrough,
      requiresSeparatePaymentAuthorization: true,
      affiliateMinimumPersonalTier: true,
    });
  });

  test("final organization with existing Essential (mpm_basic) personal account flags in-place upgrade instead of duplicate subscription", () => {
    const decision = evaluateOrganizationCancellationTransition({
      targetBusinessId: "biz-final",
      paidThrough,
      otherActivePaidOrganizationsCount: 0,
      hasIndependentPaidStudio: false,
      personalPlanLookupKey: "mpm_basic",
      now: fixedNow,
    });

    expect(decision.shouldExecuteProTransition).toBe(true);
    expect(decision.reason).toBe("PRO_TRANSITION_ELIGIBLE_IN_PLACE_UPGRADE");
    expect(decision.preview.resultingOutcome).toBe("pro_continuation_eligible");
    expect(decision.preview.existingPersonalTier).toBe("basic");
    expect(decision.preview.existingPersonalRequiresInPlaceUpgrade).toBe(true);
    expect(decision.preview.proContinuationOffer?.monthlyPriceUsd).toBe(29.99);
  });

  test("existing independent Pro or Clinical personal subscription prevents duplicate Pro offer and unintended downgrade", () => {
    for (const key of ["mpm_premium", "mpm_premium_monthly", "mpm_ultimate", "mpm_ultimate_monthly"]) {
      const decision = evaluateOrganizationCancellationTransition({
        targetBusinessId: "biz-final",
        paidThrough,
        otherActivePaidOrganizationsCount: 0,
        hasIndependentPaidStudio: false,
        personalPlanLookupKey: key,
        now: fixedNow,
      });

      expect(decision.shouldExecuteProTransition).toBe(false);
      expect(decision.reason).toBe("EXISTING_QUALIFYING_PERSONAL_PLAN");
      expect(decision.preview.resultingOutcome).toBe("preserved_by_personal_subscription");
      expect(decision.preview.proContinuationOffer).toBeNull();
    }
  });

  test("owner with remaining active paid organization preserves organization entitlements with no Pro offer", () => {
    const decision = evaluateOrganizationCancellationTransition({
      targetBusinessId: "biz-1",
      paidThrough,
      otherActivePaidOrganizationsCount: 1,
      hasIndependentPaidStudio: false,
      personalPlanLookupKey: null,
      now: fixedNow,
    });

    expect(decision.shouldExecuteProTransition).toBe(false);
    expect(decision.reason).toBe("OTHER_PAID_ORGANIZATION_ACTIVE");
    expect(decision.preview.resultingOutcome).toBe("preserved_by_other_organization");
    expect(decision.preview.remainingPaidOrganizationsCount).toBe(1);
    expect(decision.preview.proContinuationOffer).toBeNull();
  });

  test("owner with independent verified paid Studio preserves Studio access with no Pro offer", () => {
    const decision = evaluateOrganizationCancellationTransition({
      targetBusinessId: "biz-final",
      paidThrough,
      otherActivePaidOrganizationsCount: 0,
      hasIndependentPaidStudio: true,
      personalPlanLookupKey: null,
      now: fixedNow,
    });

    expect(decision.shouldExecuteProTransition).toBe(false);
    expect(decision.reason).toBe("INDEPENDENT_STUDIO_ACTIVE");
    expect(decision.preview.resultingOutcome).toBe("preserved_by_independent_studio");
    expect(decision.preview.proContinuationOffer).toBeNull();
  });

  test("cancellation reversal before expiration aborts any scheduled Pro transition idempotently", () => {
    const decision = evaluateOrganizationCancellationTransition({
      targetBusinessId: "biz-final",
      paidThrough,
      otherActivePaidOrganizationsCount: 0,
      hasIndependentPaidStudio: false,
      personalPlanLookupKey: null,
      renewalReversed: true,
      now: fixedNow,
    });

    expect(decision.shouldExecuteProTransition).toBe(false);
    expect(decision.reason).toBe("RENEWAL_REVERSED");
  });

  test("stale clinical_business_monthly on personalPlanLookupKey is ignored and does not mask Free fallback", () => {
    const decision = evaluateOrganizationCancellationTransition({
      targetBusinessId: "biz-final",
      paidThrough,
      otherActivePaidOrganizationsCount: 0,
      hasIndependentPaidStudio: false,
      personalPlanLookupKey: "clinical_business_monthly",
      now: fixedNow,
    });

    expect(decision.preview.existingPersonalPlanKey).toBeNull();
    expect(decision.preview.existingPersonalTier).toBe("free");
    expect(decision.preview.resultingOutcome).toBe("pro_continuation_eligible");
  });

  test("Development and Production code parity: no NODE_ENV or REPLIT_DEPLOYMENT gates", () => {
    const transitionSrc = fs.readFileSync(
      path.join(process.cwd(), "server/services/organizationTransitionService.ts"),
      "utf8",
    );
    const accessStatusSrc = fs.readFileSync(
      path.join(process.cwd(), "server/services/organizationAccessStatus.ts"),
      "utf8",
    );
    expect(transitionSrc).not.toMatch(/NODE_ENV|REPLIT_DEPLOYMENT/);
    expect(accessStatusSrc).not.toMatch(/NODE_ENV|REPLIT_DEPLOYMENT/);
  });
});
