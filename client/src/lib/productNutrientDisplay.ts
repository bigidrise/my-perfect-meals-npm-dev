/**
 * Display-only product nutrition formatting.
 * Never changes source evidence, calculations or clinical thresholds.
 */
export function formatProductNutrientDisplay(
  value: number,
  locale = "en",
  unit?: string,
): string {
  if (!Number.isFinite(value) || value < 0) return String(value);

  // Display-only rounding: calories and mg >= 10 round to whole numbers;
  // ordinary gram/small values use one decimal place; preserve tiny positive
  // measurements that would otherwise misleadingly display as zero.
  const wholeNumberUnit = (unit === "kcal" || unit === "mg") && value >= 10;
  const options: Intl.NumberFormatOptions =
    value > 0 && value < 0.05
      ? { maximumSignificantDigits: 2, useGrouping: false }
      : wholeNumberUnit
        ? {
            maximumFractionDigits: 0,
            minimumFractionDigits: 0,
            useGrouping: false,
          }
        : {
            maximumFractionDigits: 1,
            minimumFractionDigits: 0,
            useGrouping: false,
          };

  try {
    return new Intl.NumberFormat(locale, options).format(value);
  } catch {
    return new Intl.NumberFormat("en", options).format(value);
  }
}
