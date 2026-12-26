import { formatCreatorNutrition } from "./humanFoodContext/formatCreatorNutrition";
import { scaleIngredientQuantity } from "./servingScaling";

const times = (values: Record<string, number>, count: number) =>
  Object.fromEntries(Object.entries(values).map(([key, value]) => [key, value * count]));

/** Generation is per serving; every response quantity is for the requested recipe. */
export function formatCreatorRecipe(meal: any, servings: number) {
  // Also validates the requested count before touching ingredient quantities.
  const nutrition = formatCreatorNutrition(meal, servings);
  const ingredients = Array.isArray(meal.ingredients)
    ? meal.ingredients.map((ingredient: any) => servings > 1 && ingredient.quantity !== undefined
      ? { ...ingredient, quantity: scaleIngredientQuantity(ingredient.quantity, servings) }
      : ingredient)
    : meal.ingredients;
  return {
    ingredients,
    // Recipe totals come from the unrounded serving, not the rounded one.
    nutrition: meal.nutritionPrecise?.perServing
      ? Object.fromEntries(Object.entries(times(meal.nutritionPrecise.perServing, servings))
        .map(([key, value]) => [key, Math.round(value * 100) / 100]))
      : nutrition,
    servings, recipeYield: servings, shoppingRecipeYield: servings,
    nutritionBasis: "recipe-total" as const,
    ...(meal.nutritionVerification ? { nutritionVerification: meal.nutritionVerification } : {}),
    // The evidence describes one serving; restate it for the requested recipe.
    ...(meal.nutritionPrecise?.perServing ? { nutritionPrecise: {
      servings, recipe: times(meal.nutritionPrecise.perServing, servings), perServing: meal.nutritionPrecise.perServing,
    } } : {}),
    ...(meal.nutritionKnown?.perServing ? { nutritionKnown: {
      ...meal.nutritionKnown, servings, recipe: times(meal.nutritionKnown.perServing, servings),
    } } : {}),
    ...(meal.recipePreview ? { recipePreview: true } : {}),
    shoppingQuantityBasis: "recipe_total" as const,
    servingSize: servings > 1 ? `${servings} servings` : "1 serving",
  };
}
