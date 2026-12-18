import {
  normalizeAndCheckMealIngredients,
  recalculateNutritionIfImplausible,
  splitSpecificationFindings,
} from "../services/mealCompletionPipeline";
import type { IngredientSpecificationFinding } from "../../shared/ingredientSpecificationStandard";

// Synthetic composition fixtures for arithmetic testing only.
// These are not production nutrition reference records.
import { lookupCachedUsdaIngredient } from "../services/productDiscovery/usdaIngredientAdapter";

jest.mock("../services/productDiscovery/usdaIngredientAdapter", () => ({
  lookupCachedUsdaIngredient: jest.fn(),
}));

const mockLookup = jest.mocked(lookupCachedUsdaIngredient);

beforeEach(() => {
  mockLookup.mockReset();

  mockLookup.mockImplementation(name => {
    const fixtures: Record<string, {
      calories: number;
      protein: number;
      carbs: number;
      fat: number;
      starchyCarbs: number;
      fibrousCarbs: number;
      measure: string;
      grams: number;
    }> = {
      "large eggs": {
        calories: 155, protein: 13, carbs: 1, fat: 11,
        starchyCarbs: 0, fibrousCarbs: 0, measure: "each", grams: 50,
      },
      "turkey bacon": {
        calories: 250, protein: 25, carbs: 2, fat: 16,
        starchyCarbs: 0, fibrousCarbs: 0, measure: "slice", grams: 15,
      },
      "whole wheat bread": {
        calories: 250, protein: 12, carbs: 43, fat: 4,
        starchyCarbs: 43, fibrousCarbs: 0, measure: "slice", grams: 30,
      },
      "olive oil": {
        calories: 884, protein: 0, carbs: 0, fat: 100,
        starchyCarbs: 0, fibrousCarbs: 0, measure: "tbsp", grams: 14,
      },
      "chicken breast": {
        calories: 165, protein: 31, carbs: 0, fat: 3.6,
        starchyCarbs: 0, fibrousCarbs: 0, measure: "oz", grams: 28.35,
      },
    };

    const row = fixtures[name.toLowerCase()];
    if (!row) return null;

    return {
      fdcId: 1,
      description: name,
      dataType: "Foundation",
      retrievedAt: "2026-01-01",
      macrosPer100g: {
        calories: row.calories,
        protein: row.protein,
        carbs: row.carbs,
        fat: row.fat,
      },
      nutrientsPer100g: {
        starchyCarbs: row.starchyCarbs,
        fibrousCarbs: row.fibrousCarbs,
      },
      portions: [{ amount: 1, grams: row.grams, measure: row.measure }],
      carbSource: row.starchyCarbs > 0 ? "starchy" : "non_starchy",
    };
  });
});

