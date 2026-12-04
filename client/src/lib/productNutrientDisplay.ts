/**
 * Display-only product nutrition formatting.
 * Never changes source evidence, calculations or clinical thresholds.
 */
export function formatProductNutrientDisplay(
  value: number,
  locale = "en",
): string {
  if (!Number.isFinite(value) || value < 0) return String(value);

  // Ordinary values use one decimal place. Preserve small positive
  // measurements that would otherwise misleadingly display as zero.
  const options: Intl.NumberFormatOptions =
    value > 0 && value < 0.05
      ? { maximumSignificantDigits: 2, useGrouping: false }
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
