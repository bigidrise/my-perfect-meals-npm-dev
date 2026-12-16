/**
 * Phase 2C — Dedicated Behavioral Regression Tests:
 *   Task 1: Foundation fixes (mealFrequency fiber normalization, invalid subject fail-closed,
 *           physician-designated mandatory candidate validation)
 *   Task 2: My Perfect Menu concept generation (English + Spanish cuisine, multi-hub blocking)
 *   Task 3: One-Touch selected concept handoff & directions safety
 *   Task 4: Create a Dish per-option multi-hub filtering (refuses to pad with incompatible options)
 *
 * Uses deterministic mocked AI responses and REAL validators.
 * Zero real customer accounts. Zero paid AI calls.
 */

const mockDbLimit = jest.fn();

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
  },
}));

import {
  registerHub,
  computeMultiHubConstraintIntersection,
  detectActiveHubTypesFromProfile,
  resolveMultiHubCoupling,
  validateMealForActiveHubs,
  MultiHubResolutionUnavailableError,
  type HubModule,
  type ResolvedHubEntry,
} from "../services/hubCoupling";
import { buildGuestEnvelope, scanGeneratedOutput } from "../services/protocolEnvelope";
import {
  generateOneTouchDirections,
  validateOneTouchDirectionMultiHub,
} from "../services/oneTouch/directions";
import type { OneTouchDirection } from "@shared/oneTouch";
import type { UnifiedMeal } from "../services/unifiedMealPipeline";

const VALID_UUID_A = "11111111-1111-4111-8111-111111111111";
const VALID_UUID_B = "22222222-2222-4222-8222-222222222222";

