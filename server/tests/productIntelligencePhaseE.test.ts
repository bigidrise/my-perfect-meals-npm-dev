jest.mock("../db", () => ({ db: new Proxy({}, { get() { throw new Error("Database forbidden"); } }) }));
jest.mock("../utils/openaiSafe", () => ({ chatJson() { throw new Error("AI forbidden"); } }));
import { resolveProductNutritionalPriorities } from "../services/productDiscovery/productNutritionalPriorities";
import { productOptimizationDirections, compareProductOptimization, catalogSearchVocabulary } from "../services/productDiscovery/practicalProductSelection";
import { buildProductNutritionalBenefits } from "../services/productDiscovery/productNutritionalBenefits";
import { buildGuestEnvelope } from "../services/protocolEnvelope";
import { buildAnalysisProfile, buildCompactProtocolContext, deriveProtocolCards } from "../services/ingredientScanService";
import { resolveProductSubjectAuthority, type ProductSubjectSnapshot } from "../services/productDiscovery/subjectAuthority";
import { catalogShoppingOptionsDevelopment } from "../services/productDiscovery/catalogShoppingOptionsDevelopment";
import { scannedAlternativeCategory, verifiedGroceryCatalog, verifyDevelopmentScanResult } from "../services/productDiscovery/developmentGroceryVerification";
import { normalizeProductEvidence, type ProductEvidenceAdapter, type SourceProductRecord } from "../services/productDiscovery/productEvidenceAdapters";
import { shoppingCatalogPreservesIntent } from "../services/productDiscovery/shoppingCatalogIntent";
import { createOpenFoodFactsSearchAdapter } from "../services/productDiscovery/openFoodFactsSearchAdapter";

const subject = (shoppingGuidance: string[] = []): ProductSubjectSnapshot =>
  ({ status: "resolved", dietaryIdentity: [], shoppingGuidance, pregnancyActive: false, fingerprint: "synthetic-subject" } as ProductSubjectSnapshot);
function record(id: number, name = "Creamy peanut butter", brand = `Brand ${id}`, fiber = id): SourceProductRecord {
  return { source: "usda_branded", sourceRecordId: String(id), name, brand, variant: name,
    barcode: `0000000000${String(id).padStart(2, "0")}`, market: "United States", exactVariantMatch: true,
    observedAt: null, identityObservedAt: new Date().toISOString(), retrievedAt: new Date().toISOString(), facts: [
      { kind: "ingredients", originalStatement: "Peanuts", completeness: "unknown" },
      { kind: "nutrition", target: "fiber_g_per_100g", originalStatement: `Fiber ${fiber}g per 100g`,
        nutritionMeasurement: { value: fiber, unit: "g", basis: "per_100g" }, completeness: "unknown" },
    ] };
}
const candidate = (id: number, fiber: number) => normalizeProductEvidence(record(id, undefined, undefined, fiber));
const choices = (s: ProductSubjectSnapshot) => resolveProductNutritionalPriorities(s).map(p => `${p.direction}:${p.nutrient}`);

test.each([
  ["Metabolic Recovery", "PRIORITY NUTRIENTS: lean proteins (25g/meal); fiber (minimum 25g/day).", ["higher:fiber", "higher:protein"]],
  ["Anti-Inflammatory", "Increase fiber. Prefer olive oil.", ["higher:fiber"]],
  ["Maintenance", "Maintenance goal. Moderate calories. Maintain adequate energy.", []],
  ["Performance", "Increase fiber.\nMEAL TIMING: Pre-workout meals need lower fiber. Post-workout meals prioritize protein. Rest day meals can be lower in total calories.", ["higher:fiber"]],
  ["Minimum protein", "Adequate protein is required — minimum 1.8g/kg protein.", ["higher:protein"]],
  ["Temporary tolerance", "GLP-1 DAILY TOLERANCE STATE\nLower fiber.\nLower fat.", []],
  ["Competition phase", "COMPETITION PREP\nLower fiber.\nLower sodium.", []],
  ["Qualitative carbs", "Prioritize complex carbohydrates. Prioritize healthy fats.", []],
  ["Ambiguous", "Moderate fiber. Reduce sodium if indicated.", []],
  ["Opposing", "Increase fiber. Reduce fiber.", []],
  ["Moderation is clause-local", "Minimum 25g protein and moderate carbohydrates.", ["higher:protein"]],
  ["No total-fat inference", "Reduce saturated fats.", ["lower:saturated_fat"]],
  ["Provider avoidance", "Avoid high potassium foods.", ["lower:potassium"]],
])("%s resolves only general unambiguous priorities", (_label, guidance, expected) => {
  expect(choices(subject([guidance as string]))).toEqual(expect.arrayContaining(expected as string[]));
  expect(choices(subject([guidance as string]))).toHaveLength((expected as string[]).length);
});

