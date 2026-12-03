/**
 * Product Advisor — Find a Product mode (engine-level)
 *
 * Covers the review-mandated behaviors:
 *  1. FAIL-CLOSED clinical guard: engine throws ClinicalContextUnavailableError
 *     when glp1Failed, or when glp1Active with no resolved targets (routes map
 *     this to 503 retryable — same policy as /recommend).
 *  2. usualPick server-side validation: a model-asserted usualPick is dropped
 *     unless its brand matches one of the user's COMPLIANT saved rows.
 *  3. usualPick deduplication: a verified usualPick is removed from the
 *     `recommended` ranked list.
 *  4. Shared context string: buildProtocolContextString includes protocol,
 *     GLP-1, macro, and labeled saved-favorites blocks.
 */

jest.mock("../db", () => ({ db: {} }));
// Keep the legacy provider-path safety assertions below. The approved catalog
// path is exercised separately, in every runtime, without calling that provider.
jest.mock("../../shared/productDiscoveryCapability", () => ({
  approvedProductDiscoveryEnabled: jest.fn(() => false),
}));
jest.mock("../services/groceryCoachContext", () => ({
  buildGroceryCoachContext: jest.fn(async () => { throw new Error("Use the injected offline context"); }),
}));
jest.mock("../utils/openaiSafe", () => ({
  openai: { chat: { completions: { create: jest.fn(async () => { throw new Error("Live provider forbidden"); }) } } },
}));

import {
  ProductAdvisorEngine,
  ClinicalContextUnavailableError,
  ProductIngredientVerificationRequiredError,
  WholeFoodRecommendationUnavailableError,
  buildProtocolContextString,
  sanitizeUsualPicks,
  applyFindProductEvidencePolicy,
  createProductAdvisorEngineForTest,
  type BrandKnowledgeProvider,
  type CartRecommendationResult,
} from "../services/productAdvisor";
import type { GroceryCoachContext } from "../services/groceryCoachContext";
import { buildGuestEnvelope } from "../services/protocolEnvelope";
import { approvedProductDiscoveryEnabled } from "../../shared/productDiscoveryCapability";

// ── Fixtures ─────────────────────────────────────────────────────────────────

const baseCtx = (overrides: Partial<GroceryCoachContext> = {}): GroceryCoachContext =>
  ({
    envelope: { ...buildGuestEnvelope(), userId: "test-user" },
    protocolContext: "PROTOCOL: cardiac",
    glp1Failed: false,
    glp1Active: false,
    glp1Targets: null,
    glp1RecommendationBlock: "",
    macroContext: "MACROS: 1800 kcal",
    dailyCarbsTarget: null,
    savedGroceriesBlock: "",
    savedRows: [],
    compliantSavedRows: [],
    isClinical: false,
    hasDiabetes: false,
    ...overrides,
  }) as GroceryCoachContext;

const advisorResult = (result: CartRecommendationResult): BrandKnowledgeProvider => ({
  getCartRecommendations: jest.fn().mockResolvedValue(result),
  getSwapRecommendation: jest.fn(),
});

const SAUCE_RESULT: CartRecommendationResult = {
  advice: [
    {
      ingredient: "Marinara Sauce",
      category: "Sauce",
      usualPick: { brand: "Carbone Marinara", reason: "Your saved favorite" },
      recommended: [
        { brand: "Rao's Marinara", rank: 1, grade: "A", reason: "Low sodium for your cardiac protocol" },
        { brand: "Carbone Marinara", rank: 2, grade: "A", reason: "duplicate of usual pick" },
        { brand: "Victoria Marinara", rank: 3, grade: "B", reason: "Clean list" },
      ],
      avoid: [],
    },
  ],
  profileUsed: ["Cardiac Protocol"],
};

test.each(["profile", "catalog"])("catalog Coach distinguishes %s outages without inventing recommendations", async kind => {
  const environment = process.env.NODE_ENV;
  const verification = await import("../services/productDiscovery/developmentGroceryVerification");
  const spy = jest.spyOn(verification, "verifiedGroceryCatalog");
  if (kind === "profile") spy.mockRejectedValue(Object.assign(new Error("unavailable"), {
    name: "ProductSubjectContextUnavailableError",
  }));
  else spy.mockResolvedValue({ profileUsed: ["Resolved profile"], catalogSearchAvailable: false } as any);
  const provider = advisorResult(SAUCE_RESULT);
  try {
    (approvedProductDiscoveryEnabled as jest.Mock).mockReturnValue(true);
    process.env.NODE_ENV = "development";
    const failure = await createProductAdvisorEngineForTest(provider, async () => baseCtx())
      .buildCartRecommendations("test-user", ["Marinara Sauce"]).catch(error => error);
    expect(failure).toBeInstanceOf(kind === "profile" ? ClinicalContextUnavailableError : ProductIngredientVerificationRequiredError);
    expect(failure.message).toMatch(kind === "profile" ? /profile could not be confirmed/i : /catalog is temporarily unavailable/i);
    if (kind === "catalog") expect(failure.retryable).toBe(true);
    expect(provider.getCartRecommendations).not.toHaveBeenCalled();
  } finally {
    (approvedProductDiscoveryEnabled as jest.Mock).mockReturnValue(false);
    process.env.NODE_ENV = environment;
    spy.mockRestore();
  }
});

