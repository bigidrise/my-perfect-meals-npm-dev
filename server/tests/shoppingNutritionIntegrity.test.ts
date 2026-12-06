import { assertProductNutritionPlausible, productNutritionIsPlausible } from "../../shared/productNutritionIntegrity";
import { normalizeProductEvidence, type SourceProductRecord } from "../services/productDiscovery/productEvidenceAdapters";
import { evaluateProductCandidate } from "../services/productDiscovery/evaluateProductCandidate";
import { shoppingCatalogPreservesIntent } from "../services/productDiscovery/shoppingCatalogIntent";
import { createUsdaBrandedAdapter } from "../services/productDiscovery/usdaBrandedAdapter";

const fact = (value: number, basis: "per_100g" | "per_100ml" | "per_serving" = "per_100g", servingSize?: string, target = "carbs_g_per_100g") =>
  ({ kind: "nutrition", target, nutritionMeasurement: { value, unit: "g", basis, servingSize } });
test.each([166.67, -1, NaN, Infinity])("rejects impossible/nonfinite source nutrition without repairing %s", value => {
  expect(productNutritionIsPlausible([fact(value)])).toBe(false);
  expect(() => assertProductNutritionPlausible([fact(value)])).toThrow(/plausibility/);
});
test("retains actual serving basis and never assumes one milliliter is one gram", () => {
  expect(productNutritionIsPlausible([fact(150, "per_100ml", undefined, "carbs_g_per_100ml")])).toBe(true);
  expect(productNutritionIsPlausible([fact(10, "per_serving", "30 g", "carbs_g_per_serving")])).toBe(true);
  expect(productNutritionIsPlausible([fact(1, "per_serving", "0.6 g", "carbs_g_per_serving")])).toBe(false);
  expect(productNutritionIsPlausible([fact(28.3, "per_serving", "1 oz", "carbs_g_per_serving")])).toBe(true);
  expect(productNutritionIsPlausible([fact(29, "per_serving", "1 oz", "carbs_g_per_serving")])).toBe(false);
  expect(productNutritionIsPlausible([fact(14, "per_serving", "1/2 oz", "carbs_g_per_serving")])).toBe(true);
  expect(productNutritionIsPlausible([fact(40, "per_serving", "1 1/2 oz", "carbs_g_per_serving")])).toBe(true);
  expect(productNutritionIsPlausible([fact(.2, "per_serving", "250 mg", "carbs_g_per_serving")])).toBe(true);
  expect(productNutritionIsPlausible([fact(150, "per_serving", "0.2 kg", "carbs_g_per_serving")])).toBe(true);
});
test("validates macro mass without double-counting fiber or saturated fat", () => {
  expect(productNutritionIsPlausible([fact(60), fact(50, "per_100g", undefined, "protein_g_per_100g")])).toBe(false);
  expect(productNutritionIsPlausible([fact(60, "per_100g", "label A"), fact(50, "per_100g", "label B", "protein_g_per_100g")])).toBe(false);
  expect(productNutritionIsPlausible([fact(60), fact(30, "per_100g", undefined, "fiber_g_per_100g")])).toBe(true);
  expect(productNutritionIsPlausible([{ ...fact(1), target: "sodium_mg_per_100g" }])).toBe(false);
  expect(productNutritionIsPlausible([{ ...fact(1500), target: "calories_kcal_per_100g", nutritionMeasurement: { value: 1500, unit: "kcal", basis: "per_100g" } }])).toBe(false);
});
test("package nutrition is not silently reinterpreted as per-100g nutrition", () => {
  expect(productNutritionIsPlausible([{ kind: "nutrition", target: "carbs_g_per_package",
    nutritionMeasurement: { value: 200, unit: "g", basis: "per_package", servingSize: "500 g" } }])).toBe(true);
});
const record: SourceProductRecord = {
  source: "usda_branded", sourceRecordId: "2157235", name: "BLACK PEPPER", brand: "ROUNDY'S",
  variant: "BLACK PEPPER", barcode: "012345678905", market: "United States", exactVariantMatch: true,
  observedAt: new Date().toISOString(), retrievedAt: new Date().toISOString(),
  servingDescription: "0.25 tsp · 0.6 g",
  facts: [{ ...fact(166.67), kind: "nutrition", completeness: "unknown",
    originalStatement: "Carbohydrate, by difference: 166.67 g per 100g (USDA exact record)" }],
};
test("actual Roundy's bad evidence cannot normalize; original source value remains unchanged", () => {
  const original = JSON.stringify(record);
  expect(() => normalizeProductEvidence(record)).toThrow(/plausibility/);
  expect(JSON.stringify(record)).toBe(original);
});
test.each([[30, 10, 10], [.6, 167, 166.67]])("USDA retains its per-100g basis independently of a %s g serving", async (servingSize, searchValue, exactValue) => {
  const identity = { fdcId: 2157235, description: "BLACK PEPPER", brandName: "ROUNDY'S", gtinUpc: "012345678905", marketCountry: "United States" };
  const provider = createUsdaBrandedAdapter((async input => ({
    ok: true, status: 200, json: async () => String(input).includes("openfoodfacts")
      ? { status: 0 } : String(input).includes("/foods/search")
        ? { foods: [{ ...identity, servingSize, servingSizeUnit: "g", foodNutrients: [{ nutrientId: 1005, nutrientName: "Carbohydrate, by difference", unitName: "G", value: searchValue }] }] }
        : { ...identity, servingSize, servingSizeUnit: "g", labelNutrients: servingSize === 30 ? { carbohydrates: { value: 3 } } : {},
          foodNutrients: [{ nutrient: { id: 1005, name: "Carbohydrate, by difference", unitName: "g" }, amount: exactValue }] },
  })) as typeof fetch);
  const page = await provider.search({ requestedFood: "black pepper", purpose: "unknown", searchCategories: [{ category: "black pepper", preservesPurpose: true, adaptationReasonRequirementIds: [] }] }, null, 4);
  const raw = await provider.read(page.references[0]);
  expect(raw.facts[0].nutritionMeasurement).toEqual({ value: searchValue, unit: "g", basis: "per_100g" });
  const detail = await provider.enrich!(page.references[0], raw);
  expect(detail.facts[0].nutritionMeasurement).toEqual({ value: exactValue, unit: "g", basis: "per_100g" });
  if (exactValue > 100) expect(() => normalizeProductEvidence(detail)).toThrow(/plausibility/);
  else expect(normalizeProductEvidence(detail).facts[0].nutritionMeasurement?.value).toBe(10);
});
test("the pure eligibility reducer cannot award eligibility using injected invalid nutrition", () => {
  const candidate = normalizeProductEvidence({ ...record, facts: [{ ...record.facts[0], nutritionMeasurement: fact(60).nutritionMeasurement }] });
  const invalid = { ...candidate, facts: [{ ...candidate.facts[0], nutritionMeasurement: fact(166.67).nutritionMeasurement }] };
  const decision = evaluateProductCandidate(invalid, {
    subjectId: "synthetic", contextFingerprint: "synthetic-context", policyVersion: "test",
    evaluatedAt: new Date().toISOString(), identityMaxAgeDays: 30, resolved: true, policyStatus: "resolved",
    activeHardRestrictionIds: [], hardRequirements: [], rankingFactors: [],
  }, []);
  expect(decision.status).not.toBe("eligible");
});
test.each([
  ["black pepper", "Black Pepper Pâté", "Pepperoni, Salami & Cold Cuts"],
  ["cumin", "Cumin Chicken", "Prepared meals"],
  ["olive oil", "Olive Oil Crackers", "Crackers & Biscotti"],
  ["Greek yogurt", "Greek Yogurt", "Popcorn, Peanuts, Seeds & Related Snacks"],
  ["canned tuna", "Tuna Sushi Roll", "Sushi"],
  ["cinnamon", "Cinnamon Cereal", "Breakfast cereals"],
  ["spinach", "Spinach Pizza", "Frozen meals"],
  ["lemon juice", "Lemon Juice Candy", "Candy"],
])("rejects a different culinary purpose for %s", (query, name, category) => {
  expect(shoppingCatalogPreservesIntent(query, { name, category })).toBe(false);
});
test.each([
  ["black pepper", "Organic Coarsely Ground Black Pepper Grinder 3 oz"],
  ["cumin", "Ground Cumin"], ["olive oil", "Extra Virgin Olive Oil"],
  ["Greek yogurt", "Plain Whole Milk Greek Yogurt"],
  ["canned tuna", "Chunk Light Tuna in Water"], ["spinach", "Frozen Chopped Spinach"],
  ["Dijon mustard", "Dijon Mustard"], ["oatmeal", "Old Fashioned Rolled Oats"],
])("retains the principal culinary identity of %s", (query, name) => {
  expect(shoppingCatalogPreservesIntent(query, { name })).toBe(true);
});

