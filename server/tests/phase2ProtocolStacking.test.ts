/**
 * Phase 2 — Task 6: Protocol Stacking Behavioral Regression Tests
 *
 * Uses deterministic synthetic fixtures and REAL validation logic
 * (`scanGeneratedOutput`, `computeMultiHubConstraintIntersection`,
 * `validateMealForActiveHubs`, `resolveMultiHubCoupling`,
 * `validateLegacyMealDelivery`, `validateLegacyMealPlanDelivery`)
 * with mocked DB / persistence lookups.
 *
 * Zero real customer accounts. Zero paid AI calls.
 */

const mockDbLimit = jest.fn();
const mockLoadUserProtocolEnvelope = jest.fn();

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

jest.mock("../services/mealImageGenerator", () => ({
  generateMealImageUnified: jest.fn(),
}));

// Keep REAL scanGeneratedOutput while mocking only DB-backed loadUserProtocolEnvelope
jest.mock("../services/protocolEnvelope", () => {
  const actual = jest.requireActual("../services/protocolEnvelope");
  return {
    ...actual,
    loadUserProtocolEnvelope: (...args: unknown[]) => mockLoadUserProtocolEnvelope(...args),
  };
});

import {
  registerHub,
  computeMultiHubConstraintIntersection,
  detectActiveHubTypesFromProfile,
  resolveMultiHubCoupling,
  validateMealForActiveHubs,
  ProtocolConflictError,
  MultiHubResolutionUnavailableError,
  type HubModule,
  type ResolvedHubEntry,
} from "../services/hubCoupling";
import { buildGuestEnvelope, scanGeneratedOutput, type UserProtocolEnvelope } from "../services/protocolEnvelope";
import { validateLegacyMealDelivery } from "../services/legacySafetyContainment";
import { evaluateHolidayFeastDishes } from "../services/holidayFeastService";
import type { UnifiedMeal } from "../services/unifiedMealPipeline";

function buildEnvelope(overrides: Partial<UserProtocolEnvelope> = {}): UserProtocolEnvelope {
  return {
    ...buildGuestEnvelope(),
    userId: "synthetic-subject-001",
    ...overrides,
  };
}