test("ranking and green labels use identical directions and significance", () => {
  const s = subject(["Increase fiber. Lower fiber before training. Rest day meals can be lower in calories."]);
  const higher = candidate(1, 6), lower = candidate(2, 1);
  expect(productOptimizationDirections(s)).toEqual([{ target: "fiber", sign: 1 }]);
  expect(compareProductOptimization(higher, lower, s)).toBeLessThan(0);
  expect(buildProductNutritionalBenefits(higher, [lower], s, "peanut butter")).toEqual([
    expect.objectContaining({ nutrient: "fiber", direction: "higher" }),
  ]);
  expect(buildProductNutritionalBenefits(lower, [higher], s, "peanut butter")).toEqual([]);
  expect(productOptimizationDirections({ ...s, status: "unresolved" })).toEqual([]);
});

test("provider directions precede soft preferences; equal-authority conflicts remain unresolved", () => {
  const s = { ...subject(), shoppingPrioritySources: [
    { authority: "general" as const, guidance: "Increase fiber." },
    { authority: "provider" as const, guidance: "Restrict fiber." },
  ] };
  expect(choices(s)).toEqual(["lower:fiber"]);
  expect(choices({ ...s, shoppingPrioritySources: [...s.shoppingPrioritySources,
    { authority: "provider", guidance: "Increase fiber." }] })).toEqual([]);
  expect(choices({ ...s, shoppingPrioritySources: [
    ...s.shoppingPrioritySources.slice(0, 1), { authority: "provider", guidance: "Lower fiber before training." },
  ] })).toEqual(["higher:fiber"]);
});

test("provider optimization cannot be outvoted by a contrary soft product preference", () => {
  const richer = record(1, undefined, undefined, 6), lower = record(2, undefined, undefined, 1);
  const sodium = (value: number) => ({ kind: "nutrition" as const, target: "sodium_mg_per_100g",
    originalStatement: `Sodium ${value}mg per 100g`, completeness: "unknown" as const,
    nutritionMeasurement: { value, unit: "mg", basis: "per_100g" as const } });
  richer.facts = [...richer.facts, sodium(200)]; lower.facts = [...lower.facts, sodium(0)];
  const s = { ...subject(), shoppingPrioritySources: [
    { authority: "provider" as const, guidance: "Increase fiber." },
    { authority: "general" as const, guidance: "Reduce sodium." },
  ] };
  expect(compareProductOptimization(normalizeProductEvidence(richer), normalizeProductEvidence(lower), s)).toBeLessThan(0);
});

test("profile indicators and outcome cards use resolved identities, not mentions of other conditions", () => {
  const envelope = { ...buildGuestEnvelope(), userId: "synthetic", resolvedProtocolIds: ["metabolic-recovery", "anti-inflammatory"],
    goalType: "maintain" as const, conditionGuidanceBlocks: ["Compare with cardiac, renal, oncology and Performance Nutrition."] };
  expect(buildAnalysisProfile(envelope)).toEqual(expect.arrayContaining(["Metabolic Recovery", "Anti-inflammatory protocol", "Maintenance goal"]));
  for (const name of ["Cardiac protocol", "Renal protocol", "Oncology protocol", "Performance Nutrition", "Hormone optimization"])
    expect(buildAnalysisProfile(envelope)).not.toContain(name);
  expect(deriveProtocolCards(envelope).map(c => c.protocolKey)).toContain("metabolic-recovery");
  expect(buildCompactProtocolContext({ ...envelope, resolvedProtocolIds: ["cardiac"], conditionGuidanceBlocks: [] })).not.toContain("1500mg");
  expect(buildCompactProtocolContext({ ...envelope, thyroidSupport: true, thyroidType: "hypothyroid" })).not.toContain("avoid excess goitrogens");
});

