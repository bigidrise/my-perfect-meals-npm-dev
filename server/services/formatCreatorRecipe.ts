import { formatCreatorNutrition } from "./humanFoodContext/formatCreatorNutrition";
import { scaleIngredientQuantity } from "./servingScaling";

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
    ingredients, nutrition, servings, recipeYield: servings, shoppingRecipeYield: servings,
    nutritionBasis: "recipe-total" as const,
    ...(meal.nutritionVerification ? { nutritionVerification: meal.nutritionVerification } : {}),
    ...(meal.recipePreview ? { recipePreview: true } : {}),
    shoppingQuantityBasis: "recipe_total" as const,
    servingSize: servings > 1 ? `${servings} servings` : "1 serving",
  };
}
