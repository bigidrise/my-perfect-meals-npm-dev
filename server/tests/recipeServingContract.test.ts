import { positiveRecipeYield, resolveRecipeYield, resolveNutritionBasis, resolveNutritionDivisor, hasRecipeYieldConflict } from "../../shared/recipeServingContract";

describe("shared recipe serving contract", () => {
  test.each([1, 2, 3, 4, 6])("preserves requested recipe yield %s", servings => {
    expect(resolveRecipeYield({ servings })).toBe(servings);
    expect(resolveNutritionDivisor({ servings })).toBe(servings);
  });
  test.each([0, -1, NaN, Infinity, null, undefined, "", "invalid", true, 10001])("rejects invalid yield %s", value => {
    expect(positiveRecipeYield(value)).toBeUndefined();
  });
  test("accepts numeric legacy strings", () => {
    expect(resolveRecipeYield({ servings: "4" })).toBe(4);
  });
  test("preserves Recipe Maker shopping yield", () => {
    expect(resolveRecipeYield({ shoppingRecipeYield: 4 })).toBe(4);
  });
  test("preserves Grocery Coach recipe and eating portion distinction", () => {
    const meal = { servings: 1, recipeServings: 4, nutritionBasis: "per-serving" };
    expect(resolveRecipeYield(meal)).toBe(4);
    expect(resolveNutritionDivisor(meal)).toBe(1);
    expect(hasRecipeYieldConflict(meal)).toBe(false);
  });
  test("preserves authoritative dessert yield over descriptive slices", () => {
    expect(resolveRecipeYield({ servings: 4, totalSlices: 8 })).toBe(4);
  });
  test("rejects contradictory authoritative yields", () => {
    const meal = { servings: 4, shoppingRecipeYield: 2 };
    expect(hasRecipeYieldConflict(meal)).toBe(true);
    expect(resolveRecipeYield(meal)).toBeUndefined();
    expect(resolveNutritionDivisor(meal)).toBeUndefined();
  });
  test("does not invent missing yield", () => {
    expect(resolveRecipeYield({})).toBeUndefined();
    expect(resolveNutritionDivisor({})).toBeUndefined();
  });
  test("accepts explicit legacy yield confirmation", () => {
    expect(resolveRecipeYield({}, 4)).toBe(4);
  });
  test("never divides per-serving nutrition again", () => {
    expect(resolveNutritionDivisor({ servings: 6, nutritionBasis: "per-serving" })).toBe(1);
  });
  test("rejects unsupported nutrition basis", () => {
    expect(resolveNutritionBasis({ nutritionBasis: "verified" })).toBeUndefined();
    expect(resolveNutritionDivisor({ servings: 4, nutritionBasis: "verified" })).toBeUndefined();
  });
});
