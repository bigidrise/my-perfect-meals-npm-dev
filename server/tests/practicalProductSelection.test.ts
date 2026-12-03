jest.mock("../db", () => ({
  db: new Proxy({}, { get() { throw new Error("Shared database forbidden in Assignment 2"); } }),
}));
jest.mock("../services/productDiscovery/catalogProductInterpretation", () => ({
  interpretCatalogProduct: async () => null,
}));

import { buildGuestEnvelope } from "../services/protocolEnvelope";
import { findProductDevelopment } from "../services/productDiscovery/findProductDevelopment";
import { catalogShoppingOptionsDevelopment } from "../services/productDiscovery/catalogShoppingOptionsDevelopment";
import { verifiedGroceryCatalog } from "../services/productDiscovery/developmentGroceryVerification";
import { normalizeProductEvidence, type SourceProductRecord, type ProductEvidenceAdapter } from "../services/productDiscovery/productEvidenceAdapters";
import { catalogSearchVocabulary, compareProductOptimization, catalogDeclarationContradictsFood, productOptimizationDirections } from "../services/productDiscovery/practicalProductSelection";
import type { ProductSubjectSnapshot } from "../services/productDiscovery/subjectAuthority";

export function selectionSources(extra: Record<string, unknown> = {}) {
  const envelope = { ...buildGuestEnvelope(), userId: "synthetic-selection", ...extra };
  return {
    async resolveFoodContext() { return {
      actorUserId: envelope.userId, subjectUserId: envelope.userId, status: "resolved",
      internalFingerprint: "synthetic-selection", diet: { stored: envelope.dietaryIdentity, source: "profile" },
      safety: { allergies: envelope.allergies, avoidedFoods: envelope.avoidances ?? [], dislikedFoods: [],
        glp1MealAuthorityActive: false }, nutrition: null, gaps: [],
    } as any; },
    async loadEnvelope() { return envelope; }, async activeHouseholdProfileId() { return null; },
  };
}
function product(id: number, name = "Peanut butter", ingredients = "Peanuts, salt", sodium = 20): SourceProductRecord {
  return {
    source: "usda_branded", sourceRecordId: String(id), name, brand: id < 3 ? "Same brand" : `Brand ${id}`,
    variant: name, barcode: `0000000000${String(id).padStart(3, "0")}`, market: "United States",
    exactVariantMatch: true, observedAt: null, identityObservedAt: new Date().toISOString(),
    retrievedAt: new Date().toISOString(), facts: [
      { kind: "ingredients", originalStatement: ingredients, completeness: "unknown" },
      { kind: "nutrition", target: "sodium_mg_per_100g", originalStatement: `${sodium} mg sodium per 100g`,
        completeness: "unknown", nutritionMeasurement: { value: sodium, unit: "mg", basis: "per_100g" } },
    ],
  };
}
function adapter(records: SourceProductRecord[]): ProductEvidenceAdapter {
  return { source: "usda_branded",
    async search() { return { references: records.map(r => ({ source: r.source, sourceRecordId: r.sourceRecordId })), nextCursor: null }; },
    async read(ref) { return records.find(r => r.sourceRecordId === ref.sourceRecordId)!; },
  };
}
const profiles: [string, Record<string, unknown>][] = [
  ["unrestricted", {}], ["peanut allergy", { allergies: ["peanut"] }],
  ["dairy allergy", { allergies: ["milk"] }], ["vegan", { dietaryIdentity: ["vegan"] }],
  ["vegetarian", { dietaryIdentity: ["vegetarian"] }], ["pescatarian", { dietaryIdentity: ["pescatarian"] }],
  ["kosher", { dietaryIdentity: ["kosher"] }], ["halal", { dietaryIdentity: ["halal"] }],
  ["cardiac", { medicalOptimization: ["Cardiac"], conditionGuidanceBlocks: ["Reduce sodium and saturated fat."] }],
  ["anti-inflammatory", { medicalOptimization: ["Anti-inflammatory"], conditionGuidanceBlocks: ["Limit added sugar. Increase fiber."] }],
  ["diabetes", { medicalOptimization: ["Diabetes"], conditionGuidanceBlocks: ["Limit added sugar. Increase fiber."] }],
  ["combined", { dietaryIdentity: ["vegan"], allergies: ["peanut"], medicalHardLimits: ["Physician-directed sodium restriction"] }],
];
const categories = ["peanut butter", "salad dressing", "olive oil", "yogurt", "cheese", "pasta sauce"];
const spanish = ["crema de cacahuate", "aderezo para ensalada", "aceite de oliva", "yogur", "queso", "salsa para pasta"];

