jest.mock("../db", () => ({
  db: new Proxy({}, { get() { throw new Error("Shared database forbidden in Product Scan regressions"); } }),
}));
jest.mock("../services/productDiscovery/catalogProductInterpretation", () => ({
  interpretCatalogProduct: async () => null,
}));
jest.mock("../utils/openaiSafe", () => ({
  chatJson: jest.fn(),
  openai: { chat: { completions: { create: jest.fn() } } },
}));

import { buildGuestEnvelope } from "../services/protocolEnvelope";
import { catalogShoppingOptionsDevelopment } from "../services/productDiscovery/catalogShoppingOptionsDevelopment";
import { verifyDevelopmentScanResult } from "../services/productDiscovery/developmentGroceryVerification";
import { scannedNutritionReference, sufficientScannedNutrition, productScanSearchIntent, scanComparisonFormMatches } from "../services/productDiscovery/productScanResearch";
import { parseProductScanResearch, type ProductScanResearch } from "../../shared/productScanResearch";
import type { SourceProductRecord, ProductEvidenceAdapter } from "../services/productDiscovery/productEvidenceAdapters";
import type { IngredientScanResult } from "../services/ingredientScanService";
import { CatalogProviderError } from "../services/productDiscovery/catalogProviderFetch";
import { openai, chatJson } from "../utils/openaiSafe";
import * as protocolService from "../services/protocolEnvelope";
import * as catalogService from "../services/productDiscovery/catalogShoppingOptionsDevelopment";
import { analyzeIngredientContent } from "../services/ingredientScanService";

const now = () => new Date().toISOString();
function sources(extra: Record<string, unknown> = {}) {
  const envelope = { ...buildGuestEnvelope(), userId: "synthetic-scan", ...extra };
  return { envelope,
    async resolveFoodContext() { return {
      actorUserId: envelope.userId, subjectUserId: envelope.userId, status: "resolved",
      internalFingerprint: "synthetic-scan", diet: { stored: envelope.dietaryIdentity, source: "profile" },
      safety: { allergies: envelope.allergies, avoidedFoods: envelope.avoidances ?? [], dislikedFoods: [],
        glp1MealAuthorityActive: false }, nutrition: null, gaps: [],
    } as any; },
    async loadEnvelope() { return envelope; }, async activeHouseholdProfileId() { return null; },
  };
}
function record(id: number, name: string, ingredients: string, nutrition: Record<string, number> = {},
  basis: "per_100g" | "per_100ml" = "per_100ml"): SourceProductRecord {
  return {
    source: "usda_branded", sourceRecordId: String(id), name, brand: `Brand ${id}`,
    variant: name, barcode: `0000000000${String(id).padStart(3, "0")}`, market: "United States",
    exactVariantMatch: true, observedAt: null, identityObservedAt: now(), retrievedAt: now(),
    facts: [{ kind: "ingredients", originalStatement: ingredients, completeness: "unknown" },
      ...Object.entries({ calories: 60, protein: 3, carbs: 5, fat: 3, sodium: 40, ...nutrition }).map(([nutrient, value]) => {
        const unit = nutrient === "sodium" ? "mg" : nutrient === "calories" ? "kcal" : "g";
        return { kind: "nutrition" as const, target: `${nutrient}_${unit}_${basis}`,
          originalStatement: `${nutrient} ${value}${unit} per 100${basis === "per_100g" ? "g" : "ml"}`,
          completeness: "unknown" as const, nutritionMeasurement: {
            value, unit, basis,
          } };
      })],
  };
}
function adapter(records: SourceProductRecord[]): ProductEvidenceAdapter {
  return { source: "usda_branded",
    search: jest.fn(async () => ({ references: records.map(r => ({ source: r.source, sourceRecordId: r.sourceRecordId })), nextCursor: null })),
    async read(ref) { return records.find(r => r.sourceRecordId === ref.sourceRecordId)!; },
  };
}
const research = (category: string, form: ProductScanResearch["form"], alternatives: ProductScanResearch["alternatives"] = []): ProductScanResearch =>
  ({ category, form, purpose: form === "liquid" ? "drink" : "cooking", alternatives });