test.each([
  ["development", undefined, false], ["production", undefined, false],
  ["development", "1", false], ["production", "1", false],
  ["development", undefined, true], ["production", undefined, true],
  ["development", "1", true], ["production", "1", true],
] as const)("Coach uses the shared catalog in %s / %s; eligible=%s", async (environment, deployment, eligible) => {
  const previousEnvironment = process.env.NODE_ENV;
  const previousDeployment = process.env.REPLIT_DEPLOYMENT;
  const verification = await import("../services/productDiscovery/developmentGroceryVerification");
  const spy = jest.spyOn(verification, "verifiedGroceryCatalog").mockResolvedValue({
    profileUsed: ["Current resolved profile"], catalogSearchAvailable: true,
    products: [{ productKey: "synthetic-exact" }],
    alternatives: [{ category: "Exact Catalog Sauce", productKey: "synthetic-exact",
      whyBetter: ["Catalog ingredients: tomatoes"], targetCriteria: eligible ? "Passed current checks" : "Compatibility not confirmed",
      evidenceStatus: eligible ? "eligible" : "needs_verification" }],
  } as any);
  const provider = advisorResult(SAUCE_RESULT);
  try {
    (approvedProductDiscoveryEnabled as jest.Mock).mockReturnValue(true);
    process.env.NODE_ENV = environment;
    if (deployment === undefined) delete process.env.REPLIT_DEPLOYMENT;
    else process.env.REPLIT_DEPLOYMENT = deployment;
    const result = await createProductAdvisorEngineForTest(provider, async () => baseCtx())
      .buildCartRecommendations("test-user", ["Marinara Sauce"]);
    expect(spy).toHaveBeenCalledWith("test-user", "Marinara Sauce");
    expect(provider.getCartRecommendations).not.toHaveBeenCalled();
    expect(result.advice[0].recommended).toEqual([expect.objectContaining({
      brand: "Exact Catalog Sauce", evidenceStatus: eligible ? "verified" : "unverified",
      catalogProduct: { productKey: "synthetic-exact" },
    })]);
    expect(result.advice[0].usualPick).toBeNull();
  } finally {
    (approvedProductDiscoveryEnabled as jest.Mock).mockReturnValue(false);
    process.env.NODE_ENV = previousEnvironment;
    if (previousDeployment === undefined) delete process.env.REPLIT_DEPLOYMENT;
    else process.env.REPLIT_DEPLOYMENT = previousDeployment;
    spy.mockRestore();
  }
});

// ── 1. Fail-closed clinical guard ────────────────────────────────────────────

describe("ProductAdvisorEngine clinical fail-closed guard", () => {
  it("throws ClinicalContextUnavailableError when glp1Failed", async () => {
    const provider = advisorResult(SAUCE_RESULT);
    const engine = createProductAdvisorEngineForTest(provider, async () =>
      baseCtx({ glp1Failed: true }),
    );
    await expect(engine.buildCartRecommendations("u1", ["milk"])).rejects.toBeInstanceOf(
      ClinicalContextUnavailableError,
    );
    expect(provider.getCartRecommendations).not.toHaveBeenCalled();
  });

  it("throws when GLP-1 is active but targets are unresolved", async () => {
    const provider = advisorResult(SAUCE_RESULT);
    const engine = createProductAdvisorEngineForTest(provider, async () =>
      baseCtx({ glp1Active: true, glp1Targets: null }),
    );
    await expect(engine.buildCartRecommendations("u1", ["milk"])).rejects.toBeInstanceOf(
      ClinicalContextUnavailableError,
    );
    expect(provider.getCartRecommendations).not.toHaveBeenCalled();
  });

  it("error is marked retryable (route maps it to 503 retryable)", async () => {
    const err = new ClinicalContextUnavailableError();
    expect(err.retryable).toBe(true);
  });

  it("fails closed when the protocol envelope is unavailable", async () => {
    const provider = advisorResult(SAUCE_RESULT);
    const engine = createProductAdvisorEngineForTest(provider, async () =>
      baseCtx({ envelope: buildGuestEnvelope() }),
    );
    await expect(engine.buildCartRecommendations("u1", ["milk"])).rejects.toBeInstanceOf(
      ClinicalContextUnavailableError,
    );
    expect(provider.getCartRecommendations).not.toHaveBeenCalled();
  });

  it("proceeds normally when GLP-1 targets resolved", async () => {
    const provider = advisorResult(SAUCE_RESULT);
    const engine = createProductAdvisorEngineForTest(provider, async () =>
      baseCtx({
        glp1Active: true,
        glp1Targets: { maximumToleratedFatGrams: 15, resolvedMealCalories: 500 } as any,
        glp1RecommendationBlock: "GLP-1 BLOCK",
      }),
    );
    const res = await engine.buildCartRecommendations("u1", ["marinara sauce"]);
    expect(provider.getCartRecommendations).toHaveBeenCalled();
    expect(res.profileUsed).toContain("Cardiac Protocol");
  });
});