describe("Commercial culinary identity and broad taxonomy regression", () => {
  test.each(["canned crushed tomatoes", "tomates triturados en lata"])(
    "preserves culinary identity for %s",
    query => {
      const cases = [
        ["Crushed Tomatoes in Puree", "Canned Tomatoes", true],
        ["Crushed Tomatoes in Tomato Purée", "Canned Tomatoes", true],
        ["Italian Crushed Tomatoes", "Canned Tomatoes", true],
        ["Crushed Tomatoes", "en:canned-tomatoes, en:vegetable-based-foods-and-beverages", true],
        ["Crushed Tomatoes", "en:canned-tomatoes, en:plant-based-foods-and-beverages", true],
        ["Tomato Sauce", "Canned Tomatoes", false],
        ["Diced Tomatoes", "Canned Tomatoes", false],
        ["Crushed Tomatoes", "Frozen Tomatoes", false],
        ["Crushed Tomatoes in Puree", "", false],
        ["Crushed Tomatoes Pizza Sauce", "Canned Tomatoes", false],
        ["Crushed Tomatoes", "en:canned-tomatoes, en:beverages", false],
      ] as const;

      for (const [name, category, expected] of cases) {
        expect({
          name,
          category,
          accepted: shoppingCatalogPreservesIntent(query, { name, category }),
        }).toEqual({ name, category, accepted: expected });
      }
    },
  );

  test.each(["canned black beans", "frijoles negros en lata"])(
    "preserves canned bean preparation for %s",
    query => {
      expect(shoppingCatalogPreservesIntent(query, {
        name: "Black Beans",
        category: "en:canned-beans, en:vegetable-based-foods-and-beverages",
      })).toBe(true);

      expect(shoppingCatalogPreservesIntent(query, {
        name: "Dried Black Beans",
        category: "Dried Beans",
      })).toBe(false);
    },
  );
});