test.each([
  ["diabetes", "Diabetes Management"], ["glp1", "GLP-1 protocol"], ["anti-inflammatory", "Anti-inflammatory protocol"],
  ["cardiac", "Cardiac protocol"], ["renal", "Renal protocol"], ["liver-support", "Liver support"],
  ["oncology-support", "Oncology protocol"], ["thyroid-support", "Thyroid support"],
  ["hormone-optimization", "Hormone optimization"], ["menopause", "Menopause support"],
  ["perimenopause", "Perimenopause support"], ["metabolic-recovery", "Metabolic Recovery"],
  ["competition-prep", "Competition Preparation"],
  ["alpha-gal-syndrome", "Alpha-gal support"],
])("resolved %s appears in the visible profile", (id, label) => {
  const envelope = { ...buildGuestEnvelope(), resolvedProtocolIds: [id], hasDiabetes: id === "diabetes",
    thyroidSupport: id === "thyroid-support" };
  expect(buildAnalysisProfile(envelope)).toContain(label);
  expect(deriveProtocolCards(envelope).length).toBeLessThanOrEqual(6);
});

test("pregnancy and ordinary Performance Nutrition stay excluded from product profiles while hormone optimization remains active", () => {
  const e = { ...buildGuestEnvelope(), performanceNutrition: true, hormoneOptimization: true,
    resolvedProtocolIds: ["pregnancy-support", "performance-nutrition"] };
  expect(buildAnalysisProfile(e)).toContain("Hormone optimization");
  expect(buildAnalysisProfile(e)).not.toContain("Performance Nutrition");
  expect(buildAnalysisProfile(e)).not.toContain("Pregnancy support");
  expect(deriveProtocolCards(e).map(c => c.protocolKey)).not.toContain("performance-nutrition");
  expect(e.performanceNutrition).toBe(true);
  expect(e.resolvedProtocolIds).toContain("performance-nutrition");
});

test("product prompts exclude ordinary Performance Nutrition without removing other guidance", () => {
  const performance = "🏋️ PERFORMANCE NUTRITION PROTOCOL — MANDATORY: Increase protein.";
  const cardiac = "CARDIAC PROTOCOL: Reduce sodium.";
  const competition = "COMPETITION PREP: Maintain adequate energy.";
  const e = {
    ...buildGuestEnvelope(),
    performanceNutrition: true,
    resolvedProtocolIds: ["performance-nutrition", "cardiac", "competition-prep"],
    medicalOptimization: ["performance-nutrition", "Reduce sodium."],
    conditionGuidanceBlocks: [performance, cardiac, competition],
  };
  const context = buildCompactProtocolContext(e);
  expect(context).not.toContain(performance);
  expect(context).not.toContain("performance-nutrition");
  expect(context).toContain("Medical optimization goals: Reduce sodium.");
  expect(e.medicalOptimization).toContain("performance-nutrition");
  expect(context).toContain(cardiac);
  expect(context).toContain(competition);
  expect(buildAnalysisProfile(e)).not.toContain("Performance Nutrition");
  expect(buildAnalysisProfile(e)).toContain("Cardiac protocol");
  expect(buildAnalysisProfile(e)).toContain("Competition Preparation");
  expect(e.conditionGuidanceBlocks).toContain(performance);
});

test.each([
  ["hypothyroid", "Hypothyroid support"], ["hashimotos", "Hashimoto's support"], ["hyperthyroid", "Hyperthyroid support"],
])("resolved thyroid subtype %s retains its precise indicator", (thyroidType, label) => {
  expect(buildAnalysisProfile({ ...buildGuestEnvelope(), thyroidSupport: true, thyroidType })).toContain(label);
});

test.each([
  ["type_1_diabetes", "Type 1 Diabetes"], ["type2diabetes", "Type 2 Diabetes"], ["prediabetes", "Prediabetes"],
])("resolved diabetes subtype %s is not guessed to be Type 2", (id, label) => {
  expect(buildAnalysisProfile({ ...buildGuestEnvelope(), hasDiabetes: true, resolvedProtocolIds: [id] })).toContain(label);
});

