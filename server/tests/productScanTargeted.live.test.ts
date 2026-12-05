/**
 * Explicit opt-in live provider/model check. No member DB access, saved choices,
 * authentication changes or writes. Input text is derived from a real USDA
 * catalog record, not a camera capture or proof of the current physical label.
 */
jest.mock("../db", () => ({
  db: new Proxy({}, { get() { throw new Error("Member database forbidden in isolated live scan check"); } }),
}));
import { buildGuestEnvelope } from "../services/protocolEnvelope";
import * as protocol from "../services/protocolEnvelope";
import * as catalog from "../services/productDiscovery/catalogShoppingOptionsDevelopment";
import { createUsdaBrandedAdapter } from "../services/productDiscovery/usdaBrandedAdapter";
import { catalogProviderFetch } from "../services/productDiscovery/catalogProviderFetch";
import { analyzeFullProduct } from "../services/ingredientScanService";
import * as scanResearch from "../services/productDiscovery/productScanResearch";
import { writeFileSync } from "node:fs";

const live = process.env.PRODUCT_SCAN_TARGETED_LIVE === "1" ? test : test.skip;
live("real catalog → text assessment → progressive alternative research, with no member writes", async () => {
  const userId = "synthetic-live-product-scan";
  const envelope = { ...buildGuestEnvelope(), userId, goalType: "maintain" as const };
  const sources = {
    async resolveFoodContext() { return {
      actorUserId: userId, subjectUserId: userId, status: "resolved", internalFingerprint: "synthetic-live",
      diet: { stored: [], source: "profile" },
      safety: { allergies: [], avoidedFoods: [], dislikedFoods: [], glp1MealAuthorityActive: false },
      nutrition: null, gaps: [],
    } as any; },
    async loadEnvelope() { return envelope; },
    async activeHouseholdProfileId() { return null; },
  };
  const provider = createUsdaBrandedAdapter(catalogProviderFetch);
  const page = await provider.search({ requestedFood: "whole milk", purpose: "drink",
    searchCategories: [{ category: "whole milk", preservesPurpose: true, adaptationReasonRequirementIds: [] }] }, null, 1);
  expect(page.references.length).toBeGreaterThan(0);
  const record = await provider.read(page.references[0]);
  const declaration = record.facts.find(fact => fact.kind === "ingredients")?.originalStatement;
  const nutrition = record.facts.filter(fact => fact.kind === "nutrition").map(fact => fact.originalStatement).join("\n");
  expect(declaration).toBeTruthy();
  expect(nutrition).toBeTruthy();
  const originalLookup = catalog.catalogShoppingOptionsDevelopment;
  const envelopeSpy = jest.spyOn(protocol, "loadUserProtocolEnvelope").mockResolvedValue(envelope);
  const referenceSpy = jest.spyOn(scanResearch, "scannedNutritionReference");
  const catalogSpy = jest.spyOn(catalog, "catalogShoppingOptionsDevelopment")
    .mockImplementation((user, ingredient, options) => originalLookup(user, ingredient, { ...options, sources }));
  try {
    const result = await analyzeFullProduct(`${record.brand} ${record.name}`, declaration!, userId, nutrition);
    const report = {
      input: { name: record.name, brand: record.brand, source: record.source, sourceRecordId: record.sourceRecordId,
        note: "Real catalog-derived input text, not a camera capture or current-package verification." },
      grade: result.alignmentGrade, gradeUnavailable: result.gradeUnavailable, gradeReason: result.gradeReason,
      gradeEvidence: result.productScanGradeEvidence, verdict: result.verdict,
      alternatives: result.betterAlternatives.map(product => ({ name: product.category, status: product.evidenceStatus })),
      research: result.productScanSearchReport, analysisFallback: result.fallbackUsed,
      suppliedNutritionText: nutrition,
      transcribedPanel: referenceSpy.mock.calls.at(-1)?.[2],
      capturedNutrition: result.scannedNutritionReference?.facts.map(fact => ({
        kind: fact.kind, target: fact.target, statement: fact.statement, measurement: fact.nutritionMeasurement,
      })),
    };
    writeFileSync(".local/verification/scan-targeted-live-result.json", JSON.stringify(report, null, 2));
    expect(result.fallbackUsed).toBe(false);
    expect(result.productScanSearchReport?.attempts.length).toBeGreaterThan(0);
    expect(result.betterAlternatives.length).toBeLessThanOrEqual(3);
    expect(result.betterAlternatives.every(product => product.productKey && product.catalogProduct)).toBe(true);
    expect(result.gradeUnavailable).toBe(false);
  } finally { envelopeSpy.mockRestore(); catalogSpy.mockRestore(); referenceSpy.mockRestore(); }
}, 180000);
