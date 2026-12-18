import {
  normalizeAndCheckMealIngredients,
  recalculateNutritionIfImplausible,
  splitSpecificationFindings,
} from "../services/mealCompletionPipeline";
import type { IngredientSpecificationFinding } from "../../shared/ingredientSpecificationStandard";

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
    expect(recalc.nutrition.protein).toBeGreaterThan(10);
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