function panel(overrides: Record<string, number> = {}, servingUnit = "ml") {
  const rows = Object.entries({ calories: 150, protein: 8, carbs: 12, fat: 8, sodium: 120, ...overrides })
    .map(([nutrient, value]) => {
      const unit = nutrient === "sodium" ? "mg" : nutrient === "calories" ? "kcal" : "g";
      const names: Record<string, string> = { carbs: "Carbohydrates", added_sugars: "Added sugars" };
      return { nutrient, value, unit, text: `${names[nutrient] ?? nutrient} ${value}${unit}` };
    });
  return { text: `Serving size 240${servingUnit}\n${rows.map(row => row.text).join("\n")}`,
    basis: "per_serving", serving: { value: 240, unit: servingUnit, text: `Serving size 240${servingUnit}` },
    preparationState: "as_sold", rows };
}
function scan(name: string, ingredients: string[], intent: ProductScanResearch, nutritionPanel: unknown = panel()): IngredientScanResult {
  return {
    productName: name, alignmentGrade: "A", gradeReason: "Grade based on captured nutrition, not allergen clearance.",
    verdictLevel: "buy", verdict: "Nutritional assessment; check individual restrictions.", overallSummary: "Captured nutrition assessment.",
    extractedIngredients: ingredients, betterAlternatives: [], betterFor: [], ingredientConsiderations: [], mayNotAlignWith: [],
    scoreCards: {}, outcomeCards: [], analysisProfile: [], highRiskFindings: [], ingredientDecoder: [],
    ocrConfidenceLow: false, fallbackUsed: false, isFrontLabel: false, productNameMissing: false,
    analysisMethod: "by_label", productScanResearch: intent,
    scannedNutritionReference: scannedNutritionReference(name, ingredients, nutritionPanel, "high", now()),
  } as IngredientScanResult;
}
async function run(input: IngredientScanResult, records: SourceProductRecord[], profile: Record<string, unknown> = {}, providerOverride?: ProductEvidenceAdapter) {
  const authority = sources(profile);
  const provider = providerOverride ?? adapter(records);
  const lookup = jest.fn(async (userId, ingredient, options) =>
    catalogShoppingOptionsDevelopment(userId, ingredient, { ...options, sources: authority, adapter: provider }));
  const result = await verifyDevelopmentScanResult("synthetic-scan", input, authority.envelope, lookup as any);
  return { result, provider, lookup };
}
const milkIntent = research("milk", "liquid", ["oat milk", "soy milk", "almond milk"]
  .map(category => ({ category, substitutionFor: "milk" })));
const milks = [record(1, "Oat milk", "Water, oats"), record(2, "Soy milk", "Water, soybeans"),
  record(3, "Almond milk", "Water, almonds"), record(4, "Whole milk", "Milk")];

