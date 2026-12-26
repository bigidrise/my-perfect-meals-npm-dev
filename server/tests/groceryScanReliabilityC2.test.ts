jest.mock("../db", () => { throw new Error("Database access forbidden in Phase C2 regressions"); });
jest.mock("../utils/openaiSafe", () => ({ openai: {}, chatJson: jest.fn() }));
jest.mock("../services/protocolEnvelope", () => ({
  loadUserProtocolEnvelope: jest.fn(),
  scanGeneratedOutput: jest.fn(() => ({ passed: true })),
}));
jest.mock("../services/groceryChoiceMemory", () => ({
  ...jest.requireActual("../services/groceryChoiceMemory"),
  developmentGroceryChoiceStore: jest.fn(async () => null),
}));
jest.mock("../services/productDiscovery/catalogShoppingOptionsDevelopment", () => ({
  ...jest.requireActual("../services/productDiscovery/catalogShoppingOptionsDevelopment"),
  catalogShoppingOptionsDevelopment: jest.fn(),
}));

import { analyzeProductByName, type IngredientScanResult } from "../services/ingredientScanService";
import { chatJson } from "../utils/openaiSafe";
import { loadUserProtocolEnvelope, scanGeneratedOutput } from "../services/protocolEnvelope";
import { catalogShoppingOptionsDevelopment } from "../services/productDiscovery/catalogShoppingOptionsDevelopment";
import { shoppingCatalogPreservesIntent } from "../services/productDiscovery/shoppingCatalogIntent";
import { exactNutritionalProduct, nutritionalEvidenceFingerprint, verifyDevelopmentScanResult, verifiedGroceryCatalog } from "../services/productDiscovery/developmentGroceryVerification";
import { scannedNutritionReference } from "../services/productDiscovery/productScanResearch";

// A readable ingredient list alone cannot support a nutritional grade.
const capturedLabelNutrition = () => {
  const rows = [
    { nutrient: "calories", value: 100, unit: "kcal", text: "Calories 100kcal" },
    { nutrient: "protein", value: 0, unit: "g", text: "Protein 0g" },
    { nutrient: "carbs", value: 3, unit: "g", text: "Carbohydrates 3g" },
    { nutrient: "fat", value: 10, unit: "g", text: "Fat 10g" },
    { nutrient: "sodium", value: 100, unit: "mg", text: "Sodium 100mg" },
  ];
  return scannedNutritionReference("Example Salad Dressing", ["Oil", "vinegar", "salt"], {
    text: `Per 100g\n${rows.map(row => row.text).join("\n")}`, basis: "per_100g", rows,
  }, "high", new Date().toISOString());
};

const envelope = {
  userId: "synthetic-c2", dietaryIdentity: [], allergies: [], medicalHardLimits: [],
  medicalOptimization: [], conditionGuidanceBlocks: [], preferences: [], avoidances: [],
  providerInterventions: [], procedural: { forbiddenInstructions: [] },
};
const product = {
  name: "Salad Dressing", brand: "Example", productKey: "example-dressing",
  ingredients: "Oil, vinegar, salt", nutrition: [{ statement: "Sodium: 100 mg per 100g", source: "USDA" }],
  source: "USDA FoodData Central", serving: "15 g", shoppingDisplay: "label_review",
  shoppingReference: { product: { selectionKind: "unverified_shopping_reference" } },
  evidenceStatus: "needs_verification", needsProfileReview: true, policyUnresolved: true,
};
const analysis = (extra: Partial<IngredientScanResult> = {}): IngredientScanResult => ({
  alignmentGrade: "B", verdict: "Compare the sodium and serving size.", verdictLevel: "caution",
  overallSummary: "The listed sodium and serving size are relevant to your goals.",
  scoreCards: {} as any, outcomeCards: [], analysisProfile: [], betterAlternatives: [],
  ingredientDecoder: [], ingredientConsiderations: [], mayNotAlignWith: [], betterFor: [],
  householdNotes: [], educationalFooter: "", extractedIngredients: [], highRiskFindings: [],
  ocrConfidenceLow: false, fallbackUsed: false, productName: "Example Salad Dressing",
  isFrontLabel: false, productNameMissing: false, analysisMethod: "by_name",
  profileFactorsUsed: [], whatMattersMost: [], ...extra,
});
const catalog = (products: unknown[] = [product]) => ({
  catalogMatches: products, catalogSearchAvailable: true,
});
const lookup = async () => catalog() as any;

