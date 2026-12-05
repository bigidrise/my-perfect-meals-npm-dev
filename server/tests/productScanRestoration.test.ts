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
import { scannedNutritionReference, sufficientScannedNutrition, productScanSearchIntent, scanComparisonFormMatches, nutritionPanelFromText } from "../services/productDiscovery/productScanResearch";
import { parseProductScanResearch, type ProductScanResearch } from "../../shared/productScanResearch";
import type { SourceProductRecord, ProductEvidenceAdapter } from "../services/productDiscovery/productEvidenceAdapters";
import type { IngredientScanResult } from "../services/ingredientScanService";
import { CatalogProviderError } from "../services/productDiscovery/catalogProviderFetch";
import { openai, chatJson } from "../utils/openaiSafe";
import * as protocolService from "../services/protocolEnvelope";
import * as catalogService from "../services/productDiscovery/catalogShoppingOptionsDevelopment";
import { analyzeIngredientContent, analyzeFullProduct } from "../services/ingredientScanService";
import { findOriginalProductEvidence, matchesOriginalProduct, originalProductFingerprint } from "../services/productDiscovery/originalProductScanEvidence";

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

function originalRagu() {
  return { ...record(50, "RAGU, OLD WORLD STYLE, TRADITIONAL SAUCE",
    "Tomatoes, soybean oil, sugar", {}, "per_100g"), brand: "RAGU" };
}
test("original-product research matches accents/punctuation, not a similar variant or another brand", async () => {
  const exact = originalRagu();
  const provider = adapter([
    { ...exact, sourceRecordId: "51", name: "RAGU OLD WORLD STYLE MEAT SAUCE" },
    { ...exact, sourceRecordId: "52", brand: "OTHER BRAND" }, exact,
  ]);
  const found = await findOriginalProductEvidence("Ragú Old World Style Traditional Sauce", [provider]);
  expect(found?.identity.provenance.sourceRecordId).toBe("50");
  expect(matchesOriginalProduct("spaghetti sauce", found!)).toBe(false);
  expect(matchesOriginalProduct("Ragu Old World Style Meat Sauce", found!)).toBe(false);
  expect((provider.search as jest.Mock).mock.calls[0][0].requestedFood).toBe("Ragu Old World Style Traditional Sauce");
});

test.each(["valid", "changed fingerprint", "different named product"])(
  "by-name grade uses only bound original evidence, independent of alternatives: %s", async scenario => {
    const original = (await findOriginalProductEvidence("Ragú Old World Style Traditional Sauce", [adapter([originalRagu()])]))!;
    const input: IngredientScanResult = {
      ...scan("Ragú Old World Style Traditional Sauce", ["Tomatoes", "soybean oil", "sugar"],
        research("pasta sauce", "ready_to_eat")),
      analysisMethod: "by_name", alignmentGrade: "C", gradeUnavailable: false,
      scannedNutritionReference: original, nutritionEvidenceProductKey: original.identity.key,
      nutritionEvidenceFingerprint: scenario === "changed fingerprint" ? "changed" : originalProductFingerprint(original),
      ...(scenario === "different named product" ? {productName:"Ragu Old World Style Meat Sauce"} : {}),
    };
    const { result } = await run(input, [1,2,3].map(id=>record(id,"Pasta sauce","Tomatoes, olive oil",{},"per_100g")),
      {personalAntiInflammatorySupport:true});
    expect(result.betterAlternatives).toHaveLength(3);
    expect(result.gradeUnavailable).toBe(scenario !== "valid");
    if (scenario === "valid") {
      expect(result.alignmentGrade).toBe("D");
      expect(result.verdictLevel).toBe("skip");
    }
  });

