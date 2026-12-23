/**
 * Confirms the approved Free-only standard registration & onboarding trial policy:
 *   - Standard personal/business signup receives Free membership (no automatic 7-day trial)
 *   - Explicit pre-registered Pilot Program and Client Access invitations activate their authorized trial window
 *   - ProCare signup receives its paid plan directly and does not get a trial stamp
 *   - Onboarding completion (/api/user/complete-onboarding) does NOT stamp an automatic 7-day trial
 *   - Any legitimate pre-existing trial (pilot, client, admin/clinic grant, promotion, existing customer) is preserved untouched
 *   - resolveAccessTier() returns PAID_FULL during an active authorized trial window and FREE once expired or absent
 */

import * as fs from "fs";
import * as path from "path";
import { resolveSignupTrial } from "../services/preRegistrationAccess";

const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;
const FOURTEEN_DAYS_MS = 14 * 24 * 60 * 60 * 1000;
const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;

// ─── Mirror of auth.session.ts userValues using real resolveSignupTrial ──────

function buildSignupUserValues(opts: {
  isBusinessAccount?: boolean;
  pendingAccess?: { accessType: "pilot" | "client"; durationDays: number } | null;
  procare?: {
    professionalRole: string;
    professionalCategory: string;
  };
  now?: Date;
}): {
  trialStartedAt?: Date;
  trialEndsAt?: Date;
  trialSource?: string;
  trialAccessType?: string | null;
  professionalRole?: string;
  role?: string;
  isProCare?: boolean;
  planLookupKey?: string;
} {
  const isProCare = !!opts.procare?.professionalCategory;
  const isNormalConsumer = !isProCare && !opts.isBusinessAccount;
  const trialNow = isNormalConsumer ? (opts.now ?? new Date()) : null;
  const signupTrial = trialNow
    ? resolveSignupTrial(trialNow, opts.pendingAccess ?? null)
    : null;

  const base: any = {
    ...(signupTrial ? {
      trialStartedAt: signupTrial.trialStartedAt,
      trialEndsAt: signupTrial.trialEndsAt,
      trialSource: signupTrial.trialSource,
      trialAccessType: signupTrial.trialAccessType,
    } : {}),
  };

  if (opts.isBusinessAccount) {
    base.professionalRole = "business";
  }
  if (isProCare) {
    base.role = "coach";
    base.isProCare = true;
    base.professionalRole = opts.procare!.professionalRole;
    base.planLookupKey = "mpm_procare_monthly";
  }
  return base;
}

// ─── Mirror of complete-onboarding behavior (preserves existing trial, never stamps) ─

function applyOnboardingCompletion(existingUser: {
  trialStartedAt?: Date | null;
  trialEndsAt?: Date | null;
  trialSource?: string | null;
}): { trialStartedAt: Date | null; trialEndsAt: Date | null; trialSource: string | null } {
  return {
    trialStartedAt: existingUser.trialStartedAt ?? null,
    trialEndsAt: existingUser.trialEndsAt ?? null,
    trialSource: existingUser.trialSource ?? null,
  };
}

const FIXED_NOW = new Date("2025-06-15T12:00:00Z");

// ─── 1. Standard signup is Free-only; authorized pre-reg & ProCare preserved ─

