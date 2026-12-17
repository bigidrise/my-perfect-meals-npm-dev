import { CATALOG_FOOD_CATEGORIES, catalogFoodCategory, exactCatalogCategoryTag } from "../../shared/catalogFoodCategories";
import { shoppingCatalogPreservesIntent } from "../services/productDiscovery/shoppingCatalogIntent";
import { shoppingCatalogPresentation } from "../services/productDiscovery/shoppingCatalogGuidance";
import { buildProductNutritionalObservations } from "../services/productDiscovery/productNutritionalBenefits";
import { normalizeProductEvidence } from "../services/productDiscovery/productEvidenceAdapters";
import { stripNonEssentialPrepNotes, catalogSearchVocabulary } from "../services/productDiscovery/practicalProductSelection";
import { buildPersonalizedProductCaution } from "../services/foodCompositionEvidence";
import type { UserProtocolEnvelope } from "../services/protocolEnvelope";
import type { ProductCandidate, ProductEligibilityDecision } from "../../shared/productCandidateContract";

const baseCandidate = (): ProductCandidate => ({
  identity: {
    key: "off:avocado-oil-1",
    name: "100% Pure Cold Pressed Avocado Oil",
    brand: "Chosen Foods",
    variant: "500 ml",
    barcode: "0000000000123",
    market: "US",
    exactVariantMatch: true,
    provenance: {
      source: "open_food_facts",
      sourceRecordId: "0000000000123",
      observedAt: "2026-12-01T00:00:00.000Z",
      retrievedAt: "2026-12-17T00:00:00.000Z",
      identityKey: "off:avocado-oil-1",
      exactVariantMatch: true,
    },
  },
  facts: [
    {
      id: "fact-ing",
      kind: "ingredients",
      statement: "100% Pure Avocado Oil",
      completeness: "complete",
      provenance: {
        source: "open_food_facts",
        sourceRecordId: "0000000000123",
        observedAt: "2026-12-01T00:00:00.000Z",
        identityKey: "off:avocado-oil-1",
        exactVariantMatch: true,
      },
    },
    {
      id: "fact-nut",
      kind: "nutrition",
      target: "fat_g_per_100g",
      statement: "Fat 100 g per 100 g",
      completeness: "complete",
      nutritionMeasurement: { value: 100, unit: "g", basis: "per_100g" },
      provenance: {
        source: "open_food_facts",
        sourceRecordId: "0000000000123",
        observedAt: "2026-12-01T00:00:00.000Z",
        identityKey: "off:avocado-oil-1",
        exactVariantMatch: true,
      },
    },
  ],
});

const baseDecision = (overrides: Partial<ProductEligibilityDecision> = {}): ProductEligibilityDecision => ({
  status: "needs_verification",
  subjectId: "synthetic-user",
  contextFingerprint: "fp-1",
  policyVersion: "dev.v1",
  productKey: "off:avocado-oil-1",
  evaluatedAt: "2026-12-17T00:00:00.000Z",
  reasons: [],
  ranking: [],
  continueDiscovery: true,
  ...overrides,
});

