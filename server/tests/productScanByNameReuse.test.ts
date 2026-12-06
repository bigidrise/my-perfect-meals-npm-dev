// All profile and paid-provider dependencies are isolated before loading the service.
jest.mock("../db", () => { throw new Error("Shared database forbidden in generation contract tests"); });
jest.mock("../utils/openaiSafe", () => ({ openai: {}, chatJson: jest.fn() }));
jest.mock("../services/protocolEnvelope", () => ({ loadUserProtocolEnvelope: jest.fn() }));
jest.mock("../services/ingredientIntelligence", () => ({ scanTextForHighRiskIngredients: jest.fn() }));
// These generation contracts do not supply catalog records. Actual catalog
// safety is covered by groceryScanReliabilityC2 and runtime-parity suites;
// delegation to final verification is asserted below in every runtime.
jest.mock("../services/productDiscovery/developmentGroceryVerification", () => ({
  ...jest.requireActual("../services/productDiscovery/developmentGroceryVerification"),
  verifiedGroceryCatalog: jest.fn(),
  verifyDevelopmentScanResult: jest.fn(),
}));
jest.mock("../services/groceryChoiceMemory", () => ({
  ...jest.requireActual("../services/groceryChoiceMemory"),
  developmentGroceryChoiceStore: jest.fn(async () => null),
}));

import { chatJson } from "../utils/openaiSafe";
import { loadUserProtocolEnvelope } from "../services/protocolEnvelope";
import { analyzeProductByName, analyzeFullProduct, analyzeIngredientContent } from "../services/ingredientScanService";
import { verifiedGroceryCatalog, verifyDevelopmentScanResult } from "../services/productDiscovery/developmentGroceryVerification";
import { scanTextForHighRiskIngredients } from "../services/ingredientIntelligence";

test("by-name service fails closed on a fabricated soy/TRT restriction without mutating historical results", async () => {
  (loadUserProtocolEnvelope as jest.Mock).mockResolvedValue(profile());
  (chatJson as jest.Mock).mockResolvedValue(analysis({
    verdict: "Avoid soy sauce during testosterone replacement therapy due to phytoestrogens.",
  }));
  const result = await analyzeProductByName("Soy sauce", "synthetic-shopper");
  expect(result.fallbackUsed).toBe(true);
  expect(result.whatMattersMost).toEqual([]);
  expect(result.verdict).not.toMatch(/phytoestrogen/i);
});

const profile = (extra: Record<string, unknown> = {}) => ({
  userId: "synthetic-shopper", dietaryIdentity: ["vegan"], allergies: [],
  medicalHardLimits: [], medicalOptimization: [], conditionGuidanceBlocks: [],
  avoidances: [], procedural: { forbiddenInstructions: [] }, goalType: "maintain",
  ...extra,
});
const analysis = (extra: Record<string, unknown> = {}) => ({
  alignmentGrade: "A", verdictLevel: "buy", verdict: "A nutrition option to consider.",
  overallSummary: "Compare the current sodium and serving size for your goals.",
  betterAlternatives: [
    { category: "Example Tomato Sauce", whyBetter: ["Compare added sugar."], targetCriteria: "Check current ingredients." },
    { category: "Example Marinara", whyBetter: ["Compare sodium."], targetCriteria: "Check serving size." },
  ],
  ingredientConsiderations: [], profileFactorsUsed: ["Vegan diet"],
  ...extra,
});

beforeEach(() => {
  jest.clearAllMocks();
  (verifiedGroceryCatalog as jest.Mock).mockResolvedValue({ products: [] });
  (verifyDevelopmentScanResult as jest.Mock).mockImplementation(async (_userId, result) => result);
  (scanTextForHighRiskIngredients as jest.Mock).mockReturnValue([]);
  (loadUserProtocolEnvelope as jest.Mock).mockResolvedValue(profile());
  (chatJson as jest.Mock).mockResolvedValue(analysis());
});

