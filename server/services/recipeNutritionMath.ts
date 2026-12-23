import {
  RECIPE_NUTRIENT_KEYS,
  type RecipeNutrientValues,
} from "../../shared/recipeNutritionContract";

export function emptyRecipeNutrition(): RecipeNutrientValues {
  return Object.fromEntries(
    RECIPE_NUTRIENT_KEYS.map(key => [key, null]),
  ) as RecipeNutrientValues;
}

export function isValidNutrient(value: unknown): value is number {
  return typeof value === "number" &&
    Number.isFinite(value) &&
    value >= 0;
}

/**
 * Convert composition values per 100 grams into ingredient totals.
 * Missing composition values remain unknown.
 */
export function calculateIngredientNutrition(
  composition: Partial<RecipeNutrientValues>,
  grams: number,
): RecipeNutrientValues {
  if (!Number.isFinite(grams) || grams <= 0) {
    throw new Error("Invalid ingredient weight");
  }

  const result = emptyRecipeNutrition();

  for (const key of RECIPE_NUTRIENT_KEYS) {
    const value = composition[key];

    if (isValidNutrient(value)) {
      const calculated = value * (grams / 100);
      result[key] = isValidNutrient(calculated)
        ? calculated
        : null;
    }
  }

  return result;
}

/**
 * Sum complete nutrient evidence across all recipe ingredients.
 * An unknown contribution prevents a complete total for that nutrient.
 */
export function sumRecipeNutrition(
  ingredients: readonly RecipeNutrientValues[],
): RecipeNutrientValues {
  const result = emptyRecipeNutrition();

  if (ingredients.length === 0) return result;

  for (const key of RECIPE_NUTRIENT_KEYS) {
    let total = 0;
    let complete = true;

    for (const ingredient of ingredients) {
      const value = ingredient[key];

      if (!isValidNutrient(value)) {
        complete = false;
        break;
      }

      total += value;
    }

    if (complete && isValidNutrient(total)) {
      result[key] = total;
    }
  }

  return result;
}

/**
 * Derive one serving from whole-recipe nutrition.
 * Never independently estimate or round the serving values.
 */
export function calculatePerServingNutrition(
  recipeNutrition: RecipeNutrientValues,
  servings: number,
): RecipeNutrientValues {
  if (!Number.isInteger(servings) || servings < 1) {
    throw new Error("Invalid recipe yield");
  }

  const result = emptyRecipeNutrition();

  for (const key of RECIPE_NUTRIENT_KEYS) {
    const value = recipeNutrition[key];

    if (isValidNutrient(value)) {
      result[key] = value / servings;
    }
  }

  return result;
}
