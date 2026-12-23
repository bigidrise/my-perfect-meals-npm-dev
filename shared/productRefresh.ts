/**
 * Previously displayed product identities are presentation exclusions only.
 * They never establish product eligibility or override safety requirements.
 */
export function boundedPreviousProductKeys(input: unknown): string[] {
  if (!Array.isArray(input)) return [];

  return [...new Set(
    input.slice(0, 3)
      .filter((value): value is string =>
        typeof value === "string" &&
        value.trim().length > 0 &&
        value.length <= 512)
      .map(value => value.trim()),
  )];
}
