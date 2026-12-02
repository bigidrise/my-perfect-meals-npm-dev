/** Opt-in public reads with synthetic authority. No customer DB, saved data or AI. */
jest.mock("../db", () => ({ db: new Proxy({}, { get() { throw new Error("Database forbidden"); } }) }));
jest.mock("../utils/openaiSafe", () => ({ chatJson() { throw new Error("AI forbidden"); } }));
jest.mock("../services/productDiscovery/catalogProductInterpretation", () => ({
  interpretCatalogProduct() { throw new Error("Extra interpretation forbidden"); },
}));
import { buildGuestEnvelope } from "../services/protocolEnvelope";
import { catalogShoppingOptionsDevelopment } from "../services/productDiscovery/catalogShoppingOptionsDevelopment";
import { scannedAlternativeCategory } from "../services/productDiscovery/developmentGroceryVerification";
import { createOpenFoodFactsSearchAdapter } from "../services/productDiscovery/openFoodFactsSearchAdapter";
import { createUsdaBrandedAdapter } from "../services/productDiscovery/usdaBrandedAdapter";
import type { ProductEvidenceAdapter, SourceProductRecord } from "../services/productDiscovery/productEvidenceAdapters";

const live = process.env.PHASE_E_LIVE === "1" ? test : test.skip;
live("controlled public catalog discovery, exact scan separation and Spanish-equivalent requests", async () => {
  const envelope = { ...buildGuestEnvelope(), userId: "phase-e-synthetic", goalType: "maintain" as const,
    resolvedProtocolIds: ["metabolic-recovery", "anti-inflammatory"],
    medicalOptimization: ["Increase fiber. Reduce sodium and saturated fat."],
    conditionGuidanceBlocks: ["MEAL TIMING: Pre-workout meals need lower fiber. Rest day meals can be lower in calories."] };
  const sources = { async loadEnvelope() { return envelope; }, async activeHouseholdProfileId() { return null; },
    async resolveFoodContext() { return { actorUserId: envelope.userId, subjectUserId: envelope.userId, status: "resolved",
      internalFingerprint: "synthetic-not-a-customer", diet: { stored: [], source: "profile" },
      safety: { allergies: [], avoidedFoods: [], dislikedFoods: [], glp1MealAuthorityActive: false },
      nutrition: null, gaps: [], nutritionPriorities: { selectedPriorityIds: ["fiber_rich_foods"] } } as any; } };
  const scenarios = [
    ...["peanut butter", "honey", "olive oil", "salad dressing", "yogurt", "pasta sauce",
      "spaghetti meatballs", "canned spaghetti meatballs", "orange juice", "mantequilla de cacahuate", "miel", "jugo de naranja"]
      .map(query => ({ query, scan: undefined as string | undefined })),
    ...["Jif Creamy Peanut Butter", "Chef Boyardee Spaghetti & Meatballs",
      "Original Juice Co. Black Label Orange Juice"].map(scan => ({ query: scannedAlternativeCategory(scan), scan })),
  ];
  for (const scenario of scenarios.filter(s => !process.env.PHASE_E_CATALOG_QUERY || s.query === process.env.PHASE_E_CATALOG_QUERY)) {
    const observed = new Map<string, SourceProductRecord>(), categories = new Set<string>();
    const capture = (adapter: ProductEvidenceAdapter): ProductEvidenceAdapter => ({
      ...adapter, async search(intent, cursor, limit) {
        intent.searchCategories.forEach(c => categories.add(c.category));
        return adapter.search(intent, cursor, limit);
      }, async read(ref) {
        const record = await adapter.read(ref); observed.set(`${record.source}:${record.sourceRecordId}`, record); return record;
      },
      ...(adapter.enrich ? { async enrich(ref: any, record: SourceProductRecord) {
        const enriched = await adapter.enrich!(ref, record);
        observed.set(`${enriched.source}:${enriched.sourceRecordId}`, enriched); return enriched;
      } } : {}),
    });
    const start = Date.now();
    const result = await catalogShoppingOptionsDevelopment(envelope.userId, { originalName: scenario.query, requirements: [] }, {
      sources, adapter: capture(createOpenFoodFactsSearchAdapter()), fallbackAdapter: capture(createUsdaBrandedAdapter()),
      ...(scenario.scan ? { scanIdentity: { name: scenario.scan } } : {}),
    });
    console.log("PHASE_E_CATALOG", JSON.stringify({
      ...scenario, ms: Date.now() - start, categories: [...categories], failures: result.providerFailures,
      scanned: result.scannedProduct ? { key: result.scannedProduct.productKey, name: result.scannedProduct.name, brand: result.scannedProduct.brand } : null,
      observed: [...observed.values()].map(r => ({ source: r.source, id: r.sourceRecordId, category: r.category })),
      products: result.catalogMatches.map(p => ({ key: p.productKey, name: p.name, brand: p.brand,
        source: p.source, category: p.category, benefits: p.nutritionalBenefits })),
    }));
    expect(result.catalogMatches.length).toBeLessThanOrEqual(3);
    for (const product of result.catalogMatches) {
      expect(product.productKey).not.toBe(result.scannedProduct?.productKey);
      expect(product.nutritionalBenefits?.length ?? 0).toBeLessThanOrEqual(2);
      expect(product.nutritionalBenefits ?? []).not.toEqual(expect.arrayContaining([
        expect.objectContaining({ nutrient: "fiber", direction: "lower" }),
      ]));
      expect(product.nutritionalBenefits ?? []).not.toEqual(expect.arrayContaining([
        expect.objectContaining({ nutrient: "calories", direction: "lower" }),
      ]));
    }
  }
}, 300_000);