describe("Signup — Free-only standard registration with authorized grant preservation", () => {
  it("personal signup without invitation: trialStartedAt is NOT set (Free membership)", () => {
    const v = buildSignupUserValues({ now: FIXED_NOW });
    expect(v.trialStartedAt).toBeUndefined();
  });

  it("personal signup without invitation: trialEndsAt is NOT set (no automatic 7-day trial)", () => {
    const v = buildSignupUserValues({ now: FIXED_NOW });
    expect(v.trialEndsAt).toBeUndefined();
  });

  it("personal signup without invitation: trialSource is NOT set to standard_signup", () => {
    const v = buildSignupUserValues({ now: FIXED_NOW });
    expect(v.trialSource).toBeUndefined();
  });

  it("personal signup with authorized Pilot Program invite: activates 30-day pilot_program trial", () => {
    const v = buildSignupUserValues({
      now: FIXED_NOW,
      pendingAccess: { accessType: "pilot", durationDays: 30 },
    });
    expect(v.trialStartedAt).toEqual(FIXED_NOW);
    expect(v.trialEndsAt).toEqual(new Date(FIXED_NOW.getTime() + THIRTY_DAYS_MS));
    expect(v.trialSource).toBe("pilot_program");
    expect(v.trialAccessType).toBe("pilot");
  });

  it("personal signup with authorized Client Access invite: activates 30-day client_access trial", () => {
    const v = buildSignupUserValues({
      now: FIXED_NOW,
      pendingAccess: { accessType: "client", durationDays: 30 },
    });
    expect(v.trialStartedAt).toEqual(FIXED_NOW);
    expect(v.trialEndsAt).toEqual(new Date(FIXED_NOW.getTime() + THIRTY_DAYS_MS));
    expect(v.trialSource).toBe("client_access");
    expect(v.trialAccessType).toBe("client");
  });

  it("business signup: trialStartedAt and trialEndsAt are NOT stamped as a consumer 7-day trial", () => {
    const v = buildSignupUserValues({ isBusinessAccount: true, now: FIXED_NOW });
    expect(v.trialStartedAt).toBeUndefined();
    expect(v.trialEndsAt).toBeUndefined();
    expect(v.professionalRole).toBe("business");
  });

  it("ProCare signup: trialStartedAt is NOT set (receives paid plan instead)", () => {
    const v = buildSignupUserValues({ procare: { professionalRole: "trainer", professionalCategory: "certified" } });
    expect(v.trialStartedAt).toBeUndefined();
  });

  it("ProCare signup: trialEndsAt is NOT set (receives paid plan instead)", () => {
    const v = buildSignupUserValues({ procare: { professionalRole: "trainer", professionalCategory: "certified" } });
    expect(v.trialEndsAt).toBeUndefined();
  });

  it("ProCare signup: planLookupKey is set to procare plan", () => {
    const v = buildSignupUserValues({ procare: { professionalRole: "trainer", professionalCategory: "certified" } });
    expect(v.planLookupKey).toBe("mpm_procare_monthly");
  });
});

// ─── 2. Onboarding completion does NOT stamp an automatic 7-day trial ────────

describe("Onboarding completion — Free users remain Free (no automatic 7-day trial)", () => {
  const userWithNoTrial = { trialStartedAt: null, trialEndsAt: null, trialSource: null };
  const result = applyOnboardingCompletion(userWithNoTrial);

  it("leaves trialStartedAt null for standard Free users", () => {
    expect(result.trialStartedAt).toBeNull();
  });

  it("leaves trialEndsAt null for standard Free users", () => {
    expect(result.trialEndsAt).toBeNull();
  });

  it("leaves trialSource null for standard Free users", () => {
    expect(result.trialSource).toBeNull();
  });
});

// ─── 3. Existing legitimate trial is never overwritten ───────────────────────

describe("Onboarding completion — existing authorized trial preserved (pilot / client / admin / promotion)", () => {
  const existingTrialStart = new Date("2025-06-10T00:00:00Z");
  const existingTrialEnd   = new Date("2025-06-24T00:00:00Z"); // 14-day authorized grant
  const userWithTrial = {
    trialStartedAt: existingTrialStart,
    trialEndsAt: existingTrialEnd,
    trialSource: "clinic_grant",
  };

  const result = applyOnboardingCompletion(userWithTrial);

  it("trialStartedAt is preserved untouched when already set", () => {
    expect(result.trialStartedAt).toEqual(existingTrialStart);
  });

  it("trialEndsAt is preserved untouched when already set", () => {
    expect(result.trialEndsAt).toEqual(existingTrialEnd);
  });

  it("trialSource is preserved untouched when already set", () => {
    expect(result.trialSource).toBe("clinic_grant");
  });

  it("the authorized grant window is preserved intact", () => {
    const preservedWindow = result.trialEndsAt!.getTime() - result.trialStartedAt!.getTime();
    expect(preservedWindow).toBe(FOURTEEN_DAYS_MS);
  });
});

// ─── 4. resolveAccessTier — authorized trial → PAID_FULL, none/expired → FREE

