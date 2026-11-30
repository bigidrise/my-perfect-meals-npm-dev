/** Explicit opt-in: public catalogs + ONE existing analysis flow, synthetic
 * profile authority, no customer database, writes, images or choice memory.
 */
jest.mock("../db", () => ({ db: new Proxy({}, { get() { throw new Error("Customer database forbidden"); } }) }));
jest.mock("../services/protocolEnvelope", () => ({
  ...jest.requireActual("../services/protocolEnvelope"), loadUserProtocolEnvelope: jest.fn(),
}));
jest.mock("../services/groceryChoiceMemory", () => ({
  ...jest.requireActual("../services/groceryChoiceMemory"), developmentGroceryChoiceStore: jest.fn(async () => null),
}));
jest.mock("../services/productDiscovery/catalogShoppingOptionsDevelopment", () => ({ catalogShoppingOptionsDevelopment: jest.fn() }));
jest.mock("../services/productDiscovery/catalogProductInterpretation", () => ({
  interpretCatalogProduct() { throw new Error("Additional AI interpretation forbidden"); },
}));
import { buildGuestEnvelope, loadUserProtocolEnvelope } from "../services/protocolEnvelope";
import { analyzeProductByName } from "../services/ingredientScanService";
import { catalogShoppingOptionsDevelopment } from "../services/productDiscovery/catalogShoppingOptionsDevelopment";
import { createOpenFoodFactsSearchAdapter } from "../services/productDiscovery/openFoodFactsSearchAdapter";
import { createUsdaBrandedAdapter } from "../services/productDiscovery/usdaBrandedAdapter";
import * as model from "../utils/openaiSafe";

const live = process.env.PHASE_H_LIVE === "1" ? test : test.skip;
live("actual category/named retrieval and exact-record nutritional assessment", async () => {
  const prior = process.env.NODE_ENV;
  process.env.NODE_ENV = "development";
  try {
    const envelope = { ...buildGuestEnvelope(), userId: "phase-h-synthetic",
      goalType: "maintain" as const, resolvedProtocolIds: ["cardiac"],
      conditionGuidanceBlocks: ["CARDIAC PROTOCOL:\nReduce sodium. Increase fiber and protein."] };
    (loadUserProtocolEnvelope as jest.Mock).mockResolvedValue(envelope);
    const sources = {
      async loadEnvelope() { return envelope; }, async activeHouseholdProfileId() { return null; },
      async resolveFoodContext() { return { actorUserId: envelope.userId, subjectUserId: envelope.userId,
        status: "resolved", internalFingerprint: "synthetic", diet: { stored: [], source: "profile" },
        safety: { allergies: [], avoidedFoods: [], dislikedFoods: [], glp1MealAuthorityActive: false },
        nutrition: null, gaps: [] } as any; },
    };
    const catalog = jest.requireActual("../services/productDiscovery/catalogShoppingOptionsDevelopment").catalogShoppingOptionsDevelopment as
      typeof catalogShoppingOptionsDevelopment;
    const lookup = (query: string) => catalog(envelope.userId, { originalName: query, requirements: [] }, {
      sources, adapter: createOpenFoodFactsSearchAdapter(), fallbackAdapter: createUsdaBrandedAdapter(),
    });
    const results: Awaited<ReturnType<typeof catalogShoppingOptionsDevelopment>>[] = [];
    for (const query of ["pasta sauce", "peanut butter", "spaghetti meatballs", "orange juice"]) {
      const found = await lookup(query);
      results.push(found);
      console.log("PHASE_H_CATALOG", JSON.stringify({ query, failures: found.providerFailures,
        products: found.catalogMatches.map(p => ({ key: p.productKey, name: p.name, brand: p.brand,
          source: p.source, benefits: p.nutritionalBenefits })) }));
      const first = found.catalogMatches[0];
      if (first) {
        const namedQuery = first.name.toLowerCase().startsWith(first.brand.toLowerCase())
          ? first.name : `${first.brand} ${first.name}`;
        const named = await lookup(namedQuery);
        console.log("PHASE_H_NAMED", JSON.stringify({ query: namedQuery,
          exactReturned: named.catalogMatches.some(p => p.productKey === first.productKey),
          failures: named.providerFailures, returned: named.catalogMatches.map(p => ({ key: p.productKey, name: p.name, brand: p.brand })) }));
      }
    }
    // Retain observed exact records, not manufactured successes when a separate
    // name search misses. This isolates assessment from provider search ranking.
    const observed = results.find(r => r.catalogMatches.some(p => p.brand && p.ingredients && p.nutrition.length >= 3));
    const exact = observed?.catalogMatches.find(p => p.brand && p.ingredients && p.nutrition.length >= 3);
    if (!observed || !exact) {
      console.log("PHASE_H_ASSESSMENT", JSON.stringify({ assessed: false, reason: "No sufficiently evidenced identifiable product returned" }));
      return;
    }
    (catalogShoppingOptionsDevelopment as jest.Mock).mockResolvedValue(observed);
    const inference = jest.spyOn(model, "chatJson");
    const name = exact.name.toLowerCase().startsWith(exact.brand.toLowerCase()) ? exact.name : `${exact.brand} ${exact.name}`;
    const assessed = await analyzeProductByName(name, envelope.userId, { memoryStore: null });
    console.log("PHASE_H_ASSESSMENT", JSON.stringify({ assessed: true, mode: "observed-exact-record-with-synthetic-authority",
      name, source: exact.source, record: exact.sourceRecordId, originalNutrition: exact.nutrition,
      ingredientDeclaration: exact.ingredients, grade: assessed.alignmentGrade,
      gradeAvailable: !assessed.gradeUnavailable, gradeReason: assessed.gradeReason,
      fallbackUsed: assessed.fallbackUsed, failureReason: assessed.failureReason,
      verdictLevel: assessed.verdictLevel, verdict: assessed.verdict,
      cards: assessed.scoreCards, inferenceCalls: inference.mock.calls.length,
      alternatives: assessed.betterAlternatives.map(p => ({ name: p.category, benefits: p.nutritionalBenefits })) }));
    expect(inference.mock.calls.length).toBeLessThanOrEqual(2); // Existing bounded correction, not a new stage.
    expect(assessed.betterAlternatives.length).toBeLessThanOrEqual(3);
    inference.mockRestore();
  } finally { process.env.NODE_ENV = prior; }
}, 240_000);
