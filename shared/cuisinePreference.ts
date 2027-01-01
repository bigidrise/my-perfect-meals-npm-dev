/** Cuisine personalization is optional; contact details are not cuisine names. */
export function isInvalidCuisinePreference(value: unknown): boolean {
  if (value === null || value === undefined) return false;
  return typeof value !== "string" || value.includes("@");
}

export function normalizeCuisinePreference(value: unknown): string | null {
  if (isInvalidCuisinePreference(value) || typeof value !== "string") return null;
  return value.trim() || null;
}
