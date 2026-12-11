import {
  emptyRecipeNutrition,
  calculateIngredientNutrition,
  sumRecipeNutrition,
  calculatePerServingNutrition,
} from "../services/recipeNutritionMath";
import {
  RECIPE_NUTRIENT_KEYS,
} from "../../shared/recipeNutritionContract";

describe("Universal recipe nutrition mathematics", () => {
  test("all unknown nutrients remain null", () => {
    const result = emptyRecipeNutrition();
    expect(Object.keys(result)).toHaveLength(16);
    for (const key of RECIPE_NUTRIENT_KEYS) {
      expect(result[key]).toBeNull();
    }
  });

  test("calculates ingredient nutrition from weight", () => {
    const result = calculateIngredientNutrition({
      calories: 160,
      protein: 2,
      carbs: 9,
      fat: 15,
    }, 250);

    expect(result.calories).toBe(400);
    expect(result.protein).toBe(5);
    expect(result.carbs).toBe(22.5);
    expect(result.fat).toBe(37.5);
    expect(result.fiber).toBeNull();
  });

  test("preserves known zero independently of unknown", () => {
    const result = calculateIngredientNutrition({
      carbs: 0,
      fiber: null,
    }, 100);

    expect(result.carbs).toBe(0);
    expect(result.fiber).toBeNull();
  });

  test("keeps dietary fiber separate from carbohydrate sources", () => {
    const result = calculateIngredientNutrition({
      carbs: 7,
      fiber: 2.6,
      fibrousCarbs: 7,
      starchyCarbs: 0,
    }, 200);

    expect(result.carbs).toBe(14);
    expect(result.fiber).toBeCloseTo(5.2);
    expect(result.fibrousCarbs).toBe(14);
    expect(result.starchyCarbs).toBe(0);
  });

  test("sums all ingredient contributions", () => {
    const first = calculateIngredientNutrition({
      calories: 160,
      fat: 15,
    }, 200);

    const second = calculateIngredientNutrition({
      calories: 884,
      fat: 100,
    }, 20);

    const total = sumRecipeNutrition([first, second]);

    expect(total.calories).toBeCloseTo(496.8);
    expect(total.fat).toBe(50);
  });

  test("missing ingredient evidence prevents a complete nutrient total", () => {
    const first = calculateIngredientNutrition({
      calories: 100,
      sodium: 50,
    }, 100);

    const second = calculateIngredientNutrition({
      calories: 200,
    }, 100);

    const total = sumRecipeNutrition([first, second]);

    expect(total.calories).toBe(300);
    expect(total.sodium).toBeNull();
  });

  test.each([1, 2, 4, 6, 8])(
    "calculates accurate portions for %i servings",
    servings => {
      const total = {
        ...emptyRecipeNutrition(),
        calories: 1600,
        protein: 120,
        carbs: 160,
        fat: 60,
        sodium: 800,
        fiber: 0,
      };

      const portion = calculatePerServingNutrition(total, servings);

      expect(portion.calories).toBeCloseTo(1600 / servings);
      expect(portion.protein).toBeCloseTo(120 / servings);
      expect(portion.carbs).toBeCloseTo(160 / servings);
      expect(portion.fat).toBeCloseTo(60 / servings);
      expect(portion.sodium).toBeCloseTo(800 / servings);
      expect(portion.fiber).toBe(0);
      expect(portion.potassium).toBeNull();
    },
  );

  test.each([0, -1, 1.5, NaN, Infinity])(
    "rejects invalid recipe yield %s",
    servings => {
      expect(() =>
        calculatePerServingNutrition(emptyRecipeNutrition(), servings),
      ).toThrow("Invalid recipe yield");
    },
  );

  test.each([0, -1, NaN, Infinity])(
    "rejects invalid ingredient weight %s",
    grams => {
      expect(() =>
        calculateIngredientNutrition({}, grams),
      ).toThrow("Invalid ingredient weight");
    },
  );

  test("invalid nutrient values remain unknown", () => {
    const result = calculateIngredientNutrition({
      calories: NaN,
      protein: -5,
      carbs: Infinity,
      fat: 0,
    }, 100);

    expect(result.calories).toBeNull();
    expect(result.protein).toBeNull();
    expect(result.carbs).toBeNull();
    expect(result.fat).toBe(0);
  });

  test("empty recipes do not produce false zero totals", () => {
    expect(sumRecipeNutrition([])).toEqual(emptyRecipeNutrition());
  });

  test("preserves fractional nutritional precision", () => {
    const result = calculateIngredientNutrition({
      protein: 13.37,
    }, 37.5);

    expect(result.protein).toBeCloseTo(5.01375, 8);
  });

  test("overflow does not produce valid nutrient evidence", () => {
    const result = calculateIngredientNutrition({
      calories: Number.MAX_VALUE,
    }, 200);

    expect(result.calories).toBeNull();
  });
});
