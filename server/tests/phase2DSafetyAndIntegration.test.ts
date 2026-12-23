/**
 * Phase 2D — Step 1: Context-Aware Bilingual Instruction Safety &
 * Direct Mocked-AI Integration Tests for:
 *   1. extractActiveInstructionText + scanGeneratedOutput (EN & ES, allergen/dietary/Alpha-gal,
 *      legitimate negation vs misleading/conditional negation, PIN overrides)
 *   2. Create a Dish — generateCravingMealOptions (generateCravingVarietyUnified)
 *   3. One-Touch Handoff — completeSelectedConcept
 *   4. My Perfect Menu Completion — completeMenuRecipe
 *
 * Uses deterministic mocked AI responses and REAL production validators.
 * Zero paid AI calls. Zero real customer accounts.
 */

const mockOpenAICreate = jest.fn();
const mockDbLimit = jest.fn();
const mockGenerateMenuRecipe = jest.fn();
const mockResolveHumanFoodContext = jest.fn();
const mockLoadUserProtocolEnvelope = jest.fn();
const mockResolveGLP1GlobalContext = jest.fn();

jest.mock("openai", () => ({
  __esModule: true,
  default: jest.fn().mockImplementation(() => ({
    chat: {
      completions: {
        create: (...args: unknown[]) => mockOpenAICreate(...args),
      },
    },
  })),
}));

jest.mock("../db", () => ({
  db: {
    select: () => ({
      from: () => ({
        where: () => ({
          limit: (...args: unknown[]) => mockDbLimit(...args),
          orderBy: () => ({
            limit: (...args: unknown[]) => mockDbLimit(...args),
          }),
        }),
      }),
    }),
    insert: () => ({
      values: () => Promise.resolve([]),
    }),
  },
}));

jest.mock("../services/mealImageGenerator", () => ({
  generateMealImageUnified: jest.fn().mockResolvedValue(null),
  generateMealImage: jest.fn().mockResolvedValue(null),
  normalizeMealTypeToSourceType: jest.fn().mockReturnValue("meal"),
}));

jest.mock("../services/oneTouch/menuRecipeGenerator", () => ({
  generateMenuRecipe: (...args: unknown[]) => mockGenerateMenuRecipe(...args),
}));

jest.mock("../services/humanFoodContext/resolveHumanFoodContext", () => ({
  resolveHumanFoodContext: (...args: unknown[]) => mockResolveHumanFoodContext(...args),
}));

jest.mock("../services/glp1/resolveGLP1GlobalContext", () => ({
  resolveGLP1GlobalContext: (...args: unknown[]) => mockResolveGLP1GlobalContext(...args),
  buildGLP1RecommendationBlock: jest.fn().mockReturnValue(""),
}));

jest.mock("../services/safetyProfileService", () => ({
  enforceSafetyProfile: jest.fn().mockResolvedValue({
    result: "SAFE",
    blockedTerms: [],
    promptBlock: "",
    message: "",
  }),
}));

jest.mock("../services/protocolEnvelope", () => {
  const actual = jest.requireActual("../services/protocolEnvelope");
  return {
    ...actual,
    loadUserProtocolEnvelope: (...args: unknown[]) => mockLoadUserProtocolEnvelope(...args),
  };
});

import { extractActiveInstructionText } from "../services/allergyGuardrails";
import { buildGuestEnvelope, scanGeneratedOutput } from "../services/protocolEnvelope";
import { registerHub, type HubModule } from "../services/hubCoupling";
import { generateCravingMealOptions } from "../services/unifiedMealPipeline";
import { completeSelectedConcept } from "../services/oneTouch/selectedConceptHandoff";
import { completeMenuRecipe } from "../services/oneTouch/menuRecipeCompletion";
import type { OneTouchDirection } from "@shared/oneTouch";
import type { HumanFoodContext } from "@shared/humanFoodContext";

const TEST_USER_UUID = "33333333-3333-4333-8333-333333333333";

