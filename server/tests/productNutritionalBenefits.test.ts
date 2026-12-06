jest.mock("../db", () => ({ db: new Proxy({}, { get() { throw new Error("Database forbidden"); } }) }));
jest.mock("../utils/openaiSafe", () => ({ chatJson: () => { throw new Error("AI forbidden"); } }));
import { buildProductNutritionalBenefits, buildProductNutritionalObservations, nutritionalBenefitPriorities } from "../services/productDiscovery/productNutritionalBenefits";
import type { ProductSubjectSnapshot } from "../services/productDiscovery/subjectAuthority";
import { normalizeProductEvidence, type SourceProductRecord } from "../services/productDiscovery/productEvidenceAdapters";
import { createUsdaBrandedAdapter, USDA_NUTRIENT_FIELDS } from "../services/productDiscovery/usdaBrandedAdapter";
import { offFactsFromExactLookup } from "../services/productDiscovery/openFoodFactsLookup";
import { productNutritionIsPlausible } from "../../shared/productNutritionIntegrity";
import { PREGNANCY_CUSTOMER_AVAILABLE, pregnancyRecommendationsPaused } from "../../shared/pregnancyAvailability";
import { PREGNANCY_PAGE_VISIBLE, PREGNANCY_COACH_VISIBLE } from "../../shared/familyFeatureVisibility";
import { buildGuestEnvelope } from "../services/protocolEnvelope";
import { catalogShoppingOptionsDevelopment } from "../services/productDiscovery/catalogShoppingOptionsDevelopment";
import { verifiedGroceryCatalog } from "../services/productDiscovery/developmentGroceryVerification";

const subject = (guidance = ["Reduce sodium. Increase protein and fiber."]): ProductSubjectSnapshot => ({
  status: "resolved", fingerprint: "exact-subject-context", shoppingGuidance: guidance,
  dietaryIdentity: [], pregnancyActive: false,
} as ProductSubjectSnapshot);
function record(id: number, sodium = 100): SourceProductRecord {
  return { source: "usda_branded", sourceRecordId: String(id), name: "Pasta sauce", brand: `Brand ${id}`,
    variant: "Pasta sauce", barcode: `00000000000${id}`, market: "United States", exactVariantMatch: true,
    observedAt: null, retrievedAt: new Date().toISOString(), identityObservedAt: new Date().toISOString(),
    facts: [{ kind: "ingredients", originalStatement: "TOMATOES, OLIVE OIL", completeness: "unknown" },
      ...[["sodium", sodium, "mg"], ["protein", 5, "g"], ["fiber", 3, "g"]].map(([target, value, unit]) => ({
        kind: "nutrition" as const, target: `${target}_${unit}_per_100g`, originalStatement: `${target} ${value} ${unit}`,
        completeness: "unknown" as const, nutritionMeasurement: { value: Number(value), unit: String(unit), basis: "per_100g" as const },
      }))] };
}
const candidate = (id: number, sodium = 100) => normalizeProductEvidence(record(id, sodium));
test("a meaningful comparison carries exact product, priority, fact and reference provenance", () => {
  const a = candidate(1), b = candidate(2, 300);
  const [benefit] = buildProductNutritionalBenefits(a, [b], subject());
  expect(benefit).toMatchObject({ nutrient: "sodium", direction: "lower", productKey: a.identity.key,
    priority: { subjectFingerprint: "exact-subject-context" },
    comparison: { productKey: b.identity.key, value: 100, referenceValue: 300, basis: "per_100g", unit: "mg" } });
  expect(benefit.evidence.factIds).toHaveLength(1);
  expect(benefit.evidence.provenance[0].identityKey).toBe(a.identity.key);
});
test.each([[], ["Cardiac"], ["Thyroid"], ["Prefer crunchy"], ["Use a different brand"]].map(g => [g]))("no direction means no claim: %j", guidance => {
  expect(buildProductNutritionalBenefits(candidate(1), [candidate(2, 300)], subject(guidance))).toEqual([]);
});
test.each([
  ["Reduce sodium. Increase sodium."], ["Reduce sodium.", "Higher sodium as directed."],
  ["Do not restrict sodium."], ["Lower sodium if indicated."], ["No need to reduce sodium."],
])("conflicting or conditional guidance suppresses claims: %j", (...guidance) => {
  expect(buildProductNutritionalBenefits(candidate(1), [candidate(2, 300)], subject(guidance))).toEqual([]);
});
test("conjunctions retain directions without attributing a different nutrient's direction", () => {
  expect(nutritionalBenefitPriorities(subject(["Reduce sodium and saturated fat. Increase protein and fiber."])))
    .toEqual(expect.arrayContaining([
      expect.objectContaining({ nutrient: "sodium", direction: "lower" }),
      expect.objectContaining({ nutrient: "saturated_fat", direction: "lower" }),
      expect.objectContaining({ nutrient: "protein", direction: "higher" }),
    ]));
  expect(nutritionalBenefitPriorities(subject(["Reduce sodium and increase protein."])))
    .not.toContainEqual(expect.objectContaining({ nutrient: "protein", direction: "lower" }));
});
test.each(["Diabetes", "Cardiac", "Kidney", "Liver", "Anti-inflammatory", "GLP-1", "Oncology", "Thyroid", "Hormonal", "Menopause", "Athletic", "Competition"])(
  "%s uses actual resolved guidance rather than a condition lookup", condition => {
    const profile = { ...subject(["Lower sodium."]), medicalOptimizationNames: [condition] };
    expect(buildProductNutritionalBenefits(candidate(1), [candidate(2, 300)], profile)).toHaveLength(1);
    expect(buildProductNutritionalBenefits(candidate(1), [candidate(2, 300)], { ...profile, shoppingGuidance: [condition] })).toEqual([]);
  });