test("dairy milk conflict controls the personal-fit grade and discovers three real non-dairy products", async () => {
  const { result, provider } = await run(scan("Cow Brand Whole Milk", ["Milk"], milkIntent), milks, { allergies: ["milk"] });
  expect(result.verdictLevel).toBe("skip");
  expect(result.verdict).toMatch(/milk|dairy/i);
  expect(result.gradeUnavailable).toBe(false);
  expect(result.alignmentGrade).toBe("D");
  expect(result.personalFitAssessment?.reasonCode).toBe("confirmed_conflict");
  expect(result.betterAlternatives).toHaveLength(3);
  expect(result.betterAlternatives.every(alt => alt.productKey && alt.evidenceStatus === "needs_verification")).toBe(true);
  expect(result.betterAlternatives.map(alt => alt.category).join(" ")).not.toMatch(/Whole milk/i);
  expect(result.betterAlternatives[0].whyBetter.join(" ")).toMatch(/not safety clearance/);
  expect((provider.search as jest.Mock).mock.calls[0][0].searchCategories.map((c: any) => c.category))
    .toEqual(["oat milk"]);
  expect(result.productScanSearchReport?.returned).toBe(3);
});
test("a combined dairy and tree-nut allergy excludes almond milk without padding the results", async () => {
  const { result } = await run(scan("Cow Brand Whole Milk", ["Milk"], milkIntent), milks, { allergies: ["milk", "tree nuts"] });
  expect(result.betterAlternatives).toHaveLength(2);
  expect(result.betterAlternatives.map(alt => alt.category).join(" ")).not.toMatch(/almond|Whole milk/i);
});
test("a source-bound declared allergy conflict gives D even when the model withheld a grade for missing nutrients", async () => {
  const input=scan("Cow Brand Whole Milk",["Milk"],milkIntent,null);
  input.gradeUnavailable=true;
  const {result}=await run(input,milks,{allergies:["milk"]});
  expect(result.gradeUnavailable).toBe(false);
  expect(result.alignmentGrade).toBe("D");
  expect(result.personalFitAssessment?.requirements.some(item=>item.category==="allergy:milk")).toBe(true);
  expect(result.betterAlternatives).toHaveLength(3);
});
test("a model-extracted ingredient not in the bound source cannot establish a personal-fit conflict", async () => {
  const input=scan("Original Brand Oat Drink",["Oats","water"],milkIntent);
  input.extractedIngredients=["Milk"];
  const {result}=await run(input,milks,{allergies:["milk"]});
  expect(result.personalFitAssessment?.grade).toBeNull();
  expect(result.personalFitAssessment?.reasonCode).not.toBe("confirmed_conflict");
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
  const input=scan("Original Brand Canned Black Beans", ["Black beans", "salt"],
    research("canned black beans", "ready_to_eat"), panel({ sodium: 960 }, "g"));
  input.alignmentGrade="C";
  input.gradeReason="Measured sodium is a drawback against your established lower-sodium guidance.";
  input.productScanGradeEvidence={basis:"nutrition",nutrients:["sodium"],ingredients:[],
    limitations:"A sodium comparison is not medical clearance."};
  const { result } = await run(input,
  [record(1, "Canned black beans", "Black beans, water", { sodium: 20 }, "per_100g"),
    record(2, "Dried black beans", "Black beans", { sodium: 1 }, "per_100g")],
  { medicalOptimization: ["Cardiac"], conditionGuidanceBlocks: ["Reduce sodium."] });
  expect(result.betterAlternatives).toHaveLength(1);
  expect(result.betterAlternatives[0].nutritionalBenefits?.[0].nutrient).toBe("sodium");
  expect(result.betterAlternatives[0].nutritionalBenefits?.[0].comparison.referenceValue).toBe(400);
  expect(result.personalFitAssessment?.grade).toBe("C");
  expect(result.betterAlternatives[0].personalFitComparison).toMatchObject({
    status:"supported_improvement",nutrients:["sodium"],
  });
});
test("Anti-Inflammatory alternatives do not repeat the original soybean-oil or sugar conflict", async () => {
  const {result}=await run(scan("Original Brand Pasta Sauce",["Tomatoes","soybean oil","sugar"],
    research("pasta sauce","ready_to_eat")),
    [record(1,"Pasta sauce","Tomatoes, olive oil",{},"per_100g"),
      record(2,"Pasta sauce","Tomatoes, soybean oil",{},"per_100g"),
      record(3,"Pasta sauce","Tomatoes, sugar",{},"per_100g")],
    {personalAntiInflammatorySupport:true});
  expect(result.alignmentGrade).toBe("D");
  expect(result.betterAlternatives.map(item=>item.category)).toEqual(["Brand 1 Pasta sauce"]);
});
test("excluded same-cause conflicts do not consume the three alternative slots", async () => {
  const {result}=await run(scan("Original Brand Pasta Sauce",["Tomatoes","soybean oil"],
    research("pasta sauce","ready_to_eat")),
    [record(1,"Pasta sauce","Tomatoes, soybean oil",{},"per_100g"),
      record(2,"Pasta sauce","Tomatoes, sugar",{},"per_100g"),
      ...[3,4,5].map(id=>record(id,"Pasta sauce","Tomatoes, olive oil",{},"per_100g"))],
    {personalAntiInflammatorySupport:true});
  expect(result.betterAlternatives).toHaveLength(3);
  expect(result.betterAlternatives.map(item=>item.category)).toEqual([
    "Brand 3 Pasta sauce","Brand 4 Pasta sauce","Brand 5 Pasta sauce",
  ]);
  expect(result.productScanSearchReport?.returned).toBe(3);
});
test("diabetic added-sugar guidance compares spaghetti sauces across brands", async () => {
  const { result, provider } = await run(scan("Ragú Chunky Garden Combination Sauce", ["Tomatoes", "sugar"],
    research("pasta sauce", "ready_to_eat"), panel({ added_sugars: 24, total_sugars: 24, carbs: 48, calories: 300 }, "g")),
  [record(1, "Pasta sauce", "Tomatoes, olive oil", { added_sugars: 1 }, "per_100g"),
    record(2, "Pasta sauce", "Tomatoes, sugar", { added_sugars: 12, carbs: 15, calories: 100 }, "per_100g")],
  { medicalOptimization: ["Diabetes"], conditionGuidanceBlocks: ["Limit added sugar."] });
  expect((provider.search as jest.Mock).mock.calls[0][0].requestedFood).toBe("pasta sauce");
  expect(result.betterAlternatives).toHaveLength(2);
  expect(result.betterAlternatives[0].nutritionalBenefits?.[0].nutrient).toBe("added_sugars");
});
test("an acceptable A-grade original still receives meaningful, profile-supported alternatives", async () => {
  const { result } = await run(scan("Original Brand Oat Milk", ["Oats", "water"], research("oat milk", "liquid")),
    [record(1, "Oat milk", "Oats, water", { protein: 6 }), record(2, "Oat milk", "Oats, water", { protein: 3 })],
    { conditionGuidanceBlocks: ["Increase protein."] });
  expect(result.gradeUnavailable).toBe(false);
  expect(result.betterAlternatives).toHaveLength(2);
  expect(result.betterAlternatives[0].nutritionalBenefits?.[0].comparison.productName).toBe("Original Brand Oat Milk");
});
test("comparable choices count toward three without requiring a superior eleventh product", async () => {
  const records = Array.from({ length: 11 }, (_, index) => record(index + 1, "Oat milk", "Oats, water",
    { protein: index === 10 ? 6 : 3 }));
  const paged = { ...adapter(records), search: jest.fn(async (_intent, cursor) => ({
    references: (cursor ? records.slice(8) : records.slice(0, 8)).map(row => ({
      source: row.source, sourceRecordId: row.sourceRecordId,
    })), nextCursor: cursor ? null : "last",
  })) };
  const { result } = await run(scan("Original Brand Oat Milk", ["Oats", "water"], research("oat milk", "liquid")),
    records, { conditionGuidanceBlocks: ["Increase protein."] }, paged);
  expect(result.betterAlternatives).toHaveLength(3);
  expect(result.betterAlternatives.every(alt => !alt.nutritionalBenefits?.length)).toBe(true);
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
  expect(result.betterAlternatives).toHaveLength(1);
  expect(result.betterAlternatives[0].nutritionalBenefits).toEqual([]);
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
  expect(result.betterAlternatives).toHaveLength(1);
  expect(result.betterAlternatives[0].nutritionalBenefits).toEqual([]);
});
test("unanchored measurements and unsupported serving conversions are not nutritional evidence", () => {
  const evidence = panel();
  evidence.rows[1].value = 99;
  expect(sufficientScannedNutrition(scannedNutritionReference("Milk", ["Milk"], evidence, "high", now()))).toBe(false);
  evidence.serving.text = "One cup";
  expect(sufficientScannedNutrition(scannedNutritionReference("Milk", ["Milk"], evidence, "high", now()))).toBe(false);
  expect(scannedNutritionReference("Milk", ["Milk"], panel(), "low", now())).toBeUndefined();
});