const envelope = () => ({ ...buildGuestEnvelope(), userId: "synthetic-subject", medicalOptimization: ["Increase fiber."] });
function sources(e = envelope()) {
  return { async loadEnvelope() { return e; }, async activeHouseholdProfileId() { return null; },
    async resolveFoodContext() { return { actorUserId: e.userId, subjectUserId: e.userId, status: "resolved", internalFingerprint: "offline",
      diet: { stored: e.dietaryIdentity, source: "profile" }, safety: { allergies: e.allergies, avoidedFoods: [], dislikedFoods: [] },
      nutrition: null, nutritionPriorities: { selectedPriorityIds: ["fiber_rich_foods"] }, gaps: [] } as any; } };
}
test("shared product authority excludes Performance Nutrition while retaining independent priorities", async () => {
  const performance = "🏋️ PERFORMANCE NUTRITION PROTOCOL — MANDATORY: Increase protein.";
  const cardiac = "CARDIAC PROTOCOL: Reduce sodium.";
  const e = {
    ...envelope(),
    performanceNutrition: true,
    resolvedProtocolIds: ["performance-nutrition", "cardiac"],
    medicalOptimization: ["performance-nutrition", "Increase fiber."],
    conditionGuidanceBlocks: [performance, cardiac],
  };
  const request = {
    actorUserId: e.userId,
    subjectUserId: e.userId,
    subjectKind: "account" as const,
    dateISO: "2026-11-30",
    includeShoppingGuidance: true,
  };
  const resolved = await resolveProductSubjectAuthority(request, sources(e));

  expect(resolved.status).toBe("resolved");
  expect(resolved.profileFactors).not.toContain("Performance Nutrition");
  expect(resolved.profileFactors).toContain("Cardiac protocol");
  expect(resolved.profileFactors).toContain("Fiber-Rich Foods");
  expect(resolved.shoppingGuidance).not.toContain(performance);
  expect(resolved.shoppingGuidance).not.toContain("performance-nutrition");
  expect(resolved.medicalOptimizationNames).not.toContain("performance-nutrition");
  expect(resolved.medicalOptimizationNames).toContain("Increase fiber.");
  expect(resolved.shoppingPrioritySources?.map(s => s.guidance)).not.toContain("performance-nutrition");
  expect(e.medicalOptimization).toContain("performance-nutrition");
  expect(resolved.shoppingGuidance).toContain(cardiac);
  expect(choices(resolved)).not.toContain("higher:protein");
  expect(choices(resolved)).toContain("lower:sodium");
  expect(choices(resolved)).toContain("higher:fiber");
  expect(e.performanceNutrition).toBe(true);
  expect(e.conditionGuidanceBlocks).toContain(performance);
});

function adapter(records: SourceProductRecord[]): ProductEvidenceAdapter {
  return { source: "usda_branded", async search() {
    return { references: records.map(r => ({ source: r.source, sourceRecordId: r.sourceRecordId })), nextCursor: null };
  }, async read(ref) { return records.find(r => r.sourceRecordId === ref.sourceRecordId)!; } };
}
test("selected subject-owned food priorities reach both indicators and shared optimization, without an owner fallback", async () => {
  const e = envelope(), request = { actorUserId: e.userId, subjectUserId: e.userId, subjectKind: "account" as const,
    dateISO: "2026-11-30", includeShoppingGuidance: true };
  const resolved = await resolveProductSubjectAuthority(request, sources(e));
  expect(resolved.profileFactors).toContain("Fiber-Rich Foods");
  expect(choices(resolved)).toContain("higher:fiber");
  await expect(resolveProductSubjectAuthority(request, { ...sources(e),
    async resolveFoodContext() { return { ...(await sources(e).resolveFoodContext()), subjectUserId: "someone-else" }; } }))
    .rejects.toThrow("different actor or nutrition subject");
});

test.each([
  ["peanut butter", "peanut butter"], ["mantequilla de cacahuate", "peanut butter"],
  ["crema de maní", "peanut butter"], ["honey", "honey"], ["miel", "honey"],
  ["olive oil", "olive oil"], ["aceite de oliva", "olive oil"],
  ["salad dressing", "salad dressing"], ["aderezo para ensalada", "salad dressing"],
  ["yogur", "yogurt"], ["salsa para pasta", "pasta sauce"], ["jugo de naranja", "orange juice"],
])("bounded taxonomy vocabulary %s → %s", (input, expected) => expect(catalogSearchVocabulary(input)).toBe(expected));

