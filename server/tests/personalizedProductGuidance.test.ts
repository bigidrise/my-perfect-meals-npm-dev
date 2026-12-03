jest.mock("../db", () => { throw new Error("Database access forbidden in guidance regressions"); });
jest.mock("../utils/openaiSafe", () => ({ openai: {}, chatJson: jest.fn() }));
jest.mock("../services/protocolEnvelope", () => ({
  loadUserProtocolEnvelope: jest.fn(), scanGeneratedOutput: jest.fn(() => ({ passed: true })),
}));
jest.mock("../services/groceryChoiceMemory", () => ({
  ...jest.requireActual("../services/groceryChoiceMemory"), developmentGroceryChoiceStore: jest.fn(async () => null),
}));
jest.mock("../services/productDiscovery/catalogShoppingOptionsDevelopment", () => ({
  catalogShoppingOptionsDevelopment: jest.fn(),
}));

import { analyzeProductByName, type IngredientScanResult } from "../services/ingredientScanService";
import { chatJson } from "../utils/openaiSafe";
import { loadUserProtocolEnvelope, scanGeneratedOutput } from "../services/protocolEnvelope";
import { catalogShoppingOptionsDevelopment } from "../services/productDiscovery/catalogShoppingOptionsDevelopment";
import { verifyDevelopmentScanResult } from "../services/productDiscovery/developmentGroceryVerification";
import { assertSupportedProductMedicalClaims } from "../services/productMedicalClaimPolicy";

const baseProfile = {
  userId: "synthetic-guidance", dietaryIdentity: [], allergies: [], medicalHardLimits: [],
  medicalOptimization: [], conditionGuidanceBlocks: [], preferences: [], avoidances: [],
  providerInterventions: [], procedural: { forbiddenInstructions: [] }, goalType: "maintain",
};
const response = {
  alignmentGrade: "", verdictLevel: "caution", verdict: "Compare the ingredient list with your dietary preferences.",
  overallSummary: "Use the serving size to plan this food within your meals. Compare protein and fiber for your stated goals.",
  whatMattersMost: ["Compare protein for your training goal.", "Check ingredients against your dietary preferences."],
  betterAlternatives: [], profileFactorsUsed: ["Nutrition goal"], ingredientConsiderations: [],
};
const categories = ["peanut butter", "salad dressing", "yogurt", "cheese", "pasta sauce", "olive oil"];
const profiles = [
  ["general", {}],
  ["performance", { fitnessGoal: "muscle_gain" }],
  ["metabolic recovery", { medicalOptimization: ["Metabolic recovery"] }],
  ["hormone optimization", { medicalOptimization: ["Hormone optimization", "Testosterone replacement therapy"] }],
  ["combined", { fitnessGoal: "muscle_gain", medicalOptimization: ["Metabolic recovery", "Hormone optimization"] }],
] as const;

beforeEach(() => {
  jest.clearAllMocks();
  (loadUserProtocolEnvelope as jest.Mock).mockResolvedValue(baseProfile);
  (scanGeneratedOutput as jest.Mock).mockReturnValue({ passed: true });
  (catalogShoppingOptionsDevelopment as jest.Mock).mockResolvedValue({ catalogMatches: [], catalogSearchAvailable: true });
  (chatJson as jest.Mock).mockResolvedValue(response);
});

test.each(profiles)("%s profile receives useful category guidance independently of exact catalog evidence", async (_name, extra) => {
  const previous = process.env.NODE_ENV;
  try {
    process.env.NODE_ENV = "development";
    (loadUserProtocolEnvelope as jest.Mock).mockResolvedValue({ ...baseProfile, ...extra });
    for (const query of categories) {
      for (let repeat = 0; repeat < 2; repeat++) {
        const result = await analyzeProductByName(query, baseProfile.userId, { memoryStore: null });
        expect(result.fallbackUsed).toBe(false);
        expect(result.gradeUnavailable).toBe(true);
        expect(result.overallSummary).toBe(response.overallSummary);
        expect(result.categoryGuidance).toBe(true);
        expect(result.whatMattersMost).toEqual(response.whatMattersMost);
        expect(result.educationalFooter).toMatch(/category guidance is not allergy/);
      }
    }
    const prompt = (chatJson as jest.Mock).mock.calls[0][0];
    expect(prompt.system).not.toContain("PERSONALIZE EVERY SENTENCE");
    expect(prompt.system).not.toContain("EXPLAIN THE SPECIFIC CONFLICT");
    expect(prompt.system).not.toContain("480mg");
    expect(prompt.system).toContain("An absent category grade is a successful analysis");
    expect(prompt.system).toContain("Return fewer or none rather than inventing options");
    if ("medicalOptimization" in extra) expect(prompt.user).toContain(extra.medicalOptimization[0]);
  } finally { process.env.NODE_ENV = previous; }
});

