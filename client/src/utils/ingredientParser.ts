// Robust ingredient parsing utility for shopping list system
import { prepareShoppingRecipeIngredient, readShoppingQuantity } from "@shared/shoppingRecipeIngredient";

export type ParsedIngredient = {
  name: string;
  qty?: number | string;
  unit?: string;
  /** Unresolved amount as the recipe wrote it. */
  original?: unknown;
};

/** Canonical quantity reading; undefined means unresolved, never 1. */
export function parseQuantity(qtyStr: string | number | undefined): number | undefined {
  return readShoppingQuantity(qtyStr);
}

// Parse ingredient from string format: "2 cups flour", "1 lb chicken breast"
export function parseIngredientString(ingredientStr: string): ParsedIngredient {
  const { name, qty, unit } = prepareShoppingRecipeIngredient(ingredientStr);
  return { name, qty, unit: unit || undefined };
}

// Parse ingredient from object formats used across meal builders
export function parseIngredientObject(ing: any): ParsedIngredient {
  if (typeof ing === 'string') return parseIngredientString(ing);
  if (!ing || typeof ing !== 'object') return { name: String(ing) };
  const raw = ing.qty ?? ing.amount ?? ing.amountOz ?? ing.quantity;
  const qty = readShoppingQuantity(raw);
  return {
    name: ing.item || ing.name || String(ing),
    qty,
    ...(qty === undefined && raw !== undefined ? { original: raw } : {}),
    unit: ing.unit || prepareShoppingRecipeIngredient(ing).unit || undefined,
  };
}

// Convert multiple ingredient formats to normalized shopping list format
export function normalizeIngredients(ingredients: any[]): ParsedIngredient[] {
  return ingredients.map(parseIngredientObject).filter(ing => ing.name && ing.name.trim());
}
