import type { ChefAuthoredRecipe } from "@shared/chefAuthoredRecipe";
import { reconcileRecipeNutrition, recipeTotalServingFields } from "./recipeNutritionReconciliation";

/**
 * Builds the saved recipe from the chef's own words. No AI, no nutrition
 * profile: quantities, steps and yield are stored exactly as typed. Nutrition
 * comes only from the ingredients and is omitted when any cannot be calculated.
 */
export function buildChefAuthoredMeal(recipe: ChefAuthoredRecipe) {
  const ingredients = recipe.ingredients.map(row => ({
    name: row.name,
    quantity: row.quantity,
    unit: row.unit,
    ...(row.notes ? { notes: row.notes } : {}),
  }));
  const meal = {
    name: recipe.title,
    title: recipe.title,
    ingredients,
    instructions: recipe.instructions,
    servings: recipe.servings,
    recipeYield: recipe.servings,
    shoppingRecipeYield: recipe.servings,
    nutritionBasis: "recipe-total" as const,
    shoppingQuantityBasis: "recipe_total" as const,
    chefAuthored: true,
  };

  const result = reconcileRecipeNutrition({ ingredients }, recipe.servings);
  if (result.status !== "ingredient_based") {
    return {
      meal: { ...meal, nutritionVerification: "incomplete" },
      perServing: null,
      unmatched: result.unresolved ?? [],
    };
  }

  const { perServingNutrition, ...serving } = recipeTotalServingFields(
    { nutritionPrecise: result.precise }, recipe.servings);
  const { calories, protein, carbs, fat, starchyCarbs, fibrousCarbs } = serving as any;
  const totals = { calories, protein, carbs, fat, starchyCarbs, fibrousCarbs };
  return {
    meal: {
      ...meal,
      ...totals,
      nutrition: totals,
      nutritionPrecise: result.precise,
      nutritionVerification: "ingredient_reconciled",
    },
    perServing: perServingNutrition,
    unmatched: [] as string[],
  };
}
