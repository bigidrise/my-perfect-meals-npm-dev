/**
 * Explicit opt-in: real public providers, synthetic profile, no database or AI.
 * This is source/pipeline coverage, not a substitute for signed-in UI evidence.
 */
import { catalogShoppingOptionsDevelopment } from "../services/productDiscovery/catalogShoppingOptionsDevelopment";
import { findProductDevelopment } from "../services/productDiscovery/findProductDevelopment";
import type { ProductSubjectSources } from "../services/productDiscovery/subjectAuthority";
import { catalogProviderTransport } from "../services/productDiscovery/catalogProviderFetch";
import { parseShoppingProductReference, parseShoppingProductSelection } from "../../shared/shoppingProductSelection";
import { shoppingCatalogPreservesIntent } from "../services/productDiscovery/shoppingCatalogIntent";
import { productNutritionIsPlausible } from "../../shared/productNutritionIntegrity";

jest.mock("../db", () => ({
  db: new Proxy({}, { get() { throw new Error("Database access forbidden in live provider check"); } }),
  pool: { query() { throw new Error("Database access forbidden in live provider check"); } },
}));
jest.mock("../services/ingredientScanService", () => ({ buildAnalysisProfile: () => [] }));
jest.mock("../services/productDiscovery/catalogProductInterpretation", () => ({
  interpretCatalogProduct() { throw new Error("AI access forbidden in live provider check"); },
}));

const live = process.env.SHOPPING_LIVE_PROVIDER_CHECK === "1" ? test : test.skip;
const owner = "synthetic-live-provider-check";
const sources: ProductSubjectSources = {
  resolveFoodContext: async () => ({
    actorUserId: owner, subjectUserId: owner, status: "resolved", internalFingerprint: "synthetic-live",
    diet: { stored: [], source: "profile" },
    safety: { allergies: [], avoidedFoods: [], dislikedFoods: [], glp1MealAuthorityActive: false },
    nutrition: null, gaps: [],
  } as any),
  loadEnvelope: async () => ({
    userId: owner, dietaryIdentity: [], allergies: [], medicalHardLimits: [], medicalOptimization: [],
    conditionGuidanceBlocks: [], preferences: [], providerInterventions: [],
  } as any),
  activeHouseholdProfileId: async () => null,
};

live.each(["black pepper", "Dijon mustard", "olive oil", "Greek yogurt", "oatmeal", "canned tuna"])(
  "real catalog cold/warm pipeline: %s", async name => {
    const ingredient = { originalName: name, requirements: [] };
    const baseline = JSON.stringify(ingredient);
    for (const round of ["cold", "warm"]) {
      const started = Date.now();
      const result = await catalogShoppingOptionsDevelopment(owner, ingredient, { sources });
      console.log("LIVE_SHOPPING_RESULT", JSON.stringify({
        ingredient: name, round, ms: Date.now() - started,
        outcome: result.lookupOutcome, products: result.catalogMatches.map(product => ({
          name: product.name, brand: product.brand, eligible: product.shoppingSelection?.eligible === true,
          reviewOnly: !!product.shoppingReference,
        })), stages: result.discoveryDiagnostics, failures: result.providerFailures.map(f => ({ source: f.source, kind: f.kind, stage: f.stage })),
        cache: { ...catalogProviderTransport.stats },
      }));
      expect(JSON.stringify(ingredient)).toBe(baseline);
      for (const product of result.catalogMatches) {
        const saved = product.shoppingSelection?.eligible ? product.shoppingSelection.selection?.product : product.shoppingReference?.product;
        const snapshot = JSON.parse(saved?.sourcePayloadJson ?? "{}");
        expect(shoppingCatalogPreservesIntent(name, snapshot.identity ?? product)).toBe(true);
        expect(productNutritionIsPlausible(snapshot.facts ?? [])).toBe(true);
        if (name === "black pepper") expect(saved?.source.sourceRecordId).not.toBe("2157235");
        if (product.shoppingSelection?.eligible) {
          expect(parseShoppingProductSelection(product.shoppingSelection.selection).ingredient).toEqual(ingredient);
        } else {
          expect(parseShoppingProductReference(product.shoppingReference).ingredient).toEqual(ingredient);
        }
      }
      // Empty is legitimate when the available records are untrustworthy.
      // Report it explicitly; never make a count-only assertion pass bad food.
      if (!result.catalogMatches.length) expect(["no_matches", "verification_failed", "provider_unavailable", "provider_timeout", "profile_excluded"]).toContain(result.lookupOutcome);
      expect(result.catalogMatches.length).toBeLessThanOrEqual(3);
    }
    // The shared Grocery Coach tab uses its own unchanged generic mode.
    if (name === "olive oil") {
      const coach = await findProductDevelopment(owner, name, { sources });
      console.log("LIVE_GROCERY_COACH_RESULT", JSON.stringify({
        ingredient: name, count: coach.catalogMatches.length, stages: coach.discoveryDiagnostics,
      }));
      expect(coach.catalogMatches.length).toBeGreaterThan(0);
    }
  }, 180_000,
);

test("invalid exact-detail evidence cannot fall back to an apparently valid search snapshot", async () => {
  const record = {
    source: "open_food_facts" as const, sourceRecordId: "012345678905", name: "Black Pepper",
    brand: "Synthetic", variant: "Black Pepper", barcode: "012345678905", market: "United States",
    observedAt: new Date().toISOString(), identityObservedAt: new Date().toISOString(), retrievedAt: new Date().toISOString(), exactVariantMatch: true,
    facts: [{ kind: "nutrition" as const, target: "carbs_g_per_100g", originalStatement: "Carbohydrates: 60 g per 100g", completeness: "unknown" as const,
      nutritionMeasurement: { value: 60, unit: "g", basis: "per_100g" as const } }],
  };
  const result = await catalogShoppingOptionsDevelopment(owner, { originalName: "black pepper", requirements: [] }, {
    sources,
    adapter: { source: "open_food_facts", search: async () => ({ references: [{ source: "open_food_facts", sourceRecordId: record.sourceRecordId }], nextCursor: null }),
      read: async () => record, enrich: async () => ({ ...record, facts: [{ ...record.facts[0], nutritionMeasurement: { value: 166.67, unit: "g", basis: "per_100g" } }] }) },
    fallbackAdapter: { source: "usda_branded", search: async () => ({ references: [], nextCursor: null }), read: async () => { throw new Error("No records"); } },
  });
  expect(result.catalogMatches).toHaveLength(0);
  expect(result.discoveryDiagnostics.verificationRejected).toBe(1);
  expect(result.providerFailures).toContainEqual(expect.objectContaining({ kind: "invalid_response", stage: "enrichment" }));
});
