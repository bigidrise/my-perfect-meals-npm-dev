import { applyNutritionReconciliation, reconcileRecipeNutrition } from "../services/recipeNutritionReconciliation";
import { parseUsdaIngredient } from "../services/productDiscovery/usdaIngredientAdapter";

// Per-100 g values and portions as published by USDA FoodData Central.
const food = (calories: number, protein: number, carbs: number, fat: number,
  carbSource: "starchy" | "non_starchy" = "non_starchy",
  portions: { amount: number; grams: number; measure: string }[] = [], portionForm?: string) => ({
  ...parseUsdaIngredient({ fdcId: 1, dataType: "SR Legacy", description: "x", foodNutrients: [] }, carbSource),
  macrosPer100g: { calories, protein, carbs, fat }, portions, portionForm,
});
const table: Record<string, any> = {
  "chicken breast": food(120, 22.5, 0, 2.62),
  "all-purpose flour": food(364, 10.33, 76.31, 0.98, "starchy", [{ amount: 1, grams: 125, measure: "cup" }]),
  "instant yeast": food(325, 40.44, 41.22, 7.61, "non_starchy", [{ amount: 1, grams: 4, measure: "tsp" }]),
  "water": food(0, 0, 0, 0, "non_starchy", [{ amount: 1, grams: 237, measure: "cup" }]),
  "olive oil": food(884, 0, 0, 100, "non_starchy", [{ amount: 1, grams: 13.5, measure: "tbsp" }]),
  "salt": food(0, 0, 0, 0, "non_starchy", [{ amount: 1, grams: 6, measure: "tsp" }]),
  "tomato sauce": food(24, 1.2, 5.31, 0.3, "non_starchy", [{ amount: 1, grams: 245, measure: "cup" }]),
  "low-fat mozzarella": food(298, 23.7, 4.44, 20.4, "non_starchy", [{ amount: 1, grams: 86.2, measure: "cup" }]),
  "oregano": food(265, 9, 68.92, 4.28, "non_starchy", [{ amount: 1, grams: 1, measure: "tsp, leaves" }], "leaves"),
};
const lookup = async (name: string) => table[name] ?? null;
const row = (name: string, quantity: string, unit: string) => ({ name, quantity, unit });
const pizza = () => ({
  calories: 400, protein: 68, carbs: 38, starchyCarbs: 34, fibrousCarbs: 4, fat: 8,
  ingredients: [
    row("raw chicken breast", "10", "oz"), row("all-purpose flour", "2", "cup"),
    row("instant yeast", "2", "tsp"), row("water", "2/3", "cup"), row("olive oil", "2", "tbsp"),
    row("salt", "1/2", "tsp"), row("tomato sauce", "1/2", "cup"),
    row("low-fat mozzarella", "1/2", "cup"), row("oregano", "1", "tsp"),
  ],
});

describe("recipe nutrition reconciliation", () => {
  it("calculates the reported pizza per serving from all of its ingredients", async () => {
    const recipe = pizza();
    await expect(applyNutritionReconciliation(recipe, 2, { lookup })).resolves.toEqual({ ok: true, recalculated: true });
    expect(recipe).toMatchObject({ calories: 838, protein: 52, carbs: 102, fat: 23 });
    expect(recipe.starchyCarbs + recipe.fibrousCarbs).toBe(recipe.carbs);
  });

  it("rejects the same numbers when evidence is incomplete, without changing them", async () => {
    const recipe = pizza();
    recipe.ingredients.push(row("mystery seasoning", "1", "tsp"));
    const result = await reconcileRecipeNutrition(recipe, 2, { lookup });
    expect(result.status).toBe("inconsistent");
    expect(recipe.calories).toBe(400);
  });

  it("rejects macro and calorie disagreement with no ingredient evidence", async () => {
    const result = await reconcileRecipeNutrition(
      { calories: 400, protein: 68, carbs: 38, fat: 8, ingredients: [row("seitan", "4", "oz")] }, 1, { lookup });
    expect(result.status).toBe("inconsistent");
  });

  it("keeps a consistent estimate, including normal fiber and rounding differences", async () => {
    const result = await reconcileRecipeNutrition(
      { calories: 350, protein: 18, carbs: 55, fat: 8, ingredients: [row("lentils", "1", "cup")] }, 1, { lookup });
    expect(result.status).toBe("model_estimate");
  });

  it("does not wait on a slow source or invent values", async () => {
    const recipe = { calories: 350, protein: 18, carbs: 55, fat: 8, ingredients: [row("water", "1", "cup")] };
    const result = await reconcileRecipeNutrition(recipe, 1, { lookup: () => new Promise(() => {}), deadlineMs: 10 });
    expect(result.status).toBe("model_estimate");
  });
});