test("missing, negligible, invalid, unrelated, or same-product references never create benefits", () => {
  const a = candidate(1), b = candidate(2, 300);
  expect(buildProductNutritionalBenefits(a, [], subject())).toEqual([]);
  expect(buildProductNutritionalBenefits(a, [a], subject())).toEqual([]);
  expect(buildProductNutritionalBenefits(a, [candidate(2, 101)], subject())).toEqual([]);
  expect(buildProductNutritionalBenefits({ ...a, facts: [] }, [b], subject())).toEqual([]);
  expect(buildProductNutritionalBenefits(a, [{ ...b, identity: { ...b.identity, name: "Chocolate cake" } }], subject())).toEqual([]);
  expect(buildProductNutritionalBenefits(a, [b], { ...subject(), status: "unresolved" })).toEqual([]);
  expect(buildProductNutritionalBenefits(a, [{ ...b, facts: b.facts.map(f => f.kind === "nutrition"
    ? { ...f, nutritionMeasurement: { ...f.nutritionMeasurement!, value: -1 } } : f) }], subject())).toEqual([]);
});
test("g/mg/ug normalize only for comparisons; serving and volume are not silently mass-converted", () => {
  const a = candidate(1), b = candidate(2, 300);
  const converted = { ...a, facts: a.facts.map(f => f.target === "sodium_mg_per_100g"
    ? { ...f, target: "sodium_g_per_100g", nutritionMeasurement: { value: .1, unit: "g", basis: "per_100g" as const } } : f) };
  expect(buildProductNutritionalBenefits(converted, [b], subject())[0].comparison.value).toBe(100);
  for (const basis of ["per_serving", "per_100ml"] as const) {
    const other = { ...b, facts: b.facts.filter(f => f.target === "sodium_mg_per_100g").map(f => ({
      ...f, target: `sodium_mg_${basis}`, nutritionMeasurement: { ...f.nutritionMeasurement!, basis, servingSize: "30 g" },
    })) };
    expect(buildProductNutritionalBenefits(a, [other], subject())).toEqual([]);
  }
  const micro = (id: number, value: number, unit: string) => {
    const c = candidate(id); return { ...c, facts: [{ ...c.facts[1], target: `vitamin_d_${unit}_per_100g`,
      nutritionMeasurement: { value, unit, basis: "per_100g" as const } }] };
  };
  const comparison = buildProductNutritionalBenefits(micro(1, .00001, "g"), [micro(2, 2, "ug")],
    subject(["Higher vitamin D."]))[0].comparison;
  expect(comparison).toMatchObject({ referenceValue: 2, unit: "ug" });
  expect(comparison.value).toBeCloseTo(10);
});
test("opposing source facts and source identity mismatches cannot support a label", () => {
  const a = candidate(1), b = candidate(2, 300);
  expect(buildProductNutritionalBenefits({ ...a, facts: [...a.facts,
    { ...a.facts[1], id: "conflict", nutritionMeasurement: { value: 700, unit: "mg", basis: "per_100g" } }] }, [b], subject())).toEqual([]);
  expect(buildProductNutritionalBenefits({ ...a, facts: a.facts.map(f => ({
    ...f, provenance: { ...f.provenance, identityKey: "different-product" },
  })) }, [b], subject())).toEqual([]);
});
test("carbohydrate definitions and omega-3 species cannot be interchanged", () => {
  const a = candidate(1), b = candidate(2);
  const carbs = (c: typeof a, value: number) => ({ ...c, facts: [{
    ...c.facts[1], target: "carbs_g_per_100g",
    nutritionMeasurement: { value, unit: "g", basis: "per_100g" as const },
  }] });
  const off = carbs(b, 50);
  off.facts[0].provenance = { ...off.facts[0].provenance, source: "open_food_facts" };
  expect(buildProductNutritionalBenefits(carbs(a, 10), [off], subject(["Lower carbohydrates."]))).toEqual([]);
  const ala = { ...a, facts: [{ ...a.facts[1], target: "ala_g_per_100g",
    nutritionMeasurement: { value: 5, unit: "g", basis: "per_100g" as const } }] };
  const epa = { ...b, facts: [{ ...b.facts[1], target: "epa_g_per_100g",
    nutritionMeasurement: { value: 1, unit: "g", basis: "per_100g" as const } }] };
  expect(buildProductNutritionalBenefits(ala, [epa], subject(["Higher EPA. Higher omega-3."]))).toEqual([]);
});
test("shadow directives alone cannot create priorities, while opposite physician guidance suppresses the affected claim", () => {
  const profile = { ...subject([]), clinicalDirectiveAuthority: "shadow_only_not_effective_for_food" as const,
    shadowDirectives: ["Lower sodium."] };
  expect(buildProductNutritionalBenefits(candidate(1), [candidate(2, 300)], profile)).toEqual([]);
  expect(buildProductNutritionalBenefits(candidate(1), [candidate(2, 300)],
    subject(["Physician: increase sodium.", "General optimization: reduce sodium."]))).toEqual([]);
});
test("maximum two labels, no No-added-sugar inference, and no ingredient/taste advantage claims", () => {
  const a = candidate(1), b = candidate(2, 300);
  const worse = { ...b, facts: b.facts.map(f => f.target?.startsWith("protein_") || f.target?.startsWith("fiber_")
    ? { ...f, nutritionMeasurement: { ...f.nutritionMeasurement!, value: 1 } } : f) };
  expect(buildProductNutritionalBenefits(a, [worse], subject())).toHaveLength(2);
  expect(buildProductNutritionalBenefits(a, [b], subject(["No added sugar. Prefer olive oil."]))).toEqual([]);
});
test("pregnancy availability, coaching and postpartum pause remain unchanged; paused contexts gain no benefits", () => {
  expect(PREGNANCY_CUSTOMER_AVAILABLE).toBe(false);
  expect(PREGNANCY_PAGE_VISIBLE).toBe(true);
  expect(PREGNANCY_COACH_VISIBLE).toBe(false);
  expect(pregnancyRecommendationsPaused({ active: true, stage: "postpartum" })).toBe(true);
  expect(buildProductNutritionalBenefits(candidate(1), [candidate(2, 300)],
    { ...subject(), pregnancyActive: true })).toEqual([]);
});
test("OFF extracts optional facts as grams without interpreting entry units or inventing missing values", () => {
  const facts = offFactsFromExactLookup({ status: "matched", barcode: "12345678", product: {
    countries_tags: ["en:united-states"], nutrition_data_per: "100g", nutriments: {
      sugars_100g: 5, "added-sugars_100g": 1, potassium_100g: .2, potassium_unit: "mg",
      folates_100g: .00002, "vitamin-d_100g": .000005, "omega-3-fat_100g": .4,
      "alpha-linolenic-acid_100g": .3, "eicosapentaenoic-acid_100g": .05,
      "docosahexaenoic-acid_100g": .05, magnesium_100g: "not a number", iron_100g: NaN,
    },
  } }, new Date().toISOString());
  expect(facts.find(f => f.target === "potassium_g_per_100g")?.nutritionMeasurement?.value).toBe(.2);
  expect(facts.find(f => f.target === "total_sugars_g_per_100g")?.nutritionMeasurement?.value).toBe(5);
  expect(facts.find(f => f.target === "added_sugars_g_per_100g")?.nutritionMeasurement?.value).toBe(1);
  expect(facts.filter(f => /ala_|epa_|dha_/.test(f.target ?? ""))).toHaveLength(3);
  expect(facts.some(f => /magnesium|iron|calcium/.test(f.target ?? ""))).toBe(false);
});
test.each(["100g", "100ml"])("OFF extracts every supported optional field on its explicit %s basis", per => {
  const keys = ["sugars", "monounsaturated-fat", "polyunsaturated-fat", "potassium", "phosphorus",
    "calcium", "iron", "magnesium", "zinc", "folates", "vitamin-d", "omega-3-fat",
    "alpha-linolenic-acid", "eicosapentaenoic-acid", "docosahexaenoic-acid"];
  const facts = offFactsFromExactLookup({ status: "matched", barcode: "12345678", product: {
    countries_tags: ["en:united-states"], nutrition_data_per: per,
    nutriments: Object.fromEntries(keys.map(key => [`${key}_${per}`, .001])),
  } }, new Date().toISOString());
  expect(facts).toHaveLength(keys.length);
  expect(facts.every(f => f.nutritionMeasurement?.basis === `per_${per}` &&
    f.nutritionMeasurement?.unit === "g" && f.nutritionMeasurement?.value === .001)).toBe(true);
  expect(facts.some(f => f.target?.startsWith("added_sugars"))).toBe(false);
});
test("USDA search and exact detail preserve documented IDs, microgram units and per100g basis", async () => {
  const nutrients = Object.entries(USDA_NUTRIENT_FIELDS).map(([id, m]) => ({
    nutrientId: Number(id), nutrientName: m.target, unitName: m.unit === "ug" ? "µg" : m.unit.toUpperCase(), value: 0,
  }));
  const fetcher = jest.fn(async (url: any) => ({
    ok: true, status: 200, json: async () => String(url).includes("foods/search") ? { foods: [{
      fdcId: 1, description: "Pasta sauce", brandName: "Original", gtinUpc: "12345678",
      marketCountry: "United States", foodNutrients: nutrients,
    }] } : String(url).includes("openfoodfacts") ? { status: 0 } : {
      fdcId: 1, gtinUpc: "12345678",
      foodNutrients: nutrients.map(n => ({ nutrient: { id: n.nutrientId, name: n.nutrientName, unitName: n.unitName }, amount: n.value })),
    },
  })) as any;
  const adapter = createUsdaBrandedAdapter(fetcher);
  const page = await adapter.search({ requestedFood: "Pasta sauce", purpose: "cooking",
    searchCategories: [{ category: "Pasta sauce", preservesPurpose: true, adaptationReasonRequirementIds: [] }] }, null, 3);
  const raw = await adapter.read(page.references[0]);
  expect(raw.facts).toHaveLength(Object.keys(USDA_NUTRIENT_FIELDS).length);
  const enriched = await adapter.enrich!(page.references[0], raw);
  expect(enriched.facts.find(f => f.target === "vitamin_d_ug_per_100g")?.nutritionMeasurement)
    .toEqual({ value: 0, unit: "ug", basis: "per_100g" });
  expect(USDA_NUTRIENT_FIELDS[1270]).toBeUndefined();
  expect(USDA_NUTRIENT_FIELDS[1110]).toBeUndefined();
  expect(productNutritionIsPlausible(normalizeProductEvidence(enriched).facts)).toBe(true);
});
test.each([
  ["total_sugars", "carbs"], ["added_sugars", "total_sugars"], ["monounsaturated_fat", "fat"],
  ["polyunsaturated_fat", "fat"], ["ala", "fat"], ["epa", "fat"], ["dha", "fat"],
])("contradictory %s exceeding %s is rejected without repair", (child, parent) => {
  expect(productNutritionIsPlausible([[child, 10], [parent, 1]].map(([target, value]) => ({
    kind: "nutrition", target: `${target}_g_per_100g`,
    nutritionMeasurement: { value: Number(value), unit: "g", basis: "per_100g" },
  })))).toBe(false);
});
test("generic surfaces preserve actual nutrient observations without comparative claims and retain allergy rejection", async () => {
  const records = [record(1), record(2, 300)];
  const adapter = { source: "usda_branded" as const, async search() { return {
    references: records.map(r => ({ source: r.source, sourceRecordId: r.sourceRecordId })), nextCursor: null,
  }; }, async read(ref: any) { return records.find(r => r.sourceRecordId === ref.sourceRecordId)!; } };
  const envelope = { ...buildGuestEnvelope(), userId: "offline-benefits",
    conditionGuidanceBlocks: ["Reduce sodium."], allergies: [] as string[] };
  const sources = { async loadEnvelope() { return envelope; }, async activeHouseholdProfileId() { return null; },
    async resolveFoodContext() { return { actorUserId: envelope.userId, subjectUserId: envelope.userId, status: "resolved",
      internalFingerprint: "offline", diet: { stored: envelope.dietaryIdentity, source: "profile" },
      safety: { allergies: envelope.allergies, avoidedFoods: [], dislikedFoods: [], glp1MealAuthorityActive: false },
      nutrition: null, gaps: [] } as any; } };
  const lookup = (id: string, ingredient: any) => catalogShoppingOptionsDevelopment(id, ingredient, { sources, adapter });
  const shop = await lookup(envelope.userId, { originalName: "Pasta sauce", requirements: [] });
  const coachAndScan = await verifiedGroceryCatalog(envelope.userId, "Pasta sauce", lookup);
  expect(shop.recommendations[0].nutritionalBenefits).toEqual([]);
  expect(shop.recommendations[0].nutritionalObservations?.[0].nutrient).toBe("sodium");
  expect(coachAndScan.alternatives[0].nutritionalBenefits).toEqual(shop.recommendations[0].nutritionalBenefits);
  expect(coachAndScan.alternatives[0].nutritionalObservations).toEqual(shop.recommendations[0].nutritionalObservations);
  expect(coachAndScan.alternatives[0].whyBetter.join(" ")).not.toContain("An exact catalog product");
  envelope.allergies = ["peanut"];
  for (const r of records) r.facts = r.facts.map(f => f.kind === "ingredients"
    ? { ...f, originalStatement: "TOMATOES, PEANUTS" } : f);
  expect((await lookup(envelope.userId, { originalName: "Pasta sauce", requirements: [] })).catalogMatches).toEqual([]);
});