test("existing by-name analysis uses the current subject's profile and supports a category request", async () => {
  const result = await analyzeProductByName("I'm looking for spaghetti sauce.", "synthetic-shopper");
  expect(loadUserProtocolEnvelope).toHaveBeenCalledWith("synthetic-shopper");
  const request = (chatJson as jest.Mock).mock.calls[0][0];
  expect(request.user).toContain("I'm looking for spaghetti sauce.");
  expect(request.user).toMatch(/vegan/i);
  expect(request.system).toContain("Return fewer or none rather than inventing options");
  expect(request.system).not.toContain('Do NOT use "may contain" or "check the label"');
  expect(request.model).toBe("gpt-4o");
  expect(result.betterAlternatives).toHaveLength(2);
  expect(result.analysisProfile).toContain("Vegan diet");
  expect(result.educationalFooter).toMatch(/not a verified label scan/i);
  expect(result.extractedIngredients).toEqual([]);
  expect(result.fallbackUsed).toBe(false);
});

test.each([
  ["allergy", { allergies: ["peanut"] }],
  ["Alpha-Gal", { alphaGalContext: { active: true } }],
  ["pregnancy", { pregnancySupportContext: { active: true, stage: "trimester-2" } }],
])("%s receives qualified guidance, never unconditional safety clearance", async (_name, extra) => {
  (loadUserProtocolEnvelope as jest.Mock).mockResolvedValue(profile(extra));
  const result = await analyzeProductByName("spaghetti sauce", "synthetic-shopper");
  expect(result.betterAlternatives).toHaveLength(2);
  expect(result.verdictLevel).toBe("caution");
  expect(result.verdict).toMatch(/consideration only/i);
  expect(result.ingredientConsiderations[0]).toMatch(/Do not consume until/);
  expect(result.educationalFooter).toMatch(/not allergy or medical safety clearance/);
});

test("retains a skip verdict rather than upgrading a conflict to a suggestion", async () => {
  (loadUserProtocolEnvelope as jest.Mock).mockResolvedValue(profile({ allergies: ["milk"] }));
  (chatJson as jest.Mock).mockResolvedValue(analysis({ verdictLevel: "skip", verdict: "Known milk conflict." }));
  const result = await analyzeProductByName("cheese sauce", "synthetic-shopper");
  expect(result.verdictLevel).toBe("skip");
  expect(result.verdict).toBe("Known milk conflict.");
});

test("unsupported grades do not reject useful guidance or fabricate extra options", async () => {
  (chatJson as jest.Mock).mockResolvedValue(analysis({ alignmentGrade: "", betterAlternatives: [] }));
  const result = await analyzeProductByName("spaghetti sauce", "synthetic-shopper");
  expect(result.gradeUnavailable).toBe(true);
  expect(result.betterAlternatives).toEqual([]);
  expect(result.fallbackUsed).toBe(false);
});

test("unavailable profile does not become an unrestricted shopper", async () => {
  (loadUserProtocolEnvelope as jest.Mock).mockResolvedValue(null);
  await expect(analyzeProductByName("spaghetti sauce", "synthetic-shopper")).rejects.toThrow(/profile.*unavailable/i);
  expect(chatJson).not.toHaveBeenCalled();
});

test("provider failure remains a retryable analysis failure, not made-up guidance", async () => {
  (chatJson as jest.Mock).mockRejectedValue(new Error("offline"));
  const result = await analyzeProductByName("spaghetti sauce", "synthetic-shopper");
  expect(result.fallbackUsed).toBe(true);
  expect(result.betterAlternatives).toEqual([]);
});

test("photo-based full-product analysis retains label authority and existing medical safeguards", async () => {
  await analyzeFullProduct("Example sauce", "Tomatoes, water, salt", "synthetic-shopper");
  const request = (chatJson as jest.Mock).mock.calls[0][0];
  expect(request.system).toContain("MEDICAL AUTHORITY:");
  expect(request.system).toContain("Use only applicable supplied rules.");
  expect(request.system).toContain("Given a specific branded product name");
  expect(request.user).toContain("Tomatoes, water, salt");
  expect(request.user).toContain("Example sauce");
  expect(request.user).toMatch(/vegan/i);
});

