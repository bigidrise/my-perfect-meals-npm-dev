/** Offline Phase 1 coverage: no member database or real providers. */
jest.mock("../db", () => ({
  db: new Proxy({}, { get() { throw new Error("Shared database forbidden in runtime parity tests"); } }),
}));
jest.mock("../utils/openaiSafe", () => ({
  openai: {},
  chatJson: () => { throw new Error("AI forbidden in runtime parity tests"); },
}));
jest.mock("../services/productDiscovery/catalogProductInterpretation", () => ({
  interpretCatalogProduct: () => { throw new Error("Extra AI interpretation forbidden"); },
}));

import { buildSync } from "esbuild";
import vm from "node:vm";
import path from "node:path";
import { buildGuestEnvelope } from "../services/protocolEnvelope";
import { approvedProductDiscoveryEnabled } from "../../shared/productDiscoveryCapability";
import { findProductDevelopment } from "../services/productDiscovery/findProductDevelopment";
import { catalogShoppingOptionsDevelopment } from "../services/productDiscovery/catalogShoppingOptionsDevelopment";
import { verifiedGroceryCatalog } from "../services/productDiscovery/developmentGroceryVerification";
import type { ProductEvidenceAdapter, SourceProductRecord } from "../services/productDiscovery/productEvidenceAdapters";

const runtimes = [
  ["development", undefined],
  ["production", undefined],
  ["development", "1"],
  ["production", "1"],
] as const;

function sources(extra: Record<string, unknown> = {}) {
  const envelope = { ...buildGuestEnvelope(), userId: "synthetic-runtime-parity",
    conditionGuidanceBlocks: ["Reduce sodium."], ...extra };
  return {
    async resolveFoodContext() {
      return {
        actorUserId: envelope.userId, subjectUserId: envelope.userId, status: "resolved",
        internalFingerprint: "synthetic-runtime-context", diet: { stored: envelope.dietaryIdentity, source: "profile" },
        safety: { allergies: envelope.allergies, avoidedFoods: envelope.avoidances ?? [],
          dislikedFoods: [], glp1MealAuthorityActive: false }, nutrition: null, gaps: [],
      } as any;
    },
    async loadEnvelope() { return envelope; },
    async activeHouseholdProfileId() { return null; },
  };
}

function record(id: number, sodium: number): SourceProductRecord {
  return {
    source: "usda_branded", sourceRecordId: String(id), name: "Pasta sauce", brand: `Fixture ${id}`,
    variant: "Pasta sauce", barcode: `00000000000${id}`, market: "United States",
    exactVariantMatch: true, observedAt: null,
    identityObservedAt: new Date().toISOString(), retrievedAt: new Date().toISOString(),
    facts: [
      { kind: "ingredients", originalStatement: "Tomatoes, olive oil", completeness: "unknown" },
      { kind: "nutrition", target: "sodium_mg_per_100g", originalStatement: `Sodium ${sodium} mg per 100g`,
        completeness: "unknown", nutritionMeasurement: { value: sodium, unit: "mg", basis: "per_100g" } },
    ],
  };
}

function adapter(records: SourceProductRecord[]): ProductEvidenceAdapter {
  return {
    source: "usda_branded",
    async search() {
      return { references: records.map(r => ({ source: r.source, sourceRecordId: r.sourceRecordId })), nextCursor: null };
    },
    async read(ref) {
      const found = records.find(r => r.sourceRecordId === ref.sourceRecordId);
      if (!found) throw new Error("Unexpected fixture identity");
      return found;
    },
  };
}