test("individual observations require no comparison product", () => {
  const a = candidate(1);
  const observations = buildProductNutritionalObservations(a, subject(["Reduce sodium."]));
  expect(observations).toHaveLength(1);
  expect(observations?.[0]).toMatchObject({
    version: "product-observation.v1",
    productKey: a.identity.key,
    nutrient: "sodium",
    direction: "lower",
    priority: { subjectFingerprint: "exact-subject-context" },
    measurement: { value: 100, unit: "mg", basis: "per_100g" },
  });
  expect(observations?.[0].evidence.factIds).toHaveLength(1);
  expect(observations?.[0].evidence.provenance[0].identityKey).toBe(a.identity.key);
  expect(observations?.[0]).not.toHaveProperty("comparison");
});

test("observations distinguish unavailable priorities from unavailable evidence", () => {
  const a = candidate(1);
  expect(buildProductNutritionalObservations(a, subject([]))).toBeUndefined();
  expect(buildProductNutritionalObservations(a, subject(["Cardiac"]))).toBeUndefined();
  expect(buildProductNutritionalObservations(
    { ...a, facts: [] }, subject(["Reduce sodium."])
  )).toEqual([]);
});

test("observations require resolved subject authority", () => {
  const a = candidate(1);
  expect(buildProductNutritionalObservations(a, {
    ...subject(), status: "unresolved",
  })).toBeUndefined();
  expect(buildProductNutritionalObservations(a, {
    ...subject(), fingerprint: "",
  })).toBeUndefined();
  expect(buildProductNutritionalObservations(a, {
    ...subject(), pregnancyActive: true,
  })).toBeUndefined();
});

