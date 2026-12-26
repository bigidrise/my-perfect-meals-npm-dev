import { parseMeasurementNumber } from "../../shared/units";
import { ingredientMeasurementUnit } from "../../shared/ingredientMeasurements";
import type { IngredientComposition } from "./productDiscovery/usdaIngredientAdapter";

export interface RecipeMeasuredIngredient {
  name: string;
  amount: string;
  unit: string;
  /** Preparation text ("chopped", "packed") that selects between USDA cup weights. */
  preparation?: string;
}

export function recipeIngredientQuantity(value: string): number | null {
  if (typeof value !== "string") return null;
  const amount = parseMeasurementNumber(value);
  return amount !== null && Number.isFinite(amount) && amount > 0 ? amount : null;
}
const unitName = (value: string) => ingredientMeasurementUnit(value)
  .replace(/^grams?$/, "g").replace(/^kilograms?$/, "kg")
  .replace(/^ounces?$/, "oz").replace(/^pounds?$/, "lb")
  .replace(/^teaspoons?$/, "tsp").replace(/^tablespoons?$/, "tbsp")
  .replace(/^cups$/, "cup").replace(/^millilit(?:er|re)s?$/, "ml")
  .replace(/^lit(?:er|re)s?$/, "l");
// Words in a USDA cup/spoon label that describe how the food was prepared.
const FORMS = ["chopped", "sliced", "diced", "cubes", "cubed", "shredded", "grated", "crumbled", "mashed",
  "pureed", "minced", "ground", "whole", "halves", "slivered", "whipped", "packed", "unpacked", "sifted",
  "unsifted", "thawed", "unthawed", "pieces", "strips"];
// These change the food's state or density, so a recipe must say so itself.
const STATED_ONLY = new Set(["whipped", "packed", "unpacked", "sifted", "unsifted", "thawed", "unthawed", "ground", "mashed", "pureed"]);
const hasWord = (text: string, word: string) => new RegExp(`\\b${word}\\b`).test(text);

/**
 * Weight from USDA portions that name a preparation ("cup, chopped"). Returns
 * undefined when no such portion applies (use the plain-measure rules), and
 * null when the evidence cannot say which weight is meant.
 */