test.each([
  ["Jif Creamy Peanut Butter", "peanut butter"],
  ["Chef Boyardee Spaghetti & Meatballs", "spaghetti meatballs"],
  ["Original Juice Co. Black Label Orange Juice", "orange juice"],
  ["Canned Chef Boyardee Spaghetti & Meatballs", "canned spaghetti meatballs"],
])("scan identity %s has a distinct category search %s", (input, expected) =>
  expect(scannedAlternativeCategory(input)).toBe(expected));

test("exact narrow tags support multilingual classification; broad, contradictory and compound roles do not", () => {
  expect(shoppingCatalogPreservesIntent("peanut butter", { name: "Crema de maní", category: "en:peanut-butters" })).toBe(true);
  expect(shoppingCatalogPreservesIntent("peanut butter", { name: "Unknown food", category: "en:spreads" })).toBe(false);
  expect(shoppingCatalogPreservesIntent("peanut butter", { name: "Crema de maní" })).toBe(false);
  expect(shoppingCatalogPreservesIntent("peanut butter", { name: "Peanut butter", category: "en:salad-dressings" })).toBe(false);
  expect(shoppingCatalogPreservesIntent("olive oil", { name: "Mayonnaise with olive oil", category: "en:olive-oils" })).toBe(false);
  expect(shoppingCatalogPreservesIntent("orange juice", { name: "Orange juice drink", category: "en:orange-juices" })).toBe(false);
  expect(shoppingCatalogPreservesIntent("canned tuna", { name: "Tuna", category: "frozen meals" })).toBe(false);
});

test("one bounded category lookup excludes the exact scan before filling three other-brand slots; generic searches do not exclude", async () => {
  const records = [record(1, "Creamy peanut butter", "Jif"), record(2), record(3), record(4)];
  const e = envelope();
  const lookup = (async (userId: string, ingredient: any, options: any) =>
    catalogShoppingOptionsDevelopment(userId, ingredient, { ...options, sources: sources(e), adapter: adapter(records) })) as any;
  const scan = await verifiedGroceryCatalog(e.userId, "peanut butter", lookup, { name: "Jif Creamy peanut butter" });
  expect(scan.scannedProduct?.brand).toBe("Jif");
  expect(scan.products).toHaveLength(3);
  expect(scan.products.every(p => p.brand !== "Jif")).toBe(true);
  expect(scan.alternatives.map(p => p.productKey)).not.toContain(scan.scannedProduct?.productKey);
  const generic = await verifiedGroceryCatalog(e.userId, "peanut butter", lookup);
  expect(generic.scannedProduct).toBeUndefined();
  expect(generic.products).toHaveLength(3);
  expect(generic.searched).toBe(4);
});

test("front-label analysis keeps unknown exact evidence while retaining legitimate category alternatives", async () => {
  const e = envelope(), records = [record(1), record(2)];
  const lookup = jest.fn(async (u, i, opts) =>
    catalogShoppingOptionsDevelopment(u, i, { ...opts, sources: sources(e), adapter: adapter(records) })) as any;
  const result = await verifyDevelopmentScanResult(e.userId, {
    productName: "Jif Creamy Peanut Butter", gradeUnavailable: true, alignmentGrade: "B", verdictLevel: "caution",
    isFrontLabel: true, productNameMissing: false, analysisMethod: "full_product_advisor", fallbackUsed: false,
    overallSummary: "Unverified front label", extractedIngredients: [], ingredientConsiderations: [],
    mayNotAlignWith: [], betterFor: [], highRiskFindings: [], whatMattersMost: [], householdNotes: [],
    betterAlternatives: [], scoreCards: {}, outcomeCards: [], profileFactorsUsed: [], analysisProfile: [],
  } as any, e, lookup);
  expect(lookup).toHaveBeenCalledTimes(1);
  expect(lookup.mock.calls[0][1].originalName).toBe("peanut butter");
  expect(result.betterAlternatives).toHaveLength(2);
  expect(result.gradeUnavailable).toBe(true);
  expect(result.verdictLevel).not.toBe("buy");
  expect(result.betterAlternatives.every(p => !!p.productKey)).toBe(true);
});