test.each([
  ["development", undefined], ["production", undefined],
  ["development", "1"], ["production", "1"],
])("human scans delegate final verification in %s / %s", async (runtime, deployment) => {
  for (const method of ["by_name", "by_label", "full_product"] as const) {
    const environment = process.env.NODE_ENV;
    const originalDeployment = process.env.REPLIT_DEPLOYMENT;
    const verification = await import("../services/productDiscovery/developmentGroceryVerification");
    const catalogSpy = jest.spyOn(verification, "verifiedGroceryCatalog").mockResolvedValue({ products: [] } as any);
    const marker = { ...analysis(), productName: "Verified synthetic result", betterAlternatives: [] };
    const spy = jest.spyOn(verification, "verifyDevelopmentScanResult").mockResolvedValue(marker as any);
    try {
      process.env.NODE_ENV = runtime;
      if (deployment === undefined) delete process.env.REPLIT_DEPLOYMENT;
      else process.env.REPLIT_DEPLOYMENT = deployment;
      const result = method === "by_name"
        ? await analyzeProductByName("Example sauce", "synthetic-shopper", { memoryStore: null })
        : method === "full_product"
          ? await analyzeFullProduct("Example sauce", "Tomatoes, water", "synthetic-shopper")
          : await analyzeIngredientContent("synthetic-shopper", { rawText: "Tomatoes, water" });
      expect(result).toBe(marker);
      if (method === "by_name") {
        expect(spy).toHaveBeenCalledWith("synthetic-shopper", expect.any(Object), expect.objectContaining({ userId: "synthetic-shopper" }), undefined, "Example sauce");
      } else {
        expect(spy).toHaveBeenCalledWith("synthetic-shopper", expect.any(Object), expect.objectContaining({ userId: "synthetic-shopper" }));
      }
    } finally {
      process.env.NODE_ENV = environment;
      if (originalDeployment === undefined) delete process.env.REPLIT_DEPLOYMENT;
      else process.env.REPLIT_DEPLOYMENT = originalDeployment;
      spy.mockRestore();
      catalogSpy.mockRestore();
    }
  }
});

test("valid initial analysis requires only one AI request", async () => {
  const result = await analyzeProductByName("Example sauce", "synthetic-shopper");
  expect(chatJson).toHaveBeenCalledTimes(1);
  expect(result.fallbackUsed).toBe(false);
});