describe("resolveAccessTier with BILLING_ENFORCED=true — trial scenarios", () => {
  let resolveAccessTierFn: (user: any, now?: Date) => "PAID_FULL" | "FREE";

  beforeAll(async () => {
    process.env.BILLING_ENFORCED = "true";
    jest.resetModules();
    const mod = await import("../lib/accessTier");
    resolveAccessTierFn = mod.resolveAccessTier;
  });

  afterAll(() => {
    delete process.env.BILLING_ENFORCED;
  });

  it("standard new user with no trial (trialEndsAt null) → FREE", () => {
    expect(resolveAccessTierFn({ trialEndsAt: null }, FIXED_NOW)).toBe("FREE");
  });

  it("user with active authorized 30-day pilot trial → PAID_FULL", () => {
    const trial = resolveSignupTrial(FIXED_NOW, { accessType: "pilot", durationDays: 30 })!;
    const checkTime = new Date(FIXED_NOW.getTime() + 1000);
    expect(resolveAccessTierFn({ trialEndsAt: trial.trialEndsAt }, checkTime)).toBe("PAID_FULL");
  });

  it("user checked on day 29 of an authorized 30-day client trial → PAID_FULL", () => {
    const trial = resolveSignupTrial(FIXED_NOW, { accessType: "client", durationDays: 30 })!;
    const day29 = new Date(FIXED_NOW.getTime() + 29 * 24 * 60 * 60 * 1000);
    expect(resolveAccessTierFn({ trialEndsAt: trial.trialEndsAt }, day29)).toBe("PAID_FULL");
  });

  it("user checked 1 ms after authorized trial expires → FREE", () => {
    const trial = resolveSignupTrial(FIXED_NOW, { accessType: "pilot", durationDays: 30 })!;
    const checkTime = new Date(trial.trialEndsAt.getTime() + 1);
    expect(resolveAccessTierFn({ trialEndsAt: trial.trialEndsAt }, checkTime)).toBe("FREE");
  });

  it("trialEndsAt === now (boundary) → FREE", () => {
    expect(resolveAccessTierFn({ trialEndsAt: FIXED_NOW }, FIXED_NOW)).toBe("FREE");
  });

  it("business user with active authorized trial → PAID_FULL", () => {
    const authorizedEnd = new Date(FIXED_NOW.getTime() + THIRTY_DAYS_MS);
    const checkTime = new Date(FIXED_NOW.getTime() + 1000);
    expect(resolveAccessTierFn({ trialEndsAt: authorizedEnd, professionalRole: "business" }, checkTime)).toBe("PAID_FULL");
  });

  it("business user after trial expires → FREE", () => {
    const expiredTrialEndsAt = new Date(FIXED_NOW.getTime() - 1);
    expect(resolveAccessTierFn({ trialEndsAt: expiredTrialEndsAt, professionalRole: "business" }, FIXED_NOW)).toBe("FREE");
  });

  it("ProCare user after trial expires (no active plan) → FREE", () => {
    const expiredTrialEndsAt = new Date(FIXED_NOW.getTime() - 1);
    expect(resolveAccessTierFn({ trialEndsAt: expiredTrialEndsAt, isProCare: true }, FIXED_NOW)).toBe("FREE");
  });
});

// ─── 5. Source scan — auth.session.ts delegates to resolveSignupTrial ────────

describe("auth.session.ts source scan — trial conditionally applied only from resolveSignupTrial", () => {
  const signupFilePath = path.resolve(__dirname, "../routes/auth.session.ts");
  let source: string;

  beforeAll(() => {
    source = fs.readFileSync(signupFilePath, "utf-8");
  });

  it("trialStartedAt is conditionally spread only when signupTrial is non-null", () => {
    const userValuesStart = source.indexOf("const userValues: any = {");
    const businessBranchIdx = source.indexOf("if (isBusinessAccount");
    expect(userValuesStart).toBeGreaterThan(0);
    const userValuesBlock = source.slice(userValuesStart, businessBranchIdx);
    expect(userValuesBlock).toContain("...(signupTrial ? {");
    expect(userValuesBlock).toContain("trialStartedAt:");
    expect(userValuesBlock).toContain("trialEndsAt:");
  });

  it("delegates signup trial resolution to resolveSignupTrial without hardcoding standard_signup", () => {
    expect(source).toContain("resolveSignupTrial(");
    expect(source).not.toContain('"standard_signup"');
    expect(source).not.toContain("'standard_signup'");
  });
});