test.each(profiles)("all six categories and Spanish searches preserve %s requirements without false clearance", async (_label, profile) => {
  for (const [index, category] of categories.entries()) {
    const declaration = category === "olive oil" ? "Olive oil" : category === "peanut butter" ? "Peanuts, salt"
      : category === "yogurt" || category === "cheese" ? "Milk, cultures" : "Tomatoes, olive oil";
    for (const query of [category, spanish[index]]) {
      const result = await catalogShoppingOptionsDevelopment("synthetic-selection", { originalName: query, requirements: [] },
        { sources: selectionSources(profile), adapter: adapter([product(1, category, declaration)]) });
      expect(result.catalogMatches.length).toBeLessThanOrEqual(3);
      const conflicts = (profile.allergies as string[] | undefined)?.includes("peanut") && category === "peanut butter" ||
        ((profile.allergies as string[] | undefined)?.includes("milk") ||
          (profile.dietaryIdentity as string[] | undefined)?.includes("vegan")) && ["yogurt", "cheese"].includes(category);
      if (conflicts) expect(result.catalogMatches).toHaveLength(0);
      else expect(result.catalogMatches).toHaveLength(1);
      for (const match of result.catalogMatches) {
        expect(match.recommendationStatus).toBe("review");
        if (Object.keys(profile).some(key => ["allergies", "dietaryIdentity", "medicalHardLimits"].includes(key))) {
          expect(match.evidenceStatus).toBe("needs_verification");
          expect(match.shoppingSelection?.eligible).not.toBe(true);
        }
      }
    }
  }
});
test("supported improvements precede provider order and brand variety; reasonable sugary products remain available", async () => {
  const records = [
    product(4, "Peanut butter", "Peanuts, sugar, hydrogenated oil", 300),
    product(1), product(2), product(3, "Peanut butter", "Peanuts, sugar", 100),
  ];
  const sources = selectionSources({ conditionGuidanceBlocks: ["Reduce sodium."] });
  const result = await findProductDevelopment("synthetic-selection", "peanut butter", { sources, adapter: adapter(records) });
  expect(result.catalogMatches.map(p => p.sourceRecordId)).toEqual(["1", "2", "3"]);
  expect(result.catalogMatches[0].nutritionalAdvantageObserved).toBe(true);
  const only = await findProductDevelopment("synthetic-selection", "peanut butter", { sources, adapter: adapter([records[0]]) });
  expect(only.catalogMatches).toHaveLength(1);
  expect(only.catalogMatches[0].nutritionalAdvantageObserved).toBe(false);
});
test("all three recommendation entry services use the same ordered exact records", async () => {
  const records = [product(3, "Peanut butter", "Peanuts, sugar, hydrogenated oil", 300), product(1)];
  const options = { sources: selectionSources(), adapter: adapter(records) };
  const coach = await findProductDevelopment("synthetic-selection", "peanut butter", options);
  const shopping = await catalogShoppingOptionsDevelopment("synthetic-selection", { originalName: "peanut butter", requirements: [] }, options);
  const scan = await verifiedGroceryCatalog("synthetic-selection", "peanut butter",
    (id, ingredient) => catalogShoppingOptionsDevelopment(id, ingredient, options));
  expect(coach.catalogMatches.map(p => p.productKey)).toEqual(shopping.catalogMatches.map(p => p.productKey));
  expect(scan.products.map(p => p.productKey)).toEqual(shopping.catalogMatches.map(p => p.productKey));
});
test("oil with a dressing declaration is excluded, but original 929 kcal is neither clamped nor treated as a clinical rule", () => {
  expect(catalogDeclarationContradictsFood(normalizeProductEvidence(product(1, "Olive oil", "Water, eggs, vinegar, olive oil")))).toBe(true);
  expect(catalogDeclarationContradictsFood(normalizeProductEvidence(product(1, "Olive oil", "Olive oil, rosemary extract")))).toBe(false);
  expect(catalogDeclarationContradictsFood(normalizeProductEvidence(product(1, "Olive oil", "Soybean oil, water, eggs, olive oil")))).toBe(true);
  expect(catalogDeclarationContradictsFood(normalizeProductEvidence(product(1, "Olive oil", "Olive oil, propellant")))).toBe(true);
  const record = product(1, "Olive oil", "Olive oil");
  record.facts = [...record.facts, { kind: "nutrition", target: "calories_kcal_per_100g",
    originalStatement: "929 kcal per 100g", completeness: "unknown",
    nutritionMeasurement: { value: 929, unit: "kcal", basis: "per_100g" } }];
  expect(normalizeProductEvidence(record).facts.at(-1)?.nutritionMeasurement?.value).toBe(929);
});
test("nutrient comparisons respect units, basis, missing data and negative guidance; names alone create no priorities", () => {
  const subject = { status: "resolved", dietaryIdentity: [], shoppingGuidance: ["Cardiac", "Do not reduce sodium."] } as unknown as ProductSubjectSnapshot;
  expect(productOptimizationDirections(subject)).toEqual([]);
  const a = normalizeProductEvidence(product(1)), b = normalizeProductEvidence(product(2, "Peanut butter", "Peanuts, salt", 200));
  expect(compareProductOptimization(a, b, { ...subject, shoppingGuidance: ["Reduce sodium."] })).toBeLessThan(0);
  const fact = b.facts.find(f => f.kind === "nutrition")!;
  const millilitres = { ...b, facts: [{ ...fact, nutritionMeasurement: { value: 1, unit: "mg", basis: "per_100ml" as const } }] };
  expect(compareProductOptimization(a, millilitres, { ...subject, shoppingGuidance: ["Reduce sodium."] })).toBe(0);
  expect(catalogSearchVocabulary("aceite de oliva")).toBe("olive oil");
});
test.each([
  ["Reduce saturated fat.", "saturated_fat", -1],
  ["Limit added sugars.", "added_sugars", -1],
  ["Increase fiber.", "fiber", 1],
  ["Prioritize protein.", "protein", 1],
  ["Reduce dietary fat.", "fat", -1],
  ["Prioritize energy.", "calories", 1],
])("existing supported direction %s uses actual comparable values only", (guidance, target, sign) => {
  const low = product(1), high = product(2);
  const unit = target === "calories" ? "kcal" : "g";
  const add = (value: number) => ({ kind: "nutrition" as const, target: `${target}_${unit}_per_100g`,
    originalStatement: `${target}: ${value} ${unit} per 100g`, completeness: "unknown" as const,
    nutritionMeasurement: { value, unit, basis: "per_100g" as const } });
  low.facts = [...low.facts, add(1)]; high.facts = [...high.facts, add(4)];
  expect(Math.sign(compareProductOptimization(normalizeProductEvidence(low), normalizeProductEvidence(high),
    { status: "resolved", dietaryIdentity: [], shoppingGuidance: [guidance] } as any))).toBe(sign);
});
test("personal tastes break ties but do not turn a reasonable product into a prohibition", () => {
  const a = normalizeProductEvidence(product(1, "Crunchy peanut butter"));
  const b = normalizeProductEvidence(product(2, "Smooth peanut butter"));
  expect(compareProductOptimization(a, b, { dietaryIdentity: [], preferences: ["crunchy"] } as any)).toBeLessThan(0);
});
test("physically contradictory saturated and total fat records are rejected rather than repaired", () => {
  const record = product(1, "Olive oil", "Olive oil");
  record.facts = [...record.facts, ...[
    ["saturated_fat", "g", 2.8], ["fat", "g", 1.6],
  ].map(([target, unit, value]) => ({ kind: "nutrition" as const, target: `${target}_${unit}_per_100g`,
    originalStatement: `${value} ${unit} per 100g`, completeness: "unknown" as const,
    nutritionMeasurement: { value: Number(value), unit: String(unit), basis: "per_100g" as const } }))];
  expect(() => normalizeProductEvidence(record)).toThrow("measurement plausibility");
  expect(record.facts.at(-2)?.nutritionMeasurement?.value).toBe(2.8);
});
test.each([
  [{ allergies: ["peanut"] }, { kind: "precautionary_allergens", originalStatement: "May contain peanut", precautionaryStatus: "declared_present" }],
  [{ avoidances: ["garlic"] }, { kind: "ingredients", originalStatement: "Tomatoes, garlic" }],
  [{ dietaryIdentity: ["vegetarian"] }, { kind: "ingredients", originalStatement: "Tomatoes, beef" }],
  [{ dietaryIdentity: ["pescatarian"] }, { kind: "ingredients", originalStatement: "Tomatoes, chicken" }],
  [{ dietaryIdentity: ["kosher"] }, { kind: "ingredients", originalStatement: "Tomatoes, pork" }],
  [{ dietaryIdentity: ["halal"] }, { kind: "ingredients", originalStatement: "Tomatoes, wine" }],
  [{ dietaryIdentity: ["halal"] }, { kind: "ingredients", originalStatement: "Tomatoes, vodka" }],
])("known positive conflicts never become shopping references", async (profile, extra) => {
  const record = product(1, "Pasta sauce", "Tomatoes");
  record.facts = [...record.facts, { ...extra, completeness: "unknown" } as any];
  const result = await catalogShoppingOptionsDevelopment("synthetic-selection", { originalName: "pasta sauce", requirements: [] },
    { sources: selectionSources(profile), adapter: adapter([record]) });
  expect(result.catalogMatches).toHaveLength(0);
});

