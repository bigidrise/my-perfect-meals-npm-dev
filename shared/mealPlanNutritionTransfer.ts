import {
  hasRecipeYieldConflict,
  resolveRecipeYield,
  resolveNutritionBasis,
} from "./recipeServingContract";

const NUTRIENT_FIELDS = {
  calories: ["calories"],
  protein: ["protein", "protein_g"],
  carbs: ["carbs", "carbohydrates", "carbs_g"],
  fat: ["fat", "fat_g"],
  starchyCarbs: ["starchyCarbs"],
  fibrousCarbs: ["fibrousCarbs"],
} as const;

function readAmount(value: unknown): number | null {
  if (typeof value !== "number" && typeof value !== "string") return null;
  if (typeof value === "string" && !value.trim()) return null;
  const amount = Number(value);
  return Number.isFinite(amount) && amount >= 0 ? amount : null;
}

export function normalizeMealPlanNutrition(meal: any) {
  if (!meal || hasRecipeYieldConflict(meal)) {
    throw new Error("Invalid or conflicting recipe yield.");
  }

  const basis = resolveNutritionBasis(meal);

  if (!basis) {
    throw new Error("Invalid nutrition basis.");
  }

  const yieldEvidence = [
    meal.shoppingRecipeYield,
    meal.recipeYield,
    meal.recipeServings,
    meal.servings,
    meal.meal?.servings,
    meal.servingCount,
    meal.totalSlices,
  ].some(value => value != null);

  const recipeServings = resolveRecipeYield(meal) ??
    (yieldEvidence ? undefined : 1);

  if (recipeServings === undefined) {
    throw new Error("Recipe yield could not be resolved.");
  }

  const divisor = basis === "per-serving" ? 1 : recipeServings;
  const sourceNutrition = meal.nutrition ?? meal.macros ?? {};

  const read = (fields: readonly string[]): number | null => {
    for (const source of [sourceNutrition, meal]) {
      for (const field of fields) {
        if (Object.prototype.hasOwnProperty.call(source, field)) {
          return readAmount(source[field]);
        }
      }
    }
    return null;
  };

  const nutrition = {
    calories: read(NUTRIENT_FIELDS.calories),
    protein: read(NUTRIENT_FIELDS.protein),
    carbs: read(NUTRIENT_FIELDS.carbs),
    fat: read(NUTRIENT_FIELDS.fat),
    starchyCarbs: read(NUTRIENT_FIELDS.starchyCarbs),
    fibrousCarbs: read(NUTRIENT_FIELDS.fibrousCarbs),
  };

  for (const key of Object.keys(nutrition) as Array<keyof typeof nutrition>) {
    const value = nutrition[key];
    const normalized = value === null ? null : value / divisor;

    if (normalized !== null && !Number.isFinite(normalized)) {
      throw new Error("Invalid normalized nutrient amount.");
    }

    nutrition[key] = normalized;
  }

  const { carbs, starchyCarbs, fibrousCarbs } = nutrition;

  if (carbs !== null) {
    if (
      (starchyCarbs !== null && starchyCarbs > carbs + 0.01) ||
      (fibrousCarbs !== null && fibrousCarbs > carbs + 0.01) ||
      (starchyCarbs !== null && fibrousCarbs !== null &&
        starchyCarbs + fibrousCarbs > carbs + 0.01)
    ) {
      throw new Error("Conflicting carbohydrate breakdown.");
    }
  }

  return {
    nutrition,
    nutritionBasis: "per-serving" as const,
    servings: 1,
    recipeServings,
    consumedServings: 1,
  };
}
