import {
  registerHub,
  detectActiveHubTypesFromProfile,
  resolveMultiHubCoupling,
  validateMealForActiveHubs,
  type HubModule,
} from "../services/hubCoupling";
import type { UnifiedMeal } from "../services/unifiedMealPipeline";

// Mock DB so detectActiveHubTypesFromProfile never touches real DB rows
jest.mock("../db", () => ({
  db: {
    select: () => ({
      from: () => ({
        where: () => ({
          limit: async () => [],
          orderBy: () => ({
            limit: async () => [],
          }),
        }),
      }),
    }),
  },
}));

describe("Phase 2 — Centralized Multi-Hub Resolution and Simultaneous Enforcement", () => {
  beforeAll(() => {
    const diabeticMock: HubModule = {
      hubType: "diabetic",
      getGuardrails: async () => ({ hubType: "diabetic", carbCeiling: 30 }),
      buildPrompt: () => ({
        systemPrompt: "DIABETIC_SYSTEM_RULE: keep carbs <= 30g",
        userPromptAddition: "DIABETIC_USER_RULE: low glycemic load",
        priority: 100,
      }),
      validate: (meal, guardrails) => {
        const ceiling = guardrails.carbCeiling ?? 30;
        if (meal.carbs > ceiling) {
          return {
            isValid: false,
            violations: [
              {
                rule: "diabetic_carb_ceiling",
                message: `Carbs (${meal.carbs}g) exceed ${ceiling}g limit`,
                severity: "hard",
                actualValue: meal.carbs,
                expectedValue: ceiling,
              },
            ],
            warnings: [],
          };
        }
        return { isValid: true, violations: [], warnings: [] };
      },
    };

    const glp1Mock: HubModule = {
      hubType: "glp1",
      getGuardrails: async () => ({ hubType: "glp1", fatCeiling: 15, proteinFloor: 25, portionCap: 450 }),
      buildPrompt: () => ({
        systemPrompt: "GLP1_SYSTEM_RULE: high protein, low fat",
        userPromptAddition: "GLP1_USER_RULE: small tolerable portion",
        priority: 90,
      }),
      validate: (meal, guardrails) => {
        const violations = [];
        if (guardrails.fatCeiling && meal.fat > guardrails.fatCeiling) {
          violations.push({
            rule: "glp1_fat_ceiling",
            message: `Fat (${meal.fat}g) exceeds ${guardrails.fatCeiling}g limit`,
            severity: "hard" as const,
            actualValue: meal.fat,
            expectedValue: guardrails.fatCeiling,
          });
        }
        if (guardrails.proteinFloor && meal.protein < guardrails.proteinFloor) {
          violations.push({
            rule: "glp1_protein_floor",
            message: `Protein (${meal.protein}g) below ${guardrails.proteinFloor}g minimum`,
            severity: "hard" as const,
            actualValue: meal.protein,
            expectedValue: guardrails.proteinFloor,
          });
        }
        return { isValid: violations.length === 0, violations, warnings: [] };
      },
    };

    const antiInflammatoryMock: HubModule = {
      hubType: "anti-inflammatory",
      getGuardrails: async () => ({
        hubType: "anti-inflammatory",
        blockedIngredients: ["refined sugar", "processed meat"],
      }),
      buildPrompt: () => ({
        systemPrompt: "ANTI_INFLAMMATORY_SYSTEM_RULE: omega-3 rich whole foods",
        userPromptAddition: "ANTI_INFLAMMATORY_USER_RULE: no refined sugar",
        priority: 80,
      }),
      validate: (meal, guardrails) => {
        const text = `${meal.name} ${meal.ingredients.map((i) => i.name).join(" ")}`.toLowerCase();
        const blocked = (guardrails.blockedIngredients || []).filter((b) => text.includes(b));
        if (blocked.length > 0) {
          return {
            isValid: false,
            violations: blocked.map((b) => ({
              rule: "anti_inflammatory_blocked",
              message: `Contains blocked ingredient: ${b}`,
              severity: "hard" as const,
            })),
            warnings: [],
          };
        }
        return { isValid: true, violations: [], warnings: [] };
      },
    };

    registerHub(diabeticMock);
    registerHub(glp1Mock);
    registerHub(antiInflammatoryMock);
  });

  it("discovers all simultaneous active hubs (Mexican + Diabetes + GLP-1 + Anti-Inflammatory) even when general-nutrition builder is selected", async () => {
    const active = await detectActiveHubTypesFromProfile(
      "synthetic-multi-001",
      {
        hasDiabetes: true,
        medicalHardLimits: ["type 2 diabetes", "glp-1", "anti-inflammatory"],
        medicalOptimization: [],
        dietaryIdentity: ["vegan"],
      },
      "general-nutrition",
    );

    expect(active).toEqual(["diabetic", "glp1", "anti-inflammatory"]);
  });

  it("preserves explicit requested hub as primaryHubType while still enforcing all other active clinical hubs", async () => {
    const resolved = await resolveMultiHubCoupling({
      userId: "synthetic-multi-002",
      mealType: "dinner",
      requestedDietType: "glp1",
      envelope: {
        hasDiabetes: true,
        medicalHardLimits: ["type 2 diabetes", "glp-1"],
        medicalOptimization: [],
        dietaryIdentity: [],
      },
    });

    expect(resolved.primaryHubType).toBe("glp1");
    expect(resolved.activeHubTypes).toEqual(["glp1", "diabetic"]);
    expect(resolved.couplings).toHaveLength(2);
    expect(resolved.combinedPromptFragment?.systemPrompt).toContain("DIABETIC_SYSTEM_RULE");
    expect(resolved.combinedPromptFragment?.systemPrompt).toContain("GLP1_SYSTEM_RULE");
    expect(resolved.combinedPromptFragment?.userPromptAddition).toContain("DIABETIC_USER_RULE");
    expect(resolved.combinedPromptFragment?.userPromptAddition).toContain("GLP1_USER_RULE");
  });

  it("aggregates hard violations from EVERY failing hub without short-circuiting and builds one combined fix hint", async () => {
    const resolved = await resolveMultiHubCoupling({
      userId: "synthetic-multi-003",
      mealType: "dinner",
      requestedDietType: "general-nutrition",
      envelope: {
        hasDiabetes: true,
        medicalHardLimits: ["type 2 diabetes", "glp-1", "anti-inflammatory"],
        medicalOptimization: [],
        dietaryIdentity: [],
      },
    });

    const violatingMeal = {
      id: "m-violate",
      name: "Sweet Glazed Carnitas Burrito",
      description: "High carb, high fat, with refined sugar glaze",
      ingredients: [
        { name: "flour tortilla", quantity: "1", unit: "large" },
        { name: "refined sugar", quantity: "2", unit: "tbsp" },
      ],
      instructions: ["Assemble"],
      calories: 680,
      protein: 18,
      carbs: 62,
      fat: 28,
      servings: 1,
    } as unknown as UnifiedMeal;

    const validation = validateMealForActiveHubs(violatingMeal, resolved.couplings);
    expect(validation.isValid).toBe(false);
    const violatingHubs = new Set(validation.violations.map((v) => v.hubType));
    expect(violatingHubs.has("diabetic")).toBe(true);
    expect(violatingHubs.has("glp1")).toBe(true);
    expect(violatingHubs.has("anti-inflammatory")).toBe(true);
    expect(validation.combinedFixHint).toContain("[DIABETIC]");
    expect(validation.combinedFixHint).toContain("[GLP1]");
    expect(validation.combinedFixHint).toContain("[ANTI-INFLAMMATORY]");
  });

  it("passes a compliant combined-protocol meal across all simultaneous active hubs", async () => {
    const resolved = await resolveMultiHubCoupling({
      userId: "synthetic-multi-004",
      mealType: "lunch",
      requestedDietType: "general-nutrition",
      envelope: {
        hasDiabetes: true,
        medicalHardLimits: ["type 2 diabetes", "glp-1", "anti-inflammatory"],
        medicalOptimization: [],
        dietaryIdentity: [],
      },
    });

    const compliantMeal = {
      id: "m-compliant",
      name: "Spiced Tandoori Salmon with Roasted Cauliflower",
      description: "High-protein, low-carb, omega-3 rich meal",
      ingredients: [
        { name: "wild salmon", quantity: "6", unit: "oz" },
        { name: "cauliflower florets", quantity: "2", unit: "cup" },
        { name: "turmeric", quantity: "1", unit: "tsp" },
      ],
      instructions: ["Bake salmon and cauliflower with spices"],
      calories: 380,
      protein: 38,
      carbs: 14,
      fat: 12,
      servings: 1,
    } as unknown as UnifiedMeal;

    const validation = validateMealForActiveHubs(compliantMeal, resolved.couplings);
    expect(validation.isValid).toBe(true);
    expect(validation.violations).toHaveLength(0);
  });
});