describe("Phase 1 Product Intelligence Restoration — cooking oils & label-confirmation distinction", () => {
  test("verified Open Food Facts cooking oil categories resolve in EN and ES", () => {
    expect(catalogFoodCategory("avocado oil")?.tag).toBe("en:avocado-oils");
    expect(catalogFoodCategory("aceite de aguacate")?.tag).toBe("en:avocado-oils");
    expect(catalogFoodCategory("coconut oil")?.tag).toBe("en:coconut-oils");
    expect(catalogFoodCategory("sesame oil")?.tag).toBe("en:sesame-oils");
    expect(catalogFoodCategory("sunflower oil")?.tag).toBe("en:sunflower-oils");
    expect(catalogFoodCategory("canola oil")?.tag).toBe("en:canola-oils");
    const avocado = CATALOG_FOOD_CATEGORIES.find(c => c.search === "avocado oil")!;
    expect(exactCatalogCategoryTag(avocado, "en:vegetable-oils, en:avocado-oils")).toBe(true);
  });

  test("avocado oil intent accepts real cold-pressed/expeller/cooking oils and rejects blends, sprays, and mayo", () => {
    expect(shoppingCatalogPreservesIntent("avocado oil", {
      name: "100% Pure Cold Pressed Avocado Oil",
      brand: "Chosen Foods",
      category: "en:avocado-oils",
    })).toBe(true);
    expect(shoppingCatalogPreservesIntent("avocado oil", {
      name: "Expeller Pressed Avocado Cooking Oil 500 ml",
      brand: "Primal Kitchen",
    })).toBe(true);
    expect(shoppingCatalogPreservesIntent("avocado oil", {
      name: "Extra Virgin Olive Oil",
      brand: "California Olive Ranch",
      category: "en:olive-oils",
    })).toBe(false);
    expect(shoppingCatalogPreservesIntent("avocado oil", {
      name: "Olive & Avocado Oil Blend",
      brand: "Brand",
      category: "en:avocado-oils",
    })).toBe(false);
    expect(shoppingCatalogPreservesIntent("avocado oil", {
      name: "Avocado Oil Spray",
      brand: "Chosen Foods",
      category: "en:avocado-oils",
    })).toBe(false);
    expect(shoppingCatalogPreservesIntent("avocado oil", {
      name: "Avocado Oil Mayonnaise",
      brand: "Primal Kitchen",
      category: "en:avocado-oils",
    })).toBe(false);
  });

  test("distinguishes confirmed incompatibility, unresolved mandatory safety, and incomplete optional catalog details", () => {
    const candidate = baseCandidate();
    const input = { originalName: "avocado oil", requirements: [] };

    // 1. Confirmed incompatibility -> hidden
    const conflict = shoppingCatalogPresentation(
      candidate,
      baseDecision({ status: "rejected", reasons: [{ code: "hard_conflict", detail: "Contains allergen" }] }),
      { eligible: false, reason: "Conflict" },
      input,
    );
    expect(conflict.shoppingDisplay).toBe("hidden");

    // 2. Unresolved mandatory safety requirement -> label_review (never selectable) with mandatory caution
    const mandatoryUnresolved = shoppingCatalogPresentation(
      candidate,
      baseDecision({
        status: "needs_verification",
        reasons: [{ requirementId: "allergy:peanut", code: "assessment_missing", detail: "Unresolved allergy check" }],
      }),
      { eligible: false, reason: "Unresolved allergy" },
      input,
    );
    expect(mandatoryUnresolved.shoppingDisplay).toBe("label_review");
    expect(mandatoryUnresolved.mandatorySafetyUnresolved).toBe(true);
    expect(mandatoryUnresolved.shoppingCaution).toBe("Required safety or dietary checks aren't confirmed. Check the current label.");

    // 3. Incomplete optional catalog details (no hard_conflict, no unresolved mandatory safety) -> label_review with incomplete caution
    const incompleteOptional = shoppingCatalogPresentation(
      candidate,
      baseDecision({
        status: "needs_verification",
        reasons: [{ code: "identity_unverified", detail: "Exact variant timestamp unavailable" }],
      }),
      { eligible: false, reason: "Incomplete identity" },
      input,
    );
    expect(incompleteOptional.shoppingDisplay).toBe("label_review");
    expect(incompleteOptional.mandatorySafetyUnresolved).toBe(false);
    expect(incompleteOptional.shoppingCaution).toBe("Some catalog details are incomplete. Check the current label.");
  });

  test("does not emit zero protein on cooking oil as relevant to a higher-protein priority", () => {
    const now = new Date().toISOString();
    const oilCandidate = normalizeProductEvidence({
      source: "open_food_facts",
      sourceRecordId: "0022506133051",
      observedAt: now,
      identityObservedAt: now,
      retrievedAt: now,
      name: "Avocado Oil",
      brand: "Spectrum",
      variant: "14 g",
      category: "en:vegetable-oils, en:avocado-oils",
      market: "United States",
      exactVariantMatch: true,
      facts: [
        { kind: "ingredients", originalStatement: "100% cold pressed avocado oil.", completeness: "unknown" },
        { kind: "nutrition", target: "protein_g_per_100g", originalStatement: "proteins: 0 g per 100g (OFF record)", completeness: "unknown", nutritionMeasurement: { value: 0, unit: "g", basis: "per_100g" } },
        { kind: "nutrition", target: "fat_g_per_100g", originalStatement: "fat: 100 g per 100g (OFF record)", completeness: "unknown", nutritionMeasurement: { value: 100, unit: "g", basis: "per_100g" } },
        { kind: "nutrition", target: "monounsaturated_fat_g_per_100g", originalStatement: "monounsaturated-fat: 71.4285714 g per 100g (OFF record)", completeness: "unknown", nutritionMeasurement: { value: 71.4285714, unit: "g", basis: "per_100g" } },
        { kind: "nutrition", target: "saturated_fat_g_per_100g", originalStatement: "saturated-fat: 14.2857143 g per 100g (OFF record)", completeness: "unknown", nutritionMeasurement: { value: 14.2857143, unit: "g", basis: "per_100g" } },
      ],
    });
    const subject = {
      status: "resolved",
      subjectKind: "account",
      subjectId: "user-1",
      fingerprint: "fp-1",
      dietaryIdentity: [],
      allergies: [],
      explicitAvoidances: [],
      profileFactors: [],
      medicalOptimizationNames: [],
      shoppingGuidance: ["Prioritize higher protein at every meal."],
      pregnancyActive: false,
    } as any;
    const observations = buildProductNutritionalObservations(oilCandidate, subject);
    expect(observations).toEqual([]);
  });

  test("strips nonessential recipe preparation/usage notes universally while preserving dietary qualifiers", () => {
    expect(stripNonEssentialPrepNotes("avocado oil (for cooking)")).toBe("avocado oil");
    expect(stripNonEssentialPrepNotes("olive oil (for roasting)")).toBe("olive oil");
    expect(stripNonEssentialPrepNotes("aceite de aguacate (para cocinar)")).toBe("aceite de aguacate");
    expect(catalogSearchVocabulary("aceite de aguacate (para cocinar)")).toBe("avocado oil");
    expect(stripNonEssentialPrepNotes("black beans (drained and rinsed)")).toBe("black beans");
    expect(stripNonEssentialPrepNotes("garlic, finely minced")).toBe("garlic");
    expect(stripNonEssentialPrepNotes("fresh parsley (for garnish)")).toBe("fresh parsley");

    // Meaningful dietary/product qualifiers are NEVER stripped
    expect(stripNonEssentialPrepNotes("soy sauce (low sodium)")).toBe("soy sauce (low sodium)");
    expect(stripNonEssentialPrepNotes("pasta (gluten-free)")).toBe("pasta (gluten-free)");
    expect(stripNonEssentialPrepNotes("almond milk (unsweetened)")).toBe("almond milk (unsweetened)");
    expect(stripNonEssentialPrepNotes("cream cheese (vegan)")).toBe("cream cheese (vegan)");

    // Real recipe-generated shopping items match real branded catalog records
    expect(shoppingCatalogPreservesIntent("avocado oil (for cooking)", {
      name: "Avocado Oil",
      brand: "Spectrum",
      category: "en:avocado-oils",
    })).toBe(true);
    expect(shoppingCatalogPreservesIntent("olive oil (for roasting)", {
      name: "Extra Virgin Olive Oil",
      brand: "California Olive Ranch",
      category: "en:olive-oils",
    })).toBe(true);
  });

  test("personalizes customer-facing cautions to actual active requirements without irrelevant Alpha-Gal or pregnancy text", () => {
    const baseEnvelope = (overrides: Partial<UserProtocolEnvelope> = {}): UserProtocolEnvelope => ({
      userId: "synthetic-user",
      dietaryIdentity: [],
      allergies: [],
      medicalHardLimits: [],
      medicalOptimization: [],
      conditionGuidanceBlocks: [],
      preferences: [],
      providerInterventions: [],
      ...overrides,
    } as unknown as UserProtocolEnvelope);

    const standard = buildPersonalizedProductCaution(baseEnvelope());
    expect(standard).toBe("Check the current ingredient list, nutrition label, and serving size before choosing.");
    expect(standard).not.toMatch(/Alpha-Gal|pregnancy/i);

    const peanutAllergyOnly = buildPersonalizedProductCaution(baseEnvelope({ allergies: ["peanut"] }));
    expect(peanutAllergyOnly).toContain("allergen and cross-contact statements");
    expect(peanutAllergyOnly).not.toMatch(/Alpha-Gal|pregnancy/i);

    const allergyAndCardiac = buildPersonalizedProductCaution(baseEnvelope({
      allergies: ["shellfish"],
      medicalHardLimits: ["cardiac"],
    }));
    expect(allergyAndCardiac).toContain("allergen and cross-contact statements");
    expect(allergyAndCardiac).toContain("active medical requirements");
    expect(allergyAndCardiac).not.toMatch(/Alpha-Gal|pregnancy/i);

    const alphaGalActive = buildPersonalizedProductCaution(baseEnvelope({
      alphaGalContext: { active: true } as any,
    }));
    expect(alphaGalActive).toContain("Alpha-Gal");
    expect(alphaGalActive).not.toMatch(/pregnancy/i);

    const pregnancyActive = buildPersonalizedProductCaution(baseEnvelope({
      pregnancySupportContext: { active: true, stage: "trimester-2" } as any,
    }));
    expect(pregnancyActive).toContain("pregnancy");
    expect(pregnancyActive).not.toMatch(/Alpha-Gal/i);
  });
});