test.each(["development", "production"])("companion scans never acquire human catalog/profile authority in %s", async environment => {
  const previousEnvironment = process.env.NODE_ENV;
  try {
    process.env.NODE_ENV = environment;
    await analyzeIngredientContent("synthetic-shopper", { rawText: "Oats, water, salt, oil" }, "COMPANION_ONLY");
    expect(loadUserProtocolEnvelope).not.toHaveBeenCalled();
    expect(verifiedGroceryCatalog).not.toHaveBeenCalled();
    expect(verifyDevelopmentScanResult).not.toHaveBeenCalled();
  } finally {
    if (previousEnvironment === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previousEnvironment;
  }
});

test("unsupported medical claim triggers one validated regeneration", async () => {
  (chatJson as jest.Mock)
    .mockResolvedValueOnce(analysis({
      verdict: "Avoid soy sauce during TRT."
    }))
    .mockResolvedValueOnce(analysis({
      verdict: "Compare sodium and serving size."
    }));

  const result = await analyzeProductByName("Soy sauce", "synthetic-shopper");
  expect(chatJson).toHaveBeenCalledTimes(2);
  expect(result.fallbackUsed).toBe(false);
  expect(result.verdict).not.toMatch(/avoid soy/i);
  const retry = (chatJson as jest.Mock).mock.calls[1][0];
  expect(retry.user).toContain("REGENERATION REQUIRED:");
  expect(retry.user).toMatch(/vegan/i);
  expect(retry.user).toContain("Soy sauce");
  expect(retry.temperature).toBe(0.1);
  expect(retry.maxRetries).toBe(0);
});

test("two unsupported responses fail safely without further regeneration", async () => {
  (chatJson as jest.Mock).mockResolvedValue(analysis({
    verdict: "Avoid soy sauce during TRT."
  }));
  const result = await analyzeProductByName("Soy sauce", "synthetic-shopper");
  expect(chatJson).toHaveBeenCalledTimes(2);
  expect(result.fallbackUsed).toBe(true);
  expect(result.failureReason).toBe("unsupported_medical_claim");
  expect(result.betterAlternatives).toEqual([]);
});

test("provider errors do not trigger medical claim regeneration", async () => {
  (chatJson as jest.Mock).mockRejectedValue(new Error("offline"));
  const result = await analyzeProductByName("Example sauce", "synthetic-shopper");
  expect(chatJson).toHaveBeenCalledTimes(1);
  expect(result.fallbackUsed).toBe(true);
});


describe("shared shopping by-name workflow", () => {
  test.each(["development", "production"])(
    "preserves shopping context and final verification in %s",
    async runtime => {
      const previous = process.env.NODE_ENV;
      const ingredient = {
        originalName: "spaghetti sauce",
        requirements: [],
      };
      const capture = jest.fn();

      try {
        process.env.NODE_ENV = runtime;

        await analyzeProductByName(
          ingredient.originalName,
          "synthetic-shopper",
          {
            ingredient,
            shoppingIngredient: ingredient,
            onVerifiedCatalog: capture,
            memoryStore: null,
          }
        );

        expect(verifiedGroceryCatalog).toHaveBeenCalledTimes(1);
        expect(verifiedGroceryCatalog).toHaveBeenCalledWith(
          "synthetic-shopper",
          ingredient.originalName,
          undefined,
          undefined,
          undefined,
          ingredient
        );

        expect(verifyDevelopmentScanResult).toHaveBeenCalledTimes(1);
        expect(verifyDevelopmentScanResult).toHaveBeenCalledWith(
          "synthetic-shopper",
          expect.any(Object),
          expect.objectContaining({ userId: "synthetic-shopper" }),
          undefined,
          ingredient.originalName,
          undefined,
          ingredient,
          capture
        );

        expect(chatJson).toHaveBeenCalledTimes(1);
      } finally {
        if (previous === undefined) delete process.env.NODE_ENV;
        else process.env.NODE_ENV = previous;
      }
    }
  );
});


describe("Shopping profile authority failures", () => {
  const ingredient = {
    originalName: "spaghetti sauce",
    requirements: [],
  };

  test.each([null, profile({ userId: "guest" })])(
    "unavailable initial profile prevents Shopping analysis: %j",
    async unavailable => {
      (loadUserProtocolEnvelope as jest.Mock)
        .mockResolvedValue(unavailable);

      const capture = jest.fn();

      await expect(analyzeProductByName(
        ingredient.originalName,
        "synthetic-shopper",
        {
          ingredient,
          shoppingIngredient: ingredient,
          memoryStore: null,
          onVerifiedCatalog: capture,
        }
      )).rejects.toMatchObject({
        name: "ProductSubjectContextUnavailableError",
      });

      expect(chatJson).not.toHaveBeenCalled();
      expect(verifyDevelopmentScanResult).not.toHaveBeenCalled();
      expect(capture).not.toHaveBeenCalled();
    }
  );

  test.each([
    null,
    profile({ userId: "guest" }),
    profile({ userId: "different-shopper" }),
  ])(
    "unavailable or mismatched final profile blocks Shopping verification: %j",
    async unavailable => {
      (loadUserProtocolEnvelope as jest.Mock)
        .mockResolvedValueOnce(profile())
        .mockResolvedValue(unavailable);

      const capture = jest.fn();

      await expect(analyzeProductByName(
        ingredient.originalName,
        "synthetic-shopper",
        {
          ingredient,
          shoppingIngredient: ingredient,
          memoryStore: null,
          onVerifiedCatalog: capture,
        }
      )).rejects.toMatchObject({
        name: "ProductSubjectContextUnavailableError",
      });

      expect(chatJson).toHaveBeenCalledTimes(1);
      expect(verifyDevelopmentScanResult).not.toHaveBeenCalled();
      expect(capture).not.toHaveBeenCalled();
    }
  );
});
