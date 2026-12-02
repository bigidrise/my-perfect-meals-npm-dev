/** Resolve recipe yield independently of the portion being consumed. */
export function positiveRecipeYield(value: unknown): number | undefined {
  if (typeof value !== "number" && typeof value !== "string") return undefined;
  if (typeof value === "string" && !value.trim()) return undefined;
  const count = Number(value);
  return Number.isFinite(count) && count > 0 && count <= 10000 ? count : undefined;
}

export function resolveRecipeYield(recipe: any, confirmedYield?: number): number | undefined {
  if (!recipe || hasRecipeYieldConflict(recipe)) return undefined;
  const explicitYield = recipe.shoppingRecipeYield ?? recipe.recipeYield;
  const storedYield = recipe.nutritionBasis === "per-serving" && recipe.recipeServings != null
    ? recipe.recipeServings
    : recipe.servings ?? recipe.recipeServings ?? recipe.meal?.servings ?? recipe.servingCount ?? recipe.totalSlices;
  return positiveRecipeYield(explicitYield ?? storedYield ?? confirmedYield);
}

export type RecipeNutritionBasis = "recipe-total" | "per-serving";

/** Preserve the existing recipe-total convention for unlabelled nutrition. */
export function resolveNutritionBasis(recipe: any): RecipeNutritionBasis | undefined {
  const basis = recipe?.nutritionBasis ?? "recipe-total";
  return basis === "recipe-total" || basis === "per-serving" ? basis : undefined;
}

/** Never divide nutrition that already represents an individual serving. */
export function resolveNutritionDivisor(recipe: any): number | undefined {
  const basis = resolveNutritionBasis(recipe);
  if (basis === "per-serving") return 1;
  if (basis === "recipe-total") return resolveRecipeYield(recipe);
  return undefined;
}

/** Compare authoritative recipe yields without confusing eating portions or descriptive slice counts. */
export function hasRecipeYieldConflict(recipe: any): boolean {
  if (!recipe) return false;
  const separatePortion = recipe.nutritionBasis === "per-serving" && recipe.recipeServings != null;
  const values = [recipe.shoppingRecipeYield, recipe.recipeYield, recipe.recipeServings, ...(separatePortion ? [] : [recipe.servings, recipe.meal?.servings, recipe.servingCount])].filter(value => value != null);
  const counts = values.map(positiveRecipeYield);
  return counts.some(value => value === undefined) || new Set(counts).size > 1;
}