beforeEach(() => {
  jest.clearAllMocks();
  (loadUserProtocolEnvelope as jest.Mock).mockResolvedValue(envelope);
  (scanGeneratedOutput as jest.Mock).mockReturnValue({ passed: true });
  (catalogShoppingOptionsDevelopment as jest.Mock).mockResolvedValue(catalog());
  (chatJson as jest.Mock).mockResolvedValue(analysis());
});

test("rejected AI claims do not discard supported catalog references or fabricate a grade", async () => {
  const result = await verifyDevelopmentScanResult("synthetic-c2", analysis({
    fallbackUsed: true, gradeUnavailable: true, ocrConfidenceLow: true,
  }), envelope as any, lookup);
  expect(result.catalogBackedAlternatives).toBe(true);
  expect(result.betterAlternatives).toHaveLength(1);
  expect(result.betterAlternatives[0].evidenceStatus).toBe("needs_verification");
  expect(result.gradeUnavailable).toBe(true);
  expect(result.ocrConfidenceLow).toBe(false);
  expect(result.overallSummary).toMatch(/Personalized analysis is unavailable/);
});

test.each(["salad dressing", "cheese", "peanut butter", "yogurt", "pasta sauce", "olive oil"])(
  "category %s cannot inherit the nutritional grade of an alternative", async query => {
    const result = await verifyDevelopmentScanResult("synthetic-c2", analysis({
      productName: query, nutritionEvidenceProductKey: product.productKey,
    }), envelope as any, lookup);
    // A category cannot earn a grade even if it exactly matches the generic
    // name on one branded record.
    expect(exactNutritionalProduct(query, [{ ...product, name: `Original ${query}` }] as any)).toBeUndefined();
    expect(result.gradeUnavailable).toBe(true);
  },
);

test("an exact product grade requires the evidence to have been supplied to generation", async () => {
  const without = await verifyDevelopmentScanResult("synthetic-c2", analysis(), envelope as any, lookup);
  expect(without.gradeUnavailable).toBe(true);
  const supported = await verifyDevelopmentScanResult("synthetic-c2", analysis({
    nutritionEvidenceProductKey: product.productKey,
    nutritionEvidenceFingerprint: nutritionalEvidenceFingerprint(product as any),
  }), envelope as any, lookup);
  expect(supported.gradeUnavailable).toBe(false);
  expect(supported.alignmentGrade).toBe("B");
  expect(supported.overallSummary).toMatch(/listed sodium/);
  expect(supported.verdictLevel).toBe("caution");
  expect(supported.verdict).toMatch(/Compatibility is unknown/);
  expect(supported.educationalFooter).toMatch(/not allergy, medical/);
});

test("changed source values cannot silently reuse a prior nutritional grade", async () => {
  const result = await verifyDevelopmentScanResult("synthetic-c2", analysis({
    nutritionEvidenceProductKey: product.productKey,
    nutritionEvidenceFingerprint: nutritionalEvidenceFingerprint({ ...product, serving: "30 g" } as any),
  }), envelope as any, lookup);
  expect(result.gradeUnavailable).toBe(true);
  expect(result.betterAlternatives).toHaveLength(1);
});

test.each(["by_label", "full_product_advisor"] as const)(
  "%s keeps supported nutritional assessment separate from missing catalog approval", async method => {
    const result = await verifyDevelopmentScanResult("synthetic-c2", analysis({
      analysisMethod: method, extractedIngredients: ["Oil", "vinegar", "salt"],
      gradeReason: "The captured label lists 100 mg sodium per 100 g; serving size remains relevant to nutritional fit.",
      productScanGradeEvidence: {
        basis: "nutrition", nutrients: ["sodium"], ingredients: [],
        limitations: "Current package compatibility still needs verification.",
      },
      scannedNutritionReference: capturedLabelNutrition(),
    }), envelope as any, lookup);
    expect(result.alignmentGrade).toBe("B");
    expect(result.gradeUnavailable).toBe(false);
    expect(result.verdictLevel).toBe("caution");
  },
);

test("catalog outage does not erase readable label evidence, but unavailable authority does", async () => {
  const input = analysis({
    analysisMethod: "by_label",
    extractedIngredients: ["Oil", "vinegar", "salt"],
    gradeReason: "The captured label lists 100 mg sodium per 100 g; serving size remains relevant to nutritional fit.",
    productScanGradeEvidence: {
      basis: "nutrition", nutrients: ["sodium"], ingredients: [],
      limitations: "Current package compatibility still needs verification.",
    },
    scannedNutritionReference: capturedLabelNutrition(),
  });
  const outage = await verifyDevelopmentScanResult("synthetic-c2", input, envelope as any, async () => { throw new Error("offline"); });
  expect(outage.gradeUnavailable).toBe(false);
  expect(outage.betterAlternatives).toEqual([]);
  const unavailable = await verifyDevelopmentScanResult("synthetic-c2", input, null, lookup);
  expect(unavailable.gradeUnavailable).toBe(true);
});

