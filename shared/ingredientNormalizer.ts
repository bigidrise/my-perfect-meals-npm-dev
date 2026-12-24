/**
 * INGREDIENT NORMALIZER — SINGLE SOURCE OF TRUTH
 *
 * Maps ingredient name variants to canonical names so duplicates
 * collapse into a single item during Smart Grocery List aggregation.
 *
 * Apply BEFORE canMerge in shoppingListStore.ts.
 * Do NOT use for macro math or meal builder logic.
 */

export function normalizeIngredient(name: string): string {
  const n = name.toLowerCase().trim();

  // A cooked weight or volume is not the raw one. Without yield evidence the
  // item keeps its own name and is never added to the raw ingredient.
  if (/(?<![\p{L}])(pre-?cooked|cooked|grilled|roasted|baked|boiled|steamed|fried|rotisserie|cocid[oa]s?|asad[oa]s?|hervid[oa]s?)(?![\p{L}])/u.test(n)) return name;

  // ── Poultry variants ────────────────────────────────────────────────────────
  if (n.includes("boneless") && n.includes("chicken breast")) return "skinless chicken breast";
  if (n.includes("chicken breast")) return "skinless chicken breast";
  if (n.includes("skinless chicken breast")) return "skinless chicken breast";
  if (n.includes("chicken thigh")) return "chicken thigh";
  if (n.includes("chicken leg")) return "chicken leg";
  if (n.includes("chicken wing")) return "chicken wing";
  if (n.includes("ground turkey")) return "ground turkey";
  if (n.includes("turkey breast")) return "turkey breast";

  // ── Tofu variants → "tofu" ─────────────────────────────────────────────────
  // Merges "extra-firm tofu", "firm tofu", "silken tofu", "soft tofu", etc.
  if (n.includes("tofu")) return "tofu";

  // ── Soy sauce variants ─────────────────────────────────────────────────────
  if (n.includes("soy sauce") || n.includes("low sodium soy sauce")) return "soy sauce";

  // ── Citrus juice / zest → whole fruit ─────────────────────────────────────
  // "lemon juice", "lemon zest" → "lemon" so the retail layer counts whole fruit
  if ((n.includes("juice") || n.includes("zest")) && n.includes("lemon")) return "lemon";
  if ((n.includes("juice") || n.includes("zest")) && n.includes("lime")) return "lime";
  if ((n.includes("juice") || n.includes("zest")) && n.includes("orange")) return "orange";
  if ((n.includes("juice") || n.includes("zest")) && n.includes("grapefruit")) return "grapefruit";

  // ── "garlic, minced" / "ginger, minced" style comma-descriptors ─────────
  // The classifier strips after comma, but the normalizer runs first.
  const commaIdx = n.indexOf(',');
  if (commaIdx !== -1) {
    return name.substring(0, commaIdx).trim();
  }

  return name;
}
