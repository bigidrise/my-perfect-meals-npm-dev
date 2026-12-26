import { makeIngredientMetadata } from "./shoppingIngredientMetadata";

import { parseMeasurementNumber } from "./units";

const glyphs = "½¼¾⅓⅔⅛⅜⅝⅞⅕⅖⅗⅘⅙⅚";
// One leading numeric token. Its value always comes from the canonical parser.
const numberToken = `(?:\\d+\\s+\\d+\\s*\\/\\s*\\d+|\\d+\\s*\\/\\s*\\d+|(?:\\d+(?:[.,]\\d+)?|[.,]\\d+)(?:[eE][+-]?\\d+)?(?:\\s*[${glyphs}])?|[${glyphs}])`;
const attachedUnit = "(?:kg|g|ml|oz|lbs?)(?![\\p{L}])";
const amountPrefix = new RegExp(`^(${numberToken})(?:\\s+|$|(?=${attachedUnit}))(.*)$`, "iu");
const unitPrefix = /^(cups?|tbsp|tsp|tablespoons?|teaspoons?|g|grams?|kg|kilograms?|fl\.? oz|oz|ounces?|lb|lbs|pounds?|ml|milliliters?|liters?|heads?|slices?|cloves?)(?:\s+|$)(.*)$/i;
// What may follow the number inside a quantity field (English and Spanish).
const fieldUnit = new RegExp("^(?:(?:heaping|heaped|level|packed|rounded|scant)\\s+)?(?:\\(|(?:"
  + "cups?|c|tbsps?|tbs|tsps?|tablespoons?|teaspoons?|g|grams?|kg|kilograms?|kilos?|mg|oz|ounces?|fl\\.?\\s*oz|fluid ounces?|lbs?|pounds?|ml|milliliters?|millilitres?|l|liters?|litres?|pints?|pt|quarts?|qt|gallons?"
  + "|heads?|slices?|cloves?|pieces?|cans?|jars?|packets?|packages?|pkg|bags?|box(?:es)?|bottles?|containers?|cartons?|sticks?|strips?|stalks?|sprigs?|ribs?|leaf|leaves|bunch(?:es)?|pinch(?:es)?|dash(?:es)?|scoops?|servings?|fillets?|breasts?|thighs?|eggs?|items?|count|ct|each|ea|large|medium|small|whole"
  + "|tazas?|cucharadas?|cucharaditas?|cdas?|cdtas?|gramos?|kilogramos?|onzas?|libras?|mililitros?|litros?|rebanadas?|rodajas?|dientes?|latas?|frascos?|paquetes?|bolsas?|cajas?|botellas?|piezas?|unidad(?:es)?|porci[oó]n(?:es)?|pizcas?|ramitas?|hojas?|grandes?|median[oa]s?|pequeñ[oa]s?|enter[oa]s?"
  + ")(?![\\p{L}]))", "iu");
// A second amount, a range or a sum means the quantity is not settled.
const unsettledRest = new RegExp(`^(?:[-–—/+]|(?:to|or|a|o)\\s+[\\d.${glyphs}])`, "iu");
const extraAmount = /(\+|\b(?:plus|and|más|y)\s+\d)/iu;

/** Undefined means unresolved. Callers must never substitute 1 for it. */
export function readShoppingQuantity(value: unknown): number | undefined {
  if (typeof value === "number") return Number.isFinite(value) && value >= 0 ? value : undefined;
  if (typeof value !== "string") return undefined;
  const match = value.trim().match(amountPrefix);
  if (!match) return undefined;
  const rest = match[2].trim();
  if (rest && (!fieldUnit.test(rest) || extraAmount.test(rest))) return undefined;
  const amount = parseMeasurementNumber(match[1]);
  return amount !== null && amount >= 0 ? amount : undefined;
}

/** Capture text and recipe amounts before display/retail normalization. */
export function prepareShoppingRecipeIngredient(
  raw: any, recipe: { id?: string; name?: string; source?: string } = {},
) {
  let name: string, unit: string, originalQuantity: number | string | undefined;
  if (typeof raw === "string") {
    const prefix = raw.trim().match(amountPrefix);
    const match = prefix && !unsettledRest.test(prefix[2]) ? prefix : null;
    const rest = match?.[2] || raw.trim();
    const unitMatch = match && rest.match(unitPrefix);
    name = unitMatch ? unitMatch[2] : rest;
    unit = unitMatch ? unitMatch[1] : "";
    originalQuantity = match?.[1];
  } else {
    name = raw?.item || raw?.name || raw?.ingredient;
    originalQuantity = raw?.quantity ?? raw?.qty ?? raw?.amount ?? raw?.amountOz;
    const rest = typeof originalQuantity === "string" ? originalQuantity.trim().match(amountPrefix)?.[2] : "";
    unit = raw?.unit || rest?.match(unitPrefix)?.[1] || "";
  }
  // Specifications describe the required ingredient; preparation belongs
  // to recipe provenance, not the retail product identity.
  let originalText = typeof raw === "string" ? raw : raw?.originalText || name;
  if (raw && typeof raw === "object" && raw.ingredientMetadata == null &&
      typeof name === "string") {
    const specification = typeof raw.notes === "string" ? raw.notes.trim() : "";
    const preparation = typeof raw.preparationNote === "string" ? raw.preparationNote.trim() : "";
    const normalize = (value: string) => value.trim().toLowerCase().replace(/\\s+/g, " ");
    const contains = (value: string, detail: string) =>
      normalize(value).includes(normalize(detail));
    if (specification && !contains(name, specification)) {
      name = `${name} (${specification})`;
    }
    if (specification && !contains(originalText, specification)) {
      originalText = `${originalText} (${specification})`;
    }
    if (preparation && !contains(originalText, preparation)) {
      originalText = `${originalText} (${preparation})`;
    }
  }

  const qty = readShoppingQuantity(originalQuantity);
  return {
    name, qty, unit,
    // The words behind an unresolved amount, so review can show them.
    ...(qty === undefined && originalQuantity !== undefined ? { original: originalQuantity } : {}),
    ingredientMetadata: makeIngredientMetadata({
      // A non-finite number is unresolved, not evidence worth storing.
      name, quantity: typeof originalQuantity === "number" && !Number.isFinite(originalQuantity) ? undefined : originalQuantity, unit,
      originalText,
      recipeId: recipe.id, recipeName: recipe.name, source: recipe.source,
      ingredientMetadata: typeof raw === "object" ? raw?.ingredientMetadata : undefined,
    }),
  };
}
