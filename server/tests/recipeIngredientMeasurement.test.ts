import {
  recipeIngredientQuantity,
  resolveRecipeIngredientGrams,
} from "../services/recipeIngredientMeasurement";
import type {
  IngredientComposition,
} from "../services/productDiscovery/usdaIngredientAdapter";

function source(
  portions: IngredientComposition["portions"],
  portionForm?: string,
): IngredientComposition {
  return {
    fdcId: 123456,
    description: "Synthetic measurement fixture",
    dataType: "SR Legacy",
    retrievedAt: "2026-01-01T00:00:00Z",
    macrosPer100g: {
      calories: 100,
      protein: 5,
      carbs: 10,
      fat: 5,
    },
    carbSource: "unknown",
    portions,
    portionForm,
  };
}

const ingredient = (amount: string, unit: string) => ({
  name: "Test ingredient",
  amount,
  unit,
});

describe("Universal ingredient measurement safeguards", () => {
  test("rejects conflicting exact portion weights", () => {
    const result = resolveRecipeIngredientGrams(
      ingredient("1", "cup"),
      source([
        { amount: 1, grams: 150, measure: "cup" },
        { amount: 1, grams: 200, measure: "cup" },
      ]),
    );

    expect(result).toBeNull();
  });

  test("accepts equivalent portion weights", () => {
    const result = resolveRecipeIngredientGrams(
      ingredient("1", "cup"),
      source([
        { amount: 1, grams: 150, measure: "cup" },
        { amount: 2, grams: 300, measure: "cup" },
      ]),
    );

    expect(result?.grams).toBe(150);
  });

  test("rejects conflicting derived volume weights", () => {
    const result = resolveRecipeIngredientGrams(
      ingredient("1", "cup"),
      source([
        { amount: 1, grams: 5, measure: "tsp" },
        { amount: 1, grams: 20, measure: "tbsp" },
      ]),
    );

    expect(result).toBeNull();
  });

  test("prefers an exact unit match over derived conversions", () => {
    const result = resolveRecipeIngredientGrams(
      ingredient("1", "cup"),
      source([
        { amount: 1, grams: 150, measure: "cup" },
        { amount: 1, grams: 20, measure: "tbsp" },
      ]),
    );

    expect(result?.grams).toBe(150);
  });

  test("excludes invalid source portion measurements", () => {
    const result = resolveRecipeIngredientGrams(
      ingredient("1", "cup"),
      source([
        { amount: 0, grams: 150, measure: "cup" },
        { amount: 1, grams: Infinity, measure: "cup" },
        { amount: 1, grams: -20, measure: "cup" },
        { amount: NaN, grams: 100, measure: "cup" },
      ]),
    );

    expect(result).toBeNull();
  });

  test("preserves valid evidence alongside invalid records", () => {
    const result = resolveRecipeIngredientGrams(
      ingredient("1", "cup"),
      source([
        { amount: 0, grams: 150, measure: "cup" },
        { amount: 1, grams: 200, measure: "cup" },
      ]),
    );

    expect(result?.grams).toBe(200);
  });

  test("does not substitute whole ingredient portions for ground", () => {
    const result = resolveRecipeIngredientGrams(
      ingredient("1", "cup"),
      source([
        { amount: 1, grams: 140, measure: "cup, whole" },
      ], "ground"),
    );

    expect(result).toBeNull();
  });

  test("uses matching ingredient form", () => {
    const result = resolveRecipeIngredientGrams(
      ingredient("1", "cup"),
      source([
        { amount: 1, grams: 140, measure: "cup, whole" },
        { amount: 1, grams: 95, measure: "cup, ground" },
      ], "ground"),
    );

    expect(result?.grams).toBe(95);
  });

  test("preserves Spanish measurement support", () => {
    const result = resolveRecipeIngredientGrams(
      ingredient("2", "tazas"),
      source([
        { amount: 1, grams: 150, measure: "cup" },
      ]),
    );

    expect(result?.grams).toBe(300);
  });

  test("converts exact mass without volume evidence", () => {
    const result = resolveRecipeIngredientGrams(
      ingredient("2", "oz"),
      source([]),
    );

    expect(result?.grams).toBeCloseTo(56.69904625);
  });

  test.each(["Infinity", "0", "-1", "1-2", "to taste"])(
    "rejects unresolved quantity %s",
    amount => {
      expect(recipeIngredientQuantity(amount)).toBeNull();
    },
  );

  test("does not invent missing volume conversions", () => {
    expect(resolveRecipeIngredientGrams(
      ingredient("1", "cup"),
      source([]),
    )).toBeNull();
  });

  test("rejects unsupported measurement units", () => {
    expect(resolveRecipeIngredientGrams(
      ingredient("1", "constructor"),
      source([
        { amount: 1, grams: 150, measure: "cup" },
      ]),
    )).toBeNull();
  });
});
