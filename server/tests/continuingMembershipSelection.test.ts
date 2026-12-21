import fs from "node:fs";
import path from "node:path";
import { evaluateOrganizationCancellationTransition } from "../services/organizationTransitionService";
import { startOrganizationTransitionReconciler } from "../services/organizationTransitionScheduler";

describe("Continuing Membership Selection (Pro $29.99, Essential $19.99, Free $0)", () => {
  it("returns Pro (recommended), Essential, and Free continuation options when eligible", () => {
    const decision = evaluateOrganizationCancellationTransition({
      targetBusinessId: "biz-1",
      paidThrough: "2027-01-20T22:50:58.000Z",
      otherActivePaidOrganizationsCount: 0,
      hasIndependentPaidStudio: false,
      personalPlanLookupKey: null,
      now: new Date("2026-12-20T22:50:58.000Z"),
    });

    expect(decision.shouldExecuteProTransition).toBe(true);
    expect(decision.preview.continuationOptions).toEqual([
      expect.objectContaining({
        planLookupKey: "mpm_premium",
        planLabel: "Pro",
        monthlyPriceUsd: 29.99,
        recommended: true,
        affiliateMinimumPersonalTier: true,
      }),
      expect.objectContaining({
        planLookupKey: "mpm_basic",
        planLabel: "Essential",
        monthlyPriceUsd: 19.99,
        recommended: false,
        affiliateMinimumPersonalTier: false,
      }),
      expect.objectContaining({
        planLookupKey: "free",
        planLabel: "Free",
        monthlyPriceUsd: 0,
        recommended: false,
        requiresSeparatePaymentAuthorization: false,
      }),
    ]);
  });

  it("omits paid continuation options when preserved by another Organization, Studio, or personal Pro/Clinical plan", () => {
    for (const override of [
      { otherActivePaidOrganizationsCount: 1, hasIndependentPaidStudio: false, personalPlanLookupKey: null },
      { otherActivePaidOrganizationsCount: 0, hasIndependentPaidStudio: true, personalPlanLookupKey: null },
      { otherActivePaidOrganizationsCount: 0, hasIndependentPaidStudio: false, personalPlanLookupKey: "mpm_premium" },
      { otherActivePaidOrganizationsCount: 0, hasIndependentPaidStudio: false, personalPlanLookupKey: "mpm_ultimate" },
    ]) {
      const decision = evaluateOrganizationCancellationTransition({
        targetBusinessId: "biz-1",
        paidThrough: "2027-01-20T22:50:58.000Z",
        ...override,
      });
      expect(decision.shouldExecuteProTransition).toBe(false);
      expect(decision.preview.continuationOptions).toEqual([]);
    }
  });

  it("schedules missed-webhook reconciliation in both server/index.ts and server/prod.ts", () => {
    const devEntry = fs.readFileSync(path.resolve(process.cwd(), "server/index.ts"), "utf8");
    const prodEntry = fs.readFileSync(path.resolve(process.cwd(), "server/prod.ts"), "utf8");
    expect(devEntry).toContain("startOrganizationTransitionReconciler");
    expect(prodEntry).toContain("startOrganizationTransitionReconciler");
    expect(typeof startOrganizationTransitionReconciler).toBe("function");
  });

  it("documents enrollment, cancellation, reversal, Pro/Essential/Free, and webhook verification in EN and ES", () => {
    const doc = fs.readFileSync(
      path.resolve(process.cwd(), "docs/business-suite-membership-transitions.md"),
      "utf8",
    );
    expect(doc).toContain("Pro — $29.99/month (Recommended)");
    expect(doc).toContain("Essential — $19.99/month");
    expect(doc).toContain("Free — $0/month");
    expect(doc).toContain("Elige tu membresía de continuación");
    expect(doc).toContain("startOrganizationTransitionReconciler()");
  });
});
