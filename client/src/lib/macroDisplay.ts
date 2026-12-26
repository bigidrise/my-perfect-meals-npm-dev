import { isIncompleteNutrition } from "@shared/knownNutrition";

/** Screen rounding only: grams to one decimal, calories whole. Unverified shows a dash. */
export function gramsText(meal: unknown, value: number | null | undefined): string {
  if (value == null || !Number.isFinite(Number(value)) || isIncompleteNutrition(meal)) return "—";
  return `${Math.round(Number(value) * 10) / 10}g`;
}

export function caloriesText(meal: unknown, value: number | null | undefined): string {
  if (value == null || !Number.isFinite(Number(value)) || isIncompleteNutrition(meal)) return "—";
  return String(Math.round(Number(value)));
}