test("known profile conflict overrides a supported grade and cannot become a buy verdict", async () => {
  (scanGeneratedOutput as jest.Mock).mockReturnValue({ passed: false });
  const result = await verifyDevelopmentScanResult("synthetic-c2", analysis({
    nutritionEvidenceProductKey: product.productKey,
    nutritionEvidenceFingerprint: nutritionalEvidenceFingerprint(product as any),
  }), envelope as any, lookup);
  expect(result.verdictLevel).toBe("skip");
  expect(result.gradeUnavailable).toBe(true);
});

test("catalog references provide concise reasons without raw declarations or invented advantages", async () => {
  const result = await verifiedGroceryCatalog("synthetic-c2", "salad dressing", lookup);
  const reasons = result.alternatives[0].whyBetter.filter(text => !text.startsWith("Catalog "));
  // No generic catalog-availability filler, and no invented benefit.
  expect(reasons).toHaveLength(0);
  expect(reasons.join(" ")).not.toMatch(/Oil, vinegar|100 mg|lower|better than/);
  // The existing renderer puts these original declarations inside Product Details.
  expect(result.alternatives[0].whyBetter).toContain(`Catalog ingredient declaration (${product.source}): ${product.ingredients}`);
  expect(result.products[0].ingredients).toBe(product.ingredients);
});

test.each([
  ["Example Salad Dressing", { name: "Salad Dressing", brand: "Example" }, true],
  ["Example Salad Dressing", { name: "Example Salad Dressing", brand: "Example" }, true],
  ["Another Salad Dressing", { name: "Salad Dressing", brand: "Example" }, false],
  ["Example Black Pepper", { name: "Black Pepper Pâté", brand: "Example" }, false],
])("specific brand identity remains relevant without admitting another food: %s", (query, item, expected) => {
  expect(shoppingCatalogPreservesIntent(query, item)).toBe(expected);
});

test.each([
  ["development", undefined], ["production", undefined],
  ["development", "1"], ["production", "1"],
])("exact-product evidence and fresh final verification run in %s / %s", async (environment, deployment) => {
  const before = process.env.NODE_ENV;
  const beforeDeployment = process.env.REPLIT_DEPLOYMENT;
  try {
    process.env.NODE_ENV = environment;
    if (deployment === undefined) delete process.env.REPLIT_DEPLOYMENT;
    else process.env.REPLIT_DEPLOYMENT = deployment;
    const result = await analyzeProductByName("Example Salad Dressing", "synthetic-c2", { memoryStore: null });
    expect((chatJson as jest.Mock).mock.calls[0][0].user).toContain("EXACT CATALOG EVIDENCE");
    expect((chatJson as jest.Mock).mock.calls[0][0].user).toContain("100 mg per 100g");
    expect(result.gradeUnavailable).toBe(false);
    expect(catalogShoppingOptionsDevelopment).toHaveBeenCalledTimes(2);
    expect(loadUserProtocolEnvelope).toHaveBeenCalledTimes(2);
  } finally {
    process.env.NODE_ENV = before;
    if (beforeDeployment === undefined) delete process.env.REPLIT_DEPLOYMENT;
    else process.env.REPLIT_DEPLOYMENT = beforeDeployment;
  }
});

test("Development category response stays useful even after both model responses fail validation", async () => {
  const before = process.env.NODE_ENV;
  try {
    process.env.NODE_ENV = "development";
    (chatJson as jest.Mock).mockResolvedValue(analysis({ verdict: "Avoid soy during TRT." }));
    const result = await analyzeProductByName("salad dressing category", "synthetic-c2", { memoryStore: null });
    expect(chatJson).toHaveBeenCalledTimes(2);
    expect(result.fallbackUsed).toBe(true);
    expect(result.betterAlternatives).toHaveLength(1);
    expect(result.gradeUnavailable).toBe(true);
    expect(JSON.stringify(result)).not.toContain("Avoid soy during TRT");
  } finally { process.env.NODE_ENV = before; }
});

