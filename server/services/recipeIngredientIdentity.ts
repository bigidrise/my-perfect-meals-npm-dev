/**
 * Preparation-aware ingredient identity for nutritional calculation.
 * Never use shopping normalization or placeholder nutrition here.
 */

export function normalizeRecipeIngredientIdentity(value: string): string {
  return value
    .normalize("NFC")
    .toLowerCase()
    .trim()
    .replace(/\s+/g, " ");
}

export interface RecipeIngredientIdentityRule {
  aliases: readonly string[];
  sourceDescription: string;
  preparation: string;
  portionForm?: string;
}

/**
 * Source descriptions are lookup candidates, not verified USDA records.
 * Composition and portion evidence must be resolved independently.
 */
const RULES: readonly RecipeIngredientIdentityRule[] = [
  {
    aliases: [
      "boiled unsalted chickpeas",
      "cooked unsalted chickpeas",
      "chickpeas cooked without salt",
      "chickpeas, cooked, without salt",
      "cooked unsalted garbanzo beans",
      "garbanzos cocidos sin sal",
      "garbanzos hervidos sin sal",
    ],
    sourceDescription: "Chickpeas (garbanzo beans, bengal gram), mature seeds, cooked, boiled, without salt",
    preparation: "cooked_unsalted",
  },
  {
    aliases: [
      "dry chickpeas", "dried chickpeas",
      "dry garbanzo beans", "garbanzos secos",
    ],
    sourceDescription: "Chickpeas (garbanzo beans, bengal gram), mature seeds, raw",
    preparation: "dry",
  },
  {
    aliases: [
      "cooked quinoa", "quinoa, cooked",
      "quinoa cocida", "quinua cocida",
    ],
    sourceDescription: "Quinoa, cooked",
    preparation: "cooked",
  },
  {
    aliases: [
      "dry quinoa", "uncooked quinoa",
      "quinoa seca", "quinua seca",
    ],
    sourceDescription: "Quinoa, uncooked",
    preparation: "dry",
  },
  {
    aliases: [
      "raw avocado", "avocado flesh",
      "aguacate crudo", "pulpa de aguacate",
    ],
    sourceDescription: "Avocados, raw, all commercial varieties",
    preparation: "raw_edible_flesh",
  },
];

export function resolveRecipeIngredientIdentity(
  name: string,
): RecipeIngredientIdentityRule | null {
  if (typeof name !== "string" || !name.trim()) return null;

  const identity = normalizeRecipeIngredientIdentity(name);

  const matches = RULES.filter(rule =>
    rule.aliases.some(alias =>
      normalizeRecipeIngredientIdentity(alias) === identity,
    ),
  );

  if (matches.length !== 1) return null;

  return matches[0];
}