describe.each(runtimes)("approved discovery in %s / deployment=%s", (environment, deployment) => {
  let previousEnvironment: string | undefined;
  let previousDeployment: string | undefined;
  beforeEach(() => {
    previousEnvironment = process.env.NODE_ENV;
    previousDeployment = process.env.REPLIT_DEPLOYMENT;
    process.env.NODE_ENV = environment;
    if (deployment === undefined) delete process.env.REPLIT_DEPLOYMENT;
    else process.env.REPLIT_DEPLOYMENT = deployment;
  });
  afterEach(() => {
    if (previousEnvironment === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previousEnvironment;
    if (previousDeployment === undefined) delete process.env.REPLIT_DEPLOYMENT;
    else process.env.REPLIT_DEPLOYMENT = previousDeployment;
  });

  test.each(["pasta sauce", "salsa para pasta"])("retrieves, ranks and verifies exact products for %s", async query => {
    const options = { sources: sources(), adapter: adapter([record(3, 500), record(1, 100), record(2, 300)]) };
    const coach = await findProductDevelopment("synthetic-runtime-parity", query, options);
    expect(approvedProductDiscoveryEnabled()).toBe(true);
    // Verify exact identities without imposing obsolete comparative ranking.
    expect(coach.catalogMatches.map(p => p.sourceRecordId).sort()).toEqual(["1", "2", "3"]);
    const expectedSodium: Record<string, number> = {
      "1": 100, "2": 300, "3": 500,
    };
    for (const product of coach.catalogMatches) {
      expect(product.nutritionalBenefits).toEqual([]);
      expect(product.nutritionalObservations).toEqual(expect.arrayContaining([
        expect.objectContaining({
          version: "product-observation.v1",
          productKey: product.productKey,
          nutrient: "sodium",
          direction: "lower",
          measurement: {
            basis: "per_100g",
            unit: "mg",
            value: expectedSodium[product.sourceRecordId],
          },
        }),
      ]));
    }
    const shopping = await catalogShoppingOptionsDevelopment("synthetic-runtime-parity",
      { originalName: query, requirements: [] }, options);
    const scan = await verifiedGroceryCatalog("synthetic-runtime-parity", query,
      (userId, ingredient) => catalogShoppingOptionsDevelopment(userId, ingredient, options));
    expect(shopping.catalogMatches.map(p => p.productKey)).toEqual(coach.catalogMatches.map(p => p.productKey));
    expect(scan.products.map(p => p.productKey)).toEqual(coach.catalogMatches.map(p => p.productKey));
    expect(scan.alternatives).toHaveLength(3);
  });

  test.each([
    ["allergy", { allergies: ["milk"] }, "Milk, cultures"],
    ["dietary identity", { dietaryIdentity: ["vegan"] }, "Milk, cultures"],
    ["avoidance", { avoidances: ["peanuts"] }, "Tomatoes, peanuts"],
    ["religious identity", { dietaryIdentity: ["halal"] }, "Tomatoes, pork"],
    ["Spanish allergy", { allergies: ["milk"] }, "Leche, cultivos"],
    ["Spanish dietary identity", { dietaryIdentity: ["vegan"] }, "Leche, cultivos"],
    ["Spanish avoidance", { avoidances: ["peanuts"] }, "Tomates, cacahuates"],
    ["Spanish religious identity", { dietaryIdentity: ["halal"] }, "Tomates, cerdo"],
  ])("still rejects a positive %s conflict", async (_label, profile, ingredients) => {
    const product = record(1, 100);
    product.facts[0].originalStatement = ingredients as string;
    const result = await catalogShoppingOptionsDevelopment("synthetic-runtime-parity",
      { originalName: "pasta sauce", requirements: [] },
      { sources: sources(profile as Record<string, unknown>), adapter: adapter([product]) });
    expect(result.catalogMatches).toEqual([]);
  });

  test.each([
    ["English plant milk", { allergies: ["milk"] }, "Tomatoes, almond milk"],
    ["Spanish plant milk", { allergies: ["milk"] }, "Tomates, leche de almendras"],
    ["English vegan plant milk", { dietaryIdentity: ["vegan"] }, "Tomatoes, oat milk"],
    ["Spanish vegan plant milk", { dietaryIdentity: ["vegan"] }, "Tomates, leche de avena"],
  ])("preserves a catalog reference for %s", async (_label, profile, ingredients) => {
    const product = record(1, 100);
    product.facts[0].originalStatement = ingredients as string;
    const result = await catalogShoppingOptionsDevelopment("synthetic-runtime-parity",
      { originalName: "pasta sauce", requirements: [] },
      { sources: sources(profile as Record<string, unknown>), adapter: adapter([product]) });
    expect(result.catalogMatches).toHaveLength(1);
  });

  test.each([
    ["English mixed dairy", { allergies: ["milk"] }, "Tomatoes, almond milk, milk"],
    ["Spanish mixed dairy", { allergies: ["milk"] }, "Tomates, leche de almendras, leche"],
    ["Spanish almond allergy", { allergies: ["almond"] }, "Tomates, leche de almendras"],
    ["Spanish explicit peanut declaration", { allergies: ["peanuts"] }, "Tomates, contiene cacahuates"],
  ])("rejects %s despite other ingredients", async (_label, profile, ingredients) => {
    const product = record(1, 100);
    product.facts[0].originalStatement = ingredients as string;
    const result = await catalogShoppingOptionsDevelopment("synthetic-runtime-parity",
      { originalName: "pasta sauce", requirements: [] },
      { sources: sources(profile as Record<string, unknown>), adapter: adapter([product]) });
    expect(result.catalogMatches).toEqual([]);
  });

  test.each([
    ["English declared allergen", "declared_allergens", "Milk"],
    ["Spanish declared allergen", "declared_allergens", "Leche"],
    ["English precautionary trace", "precautionary_allergens", "Milk"],
    ["Spanish precautionary trace", "precautionary_allergens", "Leche"],
  ] as const)("excludes products with %s", async (_label, kind, statement) => {
    const product = record(1, 100);
    product.facts.push({
      kind,
      originalStatement: statement,
      completeness: "unknown",
      ...(kind === "precautionary_allergens"
        ? { precautionaryStatus: "declared_present" as const }
        : {}),
    });
    const result = await catalogShoppingOptionsDevelopment("synthetic-runtime-parity",
      { originalName: "pasta sauce", requirements: [] },
      { sources: sources({ allergies: ["milk"] }), adapter: adapter([product]) });
    expect(result.catalogMatches).toEqual([]);
  });

  test("unresolved clinical rules never become approval or a profile-matched claim", async () => {
    const result = await catalogShoppingOptionsDevelopment("synthetic-runtime-parity",
      { originalName: "pasta sauce", requirements: [] }, {
        sources: sources({ medicalHardLimits: ["Physician-directed sodium restriction"] }),
        adapter: adapter([record(1, 100)]),
      });
    expect(result.catalogMatches).toHaveLength(1);
    expect(result.catalogMatches[0].shoppingSelection?.eligible).not.toBe(true);
    expect(result.catalogMatches[0].evidenceStatus).toBe("needs_verification");
    expect(result.catalogMatches[0].recommendationStatus).toBe("review");
  });
});

test.each([true, false])("the real frontend catalog capability bundles with DEV=%s and no opt-in flag", development => {
  const built = buildSync({
    entryPoints: ["client/src/lib/groceryCoachCatalogGate.ts"], bundle: true, write: false,
    platform: "node", format: "cjs", alias: { "@shared": path.resolve("shared") },
    define: { "import.meta.env": JSON.stringify({ DEV: development, PROD: !development,
      VITE_GROCERY_CATALOG_PRODUCTION_ENABLED: "false" }) },
  });
  const module = { exports: {} as { groceryCoachCatalogEnabled?: boolean } };
  vm.runInNewContext(built.outputFiles[0].text, { module, exports: module.exports });
  expect(module.exports.groceryCoachCatalogEnabled).toBe(true);
});