function formPortionGrams(amount: number, unit: string, described: string,
  portions: IngredientComposition["portions"], volume: Record<string, number>,
): { grams: number; conversion: string } | null | undefined {
  const labelled = portions.flatMap(portion => {
    const match = /^(cup|tbsp|tablespoon|tsp|teaspoon)\b(.*)$/.exec(String(portion.measure ?? "").toLowerCase().trim());
    if (!match || !(portion.amount > 0) || !(portion.grams > 0) || /in shell|edible yield/.test(match[2])) return [];
    const base = unitName(match[1]);
    const rest = match[2].replace(/\([^)]*\)/g, " ");
    return [{ portion, base, bare: portion.measure.trim().toLowerCase() === match[1],
      forms: FORMS.filter(form => hasWord(rest, form)),
      plain: /^[,\s]*(fluid)?\s*$/.test(rest),
      perTsp: portion.grams / portion.amount / volume[base] }];
  });
  const preparationText = described.replace(/\bwhole[- ](milk|wheat|grain)\b/g, " ");
  const stated = FORMS.filter(form => hasWord(preparationText, form));
  // A plain or fluid measure answers unless the recipe names a different state.
  const plain = labelled.filter(entry => entry.plain);
  let candidates: typeof labelled;
  if (!stated.length && plain.length) {
    const sameUnit = plain.filter(entry => entry.base === unit);
    candidates = sameUnit.length ? sameUnit : plain;
    if (candidates.some(entry => entry.bare)) return undefined;
  } else {
    const formed = labelled.filter(entry => !entry.plain && entry.forms.length > 0);
    if (!formed.length) return undefined;
    candidates = stated.length
      ? formed.filter(entry => entry.forms.some(form => stated.includes(form)))
      : formed.filter(entry => !entry.forms.some(form => STATED_ONLY.has(form)));
    // A stated preparation with no label of its own falls back to a plain measure.
    if (!candidates.length) return plain.length ? undefined : null;
  }
  const perTsp = candidates[0].perTsp;
  if (candidates.some(entry => Math.abs(entry.perTsp - perTsp) > Math.max(entry.perTsp, perTsp) * 0.01)) return null;
  const { portion } = candidates[0];
  return { grams: amount * volume[unit] * perTsp,
    conversion: `USDA portion: ${portion.amount} ${portion.measure} = ${portion.grams} g` };
}
export function resolveRecipeIngredientGrams(row: RecipeMeasuredIngredient, source: IngredientComposition): { grams: number; conversion: string } | null {
  const amount = recipeIngredientQuantity(row.amount);
  if (amount === null) return null;
  const unit = unitName(row.unit);
  const mass: Record<string, number> = { g: 1, kg: 1000, mg: 0.001, oz: 28.349523125, lb: 453.59237 };
  if (Object.prototype.hasOwnProperty.call(mass, unit)) {
    const grams = amount * mass[unit];
    return Number.isFinite(grams) && grams > 0
      ? { grams, conversion: `Exact mass conversion: ${unit} to g` }
      : null;
  }
  const volume: Record<string, number> = { tsp: 1, tbsp: 3, cup: 48, ml: 1 / 4.92892159375, l: 1000 / 4.92892159375, "fl oz": 6 };
  const described = `${row.name} ${row.preparation ?? ""} ${row.unit}`.toLowerCase();
  const formed = Object.prototype.hasOwnProperty.call(volume, unit) && !source.portionForm
    ? formPortionGrams(amount, unit, described, source.portions, volume) : undefined;
  if (formed !== undefined) return formed;
  const matches = source.portions.flatMap(portion => {
    if (!Number.isFinite(portion.amount) || portion.amount <= 0 ||
        !Number.isFinite(portion.grams) || portion.grams <= 0 ||
        typeof portion.measure !== "string" ||
        !portion.measure.trim()) return [];

    const text = portion.measure.toLowerCase().trim();
    // Never use "cup whole", "cup sliced", etc. for ground flour.
    const measure = unitName(text);
    let compatible = measure === unit;
    if (source.portionForm) {
      if (source.portionForm === "large" && ["whole", "unit", "piece", "pieces", "large", ""].includes(unit)) {
        compatible = text === "large";
      } else {
        const formMatch = new RegExp(`^(cup|tsp|tbsp)(?:,?\\s+)${source.portionForm}$`).exec(text);
        if (formMatch && Object.prototype.hasOwnProperty.call(volume, unit)) return [{
          grams: amount * volume[unit] / volume[formMatch[1]] * portion.grams / portion.amount,
          conversion: `USDA portion: ${portion.amount} ${portion.measure} = ${portion.grams} g`,
          exact: formMatch[1] === unit, measureSize: volume[formMatch[1]],
        }];
        if (/^(cup|tsp|tbsp)[, ]/.test(text)) return [];
      }
    }
    if (compatible) return [{ grams: amount * portion.grams / portion.amount,
      conversion: `USDA portion: ${portion.amount} ${portion.measure} = ${portion.grams} g`, exact: true, measureSize: 0 }];
    if (Object.prototype.hasOwnProperty.call(volume, measure) &&
        Object.prototype.hasOwnProperty.call(volume, unit)) return [{
      grams: amount * volume[unit] / volume[measure] * portion.grams / portion.amount,
      conversion: `USDA ingredient-specific portion: ${portion.amount} ${portion.measure} = ${portion.grams} g`,
      exact: false, measureSize: volume[measure],
    }];
    return [];
  }).sort((a, b) => Number(b.exact) - Number(a.exact) || a.measureSize - b.measureSize);
  const selected = matches[0];

  if (!selected ||
      !Number.isFinite(selected.grams) ||
      selected.grams <= 0) return null;

  // Equally preferred portions must agree before supplying a weight. Exact
  // portions must be identical; converted ones may differ only by USDA rounding.
  const comparable = matches.filter(match => match.exact === selected.exact);
  const allowed = selected.exact ? 1e-9 : 0.01;

  if (comparable.some(match =>
    !Number.isFinite(match.grams) ||
    match.grams <= 0 ||
    Math.abs(match.grams - selected.grams) >
      Math.max(match.grams, selected.grams) * allowed
  )) return null;

  return {
    grams: selected.grams,
    conversion: selected.conversion,
  };
}