// ── 2 & 3. usualPick validation + dedupe ─────────────────────────────────────

describe("sanitizeUsualPicks", () => {
  it("drops a hallucinated usualPick not present in compliant saved rows", () => {
    const out = sanitizeUsualPicks(SAUCE_RESULT, baseCtx({ compliantSavedRows: [] }));
    expect(out.advice[0].usualPick).toBeUndefined();
    // recommended untouched when pick dropped
    expect(out.advice[0].recommended).toHaveLength(3);
  });

  it("drops a usualPick that was saved but filtered out for non-compliance", () => {
    const ctx = baseCtx({
      savedRows: [{ productName: "Carbone Marinara", brand: "Carbone", category: "Sauce", nutritionJson: null }],
      compliantSavedRows: [], // compliance filter removed it
    });
    const out = sanitizeUsualPicks(SAUCE_RESULT, ctx);
    expect(out.advice[0].usualPick).toBeUndefined();
  });

  it("keeps a verified usualPick and removes it from recommended", () => {
    const ctx = baseCtx({
      compliantSavedRows: [
        { productName: "Carbone Marinara Sauce", brand: "Carbone", category: "Sauce", nutritionJson: null },
      ],
    });
    const out = sanitizeUsualPicks(SAUCE_RESULT, ctx);
    expect(out.advice[0].usualPick?.brand).toBe("Carbone Marinara");
    const brands = out.advice[0].recommended.map((r) => r.brand);
    expect(brands).not.toContain("Carbone Marinara");
    expect(brands).toEqual(["Rao's Marinara", "Victoria Marinara"]);
  });

  it("matches case-insensitively and by substring in either direction", () => {
    const ctx = baseCtx({
      compliantSavedRows: [
        { productName: "carbone marinara", brand: null, category: "Sauce", nutritionJson: null },
      ],
    });
    const out = sanitizeUsualPicks(SAUCE_RESULT, ctx);
    expect(out.advice[0].usualPick?.brand).toBe("Carbone Marinara");
  });

  it("engine applies sanitization end-to-end", async () => {
    const provider = advisorResult(SAUCE_RESULT);
    const engine = createProductAdvisorEngineForTest(provider, async () => baseCtx());
    const out = await engine.buildCartRecommendations("u1", ["marinara sauce"]);
    expect(out.advice[0].usualPick).toBeUndefined(); // no compliant saved rows
  });
});

describe("ProductAdvisorEngine protocol scans", () => {
  const avoidanceContext = () =>
    baseCtx({
      envelope: {
        ...buildGuestEnvelope(),
        userId: "test-user",
        avoidances: ["peanuts"],
      },
    });

  const resultWithBrands = (...brands: string[]): CartRecommendationResult => ({
    advice: [{
      ingredient: "oats",
      category: "Grain",
      recommended: brands.map((brand, index) => ({
        brand,
        rank: (index + 1) as 1 | 2 | 3,
        grade: "A" as const,
        reason: "A good option for your profile",
      })),
      avoid: [],
    }],
    profileUsed: [],
  });

  it("filters protocol-conflicting brands while retaining valid recommendations and shape", async () => {
    const provider = advisorResult(resultWithBrands("Peanuts & Co Oats", "Plain Oats Co"));
    const engine = createProductAdvisorEngineForTest(provider, async () => avoidanceContext());

    const out = await engine.buildCartRecommendations("u1", ["oats"]);

    expect(out).toMatchObject({ profileUsed: [], advice: [{ ingredient: "oats", category: "Grain" }] });
    expect(out.advice[0].recommended.map(({ brand }) => brand)).toEqual(["Plain Oats Co"]);
  });

  it("fails closed when every provider candidate violates the resolved protocol", async () => {
    const provider = advisorResult(resultWithBrands("Peanuts & Co Oats", "Peanut Valley Oats"));
    const engine = createProductAdvisorEngineForTest(provider, async () => avoidanceContext());

    await expect(engine.buildCartRecommendations("u1", ["oats"])).rejects.toBeInstanceOf(
      WholeFoodRecommendationUnavailableError,
    );
  });
});

