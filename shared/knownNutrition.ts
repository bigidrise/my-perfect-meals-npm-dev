/** Unknown nutrition stays null; a recorded zero stays zero. */
export function knownNutrient(value: unknown): number | null {
  const number = typeof value === "number" ? value
    : typeof value === "string" && value.trim() ? Number(value) : NaN;
  return Number.isFinite(number) && number >= 0 ? number : null;
}

const ALIASES: Record<string, string[]> = {
  protein: ["protein_g"], carbs: ["carbohydrates", "carbs_g"], fat: ["fat_g"],
};

/** Whether a meal records this nutrient at all, under any stored name. */
export function hasNutrient(meal: any, key: string): boolean {
  return [meal?.nutrition, meal?.macros, meal].some(source =>
    source && [key, ...(ALIASES[key] ?? [])].some(name => knownNutrient(source[name]) !== null));
}

/** Weekly board nutrition: absent values are not turned into zero. */
export function boardNutrition(nutrition: any) {
  const n = nutrition || {};
  return {
    calories: knownNutrient(n.calories), protein: knownNutrient(n.protein),
    carbs: knownNutrient(n.carbs), fat: knownNutrient(n.fat),
  };
}
