import {
  canonicalIngredient,
  canonicalComposition,
} from "./canonicalIngredients";
import {
  lookupUsdaIngredient,
  lookupCachedUsdaIngredient,
  type IngredientComposition,
} from "./productDiscovery/usdaIngredientAdapter";
import type { ReconciliationOptions } from "./recipeNutritionReconciliation";
import type { ChefAuthoredRecipe } from "@shared/chefAuthoredRecipe";
import { reconcileRecipeNutrition, recipeTotalServingFields } from "./recipeNutritionReconciliation";

/**
 * Builds the saved recipe from the chef's own words. No AI, no nutrition
 * profile: quantities, steps and yield are stored exactly as typed. Nutrition
 * comes only from the ingredients and is omitted when any cannot be calculated.
 */
export function buildChefAuthoredMeal(
  recipe: ChefAuthoredRecipe,
  options: ReconciliationOptions = {},
) {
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
    ...(recipe.equipment?.length
      ? { equipment: recipe.equipment }
      : {}),
    servings: recipe.servings,
    recipeYield: recipe.servings,
    shoppingRecipeYield: recipe.servings,
    nutritionBasis: "recipe-total" as const,
    shoppingQuantityBasis: "recipe_total" as const,
    chefAuthored: true,
  };

  const result = reconcileRecipeNutrition({ ingredients }, recipe.servings, options);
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


/**
 * Keep the canonical nutrition calculation, and supplement unmatched
 * ingredients with exact USDA evidence when available.
 * Never alter the authored ingredient list.
 */
export async function buildChefAuthoredMealWithEvidence(
  recipe: ChefAuthoredRecipe,
  lookup = lookupUsdaIngredient,
  allowRemote = Boolean(
    process.env.USDA_FDC_API_KEY || process.env.USDA_API_KEY
  ),
) {
  const evidence = new Map<string, IngredientComposition>();
  const pending = new Set<string>();

  const queryFor = (row: { name?: string; notes?: string }) => {
    const canonical = canonicalIngredient(row);
    return canonical?.usda ??
      [row.name, row.notes].filter(Boolean).join(" ");
  };

  for (const row of recipe.ingredients) {
    const canonical = canonicalIngredient(row);
    const composition = canonical
      ? canonicalComposition(canonical) : null;
    if (composition) continue;

    const query = queryFor(row);
    const cached = lookupCachedUsdaIngredient(query);

    if (cached) evidence.set(query, cached);
    else pending.add(query);
  }

  // Bound external work. A missing credential never causes
  // Development and Production to use different calculation rules.
  if (allowRemote) {
    const queries = [...pending].slice(0, 6);
    for (let i = 0; i < queries.length; i += 3) {
      await Promise.all(queries.slice(i, i + 3).map(async query => {
        try {
          const found = await lookup(query);
          if (found) evidence.set(query, found);
        } catch {
          // Missing evidence remains unknown.
        }
      }));
    }
  }

  return buildChefAuthoredMeal(recipe, {
    lookup: row => {
      const canonical = canonicalIngredient(row);
      const local = canonical ? canonicalComposition(canonical) : null;
      if (local) return local;
      const matched = evidence.get(queryFor(row));
      return matched ? {
        ...matched,
        carbSource: canonical?.carbSource ?? matched.carbSource,
        portionForm: canonical?.portionForm ?? matched.portionForm,
      } : null;
    },
  });
}