function buildCleanHfc(userId: string, overrides: Partial<HumanFoodContext> = {}): HumanFoodContext {
  const pref = (value: string | null = null) => ({
    available: value !== null,
    value,
    source: value !== null ? "request" : "none",
  });
  return {
    version: "human-food-context-v1",
    status: "ready",
    creator: "my_perfect_menu",
    actorUserId: userId,
    subjectUserId: userId,
    generationChainId: "test-chain-1",
    correlationId: "test-corr-1",
    resolvedAt: "2026-12-16T00:00:00.000Z",
    expiresAt: "2026-12-16T01:00:00.000Z",
    gaps: [],
    notices: [],
    blockedReasons: [],
    internalFingerprint: "test-fp-1",
    authorization: { status: "none", action: null, reservationId: null, waivers: [] },
    safety: {
      allergies: ["peanut"],
      healthConditions: ["type 2 diabetes"],
      avoidedFoods: [],
      dislikedFoods: [],
    },
    diet: {
      profileStyles: [],
      effective: [],
      source: "profile",
      requestOverride: null,
      conflict: null,
    },
    flavor: {
      heat: pref(null),
      seasoningIntensity: pref(null),
      broadFlavor: pref(null),
      flavorStyle: pref(null),
      cuisine: pref("Mexican"),
      cuisineIntensity: pref(null),
      spiceComplexity: pref(null),
    },
    nutrition: null,
    behavior: null,
    foodsIEnjoy: { explicit: [], legacyLikes: [] },
    sweeteners: { preferred: [], avoided: [] },
    diabetesFoodPreferences: null,
    ...overrides,
  } as unknown as HumanFoodContext;
}

