/**
 * Unified Complimentary Access & Expiration Regression Suite:
 * - Conservative legacy `trial_source=NULL` classification (never shortens legacy >7d physician/promo grants)
 * - Replacement of ordinary introductory 7-day trial by authorized 7/14/30-day offers (no stacking)
 * - Non-stacking promotion & business-invite trial windows (preserving longer existing commitments)
 * - Dual-column paid membership protection (`planLookupKey` and `personalPlanLookupKey`)
 * - Exact expiration boundary & Free fallback (no second 7-day trial)
 * - Duplicate redemption protection across Business Offer Links & Clinic Pilot Links
 * - Development/Production parity
 */
import fs from "node:fs";
import path from "node:path";
import {
  applyNonStackingTrialWindow,
  computeNonStackingTrialEnd,
  hasExistingPaidPersonalPlan,
  isSupersedeableIntroductoryTrial,
  supersedeStandardIntroductoryTrial,
} from "../services/complimentaryAccessPolicy";
import { resolveSignupTrial } from "../services/preRegistrationAccess";

const DAY_MS = 24 * 60 * 60 * 1000;

describe("Unified complimentary access expiration & non-stacking policy", () => {
  const now = new Date("2026-12-20T12:00:00.000Z");

  describe("1. Conservative classification of ordinary introductory trials vs legacy/sponsored grants", () => {
    test("explicit signup_trial active 7-day window is replaced by 7-, 14-, or 30-day sponsored offer", () => {
      const started = new Date(now.getTime() - 2 * DAY_MS);
      const ends = new Date(started.getTime() + 7 * DAY_MS); // 5 days left

      for (const durationDays of [7, 14, 30]) {
        const sponsoredEnds = new Date(now.getTime() + durationDays * DAY_MS);
        expect(
          isSupersedeableIntroductoryTrial(
            {
              trialSource: "signup_trial",
              trialAccessType: null,
              trialStartedAt: started,
              trialEndsAt: ends,
            },
            now,
            sponsoredEnds,
          ),
        ).toBe(true);
      }
    });

    test("ambiguous legacy trial_source=NULL record is NEVER superseded solely based on its <=7-day duration", () => {
      const created = new Date(now.getTime() - 1 * DAY_MS);
      const ends = new Date(created.getTime() + 7 * DAY_MS); // 6 days left (could be legacy 7d physician/promo grant)
      const sponsored14d = new Date(now.getTime() + 14 * DAY_MS);

      expect(
        isSupersedeableIntroductoryTrial(
          {
            trialSource: null,
            trialAccessType: null,
            trialStartedAt: created,
            createdAt: created,
            trialEndsAt: ends,
          },
          now,
          sponsored14d,
        ),
      ).toBe(false);
    });

    test("legacy trial_source=NULL with 14-day or 30-day physician/promo window is NEVER shortened", () => {
      const started = new Date(now.getTime() - 5 * DAY_MS);
      const legacy14dEnd = new Date(started.getTime() + 14 * DAY_MS);
      const legacy30dEnd = new Date(started.getTime() + 30 * DAY_MS);
      const new30dEnd = new Date(now.getTime() + 30 * DAY_MS);

      expect(
        isSupersedeableIntroductoryTrial(
          { trialSource: null, trialAccessType: null, trialStartedAt: started, trialEndsAt: legacy14dEnd },
          now,
          new30dEnd,
        ),
      ).toBe(false);

      expect(
        isSupersedeableIntroductoryTrial(
          { trialSource: null, trialAccessType: null, trialStartedAt: started, trialEndsAt: legacy30dEnd },
          now,
          new30dEnd,
        ),
      ).toBe(false);
    });

    test("legacy trial_source=NULL with missing anchor dates fails closed (preserved)", () => {
      const ends = new Date(now.getTime() + 4 * DAY_MS);
      expect(
        isSupersedeableIntroductoryTrial(
          { trialSource: null, trialAccessType: null, trialStartedAt: null, createdAt: null, trialEndsAt: ends },
          now,
          new Date(now.getTime() + 14 * DAY_MS),
        ),
      ).toBe(false);
    });

    test("explicitly authorized sources and pilot/client access types are NEVER superseded", () => {
      const started = new Date(now.getTime() - 1 * DAY_MS);
      const ends = new Date(started.getTime() + 7 * DAY_MS);
      const sponsored30d = new Date(now.getTime() + 30 * DAY_MS);

      for (const source of ["pilot_program", "client_access", "promotion", "business_client_invite", "business_staff_invite"]) {
        expect(
          isSupersedeableIntroductoryTrial(
            { trialSource: source, trialAccessType: null, trialStartedAt: started, trialEndsAt: ends },
            now,
            sponsored30d,
          ),
        ).toBe(false);
      }

      for (const accessType of ["pilot", "client"]) {
        expect(
          isSupersedeableIntroductoryTrial(
            { trialSource: null, trialAccessType: accessType, trialStartedAt: started, trialEndsAt: ends },
            now,
            sponsored30d,
          ),
        ).toBe(false);
      }
    });

    test("never shortens an existing trial that ends AFTER the new sponsored offer", () => {
      const started = new Date(now.getTime() - 1 * DAY_MS);
      const existingEnds = new Date(now.getTime() + 10 * DAY_MS);
      const shorterOfferEnds = new Date(now.getTime() + 7 * DAY_MS);

      expect(
        isSupersedeableIntroductoryTrial(
          { trialSource: "signup_trial", trialAccessType: null, trialStartedAt: started, trialEndsAt: existingEnds },
          now,
          shorterOfferEnds,
        ),
      ).toBe(false);
    });
  });

  describe("2. Non-stacking trial windows & paid-membership protection", () => {
    test("14-day promotion replaces remaining 5 days of 7-day trial (ends at now+14d, NOT now+19d)", () => {
      const existingEnd = new Date(now.getTime() + 5 * DAY_MS);
      const result = computeNonStackingTrialEnd({
        existingTrialEndsAt: existingEnd,
        durationDays: 14,
        now,
      });
      expect(result.getTime()).toBe(now.getTime() + 14 * DAY_MS);
    });

    test("14-day promotion preserves a valid existing 25-day commitment without shortening it", () => {
      const existingEnd = new Date(now.getTime() + 25 * DAY_MS);
      const result = computeNonStackingTrialEnd({
        existingTrialEndsAt: existingEnd,
        durationDays: 14,
        now,
      });
      expect(result.getTime()).toBe(existingEnd.getTime());
    });

    test("checks BOTH planLookupKey and personalPlanLookupKey before mutating trials", async () => {
      expect(hasExistingPaidPersonalPlan({ planLookupKey: "mpm_premium", personalPlanLookupKey: null })).toBe(true);
      expect(hasExistingPaidPersonalPlan({ planLookupKey: null, personalPlanLookupKey: "mpm_basic" })).toBe(true);
      expect(hasExistingPaidPersonalPlan({ planLookupKey: null, personalPlanLookupKey: null })).toBe(false);

      const mockTx = {
        execute: jest.fn().mockResolvedValueOnce({
          rows: [{ plan_lookup_key: null, personal_plan_lookup_key: "mpm_premium_monthly", trial_ends_at: null, trial_source: null }],
        }),
      };
      const outcome = await applyNonStackingTrialWindow(mockTx, {
        userId: "user-paid-personal",
        durationDays: 14,
        source: "business_client_invite",
        now,
      });
      expect(outcome).toEqual({ applied: false, trialEndsAt: null });
      expect(mockTx.execute).toHaveBeenCalledTimes(1); // SELECT only, zero UPDATE
    });

    test("supersedeStandardIntroductoryTrial executes clamp UPDATE only for verified introductory trial", async () => {
      const started = new Date(now.getTime() - 2 * DAY_MS);
      const ends = new Date(started.getTime() + 7 * DAY_MS);
      const mockTx = {
        execute: jest.fn()
          .mockResolvedValueOnce({
            rows: [{ trial_source: "signup_trial", trial_access_type: null, trial_started_at: started, trial_ends_at: ends, created_at: started }],
          })
          .mockResolvedValueOnce({ rows: [] }),
      };

      const res = await supersedeStandardIntroductoryTrial(mockTx, "user-1", now, new Date(now.getTime() + 14 * DAY_MS));
      expect(res).toEqual({ superseded: true });
      expect(mockTx.execute).toHaveBeenCalledTimes(2);
    });
  });

  describe("3. Expiration boundary, Free fallback & introductory-trial eligibility unchanged", () => {
    const originalBillingEnforced = process.env.BILLING_ENFORCED;

    afterAll(() => {
      if (originalBillingEnforced === undefined) delete process.env.BILLING_ENFORCED;
      else process.env.BILLING_ENFORCED = originalBillingEnforced;
    });

    test("exact expiration boundary reverts to FREE with no automatic second 7-day trial, while paid plans remain PAID_FULL", () => {
      jest.resetModules();
      process.env.BILLING_ENFORCED = "true";
      const { resolveAccessTier } = require("../lib/accessTier");
      const trialEnd = new Date("2026-12-27T12:00:00.000Z");

      // 1ms before expiry -> PAID_FULL
      expect(resolveAccessTier({ planLookupKey: null, trialEndsAt: trialEnd }, new Date(trialEnd.getTime() - 1))).toBe("PAID_FULL");
      // Exact expiry & 1ms after -> FREE
      expect(resolveAccessTier({ planLookupKey: null, trialEndsAt: trialEnd }, trialEnd)).toBe("FREE");
      expect(resolveAccessTier({ planLookupKey: null, trialEndsAt: trialEnd }, new Date(trialEnd.getTime() + 1))).toBe("FREE");
      // Independent paid plan -> PAID_FULL even after trialEnd
      expect(resolveAccessTier({ planLookupKey: "mpm_premium", trialEndsAt: trialEnd }, new Date(trialEnd.getTime() + DAY_MS))).toBe("PAID_FULL");
      // Standard signup without pre-registration authorization still grants no automatic 7-day trial
      expect(resolveSignupTrial(now, null)).toBeNull();
    });
  });

  describe("4. Cross-flow integration, duplicate redemption & Dev/Prod parity", () => {
    test("Business Offer Links, Clinic Pilot Links, Promotions, and Business Invites enforce unified policy without Dev-only gates", () => {
      const policySrc = fs.readFileSync(path.join(process.cwd(), "server/services/complimentaryAccessPolicy.ts"), "utf8");
      const offerSrc = fs.readFileSync(path.join(process.cwd(), "server/services/businessOfferLinkService.ts"), "utf8");
      const clinicSrc = fs.readFileSync(path.join(process.cwd(), "server/services/clinicPilotEnrollmentService.ts"), "utf8");
      const promoSrc = fs.readFileSync(path.join(process.cwd(), "server/routes/promotionRoutes.ts"), "utf8");

      // Dev/Prod parity
      expect(policySrc).not.toMatch(/NODE_ENV|REPLIT_DEPLOYMENT/);

      // Offer & Clinic invoke supersedeStandardIntroductoryTrial and guard duplicate redemptions
      expect(offerSrc).toContain("supersedeStandardIntroductoryTrial(tx, userId, now, endsAt)");
      expect(offerSrc).toContain("alreadyRedeemed: true");
      expect(clinicSrc).toContain("supersedeStandardIntroductoryTrial(tx, userId, now, endsAt)");
      expect(clinicSrc).toContain("alreadyEnrolled: true");

      // Promotion stacking SQL is gone and replaced with shared helper
      expect(promoSrc).toContain("applyNonStackingTrialWindow");
      expect(promoSrc).not.toContain("GREATEST(COALESCE(trial_ends_at, now()), now()) +");
    });
  });
});