test("observations preserve the two-measurement limit", () => {
  expect(buildProductNutritionalObservations(candidate(1), subject())).toHaveLength(2);
});

describe("shared nutritional comparison significance policy", () => {
  const { isMeaningfulProductNutrientDifference: meaningful } =
    require("../../shared/productNutritionalBenefits");

  test.each([
    [9, 10, "g", true],
    [10, 9, "g", true],
    [9.1, 10, "g", false],
    [0, 0.1, "g", true],
    [0, 0.09, "g", false],
    [90, 100, "mg", true],
    [91, 100, "mg", false],
    [0, 1, "mg", true],
    [0, 0.9, "mg", false],
    [0, 1, "ug", true],
    [0, 1, "kcal", true],
    [0, 0, "g", false],
    [NaN, 10, "g", false],
    [Infinity, 10, "g", false],
    [-1, 10, "g", false],
    [10, 20, "unknown", false],
  ])("measurement %s versus %s %s returns %s",
    (value, reference, unit, expected) => {
      expect(meaningful(value, reference, unit)).toBe(expected);
    });
});

test.each([
  { id: "" },
  { id: " " },
  { id: null },
  { provenance: null },
  { provenance: { sourceRecordId: "" } },
  { provenance: { sourceRecordId: " " } },
  { provenance: { sourceRecordId: null } },
  { provenance: { exactVariantMatch: false } },
  { provenance: { exactVariantMatch: "true" } },
])("incomplete measurement evidence is rejected: %j", patch => {
  const a = candidate(1);
  const b = candidate(2, 300);
  const corrupt = (c: typeof a) => ({
    ...c,
    facts: c.facts.map(f => f.target === "sodium_mg_per_100g"
      ? {
          ...f,
          ...patch,
          provenance: "provenance" in patch
            ? patch.provenance === null
              ? null
              : { ...f.provenance, ...patch.provenance }
            : f.provenance,
        } as typeof f
      : f),
  });
  const profile = subject(["Reduce sodium."]);
  expect(buildProductNutritionalBenefits(corrupt(a), [b], profile)).toEqual([]);
  expect(buildProductNutritionalBenefits(a, [corrupt(b)], profile)).toEqual([]);
  expect(buildProductNutritionalObservations(corrupt(a), profile)).toEqual([]);
});
