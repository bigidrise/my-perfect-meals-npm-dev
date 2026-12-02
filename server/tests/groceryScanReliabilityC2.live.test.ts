/**
 * Opt-in real USDA/OFF + AI check. Synthetic unrestricted subject, no database,
 * shopping writes or authentication bypass. This is NOT an authenticated UI test.
 */
jest.mock("../db", () => { throw new Error("Database access forbidden in Phase C2 live provider check"); });
jest.mock("../services/protocolEnvelope", () => ({
  loadUserProtocolEnvelope: async () => ({
    userId: "synthetic-c2-live", dietaryIdentity: [], allergies: [], medicalHardLimits: [],
    medicalOptimization: [], conditionGuidanceBlocks: [], preferences: [], avoidances: [],
    providerInterventions: [], procedural: { forbiddenInstructions: [] }, goalType: "maintain",
  }),
  scanGeneratedOutput: () => ({ passed: true }),
}));
jest.mock("../services/groceryChoiceMemory", () => ({
  ...jest.requireActual("../services/groceryChoiceMemory"),
  developmentGroceryChoiceStore: async () => null,
}));
jest.mock("../services/productDiscovery/catalogProductInterpretation", () => ({
  interpretCatalogProduct() { throw new Error("Unrequested catalog interpretation forbidden"); },
}));
jest.mock("../services/productDiscovery/catalogShoppingOptionsDevelopment", () => {
  const actual = jest.requireActual("../services/productDiscovery/catalogShoppingOptionsDevelopment");
  return {
    ...actual,
    catalogShoppingOptionsDevelopment: (userId: string, ingredient: unknown) =>
      actual.catalogShoppingOptionsDevelopment(userId, ingredient, {
        sources: {
          resolveFoodContext: async () => ({
            actorUserId: userId, subjectUserId: userId, status: "resolved", internalFingerprint: "synthetic-c2-live",
            diet: { stored: [], source: "profile" },
            safety: { allergies: [], avoidedFoods: [], dislikedFoods: [], glp1MealAuthorityActive: false },
            nutrition: null, gaps: [],
          }),
          loadEnvelope: async () => ({
            userId, dietaryIdentity: [], allergies: [], medicalHardLimits: [], medicalOptimization: [],
            conditionGuidanceBlocks: [], preferences: [], providerInterventions: [],
          }),
          activeHouseholdProfileId: async () => null,
        },
      }),
  };
});

import { analyzeProductByName } from "../services/ingredientScanService";
import { verifiedGroceryCatalog } from "../services/productDiscovery/developmentGroceryVerification";

const live = process.env.PHASE_C2_LIVE_CHECK === "1" ? test : test.skip;
let exactName: string | undefined;

live.each(["salad dressing", "cheese", "peanut butter", "yogurt", "pasta sauce", "olive oil"])(
  "real provider and AI category pipeline: %s", async query => {
    const prior = process.env.NODE_ENV;
    process.env.NODE_ENV = "development";
    const started = Date.now();
    try {
      const result = await analyzeProductByName(query, "synthetic-c2-live", { memoryStore: null });
      console.log("PHASE_C2_LIVE", JSON.stringify({
        query, durationMs: Date.now() - started, analysisFallback: result.fallbackUsed,
        failureReason: result.failureReason ?? null, gradeUnavailable: result.gradeUnavailable,
        options: result.betterAlternatives.map(item => ({ name: item.category, status: item.evidenceStatus })),
      }));
      expect(result.gradeUnavailable).toBe(true);
      expect(result.betterAlternatives.length).toBeGreaterThan(0);
      expect(result.betterAlternatives.length).toBeLessThanOrEqual(3);
      if (query === "salad dressing") {
        const catalog = await verifiedGroceryCatalog("synthetic-c2-live", query);
        const item = catalog.products[0];
        if (item) exactName = item.name.toLowerCase().startsWith(item.brand.toLowerCase())
          ? item.name : `${item.brand} ${item.name}`;
      }
    } finally { process.env.NODE_ENV = prior; }
  }, 120_000,
);

live("real exact-product nutritional grade is separate from compatibility", async () => {
  const prior = process.env.NODE_ENV;
  process.env.NODE_ENV = "development";
  const started = Date.now();
  try {
    if (!exactName) {
      const catalog = await verifiedGroceryCatalog("synthetic-c2-live", "salad dressing");
      const item = catalog.products[0];
      if (item) exactName = item.name.toLowerCase().startsWith(item.brand.toLowerCase())
        ? item.name : `${item.brand} ${item.name}`;
    }
    expect(exactName).toBeDefined();
    const result = await analyzeProductByName(exactName!, "synthetic-c2-live", { memoryStore: null });
    console.log("PHASE_C2_LIVE_EXACT", JSON.stringify({
      durationMs: Date.now() - started, analysisFallback: result.fallbackUsed,
      gradeUnavailable: result.gradeUnavailable,
      grade: result.gradeUnavailable ? null : result.alignmentGrade,
      options: result.betterAlternatives.length,
    }));
    // A provider/model can decline a grade; that must never be turned into B.
    if (!result.gradeUnavailable) {
      expect(result.nutritionEvidenceProductKey).toBeTruthy();
      expect(result.nutritionEvidenceFingerprint).toMatch(/^[a-f0-9]{64}$/);
    }
    expect(result.betterAlternatives.length).toBeGreaterThan(0);
  } finally { process.env.NODE_ENV = prior; }
}, 120_000);

live("real known-USDA named product receives evidence-supported grading", async () => {
  const prior = process.env.NODE_ENV;
  process.env.NODE_ENV = "development";
  const started = Date.now();
  try {
    const result = await analyzeProductByName("KROGER OLIVE OIL", "synthetic-c2-live", { memoryStore: null });
    console.log("PHASE_C2_LIVE_USDA_EXACT", JSON.stringify({
      durationMs: Date.now() - started, analysisFallback: result.fallbackUsed,
      gradeUnavailable: result.gradeUnavailable,
      grade: result.gradeUnavailable ? null : result.alignmentGrade,
      options: result.betterAlternatives.length,
    }));
    expect(result.gradeUnavailable).toBe(false);
    expect(result.nutritionEvidenceProductKey).toBeTruthy();
    expect(result.nutritionEvidenceFingerprint).toMatch(/^[a-f0-9]{64}$/);
  } finally { process.env.NODE_ENV = prior; }
}, 120_000);