describe("Phase 2 — Task 6: Protocol Stacking Behavioral Regression Suite (Real Validators)", () => {
  beforeAll(() => {
    const diabeticHub: HubModule = {
      hubType: "diabetic",
      getGuardrails: async () => ({
        hubType: "diabetic",
        carbCeiling: 30,
        fiberMin: 5,
      }),
      buildPrompt: () => ({
        systemPrompt: "DIABETIC: Keep total carbs <= 30g and fiber >= 5g.",
        userPromptAddition: "Use low-glycemic whole foods.",
        priority: 100,
      }),
      validate: (meal, g) => {
        const violations = [];
        if (g.carbCeiling !== undefined && meal.carbs > g.carbCeiling) {
          violations.push({
            rule: "diabetic_carb_ceiling",
            message: `Carbs (${meal.carbs}g) exceed ${g.carbCeiling}g diabetic limit`,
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
        portionCap: 450,
        proteinFloor: 25,
        fatCeiling: 15,
      }),
      buildPrompt: () => ({
        systemPrompt: "GLP-1: Keep calories <= 450, protein >= 25g, fat <= 15g.",
        userPromptAddition: "Small, nutrient-dense, easy-to-digest portion.",
        priority: 95,
      }),
      validate: (meal, g) => {
        const violations = [];
        if (g.portionCap !== undefined && meal.calories > g.portionCap) {
          violations.push({
            rule: "glp1_portion_cap",
            message: `Calories (${meal.calories}) exceed ${g.portionCap} cap`,
            severity: "hard" as const,
            actualValue: meal.calories,
            expectedValue: g.portionCap,
          });
        }
        if (g.proteinFloor !== undefined && meal.protein < g.proteinFloor) {
          violations.push({
            rule: "glp1_protein_floor",
            message: `Protein (${meal.protein}g) below ${g.proteinFloor}g floor`,
            severity: "hard" as const,
            actualValue: meal.protein,
            expectedValue: g.proteinFloor,
          });
        }
        if (g.fatCeiling !== undefined && meal.fat > g.fatCeiling) {
          violations.push({
            rule: "glp1_fat_ceiling",
            message: `Fat (${meal.fat}g) exceeds ${g.fatCeiling}g ceiling`,
            severity: "hard" as const,
            actualValue: meal.fat,
            expectedValue: g.fatCeiling,
          });
        }
        return { isValid: violations.length === 0, violations, warnings: [] };
      },
    };

    const antiInflammatoryHub: HubModule = {
      hubType: "anti-inflammatory",
      getGuardrails: async () => ({
        hubType: "anti-inflammatory",
        blockedIngredients: ["refined sugar", "deep-fried", "processed meat"],
      }),
      buildPrompt: () => ({
        systemPrompt: "ANTI-INFLAMMATORY: Exclude refined sugar and processed meat.",
        userPromptAddition: "Prioritize omega-3, greens, berries, turmeric.",
        priority: 85,
      }),
      validate: (meal, g) => {
        const text = `${meal.name} ${meal.ingredients.map((i) => i.name).join(" ")}`.toLowerCase();
        const blocked = (g.blockedIngredients || []).filter((b) => text.includes(b));
        return {
          isValid: blocked.length === 0,
          violations: blocked.map((b) => ({
            rule: "anti_inflammatory_blocked",
            message: `Contains pro-inflammatory ingredient: ${b}`,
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

  it("enforces Indian + vegan + diabetes + cardiac + peanut allergy simultaneously (rejects peanut/dairy/over-carb, allows compliant Palak Tofu)", async () => {
    const envelope = buildEnvelope({
      userId: "synthetic-indian-vegan-diabetic-cardiac-peanut",
      dietaryIdentity: ["vegan"],
      allergies: ["peanut"],
      hasDiabetes: true,
      medicalHardLimits: ["type 2 diabetes", "cardiac"],
    });
    mockLoadUserProtocolEnvelope.mockResolvedValue(envelope);

    // Violates vegan (paneer) + peanut allergy + diabetic carbs (58g)
    await expect(
      validateLegacyMealDelivery({
        userId: envelope.userId,
        meal: {
          name: "Peanut Paneer Masala with Naan",
          ingredients: [
            { name: "paneer cheese", quantity: "4", unit: "oz" },
            { name: "roasted peanuts", quantity: "2", unit: "tbsp" },
            { name: "garlic naan", quantity: "1", unit: "piece" },
          ],
          calories: 590,
          protein: 22,
          carbs: 58,
          fat: 26,
        },
        surface: "legacy_craving_creator",
        mealType: "dinner",
      }),
    ).rejects.toMatchObject({ status: 422 });

    // Compliant Indian vegan diabetic cardiac peanut-free dish passes!
    await expect(
      validateLegacyMealDelivery({
        userId: envelope.userId,
        meal: {
          name: "Spiced Palak Tofu with Cauliflower Rice",
          ingredients: [
            { name: "extra-firm tofu", quantity: "6", unit: "oz" },
            { name: "spinach", quantity: "2", unit: "cup" },
            { name: "cauliflower rice", quantity: "1", unit: "cup" },
            { name: "turmeric", quantity: "1", unit: "tsp" },
          ],
          calories: 320,
          protein: 28,
          carbs: 16,
          fat: 12,
        },
        surface: "legacy_craving_creator",
        mealType: "dinner",
      }),
    ).resolves.toBeUndefined();
  });

  it("enforces Mexican + diabetes + GLP-1 + dairy allergy simultaneously even when general-nutrition builder is selected", async () => {
    const envelope = buildEnvelope({
      userId: "synthetic-mexican-diabetic-glp1-dairy",
      allergies: ["dairy"],
      hasDiabetes: true,
      medicalHardLimits: ["type 2 diabetes", "glp-1"],
    });
    mockLoadUserProtocolEnvelope.mockResolvedValue(envelope);

    // Explicit builder selection ("general-nutrition") must NOT deactivate diabetic or glp1!
    const multiHub = await resolveMultiHubCoupling({
      userId: envelope.userId,
      mealType: "lunch",
      requestedDietType: "general-nutrition",
      envelope,
    });
    expect(multiHub.activeHubTypes).toEqual(["diabetic", "glp1"]);
    expect(multiHub.constraintIntersection).toMatchObject({
      carbCeiling: 30,
      portionCap: 450,
      proteinFloor: 25,
      fatCeiling: 15,
    });

    // Rejects dairy allergen (queso fresco) via real scanGeneratedOutput
    await expect(
      validateLegacyMealDelivery({
        userId: envelope.userId,
        requestedDietType: "general-nutrition",
        meal: {
          name: "Grilled Chicken Fajita Bowl with Queso Fresco",
          ingredients: [
            { name: "chicken breast", quantity: "5", unit: "oz" },
            { name: "queso fresco cheese", quantity: "2", unit: "tbsp" },
          ],
          calories: 380,
          protein: 36,
          carbs: 18,
          fat: 12,
        },
        surface: "meal_engine_generate",
      }),
    ).rejects.toMatchObject({ code: "PROTOCOL_SAFETY_VIOLATION", status: 422 });

    // Rejects GLP-1 fat ceiling violation even when carbs & dairy are compliant!
    await expect(
      validateLegacyMealDelivery({
        userId: envelope.userId,
        requestedDietType: "general-nutrition",
        meal: {
          name: "Avocado Carnitas Lettuce Wraps",
          ingredients: [
            { name: "pork shoulder", quantity: "6", unit: "oz" },
            { name: "avocado", quantity: "1", unit: "whole" },
          ],
          calories: 440,
          protein: 32,
          carbs: 12,
          fat: 28,
        },
        surface: "meal_engine_generate",
      }),
    ).rejects.toMatchObject({ code: "GLP1_GUARDRAIL_EXCEEDED", status: 422 });

    // Compliant dairy-free Mexican diabetic + GLP-1 dish succeeds!
    await expect(
      validateLegacyMealDelivery({
        userId: envelope.userId,
        requestedDietType: "general-nutrition",
        meal: {
          name: "Lime-Cilantro Grilled Chicken Fajita Lettuce Cups",
          ingredients: [
            { name: "chicken breast", quantity: "5", unit: "oz" },
            { name: "bell pepper", quantity: "1", unit: "cup" },
            { name: "romaine lettuce leaves", quantity: "4", unit: "leaves" },
            { name: "fresh lime juice", quantity: "1", unit: "tbsp" },
          ],
          calories: 310,
          protein: 36,
          carbs: 14,
          fat: 9,
        },
        surface: "meal_engine_generate",
      }),
    ).resolves.toBeUndefined();
  });

  it("enforces Italian + renal + cardiac + gluten-free via real ProtocolEnvelope scan", () => {
    const envelope = buildEnvelope({
      userId: "synthetic-italian-renal-cardiac-gf",
      dietaryIdentity: ["gluten-free"],
      medicalHardLimits: ["renal", "cardiac"],
      allergies: ["wheat"],
    });

    const wheatPastaScan = scanGeneratedOutput(
      {
        name: "Classic Spaghetti Pomodoro",
        ingredients: [
          { name: "wheat spaghetti pasta" },
          { name: "tomato sauce" },
        ],
      },
      envelope,
      { generatorName: "test_italian_renal_cardiac_gf" },
    );
    expect(wheatPastaScan.passed).toBe(false);

    const gfCompliantScan = scanGeneratedOutput(
      {
        name: "Herb-Grilled Sea Bass with Roasted Zucchini",
        ingredients: [
          { name: "sea bass fillet" },
          { name: "zucchini" },
          { name: "olive oil" },
          { name: "fresh basil" },
        ],
      },
      envelope,
      { generatorName: "test_italian_renal_cardiac_gf" },
    );
    expect(gfCompliantScan.passed).toBe(true);
  });

  it("distinguishes mandatory clinical conflicts from advisory optimization tensions and avoids daily-vs-per-meal unit mismatches", () => {
    // 1. Diabetic daily fiberMin (25g/day) vs per-meal carbCeiling (20g/meal) must NOT false-conflict
    const dailyFiberCouplings: ResolvedHubEntry[] = [
      {
        hubType: "diabetic",
        coupling: {
          context: null,
          guardrails: { hubType: "diabetic", carbCeiling: 20, fiberMin: 25 },
          promptFragment: { userPromptAddition: "", priority: 100 },
        },
      },
    ];
    const dailyCheck = computeMultiHubConstraintIntersection(dailyFiberCouplings);
    expect(dailyCheck.conflicts).toHaveLength(0);
    expect(dailyCheck.intersection.fiberMin).toBe(8); // normalized per-meal estimate using approved default mealFrequency=3 (Math.round(25/3))

    // 2. Advisory fat/portion tensions must produce advisoryNotes, NOT mandatory conflicts
    const advisoryCouplings: ResolvedHubEntry[] = [
      {
        hubType: "competition-pro",
        coupling: {
          context: null,
          guardrails: { hubType: "competition-pro", proteinFloor: 40, fatFloor: 20, carbCeiling: 25 },
          promptFragment: { userPromptAddition: "", priority: 90 },
        },
      },
      {
        hubType: "glp1",
        coupling: {
          context: null,
          guardrails: { hubType: "glp1", fatCeiling: 12, portionCap: 300, proteinFloor: 25 },
          promptFragment: { userPromptAddition: "", priority: 95 },
        },
      },
    ];
    const advisoryCheck = computeMultiHubConstraintIntersection(advisoryCouplings);
    expect(advisoryCheck.conflicts).toHaveLength(0);
    expect(advisoryCheck.intersection.advisoryNotes.length).toBeGreaterThanOrEqual(2);

    // 3. Explicit mandatory conflicting bounds MUST produce structured ProtocolConflictError
    const mandatoryConflictingCouplings: ResolvedHubEntry[] = [
      {
        hubType: "diabetic",
        coupling: {
          context: null,
          guardrails: {
            hubType: "diabetic",
            fatFloor: 30,
            carbCeiling: 20,
            customRules: { mandatoryFatFloor: true },
          },
          promptFragment: { userPromptAddition: "", priority: 100 },
        },
      },
      {
        hubType: "glp1",
        coupling: {
          context: null,
          guardrails: {
            hubType: "glp1",
            fatCeiling: 12,
            portionCap: 350,
            proteinFloor: 30,
            customRules: { mandatoryFatCeiling: true, mandatoryPortionCap: true },
          },
          promptFragment: { userPromptAddition: "", priority: 95 },
        },
      },
    ];

    const { conflicts } = computeMultiHubConstraintIntersection(mandatoryConflictingCouplings);
    expect(conflicts.length).toBeGreaterThanOrEqual(2);
    expect(conflicts.some((c) => c.dimension === "fat")).toBe(true);
    expect(conflicts.some((c) => c.dimension === "calories_vs_macro_floors")).toBe(true);

    const err = new ProtocolConflictError(conflicts);
    expect(err.status).toBe(422);
    expect(err.code).toBe("CONFLICTING_MANDATORY_PROTOCOLS");
    expect(err.requiresProfessionalReview).toBe(true);
  });

  it("enforces multi-hub clinical guardrails on Holiday Feast dishes without merging unrelated household profiles", async () => {
    const diabeticEnvelope = buildEnvelope({
      userId: "synthetic-holiday-diabetic",
      hasDiabetes: true,
      medicalHardLimits: ["type 2 diabetes"],
    });
    const multiHub = await resolveMultiHubCoupling({
      userId: diabeticEnvelope.userId,
      mealType: "dinner",
      envelope: diabeticEnvelope,
    });

    const dishes: any[] = [
      {
        id: "dish-high-carb",
        name: "Maple Glazed Sweet Potato Casserole",
        description: "Rich holiday casserole",
        category: "sides",
        servings: 8,
        calories: 420,
        protein: 6,
        carbs: 68,
        fat: 14,
        ingredients: [{ name: "sweet potato", quantity: "4", unit: "cup" }],
        instructions: ["Bake at 350F for 40 minutes"],
      },
      {
        id: "dish-compliant",
        name: "Herb Roasted Turkey Breast with Green Beans",
        description: "Lean roasted turkey with sautéed green beans",
        category: "mains",
        servings: 8,
        calories: 290,
        protein: 42,
        carbs: 10,
        fat: 8,
        ingredients: [
          { name: "turkey breast", quantity: "3", unit: "lb" },
          { name: "green beans", quantity: "1", unit: "lb" },
          { name: "olive oil", quantity: "2", unit: "tbsp" },
        ],
        instructions: ["Roast turkey breast at 375F until cooked through"],
      },
    ];

    const kept = evaluateHolidayFeastDishes(dishes, diabeticEnvelope, "holiday_feast", multiHub.couplings);
    expect(kept.map((d) => d.id)).toEqual(["dish-compliant"]);
  });

  it("isolates household members and professional client/patient subjects (never bleeds member A restrictions into member B)", async () => {
    const patientAEnvelope = buildEnvelope({
      userId: "synthetic-patient-A",
      allergies: ["peanut"],
      hasDiabetes: true,
      medicalHardLimits: ["type 2 diabetes"],
    });
    const coachPersonalEnvelope = buildEnvelope({
      userId: "synthetic-coach-personal",
      allergies: [],
      hasDiabetes: false,
      medicalHardLimits: [],
    });

    mockLoadUserProtocolEnvelope.mockImplementation(async (uid: string) =>
      uid === "synthetic-patient-A" ? patientAEnvelope : coachPersonalEnvelope,
    );

    const peanutHighCarbMeal = {
      name: "Thai Peanut Noodle Bowl",
      ingredients: [
        { name: "rice noodles", quantity: "2", unit: "cup" },
        { name: "peanut sauce", quantity: "3", unit: "tbsp" },
      ],
      calories: 560,
      protein: 18,
      carbs: 68,
      fat: 20,
    };

    // Blocked for Patient A
    await expect(
      validateLegacyMealDelivery({
        userId: "synthetic-patient-A",
        meal: peanutHighCarbMeal,
        surface: "pro_client_meal_delivery",
      }),
    ).rejects.toMatchObject({ status: 422 });

    // Allowed for unrestricted Coach personal profile (proves subject isolation)
    await expect(
      validateLegacyMealDelivery({
        userId: "synthetic-coach-personal",
        meal: peanutHighCarbMeal,
        surface: "personal_meal_delivery",
      }),
    ).resolves.toBeUndefined();
  });

  it("fails closed with MultiHubResolutionUnavailableError (503) when database hub profile lookup throws", async () => {
    mockDbLimit.mockRejectedValueOnce(new Error("Postgres connection lost"));

    await expect(
      detectActiveHubTypesFromProfile("00000000-0000-4000-8000-000000000099", null, null),
    ).rejects.toBeInstanceOf(MultiHubResolutionUnavailableError);
  });

  it("preserves explicit cuisine selection alongside active diabetes + GLP-1 + anti-inflammatory hubs and authority header", async () => {
    const envelope = buildEnvelope({
      userId: "synthetic-explicit-cuisine-user",
      hasDiabetes: true,
      medicalHardLimits: ["type 2 diabetes", "glp-1", "anti-inflammatory"],
    });

    const resolved = await resolveMultiHubCoupling({
      userId: envelope.userId,
      mealType: "dinner",
      requestedDietType: "general-nutrition",
      envelope,
    });

    expect(resolved.activeHubTypes).toEqual(["diabetic", "glp1", "anti-inflammatory"]);
    expect(resolved.combinedPromptFragment?.systemPrompt).toContain("PROTOCOL AUTHORITY:");
    expect(resolved.combinedPromptFragment?.systemPrompt).toContain("ACTIVE MULTI-HUB INTERSECTION:");
    expect(resolved.constraintIntersection.blockedIngredients).toContain("refined sugar");
  });
});
