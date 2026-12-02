/** Public catalog reads only. Explicit opt-in; no database, paid inference or persistence. */
jest.mock("../db", () => ({ db: new Proxy({}, { get() { throw new Error("Database forbidden"); } }) }));
jest.mock("../services/productDiscovery/catalogProductInterpretation", () => ({
  interpretCatalogProduct: () => { throw new Error("Extra interpretation forbidden"); },
}));
jest.mock("../utils/openaiSafe", () => ({
  chatJson: () => { throw new Error("AI forbidden"); },
  openai: new Proxy({}, { get() { throw new Error("AI forbidden"); } }),
}));
import { buildGuestEnvelope } from "../services/protocolEnvelope";
import { catalogShoppingOptionsDevelopment } from "../services/productDiscovery/catalogShoppingOptionsDevelopment";
import { createUsdaBrandedAdapter } from "../services/productDiscovery/usdaBrandedAdapter";
import { createOpenFoodFactsSearchAdapter } from "../services/productDiscovery/openFoodFactsSearchAdapter";
import type { ProductEvidenceAdapter, SourceProductRecord } from "../services/productDiscovery/productEvidenceAdapters";

const live = process.env.ASSIGNMENT3_LIVE_CHECK === "1" ? test : test.skip;
live("representative real categories report provider limitations and actual optional nutrient evidence", async () => {
  const envelope = { ...buildGuestEnvelope(), userId: "synthetic-benefits-live",
    conditionGuidanceBlocks: ["Reduce sodium and saturated fat. Increase protein and fiber."] };
  const sources = { async loadEnvelope() { return envelope; }, async activeHouseholdProfileId() { return null; },
    async resolveFoodContext() { return { actorUserId: envelope.userId, subjectUserId: envelope.userId, status: "resolved",
      internalFingerprint: "offline-profile-only", diet: { stored: [], source: "profile" },
      safety: { allergies: [], avoidedFoods: [], dislikedFoods: [], glp1MealAuthorityActive: false },
      nutrition: null, gaps: [] } as any; } };
  const rows: unknown[] = [];
  for (const query of ["peanut butter", "olive oil", "yogurt", "bread", "pasta sauce", "salad dressing"]) {
    const observed = new Map<string, SourceProductRecord>();
    const capture = (adapter: ProductEvidenceAdapter): ProductEvidenceAdapter => ({
      ...adapter, async read(ref) {
        const r = await adapter.read(ref); observed.set(`${r.source}:${r.sourceRecordId}`, r); return r;
      },
      ...(adapter.enrich ? { async enrich(ref: any, record: SourceProductRecord) {
        const r = await adapter.enrich!(ref, record); observed.set(`${r.source}:${r.sourceRecordId}`, r); return r;
      } } : {}),
    });
    const start = Date.now();
    const result = await catalogShoppingOptionsDevelopment(envelope.userId, { originalName: query, requirements: [] }, {
      sources, adapter: capture(createOpenFoodFactsSearchAdapter()), fallbackAdapter: capture(createUsdaBrandedAdapter()),
    });
    const row = { query, ms: Date.now() - start, available: result.catalogSearchAvailable,
      failures: result.providerFailures, inspected: observed.size,
      observedTargets: [...new Set([...observed.values()].flatMap(r => r.facts.filter(f => f.kind === "nutrition").map(f => f.target)))].sort(),
      products: result.catalogMatches.map(p => ({ key: p.productKey, brand: p.brand, name: p.name,
        source: p.source, sourceRecordId: p.sourceRecordId, benefits: p.nutritionalBenefits })) };
    rows.push(row);
    for (const product of result.catalogMatches) {
      expect(product.nutritionalBenefits?.length ?? 0).toBeLessThanOrEqual(2);
      for (const benefit of product.nutritionalBenefits ?? []) {
        expect(benefit.productKey).toBe(product.productKey);
        expect(benefit.comparison.productKey).not.toBe(product.productKey);
        expect(benefit.evidence.factIds.length).toBeGreaterThan(0);
      }
    }
    console.log("ASSIGNMENT3_CATALOG", JSON.stringify(row));
  }
  expect(rows).toHaveLength(6); // Availability is reported, never fabricated into a pass requirement.
}, 300_000);