test("the existing medical validator is still applied to both generated responses", async () => {
  (chatJson as jest.Mock).mockResolvedValue({ ...response, verdict: "Avoid soy because of testosterone therapy." });
  const result = await analyzeProductByName("peanut butter", baseProfile.userId, { memoryStore: null });
  expect(chatJson).toHaveBeenCalledTimes(2);
  expect(result.fallbackUsed).toBe(true);
  expect(result.failureReason).toBe("unsupported_medical_claim");
  expect(JSON.stringify(result)).not.toContain("Avoid soy");
  expect(() => assertSupportedProductMedicalClaims({ verdict: "TRT makes peanut butter unsafe." })).toThrow();
});

test("controlled regeneration can restore a category analysis without a grade", async () => {
  const prior = process.env.NODE_ENV;
  try {
    process.env.NODE_ENV = "development";
    (chatJson as jest.Mock)
      .mockResolvedValueOnce({ ...response, verdict: "Avoid soy because of testosterone therapy." })
      .mockResolvedValueOnce(response);
    const result = await analyzeProductByName("peanut butter", baseProfile.userId, { memoryStore: null });
    expect(chatJson).toHaveBeenCalledTimes(2);
    expect(result.fallbackUsed).toBe(false);
    expect(result.gradeUnavailable).toBe(true);
    expect(result.overallSummary).toBe(response.overallSummary);
  } finally { process.env.NODE_ENV = prior; }
});

test("current profile failure and known conflicts cannot retain category guidance", async () => {
  const raw = { ...response, categoryGuidance: true, analysisMethod: "by_name", fallbackUsed: false,
    gradeUnavailable: true, productName: "peanut butter", extractedIngredients: [], ocrConfidenceLow: false } as unknown as IngredientScanResult;
  const lookup = async () => ({ catalogMatches: [], catalogSearchAvailable: true }) as any;
  const missing = await verifyDevelopmentScanResult(baseProfile.userId, raw, null, lookup);
  expect(missing.overallSummary).not.toBe(response.overallSummary);
  (scanGeneratedOutput as jest.Mock).mockReturnValue({ passed: false });
  const conflict = await verifyDevelopmentScanResult(baseProfile.userId, raw, baseProfile as any, lookup);
  expect(conflict.verdictLevel).toBe("skip");
  expect(conflict.overallSummary).not.toBe(response.overallSummary);
});

test("category education cannot restore positive compatibility cards without exact evidence", async () => {
  const raw = { ...response, categoryGuidance: true, analysisMethod: "by_name", fallbackUsed: false,
    gradeUnavailable: true, productName: "peanut butter", extractedIngredients: [], ocrConfidenceLow: false,
    scoreCards: Object.fromEntries(["kids", "adults", "diet", "fitnessGoal"].map(key =>
      [key, { verdict: "yes", reason: "Unsupported package clearance" }])),
    betterFor: ["Unverified compatibility"], outcomeCards: [{ label: "Unverified", status: "success" }],
  } as unknown as IngredientScanResult;
  const lookup = async () => ({ catalogMatches: [], catalogSearchAvailable: true }) as any;
  const result = await verifyDevelopmentScanResult(baseProfile.userId, raw, baseProfile as any, lookup);
  expect(result.overallSummary).toBe(response.overallSummary);
  expect(Object.values(result.scoreCards).every(card => card.verdict === "neutral")).toBe(true);
  expect(result.betterFor).toEqual([]);
  expect(result.outcomeCards).toEqual([]);
  expect(result.gradeUnavailable).toBe(true);
});

test.each([
  ["peanut allergy", { allergies: ["peanut"] }],
  ["vegan dietary restriction", { dietaryIdentity: ["vegan"] }],
])("%s remains authoritative in the analysis request", async (_name, extra) => {
  (loadUserProtocolEnvelope as jest.Mock).mockResolvedValue({ ...baseProfile, ...extra });
  (chatJson as jest.Mock).mockResolvedValue({ ...response, verdictLevel: "skip", verdict: "Do not use a product that conflicts with the supplied restriction." });
  const result = await analyzeProductByName("peanut butter", baseProfile.userId, { memoryStore: null });
  expect(result.verdictLevel).toBe("skip");
  expect((chatJson as jest.Mock).mock.calls[0][0].user).toContain(Object.values(extra)[0][0]);
});
