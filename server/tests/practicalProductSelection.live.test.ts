/** Explicit opt-in. Public catalog reads only; no database or paid AI calls. */
jest.mock("../db", () => ({ db: new Proxy({}, { get() { throw new Error("Database forbidden in catalog verification"); } }) }));
jest.mock("../services/productDiscovery/catalogProductInterpretation", () => ({
  interpretCatalogProduct: async () => null,
}));
jest.mock("../utils/openaiSafe", () => ({
  chatJson: () => { throw new Error("AI forbidden in catalog verification"); },
  openai: new Proxy({}, { get() { throw new Error("AI forbidden in catalog verification"); } }),
}));
import { buildGuestEnvelope } from "../services/protocolEnvelope";
import { catalogShoppingOptionsDevelopment } from "../services/productDiscovery/catalogShoppingOptionsDevelopment";
import { createOpenFoodFactsSearchAdapter } from "../services/productDiscovery/openFoodFactsSearchAdapter";
import { createUsdaBrandedAdapter } from "../services/productDiscovery/usdaBrandedAdapter";
import type { ProductEvidenceAdapter, SourceProductRecord } from "../services/productDiscovery/productEvidenceAdapters";
import { shoppingCatalogPreservesIntent } from "../services/productDiscovery/shoppingCatalogIntent";

const live = process.env.ASSIGNMENT2_LIVE_CHECK === "1" ? test : test.skip;
function sources(extra: Record<string, unknown> = {}) {
  const envelope = { ...buildGuestEnvelope(), userId: "synthetic-catalog", ...extra };
  return {
    async resolveFoodContext() { return {
      actorUserId: envelope.userId, subjectUserId: envelope.userId, status: "resolved", internalFingerprint: "synthetic-catalog",
      diet: { stored: envelope.dietaryIdentity, source: "profile" }, safety: {
        allergies: envelope.allergies, avoidedFoods: [], dislikedFoods: [], glp1MealAuthorityActive: false,
      }, nutrition: null, gaps: [],
    } as any; },
    async loadEnvelope() { return envelope; }, async activeHouseholdProfileId() { return null; },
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
  ["combined", { dietaryIdentity: ["vegan"], allergies: ["peanut"], medicalHardLimits: ["Physician-directed restriction"] }],
];
live("English/Spanish public catalog searches and all synthetic profile rechecks", async () => {
  const queries = ["peanut butter", "salad dressing", "olive oil", "yogurt", "cheese", "pasta sauce",
    "crema de cacahuate", "aderezo para ensalada", "aceite de oliva", "yogur", "queso", "salsa para pasta"];
  const runs: unknown[] = [];
  for (const query of queries) {
    const observed = new Map<string, SourceProductRecord>();
    const capture = (adapter: ProductEvidenceAdapter): ProductEvidenceAdapter => ({
      ...adapter,
      async read(reference) {
        const record = await adapter.read(reference);
        observed.set(`${record.source}:${record.sourceRecordId}`, record);
        return record;
      },
      ...(adapter.enrich ? { async enrich(reference: Parameters<NonNullable<ProductEvidenceAdapter["enrich"]>>[0], record: SourceProductRecord) {
        const enriched = await adapter.enrich!(reference, record);
        observed.set(`${enriched.source}:${enriched.sourceRecordId}`, enriched);
        return enriched;
      } } : {}),
    });
    const started = Date.now();
    const result = await catalogShoppingOptionsDevelopment("synthetic-catalog", { originalName: query, requirements: [] }, {
      sources: sources(), adapter: capture(createOpenFoodFactsSearchAdapter(undefined, 2, 8)),
      fallbackAdapter: capture(createUsdaBrandedAdapter()),
    });
    expect(result.catalogMatches.length).toBeLessThanOrEqual(3);
    const rechecks: unknown[] = [];
    for (const [profile, values] of profiles) {
      const replay = (source: "usda_branded" | "open_food_facts"): ProductEvidenceAdapter => ({
        source,
        async search() { return { references: [...observed.values()].filter(r => r.source === source)
          .slice(0, 24).map(r => ({ source, sourceRecordId: r.sourceRecordId })), nextCursor: null }; },
        async read(reference) { return observed.get(`${source}:${reference.sourceRecordId}`)!; },
      });
      const checked = await catalogShoppingOptionsDevelopment("synthetic-catalog", { originalName: query, requirements: [] }, {
        sources: sources(values), adapter: replay("open_food_facts"), fallbackAdapter: replay("usda_branded"),
      });
      expect(checked.catalogMatches.length).toBeLessThanOrEqual(3);
      for (const match of checked.catalogMatches) {
        expect(match.recommendationStatus).toBe("review");
        if (values.allergies || values.dietaryIdentity || values.medicalHardLimits) expect(match.shoppingSelection?.eligible).not.toBe(true);
        if (profile === "peanut allergy" || profile === "combined") expect(match.ingredients ?? "").not.toMatch(/\bpeanuts?\b/i);
        if (profile === "dairy allergy") expect(match.ingredients ?? "").not.toMatch(/\b(?:milk|whey|casein|cheese)\b/i);
        if (profile === "halal") expect(match.ingredients ?? "").not.toMatch(/\b(?:pork|vodka|wine|beer)\b/i);
      }
      rechecks.push({ profile, count: checked.catalogMatches.length, rejected: checked.rejected,
        unresolved: checked.unresolved.length });
    }
    runs.push({ query, ms: Date.now() - started, available: result.catalogSearchAvailable,
      failures: result.providerFailures.map(f => ({ source: f.source, stage: f.stage, kind: f.kind })),
      observed: observed.size,
      before: [...observed.values()].filter(r => shoppingCatalogPreservesIntent(query, r)).slice(0, 3)
        .map(r => ({ id: r.sourceRecordId, brand: r.brand, name: r.name,
          ingredients: r.facts.find(f => f.kind === "ingredients")?.originalStatement })),
      after: result.catalogMatches.map(p => ({ id: p.sourceRecordId, brand: p.brand, name: p.name,
        ingredients: p.ingredients, nutrition: p.nutrition, status: p.evidenceStatus })),
      rechecks });
    console.log("ASSIGNMENT2_CATALOG", JSON.stringify(runs.at(-1)));
  }
  expect(runs).toHaveLength(12);
}, 900_000);