test("literal English/Spanish text nutrition does not depend on model retranscription", () => {
  const english = "Protein: 3.33 g per 100g\nTotal lipid (fat): 3.33 g per 100g\nCarbohydrate, by difference: 5 g per 100g\nEnergy: 62 kcal per 100g\nSodium, Na: 44 mg per 100g";
  const spanish = "Proteína 3,33 g por 100g\nGrasa 3,33 g por 100g\nCarbohidratos 5 g por 100g\nCalorías 62 kcal por 100g\nSodio 44 mg por 100g";
  for (const text of [english, spanish]) {
    const reference = scannedNutritionReference("Whole Milk", ["Milk"], nutritionPanelFromText(text), "high", now(), text);
    expect(sufficientScannedNutrition(reference)).toBe(true);
  }
  expect(sufficientScannedNutrition(scannedNutritionReference("Milk", ["Milk"],
    nutritionPanelFromText(english.replace("62 kcal", "250 kJ")), "high", now()))).toBe(false);
  expect(nutritionPanelFromText(`${english}\nProtein 4g per 100ml`)).toBeUndefined();
  expect(nutritionPanelFromText(`${english}\nAs prepared`)).toMatchObject({ preparationState: "as_prepared" });
});

test("the per-100 basis cannot be mistaken for a nutrient value", () => {
  const text = "Protein: 3 g per 100g";
  const reference = scannedNutritionReference("Milk", ["Milk"], {
    text, basis: "per_100g", rows: [{ nutrient: "protein", value: 100, unit: "g", text }],
  }, "high", now(), text);
  expect(reference?.facts.some(fact => fact.kind === "nutrition")).toBe(false);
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
test("hints cannot invent an active allergy, but comparable dairy-free choices remain valid", async () => {
  const noRestriction = sources();
  const resolved = await import("../services/productDiscovery/subjectAuthority").then(module =>
    module.resolveProductSubjectAuthority({ actorUserId: "synthetic-scan", subjectUserId: "synthetic-scan",
      subjectKind: "account", dateISO: now().slice(0, 10), includeShoppingGuidance: true }, noRestriction));
  expect(productScanSearchIntent(milkIntent, resolved).searchCategories.map(c => c.category)).toEqual(["milk"]);
  expect(parseProductScanResearch({ ...milkIntent, purpose: "activate protocol" })).toBeUndefined();
  const { result } = await run(scan("Original Brand Oat Milk", ["Water", "oats"], milkIntent), milks, { allergies: ["milk"] });
  expect(result.betterAlternatives).toHaveLength(3);
  expect(result.betterAlternatives.map(alt => alt.category).join(" ")).not.toContain("Whole milk");
});

test("an A-grade product receives three comparable brands with no invented nutritional advantage", async () => {
  const { result } = await run(scan("Original Brand Oat Milk", ["Oats", "water"], research("oat milk", "liquid")),
    [1, 2, 3].map(id => record(id, "Oat milk", "Oats, water")));
  expect(result.gradeUnavailable).toBe(false);
  expect(result.alignmentGrade).toBe("A");
  expect(result.betterAlternatives).toHaveLength(3);
  expect(result.betterAlternatives.every(alt => !alt.nutritionalBenefits?.length)).toBe(true);
  expect(result.betterAlternatives.every(alt => alt.whyBetter.join(" ").includes("No nutritional superiority"))).toBe(true);
});

test("progressive paths continue after unsuitable category, brand and optimization candidates", async () => {
  const intent = { ...milkIntent, searchPaths: [
    { stage: "nutrition" as const, category: "unsweetened oat milk", substitutionFor: "" },
    { stage: "substitute" as const, category: "rice beverage", substitutionFor: "milk" },
  ] };
  const records = [record(1, "Whole milk", "Milk"), record(2, "Rice beverage", "Water, rice"),
    record(3, "Rice beverage", "Water, rice"), record(4, "Rice beverage", "Water, rice")];
  const provider = adapter(records);
  provider.search = jest.fn(async (intent) => {
    const selected = intent.searchCategories[0].category === "rice beverage" ? records.slice(1) : records.slice(0, 1);
    return { references: selected.map(row => ({ source: row.source, sourceRecordId: row.sourceRecordId })), nextCursor: null };
  });
  const { result } = await run(scan("Cow Brand Whole Milk", ["Milk"], intent), records, { allergies: ["milk"] }, provider);
  expect(result.betterAlternatives).toHaveLength(3);
  expect(result.productScanSearchReport?.attempts.map(attempt => attempt.category))
    .toEqual(["oat milk", "soy milk", "almond milk", "unsweetened oat milk", "rice beverage"]);
  expect(result.productScanSearchReport?.attempts[0].exclusions[0].reason).toBe("culinary_purpose_or_form_mismatch");
});

test("partial results explain exact attempted queries, missing evidence and source exhaustion", async () => {
  const valid = record(1, "Oat milk", "Oats, water");
  const missing = record(2, "Oat milk", "");
  missing.facts = missing.facts.filter(fact => fact.kind !== "ingredients");
  const { result } = await run(scan("Original Brand Oat Milk", ["Oats"], research("oat milk", "liquid")), [valid, missing]);
  expect(result.betterAlternatives).toHaveLength(1);
  expect(result.productScanSearchReport).toMatchObject({ target: 3, returned: 1, stopReason: "paths_exhausted" });
  expect(result.productScanSearchReport?.attempts[0]).toMatchObject({ category: "oat milk", provider: "usda_branded", inspected: 2 });
  expect(result.productScanSearchReport?.attempts[0].exclusions.map(item => item.reason).join(" ")).toMatch(/ingredient|evidence/i);
});

test("progressive search resumes pagination after exploring other supported paths", async () => {
  const intent = { ...research("oat milk", "liquid"), searchPaths: [
    { stage: "variant" as const, category: "unsweetened oat milk", substitutionFor: "" },
    { stage: "nutrition" as const, category: "fortified oat milk", substitutionFor: "" },
    { stage: "variant" as const, category: "plain oat milk", substitutionFor: "" },
    { stage: "variant" as const, category: "original oat milk", substitutionFor: "" },
    { stage: "variant" as const, category: "oat beverage", substitutionFor: "" },
  ] };
  const records = Array.from({ length: 9 }, (_, i) => {
    const row = record(i + 1, "Oat milk", i < 6 ? "" : "Oats, water");
    if (i < 6) row.facts = row.facts.filter(fact => fact.kind !== "ingredients");
    return row;
  });
  const provider = adapter(records);
  provider.search = jest.fn(async (query, cursor, limit) => {
    const offset = Number(cursor ?? 0);
    const selected = query.searchCategories[0].category === "oat milk" ? records : [];
    return { references: selected.slice(offset, offset + limit)
      .map(row => ({ source: row.source, sourceRecordId: row.sourceRecordId })),
    nextCursor: offset + limit < selected.length ? String(offset + limit) : null };
  });
  const { result } = await run(scan("Original Brand Oat Milk", ["Oats"], intent), records, {}, provider);
  expect(result.betterAlternatives).toHaveLength(3);
  expect(provider.search).toHaveBeenCalledTimes(7);
  expect(result.productScanSearchReport?.attempts.at(-1)).toMatchObject({ category: "oat milk", inspected: 3, stopReason: "target_reached" });
});

test("an original-only catalog result explains why it cannot count as an alternative", async () => {
  const original = record(1, "Oat milk", "Oats, water");
  const { result } = await run(scan("Brand 1 Oat milk", ["Oats"], research("oat milk", "liquid")), [original]);
  expect(result.betterAlternatives).toHaveLength(0);
  expect(result.productScanSearchReport?.attempts[0].exclusions.map(item => item.reason)).toContain("original_scanned_product");
});

test("a relevant measured nutrient supports a declared limited grade without an arbitrary five-field veto", async () => {
  const evidence = panel({ sodium: 300 }, "g");
  evidence.rows = evidence.rows.filter(row => row.nutrient === "sodium");
  evidence.text = `Serving size 240g\n${evidence.rows[0].text}`;
  const input = scan("Ragú Pasta Sauce", ["Tomatoes", "salt"], research("pasta sauce", "ready_to_eat"), evidence);
  input.productScanGradeEvidence = { basis: "nutrition", nutrients: ["sodium"], ingredients: [],
    limitations: "Limited sodium assessment; other nutrient measurements are unavailable. Not safety clearance." };
  const { result } = await run(input, [record(1, "Pasta sauce", "Tomatoes", {}, "per_100g")],
    { medicalOptimization: ["Cardiac"], conditionGuidanceBlocks: ["Reduce sodium."] });
  expect(result.gradeUnavailable).toBe(false);
  input.productScanGradeEvidence.nutrients = ["added_sugars"];
  expect((await run(input, [])).result.gradeUnavailable).toBe(true);
});

test("ingredient-profile grades cite actual ingredients and explicitly state missing nutrition", async () => {
  const input = scan("Original Brand Oat Milk", ["Oats", "water"], research("oat milk", "liquid"), null);
  input.productScanGradeEvidence = { basis: "ingredients", nutrients: [], ingredients: ["Oats"],
    limitations: "Ingredient-profile assessment only; nutrition measurements are unavailable. Not safety clearance." };
  expect((await run(input, [])).result.gradeUnavailable).toBe(false);
  input.productScanGradeEvidence.ingredients = ["Chickpeas"];
  expect((await run(input, [])).result.gradeUnavailable).toBe(true);
});

test("Huli Huli missing optional ingredient evidence is unresolved, never a synthetic ingredient conflict", async () => {
  const input = scan("Huli Huli Chicken", [], research("prepared chicken", "ready_to_eat"), null);
  input.verdictLevel = "skip";
  input.verdict = 'This product contains "Anti-Inflammatory ingredient guidance".';
  const { result } = await run(input, [record(1, "Prepared chicken", "Chicken, ginger", {}, "per_100g")],
    { personalAntiInflammatorySupport: true });
  expect(result.gradeUnavailable).toBe(true);
  expect(result.verdictLevel).toBe("caution");
  expect(result.verdict).toMatch(/no ingredient conflict was established/i);
  expect(result.verdict).not.toMatch(/contains.*guidance/i);
  expect(result.betterAlternatives).toHaveLength(1);
  expect(result.productScanSearchReport?.attempts).not.toHaveLength(0);
});

test("established anti-inflammatory ingredient conflicts survive the classification repair", async () => {
  const input = scan("Huli Huli Chicken", ["Chicken", "soybean oil"], research("prepared chicken", "ready_to_eat"));
  const { result } = await run(input, [], { personalAntiInflammatorySupport: true });
  expect(result.verdictLevel).toBe("skip");
  expect(result.verdict).toMatch(/soybean oil/i);
  expect(result.verdict).not.toMatch(/contains.*guidance/i);
});

test("full-product text and photo evidence use the same captured-label grading verifier", async () => {
  const authority = sources();
  const envelopeSpy = jest.spyOn(protocolService, "loadUserProtocolEnvelope").mockResolvedValue(authority.envelope);
  const originalLookup = catalogService.catalogShoppingOptionsDevelopment;
  const catalogSpy = jest.spyOn(catalogService, "catalogShoppingOptionsDevelopment").mockImplementation((user, ingredient, options) =>
    originalLookup(user, ingredient, { ...options, sources: authority, adapter: adapter([1, 2, 3].map(id =>
      record(id, "Oat milk", "Oats, water"))) }));
  const nutrition = panel();
  (chatJson as jest.Mock).mockResolvedValue({
    ...scan("Original Brand Oat Milk", ["Oats", "water"], research("oat milk", "liquid")),
    nutritionPanel: nutrition,
    productScanGradeEvidence: { basis: "nutrition", nutrients: ["protein", "carbs"], ingredients: ["Oats"],
      limitations: "Available label measurements only, not allergy or medical clearance." },
  });
  try {
    const result = await analyzeFullProduct("Original Brand Oat Milk", "Oats, water", "synthetic-scan", nutrition.text);
    expect(result.gradeUnavailable).toBe(false);
    expect(result.betterAlternatives).toHaveLength(3);
    expect(result.scannedNutritionReference?.facts.some(fact => fact.kind === "nutrition")).toBe(true);
    const unanchored = await analyzeFullProduct("Original Brand Oat Milk", "Oats, water", "synthetic-scan", "");
    expect(unanchored.gradeUnavailable).toBe(true);
  } finally { envelopeSpy.mockRestore(); catalogSpy.mockRestore(); }
});

test.each([
  { name: "Ragú Pasta Sauce", ingredients: ["Tomatoes", "salt"], category: "pasta sauce", food: "Pasta sauce", declaration: "Tomatoes, olive oil", profile: { medicalOptimization: ["Cardiac"], conditionGuidanceBlocks: ["Reduce sodium."] } },
  { name: "Huli Huli Chicken", ingredients: ["Chicken", "ginger"], category: "prepared chicken", food: "Prepared chicken", declaration: "Chicken, ginger", profile: { personalAntiInflammatorySupport: true } },
  { name: "Huli Huli Chicken", ingredients: ["Chicken", "ginger"], category: "prepared chicken", food: "Prepared chicken", declaration: "Chicken, ginger", profile: { personalAntiInflammatorySupport: true }, ingredientProfile: true },
  { name: "Original Brand Oat Milk", ingredients: ["Oats", "water"], category: "oat milk", food: "Oat milk", declaration: "Oats, water", profile: {} },
  { name: "Conventional Mozzarella", ingredients: ["Milk", "cultures"], category: "mozzarella cheese", food: "Plant based mozzarella", declaration: "Water, coconut oil, starch", profile: { dietaryIdentity: ["vegan"] }, restriction: "vegan" },
  { name: "Cow Brand Whole Milk", ingredients: ["Milk"], category: "milk", food: "Oat milk", declaration: "Water, oats", profile: { allergies: ["milk"] }, restriction: "milk" },
  { name: "Cow Brand Whole Milk", ingredients: ["Milk"], category: "milk", food: "Oat milk", declaration: "Water, oats", profile: { allergies: ["milk", "tree nuts"] }, restriction: "milk" },
] as const)("photo identification → assessment → sourced alternatives: $name / $profile", async scenario => {
  const authority = sources(scenario.profile);
  const originalLookup = catalogService.catalogShoppingOptionsDevelopment;
  const provider = adapter([1, 2, 3].map(id => record(id, scenario.food, scenario.declaration, {}, "per_100g")));
  const envelopeSpy = jest.spyOn(protocolService, "loadUserProtocolEnvelope").mockResolvedValue(authority.envelope);
  const catalogSpy = jest.spyOn(catalogService, "catalogShoppingOptionsDevelopment").mockImplementation((user, ingredient, options) =>
    originalLookup(user, ingredient, { ...options, sources: authority, adapter: provider }));
  const intent = research(scenario.category, scenario.category.includes("milk") ? "liquid" : "ready_to_eat",
    "restriction" in scenario ? [{ category: scenario.food.toLowerCase(), substitutionFor: scenario.restriction }] : []);
  (openai.chat.completions.create as jest.Mock).mockResolvedValue({ choices: [{ message: { content: JSON.stringify({
    product_name: scenario.name, ingredients_text: scenario.ingredients.join(", "), confidence: "high",
    found_ingredients_panel: true, is_front_label: false,
    nutritionPanel: "ingredientProfile" in scenario ? null : panel({}, "g"),
  }) } }] });
  (chatJson as jest.Mock).mockResolvedValue({
    ...scan(scenario.name, [...scenario.ingredients], intent),
    ...("ingredientProfile" in scenario ? {
      alignmentGrade: "B",
      productScanGradeEvidence: { basis: "ingredients", nutrients: [], ingredients: ["Chicken", "ginger"],
        limitations: "Ingredient-profile assessment only; nutrient measurements are unavailable. Not safety clearance." },
    } : {}),
    betterAlternatives: [{ category: "Invented brand forbidden", whyBetter: [], targetCriteria: "" }],
  });
  const beforeCalls = (chatJson as jest.Mock).mock.calls.length;
  try {
    const result = await analyzeIngredientContent("synthetic-scan", { imageDataUrl: "data:image/png;base64,c3ludGhldGlj" });
    expect(result.betterAlternatives).toHaveLength(3);
    expect(result.betterAlternatives.every(alt => alt.productKey && !alt.category.includes("Invented"))).toBe(true);
    expect(result.gradeUnavailable).toBe(false);
    if ("ingredientProfile" in scenario) {
      expect(result.alignmentGrade).toBe("B");
      expect(result.scannedNutritionReference?.facts.some(fact => fact.kind === "nutrition")).toBe(false);
      expect(result.productScanGradeEvidence?.limitations).toMatch(/unavailable/);
    }
    expect(result.productScanSearchReport?.returned).toBe(3);
    expect(provider.search).toHaveBeenCalled();
    expect((chatJson as jest.Mock).mock.calls.length - beforeCalls).toBe(1);
  } finally { envelopeSpy.mockRestore(); catalogSpy.mockRestore(); }
});

test("photo pipeline preserves identified Huli Huli research when ingredient and nutrient panels are missing", async () => {
  const authority = sources({ personalAntiInflammatorySupport: true });
  const originalLookup = catalogService.catalogShoppingOptionsDevelopment;
  const provider = adapter([record(1, "Prepared chicken", "Chicken, ginger", {}, "per_100g")]);
  const envelopeSpy = jest.spyOn(protocolService, "loadUserProtocolEnvelope").mockResolvedValue(authority.envelope);
  const catalogSpy = jest.spyOn(catalogService, "catalogShoppingOptionsDevelopment").mockImplementation((user, ingredient, options) =>
    originalLookup(user, ingredient, { ...options, sources: authority, adapter: provider }));
  (openai.chat.completions.create as jest.Mock).mockResolvedValue({ choices: [{ message: { content: JSON.stringify({
    product_name: "Huli Huli Chicken", ingredients_text: "", confidence: "high", found_ingredients_panel: false,
    is_front_label: false, nutritionPanel: null,
  }) } }] });
  (chatJson as jest.Mock).mockResolvedValue({
    ...scan("Huli Huli Chicken", [], research("prepared chicken", "ready_to_eat"), null),
    alignmentGrade: "", verdictLevel: "caution", verdict: "Ingredient details are unavailable.",
  });
  try {
    const result = await analyzeIngredientContent("synthetic-scan", { imageDataUrl: "data:image/png;base64,c3ludGhldGlj" });
    expect(result.productName).toBe("Huli Huli Chicken");
    expect(result.gradeUnavailable).toBe(true);
    expect(result.verdictLevel).toBe("caution");
    expect(result.verdict).not.toMatch(/contains.*guidance/);
    expect(provider.search).toHaveBeenCalled();
    expect(result.betterAlternatives).toHaveLength(1);
    expect(result.productScanSearchReport?.returned).toBe(1);
  } finally { envelopeSpy.mockRestore(); catalogSpy.mockRestore(); }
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