describe("Bounded canned ingredient catalog fallback", () => {
  test.each([
    ["canned crushed tomatoes", "canned crushed tomatoes", "crushed tomatoes", "Crushed Tomatoes", "Tomato Sauce", "Tomatoes"],
    ["tomates triturados en lata", "canned crushed tomatoes", "crushed tomatoes", "Crushed Tomatoes", "Diced Tomatoes", "Tomatoes"],
    ["canned black beans", "canned black beans", "black beans", "Black Beans", "Black Bean Sauce", "Black beans"],
    ["frijoles negros en lata", "canned black beans", "black beans", "Black Beans", "Black Bean Sauce", "Black beans"],
  ])("fallback preserves original identity for %s", async (
    query, primary, simplified, name, wrongName, ingredients
  ) => {
    const records: SourceProductRecord[] = [
      { ...product(1, name, ingredients), category: "en:canned-vegetables, en:plant-based-foods-and-beverages" },
      { ...product(2, name, ingredients), category: "en:frozen-vegetables" },
      { ...product(3, wrongName, ingredients), category: "en:canned-vegetables" },
      { ...product(4, name, ingredients), category: "en:dried-vegetables" },
      { ...product(5, name, `${ingredients}, peanuts`), category: "en:canned-vegetables" },
    ];

    const searched: string[] = [];
    const provider: ProductEvidenceAdapter = {
      ...adapter(records),
      async search(intent, cursor) {
        const index = cursor === null ? 0 : Number(cursor);
        const category = intent.searchCategories[index].category;
        searched.push(category);

        return {
          references: category === simplified
            ? records.map(r => ({
                source: r.source,
                sourceRecordId: r.sourceRecordId,
              }))
            : [],
          nextCursor: index + 1 < intent.searchCategories.length
            ? String(index + 1)
            : null,
        };
      },
    };

    const result = await catalogShoppingOptionsDevelopment(
      "synthetic-selection",
      { originalName: query, requirements: [] },
      {
        sources: selectionSources({ allergies: ["peanut"] }),
        adapter: provider,
      }
    );

    expect(searched).toEqual([primary, simplified]);
    expect(result.catalogMatches.map(p => p.sourceRecordId)).toEqual(["1"]);

    for (const match of result.catalogMatches) {
      expect(match.evidenceStatus).toBe("needs_verification");
      expect(match.shoppingSelection?.eligible).not.toBe(true);
    }
  });

  test.each([
    ["tomates triturados en lata", "canned crushed tomatoes"],
    ["tomates triturados enlatados", "canned crushed tomatoes"],
    ["tomates triturados", "crushed tomatoes"],
    ["frijoles negros en lata", "canned black beans"],
    ["frijoles negros", "black beans"],
    ["alubias negras en lata", "canned black beans"],
    ["judías negras enlatadas", "canned black beans"],
  ])("preserves bilingual catalog vocabulary: %s", (query, expected) => {
    expect(catalogSearchVocabulary(query)).toBe(expected);
  });
});