describe("ProductAdvisorEngine requires label evidence for high-risk protocols", () => {
  const brandOnlyRecommendation: CartRecommendationResult = {
    advice: [{
      ingredient: "oats",
      category: "Grain",
      recommended: [{
        brand: "North Valley Oats",
        rank: 1,
        grade: "A",
        reason: "A clean, safe option for your profile",
      }],
      avoid: [],
    }],
    profileUsed: [],
  };

  const protectedContexts: Array<[string, Partial<GroceryCoachContext>]> = [
    ["Alpha-gal", {
      envelope: {
        ...buildGuestEnvelope(),
        userId: "test-user",
        medicalHardLimits: ["Alpha-gal syndrome"],
      },
    }],
    ["pregnancy trimester", {
      envelope: {
        ...buildGuestEnvelope(),
        userId: "test-user",
        pregnancySupport: true,
        pregnancySupportContext: {
          active: true,
          stage: "trimester-1",
          weekOfPregnancy: 8,
          dueDate: null,
          symptoms: [],
          isBreastfeeding: false,
        },
      },
    }],
    ["food allergy", {
      envelope: {
        ...buildGuestEnvelope(),
        userId: "test-user",
        allergies: ["peanuts"],
      },
    }],
  ];

  it.each(protectedContexts)(
    "returns an explicit protocol-unavailable error for brand-only %s recommendations",
    async (_profile, overrides) => {
      const provider = advisorResult(brandOnlyRecommendation);
      const engine = createProductAdvisorEngineForTest(provider, async () => baseCtx(overrides));

      const error = await engine.buildCartRecommendations("u1", ["oats"]).catch((reason) => reason);

      expect(error).toBeInstanceOf(ProductIngredientVerificationRequiredError);
      expect(error.message).toMatch(/complete product ingredients/i);
      expect(provider.getCartRecommendations).toHaveBeenCalled();
    },
  );
});

// ── 4. Shared context string ─────────────────────────────────────────────────

describe("buildProtocolContextString", () => {
  it("includes protocol, GLP-1, macro and labeled saved-favorites blocks", () => {
    const s = buildProtocolContextString(
      baseCtx({
        glp1RecommendationBlock: "GLP-1 TARGETS: max 15g fat",
        savedGroceriesBlock: "- Carbone Marinara (Sauce)",
      }),
    );
    expect(s).toContain("PROTOCOL: cardiac");
    expect(s).toContain("GLP-1 TARGETS: max 15g fat");
    expect(s).toContain("MACROS: 1800 kcal");
    expect(s).toContain("=== SAVED GROCERY FAVORITES");
    expect(s).toContain("- Carbone Marinara (Sauce)");
  });

  it("falls back to a safe default when no context exists", () => {
    const s = buildProtocolContextString(
      baseCtx({ protocolContext: "", macroContext: "" }),
    );
    expect(s).toMatch(/No specific dietary or medical constraints/);
  });
});

describe("Find a Product category preservation and evidence integrity", () => {
  const recommendationFor = (ingredient: string): CartRecommendationResult => ({
    advice: [{
      ingredient,
      category: "Snack",
      recommended: [{
        brand: `Example ${ingredient}`,
        rank: 1,
        grade: "A",
        reason: "A simpler option within the requested category",
      }],
      avoid: [],
    }],
    profileUsed: ["Vegan Diet"],
  });

  it.each(["potato chips", "packaged cookies"])(
    "keeps %s candidates instead of treating the category as prohibited",
    (ingredient) => {
      const out = applyFindProductEvidencePolicy(
        recommendationFor(ingredient),
        "Dietary requirements: vegan",
      );
      expect(out.advice).toHaveLength(1);
      expect(out.advice[0].recommended).toHaveLength(1);
      expect(out.advice[0].recommended[0]).toMatchObject({
        evidenceStatus: "unverified",
      });
    },
  );

  it("does not represent a by-name recommendation as verified product evidence", () => {
    const out = applyFindProductEvidencePolicy(
      recommendationFor("potato chips"),
      "Dietary requirements: vegan",
    );
    const result = out.advice[0].recommended[0];
    expect(result.evidenceStatus).toBe("unverified");
    expect(result.verificationMessage).toMatch(/Scan the package/i);
    expect(result.wholeFoodNote).toMatch(/processed category/i);
  });
});
