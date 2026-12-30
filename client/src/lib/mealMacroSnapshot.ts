import { groceryCoachCarbBreakdown } from "@shared/groceryCoachCarbs";
import { resolveRecipeYield } from "@shared/recipeServingContract";
import { preciseNutrient } from "@shared/knownNutrition";

function amount(value: unknown): number | null {
  if (value == null || value === "" || (typeof value !== "number" && typeof value !== "string")) return null;
  const number = Number(value);
  return Number.isFinite(number) && number >= 0 ? number : null;
}

/** Read canonical recipe totals; display and log one serving consistently. */
export function mealMacroSnapshot(meal: any) {
  const nutrition = meal?.nutrition ?? meal?.macros ?? {};
  const splitValue = (key: "starchyCarbs" | "fibrousCarbs") =>
    Object.prototype.hasOwnProperty.call(nutrition, key) ? nutrition[key] : meal?.[key];
  const starchy = amount(splitValue("starchyCarbs"));
  const fibrous = amount(splitValue("fibrousCarbs"));
  const carbs = amount(nutrition.carbs ?? nutrition.carbohydrates ?? nutrition.carbs_g ?? meal?.carbs)
    ?? (starchy !== null && fibrous !== null ? starchy + fibrous : 0);
  const protein = amount(nutrition.protein ?? nutrition.protein_g ?? meal?.protein) ?? 0;
  const fat = amount(nutrition.fat ?? nutrition.fat_g ?? meal?.fat) ?? 0;
  const calories = amount(nutrition.calories ?? meal?.calories) ?? protein * 4 + carbs * 4 + fat * 9;
  const servings = Math.max(1, resolveRecipeYield(meal)
    ?? amount(meal?.servings ?? meal?.meal?.servings ?? meal?.servingCount ?? meal?.totalSlices) ?? 1);
  const divisor = meal?.nutritionBasis === "per-serving" ? 1 : servings;
  const split = groceryCoachCarbBreakdown({ carbs, starchyCarbs: starchy, fibrousCarbs: fibrous });
  // Calculations use the unrounded values when they still match this card.
  const one = (key: string, value: number) => preciseNutrient(meal, key, value / divisor);
  return {
    calories: one("calories", calories), protein: one("protein", protein),
    carbs: one("carbs", carbs), fat: one("fat", fat),
    starchyCarbs: split.starchyCarbs === null ? null : one("starchyCarbs", split.starchyCarbs),
    fibrousCarbs: split.fibrousCarbs === null ? null : one("fibrousCarbs", split.fibrousCarbs),
    servings,
  };
}

/** Creator cards and their macro handoffs use the same one-serving snapshot. */
export function creatorMealNutrition(meal: any, recipeServings = 1) {
  const snapshot = mealMacroSnapshot({
    ...meal,
    servings: meal?.servings ?? meal?.servingCount ?? meal?.totalSlices ?? recipeServings,
  });
  return {
    ...snapshot,
    protein_g: snapshot.protein,
    carbs_g: snapshot.carbs,
    fat_g: snapshot.fat,
    starchyCarbs: snapshot.starchyCarbs ?? undefined,
    fibrousCarbs: snapshot.fibrousCarbs ?? undefined,
  };
}