test("dairy milk conflict retains its independent nutrition grade and discovers three real non-dairy products", async () => {
  const { result, provider } = await run(scan("Cow Brand Whole Milk", ["Milk"], milkIntent), milks, { allergies: ["milk"] });
  expect(result.verdictLevel).toBe("skip");
  expect(result.verdict).toMatch(/milk|dairy/i);
  expect(result.gradeUnavailable).toBe(false);
  expect(result.alignmentGrade).toBe("A");
  expect(result.betterAlternatives).toHaveLength(3);
  expect(result.betterAlternatives.every(alt => alt.productKey && alt.evidenceStatus === "needs_verification")).toBe(true);
  expect(result.betterAlternatives.map(alt => alt.category).join(" ")).not.toMatch(/Whole milk/i);
  expect(result.betterAlternatives[0].whyBetter.join(" ")).toMatch(/not safety clearance/);
  expect((provider.search as jest.Mock).mock.calls[0][0].searchCategories.map((c: any) => c.category))
    .toEqual(["oat milk", "soy milk", "almond milk"]);
});
test("a combined dairy and tree-nut allergy excludes almond milk without padding the results", async () => {
  const { result } = await run(scan("Cow Brand Whole Milk", ["Milk"], milkIntent), milks, { allergies: ["milk", "tree nuts"] });
  expect(result.betterAlternatives).toHaveLength(2);
  expect(result.betterAlternatives.map(alt => alt.category).join(" ")).not.toMatch(/almond|Whole milk/i);
});
test.each([
  ["vegan", "mozzarella cheese", "ready_to_eat", "Milk, cultures", "Plant based mozzarella", "Water, coconut oil, starch"],
  ["vegetarian", "burger patties", "ready_to_eat", "Beef", "Vegetarian burger patties", "Beans, oats"],
  ["pescatarian", "chicken patties", "ready_to_eat", "Chicken", "Salmon patties", "Salmon, rice"],
] as const)("%s substitutes retain culinary purpose and pass the complete dietary profile", async (diet, category, form, ingredient, alternative, declaration) => {
  const intent = research(category, form, [{ category: alternative.toLowerCase(), substitutionFor: diet }]);
  const { result } = await run(scan(`Original Brand ${category}`, [ingredient], intent),
    [record(1, alternative, declaration, {}, "per_100g"), record(2, category, ingredient, {}, "per_100g")],
    { dietaryIdentity: [diet] });
  expect(result.betterAlternatives).toHaveLength(1);
  expect(result.betterAlternatives[0].category).toContain(alternative);
});
test("cardiac sodium guidance compares canned beans only, not dried beans with superficially better numbers", async () => {
  const { result } = await run(scan("Original Brand Canned Black Beans", ["Black beans", "salt"],
    research("canned black beans", "ready_to_eat"), panel({ sodium: 960 }, "g")),
  [record(1, "Canned black beans", "Black beans, water", { sodium: 20 }, "per_100g"),
    record(2, "Dried black beans", "Black beans", { sodium: 1 }, "per_100g")],
  { medicalOptimization: ["Cardiac"], conditionGuidanceBlocks: ["Reduce sodium."] });
  expect(result.betterAlternatives).toHaveLength(1);
  expect(result.betterAlternatives[0].nutritionalBenefits?.[0].nutrient).toBe("sodium");
  expect(result.betterAlternatives[0].nutritionalBenefits?.[0].comparison.referenceValue).toBe(400);
});
test("diabetic added-sugar guidance compares spaghetti sauces across brands", async () => {
  const { result, provider } = await run(scan("Ragú Chunky Garden Combination Sauce", ["Tomatoes", "sugar"],
    research("pasta sauce", "ready_to_eat"), panel({ added_sugars: 24, total_sugars: 24, carbs: 48, calories: 300 }, "g")),
  [record(1, "Pasta sauce", "Tomatoes, olive oil", { added_sugars: 1 }, "per_100g"),
    record(2, "Pasta sauce", "Tomatoes, sugar", { added_sugars: 12, carbs: 15, calories: 100 }, "per_100g")],
  { medicalOptimization: ["Diabetes"], conditionGuidanceBlocks: ["Limit added sugar."] });
  expect((provider.search as jest.Mock).mock.calls[0][0].requestedFood).toBe("pasta sauce");
  expect(result.betterAlternatives).toHaveLength(1);
  expect(result.betterAlternatives[0].nutritionalBenefits?.[0].nutrient).toBe("added_sugars");
});
test("an acceptable A-grade original still receives meaningful, profile-supported alternatives", async () => {
  const { result } = await run(scan("Original Brand Oat Milk", ["Oats", "water"], research("oat milk", "liquid")),
    [record(1, "Oat milk", "Oats, water", { protein: 6 }), record(2, "Oat milk", "Oats, water", { protein: 3 })],
    { conditionGuidanceBlocks: ["Increase protein."] });
  expect(result.gradeUnavailable).toBe(false);
  expect(result.betterAlternatives).toHaveLength(1);
  expect(result.betterAlternatives[0].nutritionalBenefits?.[0].comparison.productName).toBe("Original Brand Oat Milk");
});
test("research does not stop at the first nine acceptable but unimproved catalog products", async () => {
  const records = Array.from({ length: 11 }, (_, index) => record(index + 1, "Oat milk", "Oats, water",
    { protein: index === 10 ? 6 : 3 }));
  const paged = { ...adapter(records), search: jest.fn(async (_intent, cursor) => ({
    references: (cursor ? records.slice(8) : records.slice(0, 8)).map(row => ({
      source: row.source, sourceRecordId: row.sourceRecordId,
    })), nextCursor: cursor ? null : "last",
  })) };
  const { result } = await run(scan("Original Brand Oat Milk", ["Oats", "water"], research("oat milk", "liquid")),
    records, { conditionGuidanceBlocks: ["Increase protein."] }, paged);
  expect(result.betterAlternatives).toHaveLength(1);
  expect(result.betterAlternatives[0].category).toContain("Brand 11");
});
test("unknown and explicitly different preparation states cannot establish a comparison", () => {
  const captured = scan("Canned Black Beans", ["Black beans"], research("canned black beans", "ready_to_eat")).scannedNutritionReference!;
  expect(scanComparisonFormMatches(captured, research("black beans", "unknown"))).toBe(false);
  const prepared = { ...captured, facts: captured.facts.map(fact => fact.nutritionMeasurement
    ? { ...fact, nutritionMeasurement: { ...fact.nutritionMeasurement, preparationState: "as_prepared" as const } } : fact) };
  expect(scanComparisonFormMatches(prepared, research("canned black beans", "ready_to_eat"))).toBe(false);
});
test("absent numerical evidence never creates a grade or an invented nutritional advantage", async () => {
  const { result } = await run(scan("Original Brand Oat Milk", ["Oats"], research("oat milk", "liquid"), null),
    [record(1, "Oat milk", "Oats", { protein: 6 })], { conditionGuidanceBlocks: ["Increase protein."] });
  expect(result.gradeUnavailable).toBe(true);
  expect(result.betterAlternatives).toHaveLength(0);
});
test("contradictory label rows suppress both grading and the affected comparison", async () => {
  const evidence = panel();
  evidence.rows.push({ nutrient: "sodium", value: 500, unit: "mg", text: "sodium 500mg" });
  evidence.text += "\nsodium 500mg";
  const input = scan("Original Brand Oat Milk", ["Oats"], research("oat milk", "liquid"), evidence);
  expect(sufficientScannedNutrition(input.scannedNutritionReference)).toBe(false);
  const { result } = await run(input, [record(1, "Oat milk", "Oats", { sodium: 1 })],
    { conditionGuidanceBlocks: ["Reduce sodium."] });
  expect(result.gradeUnavailable).toBe(true);
  expect(result.betterAlternatives).toHaveLength(0);
});
test("unanchored measurements and unsupported serving conversions are not nutritional evidence", () => {
  const evidence = panel();
  evidence.rows[1].value = 99;
  expect(sufficientScannedNutrition(scannedNutritionReference("Milk", ["Milk"], evidence, "high", now()))).toBe(false);
  evidence.serving.text = "One cup";
  expect(sufficientScannedNutrition(scannedNutritionReference("Milk", ["Milk"], evidence, "high", now()))).toBe(false);
  expect(scannedNutritionReference("Milk", ["Milk"], panel(), "low", now())).toBeUndefined();
});
test("missing catalog ingredient declarations cannot become safe substitution recommendations", async () => {
  const missing = record(1, "Oat milk", "");
  missing.facts = missing.facts.filter(fact => fact.kind !== "ingredients");
  const { result } = await run(scan("Cow Brand Whole Milk", ["Milk"], milkIntent), [missing], { allergies: ["milk"] });
  expect(result.betterAlternatives).toHaveLength(0);
});
test("rate limiting reports unfinished research, never invented choices or loss of an independently supported grade", async () => {
  const authority = sources({ allergies: ["milk"] });
  const provider: ProductEvidenceAdapter = { source: "usda_branded",
    search: jest.fn(async () => { throw new CatalogProviderError("rate_limited", 429); }),
    read: jest.fn() };
  const input = scan("Cow Brand Whole Milk", ["Milk"], milkIntent);
  const result = await verifyDevelopmentScanResult("synthetic-scan", input, authority.envelope,
    ((user: string, ingredient: any, options: any) => catalogShoppingOptionsDevelopment(user, ingredient,
      { ...options, sources: authority, adapter: provider })) as any);
  expect(result.betterAlternatives).toHaveLength(0);
  expect(result.productScanAlternativeOutcome).toBe("unavailable");
  expect(provider.search).toHaveBeenCalledTimes(1);
  expect(result.gradeUnavailable).toBe(false);
});
test("partial catalog availability retains one real alternative without padding or repeated rate-limit retries", async () => {
  const authority = sources({ allergies: ["milk"] });
  const limited: ProductEvidenceAdapter = { source: "open_food_facts",
    search: jest.fn(async () => { throw new CatalogProviderError("rate_limited", 429); }), read: jest.fn() };
  const result = await verifyDevelopmentScanResult("synthetic-scan", scan("Cow Brand Whole Milk", ["Milk"], milkIntent),
    authority.envelope, ((user: string, ingredient: any, options: any) => catalogShoppingOptionsDevelopment(user, ingredient,
      { ...options, sources: authority, adapter: adapter(milks.slice(0, 1)), fallbackAdapter: limited })) as any);
  expect(result.betterAlternatives).toHaveLength(1);
  expect(result.productScanAlternativeOutcome).toBe("available");
  expect(limited.search).toHaveBeenCalledTimes(1);
});
test("hints cannot invent an active allergy or force a substitution for an acceptable food", async () => {
  const noRestriction = sources();
  const resolved = await import("../services/productDiscovery/subjectAuthority").then(module =>
    module.resolveProductSubjectAuthority({ actorUserId: "synthetic-scan", subjectUserId: "synthetic-scan",
      subjectKind: "account", dateISO: now().slice(0, 10), includeShoppingGuidance: true }, noRestriction));
  expect(productScanSearchIntent(milkIntent, resolved).searchCategories.map(c => c.category)).toEqual(["milk"]);
  expect(parseProductScanResearch({ ...milkIntent, purpose: "activate protocol" })).toBeUndefined();
  const { result } = await run(scan("Original Brand Oat Milk", ["Water", "oats"], milkIntent), milks, { allergies: ["milk"] });
  expect(result.betterAlternatives).toHaveLength(0);
});
test.each(["production", "development"])("scan correction is available in %s without a preview-only gate", async environment => {
  const previous = process.env.NODE_ENV;
  try {
    process.env.NODE_ENV = environment;
    const { result } = await run(scan("Cow Brand Whole Milk", ["Milk"], milkIntent), milks.slice(0, 1), { allergies: ["milk"] });
    expect(result.betterAlternatives).toHaveLength(1);
  } finally { process.env.NODE_ENV = previous; }
});
test("the complete photo-analysis adapter carries OCR nutrition and semantic categories into independently verified alternatives", async () => {
  const authority = sources({ allergies: ["milk"] });
  const realCatalog = catalogService.catalogShoppingOptionsDevelopment;
  const envelopeSpy = jest.spyOn(protocolService, "loadUserProtocolEnvelope").mockResolvedValue(authority.envelope);
  const catalogSpy = jest.spyOn(catalogService, "catalogShoppingOptionsDevelopment").mockImplementation((user, ingredient, options) =>
    realCatalog(user, ingredient, { ...options, sources: authority, adapter: adapter(milks) }));
  try {
    (openai.chat.completions.create as jest.Mock).mockResolvedValue({ choices: [{ message: { content: JSON.stringify({
      ingredients_text: "Milk", confidence: "high", found_ingredients_panel: true,
      product_name: "Cow Brand Whole Milk", is_front_label: false, nutritionPanel: panel(),
    }) } }] });
    (chatJson as jest.Mock).mockResolvedValue({ ...scan("Cow Brand Whole Milk", ["Milk"], milkIntent),
      betterAlternatives: [{ category: "Invented unrestricted product", whyBetter: ["Fake"], targetCriteria: "" }] });
    const result = await analyzeIngredientContent("synthetic-scan", { imageDataUrl: "data:image/png;base64,c3ludGhldGlj" });
    expect(result.productScanResearch?.category).toBe("milk");
    expect(result.scannedNutritionReference?.facts.some(fact => fact.kind === "nutrition")).toBe(true);
    expect(result.gradeUnavailable).toBe(false);
    expect(result.verdictLevel).toBe("skip");
    expect(result.betterAlternatives).toHaveLength(3);
    expect(result.betterAlternatives.map(alt => alt.category).join(" ")).not.toContain("Invented");
    expect((chatJson as jest.Mock).mock.calls.at(-1)[0].user).toContain("CAPTURED NUTRITION EVIDENCE");
    expect((chatJson as jest.Mock).mock.calls.at(-1)[0].system).toContain("PRODUCT SCAN RESEARCH");
  } finally { envelopeSpy.mockRestore(); catalogSpy.mockRestore(); }
});
test("shared photo extraction preserves the companion flow's token budget, prompts and missing-grade fallback", async () => {
  (openai.chat.completions.create as jest.Mock).mockResolvedValue({ choices: [{ message: { content: JSON.stringify({
    ingredients_text: "Rice, chicken", confidence: "high", found_ingredients_panel: true,
    product_name: "Companion Food", is_front_label: false,
  }) } }] });
  (chatJson as jest.Mock).mockResolvedValue({
    ...scan("Companion Food", ["Rice", "chicken"], research("companion food", "unknown")),
    alignmentGrade: "",
  });
  const result = await analyzeIngredientContent("synthetic-scan",
    { imageDataUrl: "data:image/png;base64,c3ludGhldGlj" }, "Companion animal food assessment");
  expect(result.fallbackUsed).toBe(true);
  expect(result.productScanResearch).toBeUndefined();
  const visionRequest = (openai.chat.completions.create as jest.Mock).mock.calls.at(-1)[0];
  expect(visionRequest.max_tokens).toBe(700);
  expect(visionRequest.messages[0].content).not.toContain("nutritionPanel");
  expect((chatJson as jest.Mock).mock.calls.at(-1)[0].system).not.toContain("PRODUCT SCAN RESEARCH");
});