describe("P1 Universal Meal Completion Pipeline — Deterministic Correction-First Stage", () => {
  test("resolves multiple correctable issues within the same meal (unsized eggs + sliced turkey bacon + trailing dot + implausible calories)", () => {
    const rawIngredients = [
      { name: "eggs", quantity: "2", unit: "each" },
      { name: "turkey bacon", quantity: "2", unit: "slices" },
      { name: "whole wheat bread", quantity: "2", unit: "slices" },
      { name: "olive oil", quantity: "1", unit: "tbsp." },
    ];

    const check = normalizeAndCheckMealIngredients(rawIngredients, 1, "Hearty breakfast plate");
    expect(check.measurementsValid).toBe(true);
    expect(check.sanityValid).toBe(true);
    expect(check.normalizedCount).toBe(1);
    expect(check.ingredients[0].name).toBe("large eggs");
    expect(check.correction?.type).toBe("measurement_normalized");

    // Simulate severely under-reported LLM calorie arithmetic (80 kcal for ~490 kcal breakfast)
    const recalc = recalculateNutritionIfImplausible(
      check.ingredients,
      { calories: 80, protein: 10, carbs: 10, starchyCarbs: 8, fibrousCarbs: 2, fat: 4 },
      1,
      { description: "Hearty breakfast plate" },
    );

    expect(recalc.recalculated).toBe(true);
    expect(recalc.plausibility.plausible).toBe(true);
    expect(recalc.nutrition.calories).toBeGreaterThan(350);
    expect(recalc.nutrition.calories).toBeCloseTo(503.76, 2);
    expect(recalc.nutrition.protein).toBeCloseTo(27.7, 2);
    expect(recalc.nutrition.carbs).toBeCloseTo(27.4, 2);
    expect(recalc.nutrition.fat).toBeCloseTo(32.2, 2);
    expect(recalc.correction?.type).toBe("nutrition_recalculated");
    expect(recalc.correction?.summaryEn).toContain("Recalculated estimated nutrition");
    expect(recalc.correction?.summaryEs).toContain("Se recalculó la nutrición estimada");
  });

  test("preserves Macro Truth Contract: null carbs stay null during recalculation (never invented as 0)", () => {
    const check = normalizeAndCheckMealIngredients(
      [
        { name: "chicken breast", quantity: "6", unit: "oz" },
        { name: "olive oil", quantity: "2", unit: "tbsp" },
      ],
      1,
      "Grilled chicken",
    );
    expect(check.measurementsValid).toBe(true);
    expect(check.sanityValid).toBe(true);

    // Over-reported LLM calories (2000 kcal for ~525 kcal meal) with null carbs
    const recalc = recalculateNutritionIfImplausible(
      check.ingredients,
      { calories: 2000, protein: 50, carbs: null, starchyCarbs: 0, fibrousCarbs: 0, fat: 30 },
      1,
    );

    expect(recalc.recalculated).toBe(true);
    expect(recalc.plausibility.plausible).toBe(true);
    expect(recalc.nutrition.carbs).toBeNull();
    expect(recalc.nutrition.calories).toBeLessThan(700);
  });

  test("missing composition never produces fabricated recalculation", () => {
    mockLookup.mockReturnValue(null);
    const original = {
      calories: 2000, protein: 50, carbs: 0,
      starchyCarbs: 0, fibrousCarbs: 0, fat: 30,
    };

    const result = recalculateNutritionIfImplausible(
      [{ name: "chicken breast", quantity: "100", unit: "g" }],
      original, 1,
    );

    expect(result.recalculated).toBe(false);
    expect(result.nutrition).toEqual(original);
  });

  test("forced recalculation updates macros despite plausible calories", () => {
    const result = recalculateNutritionIfImplausible(
      [{ name: "chicken breast", quantity: "100", unit: "g" }],
      {
        calories: 165, protein: 10, carbs: 20,
        starchyCarbs: 20, fibrousCarbs: 0, fat: 5,
      },
      1, undefined, true,
    );

    expect(result.recalculated).toBe(true);
    expect(result.nutrition.protein).toBeCloseTo(31);
    expect(result.nutrition.carbs).toBe(0);
    expect(result.nutrition.starchyCarbs).toBe(0);
    expect(result.nutrition.fat).toBeCloseTo(3.6);
  });

  test.each([
    ["cooked rice", 130, 28, 28, 0],
    ["broccoli", 35, 7, 0, 7],
    ["olive oil", 884, 0, 0, 0],
  ] as const)(
    "allocates USDA-shaped carbohydrate evidence for %s",
    (name, calories, carbs, expectedStarchy, expectedFibrous) => {
      mockLookup.mockReturnValue({
        fdcId: 1,
        description: name,
        dataType: "Foundation",
        retrievedAt: "2026-01-01",
        macrosPer100g: {
          calories, protein: 0, carbs,
          fat: name === "olive oil" ? 100 : 0,
        },
        portions: [],
        carbSource: "unknown",
      });

      const result = recalculateNutritionIfImplausible(
        [{ name, quantity: "100", unit: "g" }],
        { calories, protein: 0, carbs, fat: 0,
          starchyCarbs: 0, fibrousCarbs: 0 },
        1, undefined, true,
      );

      expect(result.recalculated).toBe(true);
      expect(result.nutrition.carbs).toBe(carbs);
      expect(result.nutrition.starchyCarbs).toBe(expectedStarchy);
      expect(result.nutrition.fibrousCarbs).toBe(expectedFibrous);
    },
  );

  test("ambiguous fruit carbohydrates are not fabricated into source allocations", () => {
    mockLookup.mockReturnValue({
      fdcId: 1,
      description: "apple",
      dataType: "Foundation",
      retrievedAt: "2026-01-01",
      macrosPer100g: {
        calories: 52, protein: 0.3, carbs: 14, fat: 0.2,
      },
      portions: [],
      carbSource: "non_starchy",
    });

    const original = {
      calories: 52, protein: 0.3, carbs: 14,
      fat: 0.2, starchyCarbs: 0, fibrousCarbs: 0,
    };

    const result = recalculateNutritionIfImplausible(
      [{ name: "apple", quantity: "100", unit: "g" }],
      original, 1, undefined, true,
    );

    expect(result.recalculated).toBe(false);
    expect(result.nutrition).toEqual(original);
  });

  test("leaves already-plausible meal nutrition untouched", () => {
    const ingredients = normalizeAndCheckMealIngredients(
      [
        { name: "eggs", quantity: "2", unit: "each" },
        { name: "turkey bacon", quantity: "2", unit: "slices" },
      ],
      1,
    ).ingredients;

    const original = { calories: 220, protein: 18, carbs: 2, starchyCarbs: 0, fibrousCarbs: 0, fat: 14 };
    const recalc = recalculateNutritionIfImplausible(ingredients, original, 1);

    expect(recalc.recalculated).toBe(false);
    expect(recalc.plausibility.plausible).toBe(true);
    expect(recalc.nutrition).toEqual(original);
  });

  test("separates noncritical specification wording qualifiers from genuine blocking conflicts", () => {
    const findings: IngredientSpecificationFinding[] = [
      {
        ingredientIndex: 0,
        ingredientName: "Greek yogurt",
        code: "dairy_fat_spec_missing",
        outcome: "repairable",
        repairHint: "Specify fat level.",
      },
      {
        ingredientIndex: 1,
        ingredientName: "sirloin steak",
        code: "meat_trim_state_missing",
        outcome: "repairable",
        repairHint: "Specify trimmed state.",
      },
      {
        ingredientIndex: 2,
        ingredientName: "olive oil",
        code: "oil_measurement_missing",
        outcome: "repairable",
        repairHint: "Specify oil measurement.",
      },
      {
        ingredientIndex: 3,
        ingredientName: "raw cooked rice",
        code: "ingredient_form_conflict",
        outcome: "repairable",
        repairHint: "Resolve conflicting raw/cooked state.",
      },
    ];

    const split = splitSpecificationFindings(findings);
    expect(split.advisory.map(f => f.code)).toEqual([
      "dairy_fat_spec_missing",
      "meat_trim_state_missing",
    ]);
    expect(split.blocking.map(f => f.code)).toEqual([
      "oil_measurement_missing",
      "ingredient_form_conflict",
    ]);
  });

  test("accepts fractional and color/variety-modified salad produce (e.g. 1/2 each red bell pepper, English cucumber, Roma tomato, Hass avocado)", () => {
    const saladIngredients = [
      { name: "red bell pepper", quantity: "1/2", unit: "each" },
      { name: "English cucumber", quantity: "1/2", unit: "each" },
      { name: "Roma tomato", quantity: "1", unit: "each" },
      { name: "Hass avocado", quantity: "1/2", unit: "each" },
      { name: "pimiento rojo", quantity: "1/2", unit: "unidad" },
      { name: "mixed greens", quantity: "2", unit: "cups" },
      { name: "olive oil", quantity: "1", unit: "tbsp" },
    ];
    const check = normalizeAndCheckMealIngredients(saladIngredients, 1, "Fresh garden salad");
    expect(check.measurementsValid).toBe(true);
    expect(check.sanityValid).toBe(true);
    expect(check.offendingRows).toEqual([]);
  });

  test("genuine safety/sanity failures still fail closed (catastrophic quantities & vague units)", () => {
    const catastrophicOil = normalizeAndCheckMealIngredients(
      [{ name: "olive oil", quantity: "2", unit: "cup" }],
      1,
      "chocolate cake",
    );
    expect(catastrophicOil.measurementsValid).toBe(true);
    expect(catastrophicOil.sanityValid).toBe(false);

    const vagueUnit = normalizeAndCheckMealIngredients(
      [{ name: "olive oil", quantity: "1", unit: "dash" }],
      1,
    );
    expect(vagueUnit.measurementsValid).toBe(false);
    expect(vagueUnit.sanityValid).toBe(false);
    expect(vagueUnit.offendingRows).toEqual(["1 dash olive oil"]);
  });
});