test("the same scanned barcode cannot return under an alternate catalog name", async () => {
  const primary = record(1, "Creamy peanut butter", "Jif");
  const alias = { ...record(5, "Peanut butter creamy original", "Jif"), barcode: primary.barcode };
  const result = await catalogShoppingOptionsDevelopment(envelope().userId, { originalName: "peanut butter", requirements: [] }, {
    sources: sources(), adapter: adapter([primary, alias, record(2), record(3), record(4)]),
    scanIdentity: { name: "Jif Creamy peanut butter" },
  });
  expect(result.catalogMatches).toHaveLength(3);
  expect(result.catalogMatches.every(p => p.barcode !== primary.barcode)).toBe(true);
});

test("OFF exact category tags are search leads only: US and exact barcode/detail verification remain required", async () => {
  const fetcher = jest.fn(async () => ({ ok: true, json: async () => ({ hits: [
    { code: "012345678905", product_name: "Crema de maní", brands: ["en:fixture"], countries: ["en:united-states"], categories: ["en:peanut-butters"] },
    { code: "012345678912", product_name: "Crema de maní", brands: ["en:fixture"], countries: ["en:spain"], categories: ["en:peanut-butters"] },
  ] }) })) as any;
  const off = createOpenFoodFactsSearchAdapter(fetcher);
  const intent = { searchCategories: [{ category: "peanut butter" }], purpose: "food" } as any;
  const leads = await off.search(intent, null, 3);
  expect(leads.references).toHaveLength(1);
  await expect(off.read(leads.references[0])).rejects.toThrow(); // Search is not package evidence.
});

test.each([
  ["honey", "Honey", "Honey", "en:honeys"],
  ["olive oil", "Extra virgin olive oil", "Olive oil", "en:olive-oils"],
  ["salad dressing", "Salad dressing", "Olive oil, vinegar", "en:salad-dressings"],
  ["yogurt", "Plain yogurt", "Milk, cultures", "en:yogurts"],
  ["pasta sauce", "Tomato pasta sauce", "Tomatoes", "en:pasta-sauces"],
  ["spaghetti meatballs", "Spaghetti and meatballs", "Spaghetti, beef meatballs, tomatoes", "en:canned-meals"],
  ["orange juice", "Orange juice from concentrate", "Orange juice", "en:orange-juices"],
])("integrated %s category retains legitimate food in its intended role", async (query, name, ingredients, category) => {
  const records = [1, 2, 3].map(id => {
    const r = record(id, name);
    return { ...r, category, facts: r.facts.map(f => f.kind === "ingredients" ? { ...f, originalStatement: ingredients } : f) };
  });
  const result = await catalogShoppingOptionsDevelopment(envelope().userId, { originalName: query, requirements: [] }, {
    sources: sources(), adapter: adapter(records),
  });
  expect(result.catalogMatches).toHaveLength(3);
  expect(result.catalogMatches.every(p => p.name === name)).toBe(true);
});

test("missing nutrition cannot create a useful catalog card or green nutritional claim", async () => {
  const r = record(1), incomplete = { ...r, facts: r.facts.filter(f => f.kind !== "nutrition") };
  const result = await catalogShoppingOptionsDevelopment(envelope().userId, { originalName: "peanut butter", requirements: [] }, {
    sources: sources(), adapter: adapter([incomplete]),
  });
  expect(result.catalogMatches).toEqual([]);
  expect(buildProductNutritionalBenefits(normalizeProductEvidence(incomplete), [candidate(2, 8)], subject(["Increase fiber."]), "peanut butter")).toEqual([]);
});

test.each(["en", "es"])("language %s and measurement preferences do not alter source facts or activate a new market", async preferredLanguage => {
  const records = [record(1), record(2), record(3)];
  const snapshots = [];
  for (const measurementSystem of ["imperial", "metric"] as const) {
    const e = { ...envelope(), preferredLanguage, measurementSystem };
    const result = await catalogShoppingOptionsDevelopment(e.userId, {
      originalName: preferredLanguage === "es" ? "mantequilla de cacahuate" : "peanut butter", requirements: [],
    }, { sources: sources(e), adapter: adapter(records) });
    snapshots.push(result.catalogMatches.map(p => ({ key: p.productKey, nutrition: p.nutrition })));
  }
  expect(snapshots[0]).toHaveLength(3);
  expect(snapshots[0]).toEqual(snapshots[1]);
});
