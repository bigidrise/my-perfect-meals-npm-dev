import { normalizeMealPlanNutrition } from "../../shared/mealPlanNutritionTransfer";

describe("Universal meal plan nutrition transfer", () => {
  it.each([1, 2, 4, 6])(
    "normalizes a %i-serving recipe exactly once",
    servings => {
      const meal = {
        servings,
        nutritionBasis: "recipe-total",
        nutrition: {
          calories: 400 * servings,
          protein: 35 * servings,
          carbs: 20 * servings,
          fat: 20 * servings,
          starchyCarbs: 0,
          fibrousCarbs: 20 * servings,
        },
        ingredients: [
          { item: "Chicken", amount: 150 * servings, unit: "g" },
        ],
      };

      const original = JSON.stringify(meal);
      const result = normalizeMealPlanNutrition(meal);

      expect(result).toEqual({
        nutrition: {
          calories: 400,
          protein: 35,
          carbs: 20,
          fat: 20,
          starchyCarbs: 0,
          fibrousCarbs: 20,
        },
        nutritionBasis: "per-serving",
        servings: 1,
        recipeServings: servings,
        consumedServings: 1,
      });

      expect(normalizeMealPlanNutrition(result)).toEqual(result);
      expect(JSON.stringify(meal)).toBe(original);
    }
  );

  it("preserves existing per-serving nutrition", () => {
    const result = normalizeMealPlanNutrition({
      servings: 1,
      recipeServings: 4,
      nutritionBasis: "per-serving",
      nutrition: { calories: 400, protein: 35 },
    });

    expect(result.nutrition.calories).toBe(400);
    expect(result.nutrition.protein).toBe(35);
    expect(result.recipeServings).toBe(4);
  });

  it("preserves explicit zeros and unknown values", () => {
    const result = normalizeMealPlanNutrition({
      servings: 2,
      protein: 80,
      starchyCarbs: 30,
      nutrition: {
        protein: 0,
        carbs: 40,
        starchyCarbs: null,
        fibrousCarbs: null,
      },
    });

    expect(result.nutrition).toEqual({
      calories: null,
      protein: 0,
      carbs: 20,
      fat: null,
      starchyCarbs: null,
      fibrousCarbs: null,
    });
  });

  it("supports legacy nutrition aliases", () => {
    const result = normalizeMealPlanNutrition({
      servings: 4,
      macros: {
        calories: 1600,
        protein_g: 140,
        carbohydrates: 80,
        fat_g: 80,
      },
    });

    expect(result.nutrition).toMatchObject({
      calories: 400,
      protein: 35,
      carbs: 20,
      fat: 20,
    });
  });

  it("rejects conflicting recipe yields", () => {
    expect(() => normalizeMealPlanNutrition({
      servings: 2,
      recipeYield: 4,
    })).toThrow();
  });

  it.each([0, -1, "invalid", ""])(
    "rejects invalid recipe yield %s",
    servings => {
      expect(() => normalizeMealPlanNutrition({
        servings,
      })).toThrow();
    }
  );

  it("rejects an unsupported nutrition basis", () => {
    expect(() => normalizeMealPlanNutrition({
      servings: 2,
      nutritionBasis: "unknown",
    })).toThrow();
  });

  it("retains the legacy single-serving default", () => {
    const result = normalizeMealPlanNutrition({
      calories: 400,
      protein: 35,
    });

    expect(result.recipeServings).toBe(1);
    expect(result.nutrition.calories).toBe(400);
  });
});


describe("Nutrition transfer mathematical safeguards", () => {
  it.each([
    { carbs: 20, starchyCarbs: 21, fibrousCarbs: 0 },
    { carbs: 20, starchyCarbs: 0, fibrousCarbs: 21 },
    { carbs: 20, starchyCarbs: 15, fibrousCarbs: 10 },
    { carbs: 0, starchyCarbs: 5, fibrousCarbs: 0 },
  ])("rejects contradictory carbohydrate totals: %j", nutrition => {
    expect(() => normalizeMealPlanNutrition({
      servings: 1, nutrition,
    })).toThrow("Conflicting carbohydrate breakdown.");
  });

  it("rejects numerical overflow", () => {
    expect(() => normalizeMealPlanNutrition({
      servings: 0.5,
      nutrition: { calories: Number.MAX_VALUE },
    })).toThrow("Invalid normalized nutrient amount.");
  });

  it.each([
    { carbs: 20.33, starchyCarbs: 15, fibrousCarbs: 5.33 },
    { carbs: 20, starchyCarbs: 15, fibrousCarbs: 5.005 },
    { carbs: 20, starchyCarbs: 12, fibrousCarbs: null },
    { carbs: 20, starchyCarbs: 10, fibrousCarbs: 5 },
  ])("preserves valid carbohydrate values: %j", nutrition => {
    expect(normalizeMealPlanNutrition({
      servings: 1, nutrition,
    }).nutrition).toMatchObject(nutrition);
  });
});