// ─── 6. Source scan — routes.ts complete-onboarding does NOT stamp a trial ───

describe("routes.ts source scan — complete-onboarding preserves trials without stamping standard_signup", () => {
  const routesFilePath = path.resolve(__dirname, "../../server/routes.ts");
  let source: string;

  beforeAll(() => {
    source = fs.readFileSync(routesFilePath, "utf-8");
  });

  it("does not stamp standard_signup or overwrite trial columns in db.update(users).set(...)", () => {
    const handlerStart = source.indexOf('"/api/user/complete-onboarding"');
    const handlerEnd = source.indexOf("// Recipe routes", handlerStart);
    const handlerBlock = source.slice(handlerStart, handlerEnd);
    const setStart = handlerBlock.indexOf(".set({");
    const setEnd = handlerBlock.indexOf("})", setStart);
    const setBlock = handlerBlock.slice(setStart, setEnd);
    expect(handlerBlock).not.toContain("standard_signup");
    expect(setBlock).not.toContain("trialStartedAt");
    expect(setBlock).not.toContain("trialEndsAt");
    expect(setBlock).not.toContain("trialSource");
  });

  it("returns existing trialEndsAt, trialStartedAt, and trialSource in the response JSON", () => {
    const handlerStart = source.indexOf('"/api/user/complete-onboarding"');
    const handlerEnd = source.indexOf("// Recipe routes", handlerStart);
    const handlerBlock = source.slice(handlerStart, handlerEnd);
    expect(handlerBlock).toContain("trialEndsAt:");
    expect(handlerBlock).toContain("trialStartedAt:");
    expect(handlerBlock).toContain("trialSource:");
  });
});

// ─── 7. Trial welcome modal — computeTrialDays (real shared helper) ──────────
//
// OnboardingV3.tsx imports computeTrialDays from shared/trialDays.ts and passes
// its return value into the modal heading. These tests exercise the exported
// function directly so that a regression in the real implementation is caught,
// not a local mirror copy.

import { computeTrialDays } from "../../shared/trialDays";

describe("computeTrialDays (shared/trialDays.ts) — trial welcome modal duration", () => {
  // ── admin-granted 30-day trial ──────────────────────────────────────────────

  it("admin_grant 30-day trial: returns 30, not 7", () => {
    const start = new Date("2025-06-01T00:00:00Z");
    const end   = new Date(start.getTime() + THIRTY_DAYS_MS);
    expect(computeTrialDays({
      trialStartedAt: start.toISOString(),
      trialEndsAt:    end.toISOString(),
    })).toBe(30);
  });

  it("admin_grant 30-day trial: modal heading reads '30-Day Trial Has Started!'", () => {
    const start = new Date("2025-06-01T00:00:00Z");
    const end   = new Date(start.getTime() + THIRTY_DAYS_MS);
    const days = computeTrialDays({
      trialStartedAt: start.toISOString(),
      trialEndsAt:    end.toISOString(),
    });
    expect(`Your ${days}-Day Trial Has Started!`).toBe("Your 30-Day Trial Has Started!");
  });

  // ── explicit 7-day promotional/legacy trial window ──────────────────────────

  it("explicit 7-day grant trial: returns 7", () => {
    const start = FIXED_NOW;
    const end   = new Date(start.getTime() + SEVEN_DAYS_MS);
    expect(computeTrialDays({
      trialStartedAt: start.toISOString(),
      trialEndsAt:    end.toISOString(),
    })).toBe(7);
  });

  it("explicit 7-day grant trial: modal heading reads '7-Day Trial Has Started!'", () => {
    const start = FIXED_NOW;
    const end   = new Date(start.getTime() + SEVEN_DAYS_MS);
    const days = computeTrialDays({
      trialStartedAt: start.toISOString(),
      trialEndsAt:    end.toISOString(),
    });
    expect(`Your ${days}-Day Trial Has Started!`).toBe("Your 7-Day Trial Has Started!");
  });

  // ── fallback: no trialStartedAt, only trialEndsAt (days-remaining-from-now) ─

  it("no trialStartedAt: uses ceiling of (trialEndsAt − now)", () => {
    const now = new Date("2025-06-15T12:00:00Z");
    const end = new Date(now.getTime() + 5 * 24 * 60 * 60 * 1000);
    expect(computeTrialDays({ trialStartedAt: null, trialEndsAt: end.toISOString(), now })).toBe(5);
  });

  it("no trialStartedAt, 30 days remaining until end: returns 30 not 7", () => {
    const now = new Date("2025-06-15T12:00:00Z");
    const end = new Date(now.getTime() + THIRTY_DAYS_MS);
    expect(computeTrialDays({ trialStartedAt: null, trialEndsAt: end.toISOString(), now })).toBe(30);
  });

  it("no trialStartedAt and no trialEndsAt: safe fallback is 7", () => {
    expect(computeTrialDays({ trialStartedAt: null, trialEndsAt: null })).toBe(7);
  });

  // ── daysRemaining from server context (second priority) ─────────────────────

  it("no timestamps, daysRemaining=14 from server context: returns 14", () => {
    expect(computeTrialDays({ trialStartedAt: null, trialEndsAt: null, daysRemaining: 14 })).toBe(14);
  });

  it("start→end diff wins over daysRemaining when both are present", () => {
    const start = new Date("2025-06-01T00:00:00Z");
    const end   = new Date(start.getTime() + THIRTY_DAYS_MS);
    // daysRemaining claims 5 but real window is 30 — start→end must win
    expect(computeTrialDays({
      trialStartedAt: start.toISOString(),
      trialEndsAt:    end.toISOString(),
      daysRemaining:  5,
    })).toBe(30);
  });
});

