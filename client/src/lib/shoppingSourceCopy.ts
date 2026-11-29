/** Translate only known application-owned messages, never catalog evidence or product names. */
export function shoppingSourceCopy(
  source: string,
  ingredient: string,
  t: (key: string, options?: Record<string, unknown>) => string,
): string {
  const genericTip = `For ${ingredient}, compare ingredient lists and nutrition using the same serving size. Check the current allergen statement.`;
  if (source === genericTip) {
    return t("Compare ingredient lists and nutrition using the same serving size. Check the current allergen statement.");
  }
  return t(source);
}
