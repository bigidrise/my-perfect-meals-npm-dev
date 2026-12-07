import type { User } from "@/lib/auth";
import type { NutritionPersonalizationSummary } from "@/types/nutritionSummary";

/**
 * These are the same saved user columns used by the summary's baseline macro
 * projection. Call only for a verified self profile, never localStorage or a
 * professional's selected client. No calculations or defaults are introduced.
 */
export function resolveSavedProfileMacros(
  user: Pick<User, "dailyCalorieTarget" | "dailyProteinTarget" | "dailyCarbsTarget" |
    "dailyStarchyCarbsTarget" | "dailyFibrousCarbsTarget" | "dailyFatTarget"> | null,
): NutritionPersonalizationSummary["activeInputs"]["macros"] {
  if (!user) return null;
  const known = (value: unknown): number | null =>
    typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null;
  const macros = {
    calories: known(user.dailyCalorieTarget),
    proteinG: known(user.dailyProteinTarget),
    carbsG: known(user.dailyCarbsTarget),
    starchyCarbsG: known(user.dailyStarchyCarbsTarget),
    fibrousCarbsG: known(user.dailyFibrousCarbsTarget),
    fatG: known(user.dailyFatTarget),
  };
  return macros.calories || macros.proteinG ? macros : null;
}

export function resolveNutritionSummaryCardData<T>(
  source: "self" | "provided",
  provided: T | null | undefined,
  self: T | null | undefined,
): T | null | undefined {
  return source === "provided" ? provided : (provided ?? self);
}