// ─── 8. Source scan — modal uses computeTrialDays, not hardcoded "7" ─────────

describe("OnboardingV3.tsx source scan — modal heading uses computeTrialDays helper", () => {
  const onboardingFilePath = path.resolve(__dirname, "../../client/src/pages/OnboardingV3.tsx");
  let onboardingSource: string;

  beforeAll(() => {
    onboardingSource = fs.readFileSync(onboardingFilePath, "utf-8");
  });

  it("imports computeTrialDays from the shared helper", () => {
    expect(onboardingSource).toContain("computeTrialDays");
    expect(onboardingSource).toContain("trialDays");
  });

  it("modal heading interpolates actualDays, not a hardcoded number", () => {
    const modalStart = onboardingSource.indexOf("Trial welcome modal");
    expect(modalStart).toBeGreaterThan(0);
    const modalBlock = onboardingSource.slice(modalStart, modalStart + 2000);
    expect(modalBlock).toContain('t("Your {{days}}-Day Trial Has Started!", { days: actualDays })');
  });

  it("modal block does not hard-wire a digit before '-Day Trial Has Started'", () => {
    const modalStart = onboardingSource.indexOf("Trial welcome modal");
    const modalBlock = onboardingSource.slice(modalStart, modalStart + 2000);
    expect(modalBlock).not.toMatch(/["'`]\d+-Day Trial Has Started/);
  });

  it("actualDays is assigned by calling computeTrialDays inside the modal block", () => {
    const modalStart = onboardingSource.indexOf("Trial welcome modal");
    const modalBlock = onboardingSource.slice(modalStart, modalStart + 2000);
    expect(modalBlock).toContain("computeTrialDays(");
  });
});

describe("shared/trialDays.ts source scan — fallback and priority chain", () => {
  const helperPath = path.resolve(__dirname, "../../shared/trialDays.ts");
  let helperSource: string;

  beforeAll(() => {
    helperSource = fs.readFileSync(helperPath, "utf-8");
  });

  it("exports computeTrialDays as a named export", () => {
    expect(helperSource).toContain("export function computeTrialDays");
  });

  it("safe fallback of 7 is present as the last-resort return", () => {
    expect(helperSource).toContain("return 7");
  });

  it("priority 1 — start→end diff is the first branch", () => {
    expect(helperSource).toContain("trialStartedAt && trialEndsAt");
  });

  it("priority 3 — end-from-now fallback is present for accounts without a start stamp", () => {
    // The ceiling fallback computes days from now when trialStartedAt is absent
    expect(helperSource).toContain("Math.ceil");
  });
});