test("a regeneration shares the original latency budget instead of another twenty seconds", async () => {
  const before = process.env.NODE_ENV;
  const clock = jest.spyOn(Date, "now");
  let time = 1_800_000_000_000;
  clock.mockImplementation(() => time);
  try {
    process.env.NODE_ENV = "development";
    (chatJson as jest.Mock)
      .mockImplementationOnce(async () => {
        time += 16_000;
        return analysis({ verdict: "Avoid soy during TRT." });
      })
      .mockResolvedValueOnce(analysis());
    await analyzeProductByName("Example Salad Dressing", "synthetic-c2", { memoryStore: null });
    expect(chatJson).toHaveBeenCalledTimes(2);
    expect((chatJson as jest.Mock).mock.calls[1][0].timeoutMs).toBe(4000);
  } finally { clock.mockRestore(); process.env.NODE_ENV = before; }
});

test("an almost-exhausted latency budget does not start another regeneration", async () => {
  const before = process.env.NODE_ENV;
  const clock = jest.spyOn(Date, "now");
  let time = 1_800_000_000_000;
  clock.mockImplementation(() => time);
  try {
    process.env.NODE_ENV = "development";
    (chatJson as jest.Mock).mockImplementation(async () => {
      time += 19_000;
      return analysis({ verdict: "Avoid soy during TRT." });
    });
    const result = await analyzeProductByName("Example Salad Dressing", "synthetic-c2", { memoryStore: null });
    expect(chatJson).toHaveBeenCalledTimes(1);
    expect(result.fallbackUsed).toBe(true);
    expect(result.betterAlternatives).toHaveLength(1);
  } finally { clock.mockRestore(); process.env.NODE_ENV = before; }
});


describe("Broad catalog parent category regression", () => {
  test.each([
    ["canned crushed tomatoes", "Crushed Tomatoes", "en:canned-tomatoes", true],
    ["canned crushed tomatoes", "Crushed Tomatoes", "en:canned-tomatoes, en:plant-based-foods-and-beverages", true],
    ["canned crushed tomatoes", "Tomato Sauce", "en:canned-tomatoes", false],
    ["canned crushed tomatoes", "Diced Tomatoes", "en:canned-tomatoes", false],
    ["canned crushed tomatoes", "Crushed Tomatoes", "en:frozen-tomatoes", false],
    ["canned black beans", "Black Beans", "en:canned-beans, en:plant-based-foods-and-beverages", true],
    ["black pepper", "Black Pepper Sauce", "", false],
    ["canned crushed tomatoes", "Crushed Tomatoes", "en:canned-tomatoes, en:beverages, en:plant-based-foods-and-beverages", false],
    ["canned crushed tomatoes", "Crushed Tomatoes", "en:plant-based-foods-and-beverages", false],
  ] as const)("%s / %s / %s => %s", (query, name, category, expected) => {
    expect(shoppingCatalogPreservesIntent(query, { name, category })).toBe(expected);
  });
});


test.each([
  ["Greek yogurt", "Yogurt"],
  ["Yogur griego", "Yogurt"],
  ["Shredded mozzarella", "Mozzarella"],
  ["Canned black beans", "Black beans"],
  ["Low-sodium pasta sauce", "Pasta sauce"],
])("final category lookup preserves %s instead of generated %s", async (query, generatedName) => {
  const find = jest.fn(async () => catalog([]) as any);

  await verifyDevelopmentScanResult(
    "synthetic-c2",
    analysis({
      productName: generatedName,
      categoryGuidance: true,
    }),
    envelope as any,
    find,
    query,
  );

  expect(find).toHaveBeenCalledTimes(1);
  expect(find.mock.calls[0]).toBeDefined();
  expect(find).toHaveBeenCalledWith(
    "synthetic-c2",
    expect.objectContaining({ originalName: query }),
  );
});

test.each([
  ["Greek yogurt", "Greek Yogurt", "en:yogurts", true],
  ["Greek yogurt", "Plain Yogurt", "en:yogurts", false],
  ["Yogur griego", "Greek Yogurt", "en:yogurts", true],
  ["Yogur griego", "Plain Yogurt", "en:yogurts", false],
  ["Shredded mozzarella", "Shredded Mozzarella", "Cheese", true],
  ["Shredded mozzarella", "Mozzarella", "Cheese", false],
  ["Canned black beans", "Black Beans", "Canned Beans", true],
  ["Canned black beans", "Black Beans", "Dried Beans", false],
  ["Low-sodium pasta sauce", "Low Sodium Pasta Sauce", "Pasta Sauce", true],
  ["Low-sodium pasta sauce", "Pasta Sauce", "Pasta Sauce", false],
  ["Frozen blueberries", "Frozen Blueberries", "Frozen Fruit", true],
  ["Frozen blueberries", "Fresh Blueberries", "Fresh Fruit", false],
])("specific ingredient %s versus %s (%s): %s", (query, name, category, expected) => {
  expect(shoppingCatalogPreservesIntent(query, { name, category })).toBe(expected);
});
