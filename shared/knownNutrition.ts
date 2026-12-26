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

type Macro = "calories" | "protein" | "carbs" | "fat";
const MACROS = ["protein", "carbs", "fat"] as const;

/** The recorded value under any stored name, or null when it was never recorded. */
export function readNutrient(meal: any, key: string): number | null {
  for (const source of [meal?.nutrition, meal?.macros, meal]) {
    for (const name of [key, ...(ALIASES[key] ?? [])]) {
      const value = knownNutrient(source?.[name]);
      if (value !== null) return value;
    }
  }
  return null;
}

/** Calories can also be worked out when all three macros are recorded. */
export function isNutrientKnown(meal: any, key: Macro): boolean {
  return hasNutrient(meal, key) || (key === "calories" && canLogNutrition(meal));
}

/** Numbers that could not be verified against the ingredients. They are not complete. */
export function isIncompleteNutrition(meal: any): boolean {
  return [meal, meal?.nutrition, meal?.mealData].some(source => source?.nutritionVerification === "incomplete");
}

/**
 * The unrounded calculated value behind a screen value. Ignored when the two no
 * longer agree, so an edited meal cannot keep its old calculation.
 */
export function preciseNutrient(meal: any, key: string, shown: number): number {
  for (const basis of [meal?.nutritionPrecise?.perServing, meal?.nutritionPrecise?.recipe]) {
    const value = knownNutrient(basis?.[key]);
    if (value !== null && Math.abs(value - shown) <= 0.51) return value;
  }
  return shown;
}

/** What a meal contributes to a total. Unverified figures are never added. */
export function aggregateNutrient(meal: any, key: string): number | null {
  if (isIncompleteNutrition(meal)) return knownNutrient(meal?.nutritionKnown?.perServing?.[key]);
  const value = readNutrient(meal, key);
  return value === null ? null : preciseNutrient(meal, key, value);
}

/** A meal with a missing macro must not be logged, because it would count as zero. */
export function canLogNutrition(meal: any): boolean {
  return !isIncompleteNutrition(meal) && MACROS.every(key => hasNutrient(meal, key));
}

/** Blanks (null) the values a meal never recorded, for display. */
export function maskUnknownNutrition<T extends Record<string, any>>(meal: any, values: T) {
  const masked: Record<string, any> = { ...values };
  for (const key of ["calories", ...MACROS] as Macro[]) {
    if (isIncompleteNutrition(meal) || !isNutrientKnown(meal, key)) masked[key] = null;
  }
  if (isIncompleteNutrition(meal) || !hasNutrient(meal, "carbs")) masked.starchyCarbs = masked.fibrousCarbs = null;
  return masked as { [K in keyof T]: T[K] | null };
}

/** Totals of the recorded values, plus which totals are missing something. */
export function knownSubtotals(meals: readonly any[]) {
  const totals = { calories: 0, protein: 0, carbs: 0, fat: 0 };
  const uncertain = new Set<Macro | "starchyCarbs" | "fibrousCarbs">();
  for (const meal of meals) {
    for (const key of ["calories", ...MACROS] as Macro[]) {
      const value = aggregateNutrient(meal, key);
      totals[key] += value ?? 0;
      if (value === null || isIncompleteNutrition(meal)) uncertain.add(key);
    }
    if (!hasNutrient(meal, "carbs")) uncertain.add("starchyCarbs").add("fibrousCarbs");
  }
  // Rounded once, after aggregation, for the screen.
  for (const key of ["calories", ...MACROS] as Macro[]) totals[key] = Math.round(totals[key] * 10) / 10;
  return { ...totals, uncertainFields: [...uncertain] };
}