describe("Phase 2C — My Perfect Menu, One-Touch, Create a Dish & Foundation Verification", () => {
  beforeAll(() => {
    const diabeticHub: HubModule = {
      hubType: "diabetic",
      getGuardrails: async () => ({
        hubType: "diabetic",
        carbCeiling: 30,
        fiberMin: 25,
        blockedIngredients: ["white sugar", "white rice", "flour tortilla"],
        customRules: { mealFrequency: 5, dailyFiberMin: 25 },
      }),
      buildPrompt: () => ({
        systemPrompt: "DIABETIC_MULTI_HUB: carbs <= 30g per meal.",
        userPromptAddition: "Keep glycemic load low; avoid white sugar and white rice.",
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

    const glp1Hub: HubModule = {
      hubType: "glp1",
      getGuardrails: async () => ({
        hubType: "glp1",
        proteinFloor: 25,
        fatCeiling: 15,
        portionCap: 450,
        blockedIngredients: ["deep-fried", "heavy cream"],
      }),
      buildPrompt: () => ({
        systemPrompt: "GLP1_MULTI_HUB: protein >= 25g, gentle portions.",
        userPromptAddition: "Avoid deep-fried or heavy cream preparations.",
        priority: 95,
      }),
      validate: (meal, g) => {
        const violations = [];
        if (g.proteinFloor !== undefined && meal.protein < g.proteinFloor) {
          violations.push({
            rule: "glp1_protein_floor",
            message: `Protein (${meal.protein}g) below ${g.proteinFloor}g floor`,
            severity: "hard" as const,
            actualValue: meal.protein,
            expectedValue: g.proteinFloor,
          });
        }
        return { isValid: violations.length === 0, violations, warnings: [] };
      },
    };

    const antiInflammatoryHub: HubModule = {
      hubType: "anti-inflammatory",
      getGuardrails: async () => ({
        hubType: "anti-inflammatory",
        fiberMin: 8,
        blockedIngredients: ["refined sugar", "processed meat"],
      }),
      buildPrompt: () => ({
        systemPrompt: "ANTI_INFLAMMATORY_MULTI_HUB: exclude refined sugar and processed meat.",
        userPromptAddition: "Prioritize leafy greens, turmeric, omega-3 whole foods.",
        priority: 85,
      }),
      validate: (meal, g) => {
        const text = `${meal.name} ${meal.ingredients.map((i) => i.name).join(" ")}`.toLowerCase();
        const blocked = (g.blockedIngredients || []).filter((b) => text.includes(b));
        return {
          isValid: blocked.length === 0,
          violations: blocked.map((b) => ({
            rule: "anti_inflammatory_blocked",
            message: `Contains blocked ingredient: ${b}`,
            severity: "hard" as const,
          })),
          warnings: [],
        };
      },
    };

    registerHub(diabeticHub);
    registerHub(glp1Hub);
    registerHub(antiInflammatoryHub);
  });

  beforeEach(() => {
    jest.clearAllMocks();
    mockDbLimit.mockResolvedValue([]);
  });

  describe("Task 1 — Foundation Fixes (mealFrequency, Invalid Subject, Physician Mandatory Limits)", () => {
    it("uses the hub's own approved mealFrequency (not hardcoded /4) when normalizing daily diabetic fiberMin", () => {
      const couplings: ResolvedHubEntry[] = [
        {
          hubType: "diabetic",
          coupling: {
            context: null,
            guardrails: {
              hubType: "diabetic",
              carbCeiling: 24,
              fiberMin: 25,
              customRules: { mealFrequency: 5 },
            },
            promptFragment: { userPromptAddition: "", priority: 100 },
          },
        },
      ];
      const { intersection, conflicts } = computeMultiHubConstraintIntersection(couplings);
      expect(conflicts).toHaveLength(0);
      expect(intersection.fiberMin).toBe(5); // 25 / 5 = 5g per meal
    });

    it("fails closed with MultiHubResolutionUnavailableError (503) for missing or invalid non-UUID subject without authoritative envelope", async () => {
      await expect(detectActiveHubTypesFromProfile("", null, null)).rejects.toBeInstanceOf(
        MultiHubResolutionUnavailableError,
      );
      await expect(
        detectActiveHubTypesFromProfile("not-a-valid-uuid-subject", null, null),
      ).rejects.toBeInstanceOf(MultiHubResolutionUnavailableError);
    });

    it("enforces physician-designated mandatory fat ceiling and portion cap as HARD violations during actual candidate validation", () => {
      const physicianCouplings: ResolvedHubEntry[] = [
        {
          hubType: "glp1",
          coupling: {
            context: null,
            guardrails: {
              hubType: "glp1",
              proteinFloor: 25,
              fatCeiling: 12,
              portionCap: 400,
              customRules: {
                mandatoryFatCeiling: true,
                mandatoryPortionCap: true,
              },
            },
            promptFragment: { userPromptAddition: "", priority: 95 },
          },
        },
      ];

      const overPhysicianLimitMeal = {
        id: "m-phys-1",
        name: "Creamy Risotto with Grilled Chicken",
        description: "Italian risotto",
        ingredients: [{ name: "chicken breast", quantity: "5", unit: "oz" }],
        instructions: ["Simmer"],
        calories: 520,
        protein: 32,
        carbs: 24,
        fat: 19,
        servings: 1,
      } as unknown as UnifiedMeal;

      const result = validateMealForActiveHubs(overPhysicianLimitMeal, physicianCouplings);
      expect(result.isValid).toBe(false);
      expect(result.violations.some((v) => v.rule === "physician_mandatory_fat_ceiling" && v.severity === "hard")).toBe(true);
      expect(result.violations.some((v) => v.rule === "physician_mandatory_portion_cap" && v.severity === "hard")).toBe(true);
    });
  });

  describe("Tasks 2 & 3 — My Perfect Menu Concept Generation & One-Touch Handoff", () => {
    it("injects combined multi-hub instructions into initial concept generation and rejects blocked concepts for English & Spanish cuisines", async () => {
      const indianEnvelope = {
        ...buildGuestEnvelope(),
        userId: VALID_UUID_A,
        dietaryIdentity: ["vegan"],
        allergies: ["peanut"],
        hasDiabetes: true,
        medicalHardLimits: ["type 2 diabetes", "glp-1", "anti-inflammatory"],
      };
      const multiHub = await resolveMultiHubCoupling({
        userId: VALID_UUID_A,
        mealType: "lunch",
        envelope: indianEnvelope,
      });

      const capturedPrompts: string[] = [];
      const directionsRes = await generateOneTouchDirections({
        occasion: "lunch",
        menuShape: "dish",
        history: [],
        requiredCuisine: "Indian",
        targetCount: 1,
        userProtocolEnvelope: indianEnvelope,
        multiHubCouplings: multiHub.couplings,
        multiHubPromptFragment: multiHub.combinedPromptFragment,
        validate: () => [],
        generate: async (attempt) => {
          capturedPrompts.push(`${attempt.system}\n${attempt.user}`);
          return {
            concepts: [
              // Blocked concept: contains white rice (diabetic blocked) & refined sugar (anti-inflammatory blocked)
              {
                title: "Sweet White Rice Biryani",
                description: "Fragrant white rice cooked with refined sugar glaze and toasted cashews",
                cuisine: "Indian",
                primaryIngredients: ["white rice", "refined sugar", "cashews"],
                primaryProtein: "cashews",
                produceItems: ["onion"],
                dietaryEvidence: ["vegan"],
                preparationMethod: "stovetop simmered",
                signature: "indian-sweet-white-rice-biryani",
                culinaryIdentity: {
                  dishForm: "biryani",
                  preparationStyle: "stovetop simmered",
                  texture: "fluffy",
                  temperature: "hot",
                  primaryProteinBase: "cashews",
                  majorStarchBase: "white rice",
                  flavorFamily: "sweet spiced",
                  cuisineEvidence: "Indian garam masala",
                  definingComponents: ["white rice", "refined sugar", "cashews"],
                },
              },
              // Compliant Indian vegan diabetic + GLP-1 + anti-inflammatory concept
              {
                title: "Palak Tofu with Cauliflower Rice",
                description: "Spiced spinach and extra-firm tofu simmered with turmeric, ginger, and cauliflower rice",
                cuisine: "Indian",
                primaryIngredients: ["extra-firm tofu", "spinach", "cauliflower", "turmeric", "ginger"],
                primaryProtein: "extra-firm tofu",
                produceItems: ["spinach", "cauliflower"],
                dietaryEvidence: ["vegan", "low-glycemic"],
                preparationMethod: "stovetop simmered",
                signature: "indian-palak-tofu-cauliflower-rice",
                culinaryIdentity: {
                  dishForm: "curry",
                  preparationStyle: "stovetop simmered",
                  texture: "creamy",
                  temperature: "hot",
                  primaryProteinBase: "tofu",
                  majorStarchBase: null,
                  flavorFamily: "savory spiced",
                  cuisineEvidence: "Indian turmeric and ginger palak",
                  definingComponents: ["extra-firm tofu", "spinach", "cauliflower", "turmeric"],
                },
              },
            ],
          };
        },
      });

      // Multi-hub instructions were injected BEFORE concept generation!
      expect(capturedPrompts[0]).toContain("DIABETIC_MULTI_HUB");
      expect(capturedPrompts[0]).toContain("GLP1_MULTI_HUB");
      expect(capturedPrompts[0]).toContain("ANTI_INFLAMMATORY_MULTI_HUB");

      // Blocked concept rejected; compliant Indian concept delivered!
      expect(directionsRes.directions).toHaveLength(1);
      expect(directionsRes.directions[0].title).toBe("Palak Tofu with Cauliflower Rice");
      expect(directionsRes.rejectionCodes.some((c) => c.startsWith("multi_hub_blocked:"))).toBe(true);

      // Spanish cuisine concept check (Mexican + diabetes + dairy allergy)
      const spanishBlockedConcept = {
        title: "Quesadilla de Tortilla de Harina",
        description: "Filled with flour tortilla and cheese",
        cuisine: "Mexicana",
        occasion: "lunch",
        primaryIngredients: ["flour tortilla", "queso"],
        culinaryIdentity: {
          cuisine: "Mexicana",
          dishForm: "quesadilla",
          proteinAnchor: "pollo",
          flavorProfile: "savory",
        },
      } as unknown as OneTouchDirection;
      const spanishBlocks = validateOneTouchDirectionMultiHub(spanishBlockedConcept, multiHub.couplings);
      expect(spanishBlocks).toContain("multi_hub_blocked:diabetic:flour tortilla");
    });

    it("rejects recipe directions that introduce a prohibited ingredient even when the ingredient list looks clean", () => {
      const dairyAllergyDiabeticEnvelope = {
        ...buildGuestEnvelope(),
        userId: VALID_UUID_A,
        allergies: ["peanut"],
        dietaryIdentity: ["vegan"],
        hasDiabetes: true,
        medicalHardLimits: ["type 2 diabetes"],
      };

      const scanWithBadDirections = scanGeneratedOutput(
        {
          name: "Spiced Chickpea Lettuce Wraps",
          ingredients: [
            { name: "chickpeas" },
            { name: "romaine lettuce" },
            { name: "cumin" },
          ],
          instructions: [
            "Saute chickpeas with cumin and finish by stirring in 2 tbsp butter and peanut oil.",
          ],
        },
        dairyAllergyDiabeticEnvelope,
        { generatorName: "menu-selected-final" },
      );

      expect(scanWithBadDirections.passed).toBe(false);
    });
  });

  describe("Task 4 — Create a Dish Per-Option Multi-Hub Filtering & Household Isolation", () => {
    it("filters out incompatible Create a Dish options instead of padding to 3 choices, and keeps household subjects isolated", async () => {
      const memberAEnvelope = {
        ...buildGuestEnvelope(),
        userId: VALID_UUID_A,
        dietaryIdentity: ["keto"],
        hasDiabetes: true,
        medicalHardLimits: ["type 2 diabetes", "glp-1"],
      };
      const memberBEnvelope = {
        ...buildGuestEnvelope(),
        userId: VALID_UUID_B,
        dietaryIdentity: [],
        hasDiabetes: false,
        medicalHardLimits: [],
      };

      const hubA = await resolveMultiHubCoupling({
        userId: VALID_UUID_A,
        mealType: "dinner",
        envelope: memberAEnvelope,
      });
      const hubB = await resolveMultiHubCoupling({
        userId: VALID_UUID_B,
        mealType: "dinner",
        envelope: memberBEnvelope,
      });

      expect(hubA.activeHubTypes).toEqual(["diabetic", "glp1"]);
      expect(hubB.activeHubTypes).toEqual([]);

      const options = [
        {
          id: "opt-1",
          name: "Tandoori Chicken Tikka with Roasted Broccoli",
          description: "High-protein low-carb Indian dish",
          ingredients: [{ name: "chicken breast", quantity: "6", unit: "oz" }],
          instructions: ["Roast"],
          calories: 360,
          protein: 42,
          carbs: 11,
          fat: 12,
          servings: 1,
        },
        {
          id: "opt-2",
          name: "Butter Chicken with Garlic Naan",
          description: "High carb naan exceeds diabetic limit",
          ingredients: [{ name: "chicken thigh", quantity: "6", unit: "oz" }],
          instructions: ["Simmer"],
          calories: 620,
          protein: 32,
          carbs: 64,
          fat: 26,
          servings: 1,
        },
        {
          id: "opt-3",
          name: "Low-Protein Vegetable Broth",
          description: "Below GLP-1 protein floor",
          ingredients: [{ name: "spinach", quantity: "2", unit: "cup" }],
          instructions: ["Boil"],
          calories: 140,
          protein: 6,
          carbs: 14,
          fat: 4,
          servings: 1,
        },
      ] as unknown as UnifiedMeal[];

      const acceptedForA = options.filter((opt) => validateMealForActiveHubs(opt, hubA.couplings).isValid);
      expect(acceptedForA.map((m) => m.id)).toEqual(["opt-1"]); // Refuses to pad with opt-2 or opt-3!

      // Member B (no medical restrictions) is completely unaffected by Member A's hubs
      const acceptedForB = options.filter((opt) => validateMealForActiveHubs(opt, hubB.couplings).isValid);
      expect(acceptedForB).toHaveLength(3);
    });
  });
});
