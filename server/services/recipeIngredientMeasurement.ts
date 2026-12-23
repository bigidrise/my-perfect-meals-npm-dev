import { parseMeasurementNumber } from "../../shared/units";
import { ingredientMeasurementUnit } from "../../shared/ingredientMeasurements";
import type { IngredientComposition } from "./productDiscovery/usdaIngredientAdapter";

export interface RecipeMeasuredIngredient {
  name: string;
  amount: string;
  unit: string;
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
          exact: formMatch[1] === unit,
        }];
        if (/^(cup|tsp|tbsp)[, ]/.test(text)) return [];
      }
    }
    if (compatible) return [{ grams: amount * portion.grams / portion.amount,
      conversion: `USDA portion: ${portion.amount} ${portion.measure} = ${portion.grams} g`, exact: true }];
    if (Object.prototype.hasOwnProperty.call(volume, measure) &&
        Object.prototype.hasOwnProperty.call(volume, unit)) return [{
      grams: amount * volume[unit] / volume[measure] * portion.grams / portion.amount,
      conversion: `USDA ingredient-specific portion: ${portion.amount} ${portion.measure} = ${portion.grams} g`, exact: false,
    }];
    return [];
  }).sort((a, b) => Number(b.exact) - Number(a.exact));
  const selected = matches[0];

  if (!selected ||
      !Number.isFinite(selected.grams) ||
      selected.grams <= 0) return null;

  // Equally preferred portions must agree before supplying a weight.
  const comparable = matches.filter(match => match.exact === selected.exact);

  if (comparable.some(match =>
    !Number.isFinite(match.grams) ||
    match.grams <= 0 ||
    Math.abs(match.grams - selected.grams) >
      Math.max(match.grams, selected.grams) * 1e-9
  )) return null;

  return {
    grams: selected.grams,
    conversion: selected.conversion,
  };
}
