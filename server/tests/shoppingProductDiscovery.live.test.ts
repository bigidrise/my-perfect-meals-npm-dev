/**
 * Explicit opt-in: real public providers, synthetic profile, no database or AI.
 * This is source/pipeline coverage, not a substitute for signed-in UI evidence.
 */
import { catalogShoppingOptionsDevelopment } from "../services/productDiscovery/catalogShoppingOptionsDevelopment";
import { findProductDevelopment } from "../services/productDiscovery/findProductDevelopment";
import type { ProductSubjectSources } from "../services/productDiscovery/subjectAuthority";
import { catalogProviderTransport } from "../services/productDiscovery/catalogProviderFetch";
import { parseShoppingProductReference, parseShoppingProductSelection } from "../../shared/shoppingProductSelection";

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
        if (product.shoppingSelection?.eligible) {
          expect(parseShoppingProductSelection(product.shoppingSelection.selection).ingredient).toEqual(ingredient);
        } else {
          expect(parseShoppingProductReference(product.shoppingReference).ingredient).toEqual(ingredient);
        }
      }
      expect(result.catalogMatches.length).toBeGreaterThan(0);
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