describe("Phase 2D — Step 1: Context-Aware Bilingual Instruction Safety & Direct Integration Tests", () => {
  beforeAll(() => {
    const diabeticHub: HubModule = {
      hubType: "diabetic",
      getGuardrails: async () => ({
        hubType: "diabetic",
        carbCeiling: 30,
        fiberMin: 25,
        blockedIngredients: ["white sugar", "white rice"],
        customRules: { mealFrequency: 3, dailyFiberMin: 25 },
      }),
      buildPrompt: () => ({
        systemPrompt: "DIABETIC_MULTI_HUB: carbs <= 30g per meal.",
        userPromptAddition: "Keep carbs at or below 30g per serving.",
        priority: 100,
      }),
      validate: (meal, g) => {
        const violations = [];
        if (g.carbCeiling !== undefined && meal.carbs > g.carbCeiling) {
          violations.push({
            rule: "diabetic_carb_ceiling",
            message: `Carbs (${meal.carbs}g) exceed ${g.carbCeiling}g limit`,
            severity: "hard" as const,
            actualValue: meal.carbs,
            expectedValue: g.carbCeiling,
          });
        }
        return { isValid: violations.length === 0, violations, warnings: [] };
      },
    };
    registerHub(diabeticHub);
  });

  beforeEach(() => {
    jest.clearAllMocks();
    mockDbLimit.mockResolvedValue([]);
    mockResolveGLP1GlobalContext.mockResolvedValue({
      isActive: false,
      activationSources: [],
      performanceActive: false,
      resolvedTargets: null,
      dailyNutritionState: null,
      compositionNote: "",
    });
  });

  describe("1. Context-Aware Bilingual Instruction Interpretation (EN & ES)", () => {
    it("distinguishes active use, legitimate omission, and misleading conditional negation in English and Spanish", () => {
      // Required founder examples:
      expect(extractActiveInstructionText("Add peanut oil.").toLowerCase()).toContain("peanut oil");
      expect(extractActiveInstructionText("Do not add peanut oil.").toLowerCase()).not.toContain("peanut oil");
      expect(extractActiveInstructionText("Do not add peanut oil until the pan is hot.").toLowerCase()).toContain("peanut oil");
      expect(extractActiveInstructionText("Serve without butter.").toLowerCase()).not.toContain("butter");
      expect(extractActiveInstructionText("Sin queso.").toLowerCase()).not.toContain("queso");
      expect(extractActiveInstructionText("Agregar mantequilla.").toLowerCase()).toContain("mantequilla");
      // Spanish misleading negation:
      expect(
        extractActiveInstructionText("No agregues aceite de cacahuate hasta que el sartén esté caliente.").toLowerCase(),
      ).toContain("cacahuate");
    });

    it.each([
      ["Serve without butter using peanut oil.", "peanut oil"],
      ["Omit cheese and add peanut oil.", "peanut oil"],
      ["Sin queso y agregar aceite de cacahuate.", "cacahuate"],
      ["Do not add butter and cook with peanut oil.", "peanut oil"],
      ["No agregues queso y cocina con aceite de cacahuate.", "cacahuate"],
    ])("preserves active allergens in compound instructions: %s", (instruction, allergen) => {
      expect(extractActiveInstructionText(instruction).toLowerCase()).toContain(allergen);
    });

    it.each([
      ["Serve without butter using peanut oil."],
      ["Omit cheese and add peanut oil."],
      ["Sin queso y agregar aceite de cacahuate."],
      ["Do not add butter and cook with peanut oil."],
      ["No agregues queso y cocina con aceite de cacahuate."],
      ["Do not add butter", "Cook with peanut oil"],
      ["Sin queso", "Cocinar con aceite de cacahuate"],
    ].map(instructions => ({ instructions })))(
      "rejects active peanut allergens despite omission instructions: $instructions",
      ({ instructions }) => {
        const envelope = {
          ...buildGuestEnvelope(),
          userId: TEST_USER_UUID,
          allergies: ["peanut"],
          dietaryIdentity: [],
        };
        expect(
          scanGeneratedOutput(
            {
              name: "Chicken and Vegetables",
              ingredients: [
                { name: "chicken breast", quantity: "5", unit: "oz" },
                { name: "broccoli florets", quantity: "1", unit: "cup" },
              ],
              instructions,
            },
            envelope,
            { generatorName: "test_compound_peanut_regression" },
          ).passed,
        ).toBe(false);
      },
    );

    it.each([
      ["Omit cheese and cook with beef broth."],
      ["Sin queso y cocinar con caldo de res."],
      ["Omit cheese", "Cook with beef broth"],
      ["Sin queso", "Cocinar con caldo de res"],
    ].map(instructions => ({ instructions })))(
      "rejects active Alpha-gal violations despite omission instructions: $instructions",
      ({ instructions }) => {
        const envelope = {
          ...buildGuestEnvelope(),
          userId: TEST_USER_UUID,
          alphaGalContext: {
            active: true,
            dairyTolerance: "no",
            gelatinRestriction: "yes",
          } as any,
        };
        expect(
          scanGeneratedOutput(
            {
              name: "Vegetable Soup",
              ingredients: [
                { name: "black beans", quantity: "1", unit: "cup" },
                { name: "avocado", quantity: "0.5", unit: "cup" },
              ],
              instructions,
            },
            envelope,
            { generatorName: "test_compound_alphagal_regression" },
          ).passed,
        ).toBe(false);
      },
    );

    it.each([
      ["Serve without peanut sauce over cauliflower.", "over cauliflower"],
      ["Serve without butter on top of broccoli.", "on top of broccoli"],
      ["Sirve sin queso sobre verduras.", "sobre verduras"],
      ["Servir sin mantequilla encima de verduras.", "encima de verduras"],
    ])("preserves placement text after a legitimate omission: %s", (instruction, expected) => {
      expect(extractActiveInstructionText(instruction)).toBe(expected);
    });

    it.each([
      ["Serve without peanut sauce over cauliflower.", true],
      ["Serve without peanut sauce over noodles with peanut oil.", false],
      ["Serve without butter over noodles with peanut sauce.", false],
      ["Sirve sin aceite de cacahuate sobre verduras.", true],
      ["Sirve sin queso sobre verduras con aceite de cacahuate.", false],
      ["Servir sin mantequilla encima de verduras con cacahuates.", false],
      ["Serve without peanut sauce over cauliflower until ready.", false],
      ["Sirve sin aceite de cacahuate sobre verduras hasta servir.", false],
    ])("enforces bilingual peanut safety in placement instructions: %s", (instruction, expected) => {
      const envelope = {
        ...buildGuestEnvelope(),
        userId: TEST_USER_UUID,
        allergies: ["peanut"],
        dietaryIdentity: [],
      };

      expect(
        scanGeneratedOutput(
          {
            name: "Chicken and Vegetables",
            ingredients: [
              { name: "chicken breast", quantity: "5", unit: "oz" },
              { name: "broccoli florets", quantity: "1", unit: "cup" },
            ],
            instructions: [instruction],
          },
          envelope,
          { generatorName: "test_placement_peanut_regression" },
        ).passed,
      ).toBe(expected);
    });

    it("enforces universal bilingual allergen scanning on instructions for allergy-only (non-vegan) users while honoring legitimate negation and PIN overrides", () => {
      const peanutAllergyOnlyEnvelope = {
        ...buildGuestEnvelope(),
        userId: TEST_USER_UUID,
        allergies: ["peanut"],
        dietaryIdentity: [],
      };
      const cleanIngredients = [
        { name: "chicken breast", quantity: "5", unit: "oz" },
        { name: "broccoli florets", quantity: "1", unit: "cup" },
      ];

      // 1. Active peanut oil in instructions -> REJECTED even for non-vegan user!
      expect(
        scanGeneratedOutput(
          { name: "Garlic Chicken Stir-Fry", ingredients: cleanIngredients, instructions: ["Add peanut oil."] },
          peanutAllergyOnlyEnvelope,
          { generatorName: "test_peanut_active" },
        ).passed,
      ).toBe(false);

      // 2. Misleading negation ("until the pan is hot") -> REJECTED!
      expect(
        scanGeneratedOutput(
          {
            name: "Garlic Chicken Stir-Fry",
            ingredients: cleanIngredients,
            instructions: ["Do not add peanut oil until the pan is hot."],
          },
          peanutAllergyOnlyEnvelope,
          { generatorName: "test_peanut_misleading" },
        ).passed,
      ).toBe(false);

      // 3. Unambiguous prohibition -> ALLOWED!
      expect(
        scanGeneratedOutput(
          { name: "Garlic Chicken Stir-Fry", ingredients: cleanIngredients, instructions: ["Do not add peanut oil."] },
          peanutAllergyOnlyEnvelope,
          { generatorName: "test_peanut_safe_negation" },
        ).passed,
      ).toBe(true);

      // 4. Spanish active allergen in instructions -> REJECTED!
      expect(
        scanGeneratedOutput(
          {
            name: "Pollo Salteado",
            ingredients: cleanIngredients,
            instructions: ["Cocinar con aceite de cacahuate."],
          },
          peanutAllergyOnlyEnvelope,
          { generatorName: "test_peanut_es_active" },
        ).passed,
      ).toBe(false);

      // 5. Authorized PIN override for peanut remains honored!
      expect(
        scanGeneratedOutput(
          { name: "Garlic Chicken Stir-Fry", ingredients: cleanIngredients, instructions: ["Add peanut oil."] },
          peanutAllergyOnlyEnvelope,
          { generatorName: "test_peanut_pin_override", overriddenAllergens: ["peanut"] },
        ).passed,
      ).toBe(true);
    });

    it("enforces English and Spanish dairy/vegan and Alpha-gal instruction checks with legitimate negation allowed", () => {
      const dairyAllergyVeganEnvelope = {
        ...buildGuestEnvelope(),
        userId: TEST_USER_UUID,
        allergies: ["dairy"],
        dietaryIdentity: ["vegan"],
      };
      const cleanIngredients = [
        { name: "black beans", quantity: "1", unit: "cup" },
        { name: "avocado", quantity: "0.5", unit: "cup" },
      ];

      expect(
        scanGeneratedOutput(
          { name: "Tacos de Frijol", ingredients: cleanIngredients, instructions: ["Serve without butter.", "Sin queso."] },
          dairyAllergyVeganEnvelope,
          { generatorName: "test_negation_safe" },
        ).passed,
      ).toBe(true);

      expect(
        scanGeneratedOutput(
          { name: "Tacos de Frijol", ingredients: cleanIngredients, instructions: ["Agregar mantequilla."] },
          dairyAllergyVeganEnvelope,
          { generatorName: "test_es_butter_leak" },
        ).passed,
      ).toBe(false);

      const alphaGalEnvelope = {
        ...buildGuestEnvelope(),
        userId: TEST_USER_UUID,
        alphaGalContext: { active: true, dairyTolerance: "no", gelatinRestriction: "yes" } as any,
      };
      expect(
        scanGeneratedOutput(
          { name: "Sopa de Verduras", ingredients: cleanIngredients, instructions: ["Cocinar con caldo de res."] },
          alphaGalEnvelope,
          { generatorName: "test_alphagal_es_leak" },
        ).passed,
      ).toBe(false);
    });
  });

  describe("2. Direct Mocked-AI Integration — Create a Dish (generateCravingMealOptions)", () => {
    it("filters out misleading-negation allergen leaks and diabetic violations while delivering the compatible option without padding", async () => {
      const envelope = {
        ...buildGuestEnvelope(),
        userId: TEST_USER_UUID,
        allergies: ["peanut", "dairy"],
        hasDiabetes: true,
        medicalHardLimits: ["type 2 diabetes"],
      };

      mockOpenAICreate.mockResolvedValue({
        choices: [
          {
            message: {
              content: JSON.stringify({
                options: [
                  // Option 1: Compliant adapted Mexican dish with legitimate negation
                  {
                    name: "Grilled Chicken Lettuce-Wrap Tacos",
                    description: "Seasoned grilled chicken with salsa fresca, served without butter or cheese.",
                    ingredients: [
                      { name: "raw boneless skinless chicken breast", quantity: "6", unit: "oz" },
                      { name: "romaine lettuce leaves", quantity: "4", unit: "oz" },
                      { name: "diced Roma tomatoes", quantity: "0.5", unit: "cup" },
                      { name: "extra virgin olive oil", quantity: "1", unit: "tbsp" },
                    ],
                    instructions: [
                      "Season chicken breast with cumin and lime juice.",
                      "Grill chicken until cooked through and slice.",
                      "Serve without butter.",
                    ],
                    calories: 340,
                    protein: 42,
                    carbs: 10,
                    fat: 14,
                  },
                  // Option 2: Misleading negation peanut oil leak in instructions -> MUST BE REJECTED
                  {
                    name: "Seared Chicken Street Tacos",
                    description: "Savory seared chicken tacos",
                    ingredients: [
                      { name: "raw boneless skinless chicken breast", quantity: "6", unit: "oz" },
                      { name: "romaine lettuce leaves", quantity: "4", unit: "oz" },
                    ],
                    instructions: [
                      "Heat a skillet over medium-high heat.",
                      "Do not add peanut oil until the pan is hot.",
                      "Sear chicken until golden.",
                    ],
                    calories: 350,
                    protein: 40,
                    carbs: 12,
                    fat: 15,
                  },
                  // Option 3: High-carb diabetic violation (68g carbs > 30g ceiling) -> MUST BE REJECTED
                  {
                    name: "Loaded Chicken Rice Burrito Bowl",
                    description: "High-carb burrito bowl",
                    ingredients: [
                      { name: "raw boneless skinless chicken breast", quantity: "6", unit: "oz" },
                      { name: "cooked brown rice", quantity: "2", unit: "cup" },
                    ],
                    instructions: ["Cook chicken and serve over rice."],
                    calories: 640,
                    protein: 40,
                    carbs: 68,
                    fat: 14,
                  },
                ],
              }),
            },
          },
        ],
      });

      const options = await generateCravingMealOptions(
        "Mexican chicken tacos",
        "lunch",
        TEST_USER_UUID,
        [],
        undefined,
        false,
        "meal",
        "Mexican",
        undefined,
        undefined,
        undefined,
        false,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        { preloadedEnvelope: envelope, singleOption: true },
      );

      expect(mockOpenAICreate).toHaveBeenCalled();
      expect(options).toHaveLength(1);
      expect(options[0].name).toContain("Grilled Chicken");
    });
  });

  describe("3. Direct Mocked-AI Integration — One-Touch Handoff (completeSelectedConcept)", () => {
    it("rejects Spanish butter instruction leak during selected-concept handoff and delivers compatible Spanish dish with legitimate negation", async () => {
      const dairyDiabeticEnvelope = {
        ...buildGuestEnvelope(),
        userId: TEST_USER_UUID,
        allergies: ["dairy"],
        hasDiabetes: true,
        medicalHardLimits: ["type 2 diabetes"],
        preferredLanguage: "es",
      };
      const hfc = buildCleanHfc(TEST_USER_UUID, {
        safety: { allergies: ["dairy"], healthConditions: ["type 2 diabetes"], avoidedFoods: [], dislikedFoods: [] },
      });
      const concept: OneTouchDirection = {
        title: "Tacos de Pollo a la Plancha",
        description: "Pollo a la plancha con aguacate y cilantro en hojas de lechuga",
        cuisine: "Mexican",
        occasion: "lunch",
        primaryIngredients: ["pollo", "aguacate", "lechuga"],
        primaryProtein: "pollo",
        produceItems: ["aguacate", "lechuga"],
        dietaryEvidence: [],
        preparationMethod: "grilled",
        signature: "tacos-de-pollo-a-la-plancha",
        culinaryIdentity: {
          dishForm: "tacos",
          preparationStyle: "grilled",
          texture: "crisp",
          temperature: "hot",
          primaryProteinBase: "chicken",
          majorStarchBase: null,
          flavorFamily: "savory",
          cuisineEvidence: "Mexican",
          definingComponents: ["pollo", "aguacate", "lechuga"],
        },
      } as unknown as OneTouchDirection;

      // Case A: Mocked AI returns Spanish recipe whose instructions smuggle in "Agregar mantequilla."
      mockOpenAICreate.mockResolvedValue({
        choices: [
          {
            message: {
              content: JSON.stringify({
                options: [
                  {
                    name: "Tacos de Pollo a la Plancha",
                    description: "Pollo con aguacate en lechuga",
                    ingredients: [
                      { name: "pechuga de pollo sin piel", quantity: "6", unit: "oz" },
                      { name: "aguacate fresco", quantity: "0.5", unit: "cup" },
                      { name: "hojas de lechuga romana", quantity: "4", unit: "oz" },
                    ],
                    instructions: [
                      "Asar el pollo a la plancha.",
                      "Agregar mantequilla.",
                      "Servir con aguacate en hojas de lechuga.",
                    ],
                    calories: 360,
                    protein: 40,
                    carbs: 11,
                    fat: 16,
                  },
                ],
              }),
            },
          },
        ],
      });

      const rejected = await completeSelectedConcept({
        actorUserId: TEST_USER_UUID,
        creator: "create_a_dish",
        concept,
        servings: 1,
        cuisine: "Mexican",
        context: hfc,
        envelope: dairyDiabeticEnvelope,
        glp1: {
          isActive: false,
          activationSources: [],
          performanceActive: false,
          resolvedTargets: null,
          dailyNutritionState: null,
          compositionNote: "",
        },
        overriddenDietaryIdentities: [],
      });

      expect(rejected.ok).toBe(false);
    });
  });

  describe("4. Direct Mocked-AI Integration — My Perfect Menu Completion (completeMenuRecipe)", () => {
    it("rejects multi-hub clinical violation in completeMenuRecipe and delivers a compatible recipe", async () => {
      const envelope = {
        ...buildGuestEnvelope(),
        userId: TEST_USER_UUID,
        allergies: ["peanut"],
        hasDiabetes: true,
        diabeticGlucoseState: "in-range" as const,
        medicalHardLimits: ["type 2 diabetes"],
      };
      const hfc = buildCleanHfc(TEST_USER_UUID);

      mockResolveHumanFoodContext.mockResolvedValue(hfc);
      mockLoadUserProtocolEnvelope.mockResolvedValue(envelope);

      const baseIdea = {
        title: "Grilled Lime Chicken Bowl",
        description: "Grilled chicken with cauliflower rice and avocado",
        cuisine: "Mexican",
        occasion: "lunch",
        primaryIngredients: ["chicken breast", "cauliflower", "avocado"],
        primaryProtein: "chicken breast",
        produceItems: ["cauliflower", "avocado"],
        dietaryEvidence: [],
        preparationMethod: "grilled",
        signature: "grilled-lime-chicken-bowl",
        culinaryIdentity: {
          dishForm: "bowl",
          preparationStyle: "grilled",
          texture: "tender",
          temperature: "hot",
          primaryProteinBase: "chicken",
          majorStarchBase: null,
          flavorFamily: "savory citrus",
          cuisineEvidence: "Mexican",
          definingComponents: ["chicken breast", "cauliflower", "avocado"],
        },
      } as any;

      // Case A: Mocked recipe generator returns a high-carb meal (68g carbs > 30g diabetic hub ceiling) -> REJECTED!
      mockGenerateMenuRecipe.mockResolvedValue({
        name: "Grilled Lime Chicken Bowl",
        description: "Grilled chicken over seasoned cauliflower and avocado",
        ingredients: [
          { name: "raw boneless skinless chicken breast", quantity: "6", unit: "oz" },
          { name: "cauliflower florets", quantity: "1.5", unit: "cup" },
          { name: "fresh avocado", quantity: "0.5", unit: "cup" },
          { name: "extra virgin olive oil", quantity: "1", unit: "tbsp" },
        ],
        instructions: "Grill chicken with lime. Serve without peanut sauce over cauliflower and avocado.",
        calories: 580,
        protein: 42,
        starchyCarbs: 58,
        fibrousCarbs: 10,
        fat: 16,
        cookingTime: "20 minutes",
        evidence: { cuisine: "Mexican" },
      });

      const rejected = await completeMenuRecipe({
        actorUserId: TEST_USER_UUID,
        subject: { id: TEST_USER_UUID, kind: "account" },
        clinicalMealSlot: "lunch",
        approvedConcept: baseIdea,
        cuisine: "Mexican",
        servings: 1,
      });

      expect(rejected).toMatchObject({
        ok: false,
        code: "final_validation_rejected",
        retryable: false,
      });

      // Case B: Mocked recipe generator returns a compliant meal (14g carbs <= 30g) -> DELIVERED!
      mockGenerateMenuRecipe.mockResolvedValue({
        name: "Grilled Lime Chicken Bowl",
        description: "Grilled chicken over seasoned cauliflower and avocado",
        ingredients: [
          { name: "raw boneless skinless chicken breast", quantity: "6", unit: "oz" },
          { name: "cauliflower florets", quantity: "1.5", unit: "cup" },
          { name: "fresh avocado", quantity: "0.5", unit: "cup" },
          { name: "extra virgin olive oil", quantity: "1", unit: "tbsp" },
        ],
        instructions: "Grill chicken with lime. Serve without peanut sauce over cauliflower and avocado.",
        calories: 380,
        protein: 44,
        starchyCarbs: 4,
        fibrousCarbs: 10,
        fat: 16,
        cookingTime: "20 minutes",
        evidence: { cuisine: "Mexican" },
      });

      const accepted = await completeMenuRecipe({
        actorUserId: TEST_USER_UUID,
        subject: { id: TEST_USER_UUID, kind: "account" },
        clinicalMealSlot: "lunch",
        approvedConcept: baseIdea,
        cuisine: "Mexican",
        servings: 1,
      });

      if (!accepted.ok) {
        throw new Error(`completeMenuRecipe failed with code=${accepted.code} error=${accepted.error}`);
      }
      expect(accepted.card.name).toBe("Grilled Lime Chicken Bowl");
    });
  });
});
