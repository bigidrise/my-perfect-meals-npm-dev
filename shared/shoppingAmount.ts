import { readShoppingQuantity } from "./shoppingRecipeIngredient";
import { parseMeasurementNumber } from "./units";

/** reviewText present: the amount is unresolved and quantity (0) is not a measurement. */
export type ShoppingAmount = { quantity: number; reviewText?: string };

/**
 * A recipe amount is either measured, unresolved (keep the words for the
 * shopper to review) or invalid (null: zero, negative, nonfinite, x/0).
 */
export function classifyShoppingAmount(value: unknown): ShoppingAmount | null {
  const quantity = readShoppingQuantity(value);
  if (quantity !== undefined) return quantity > 0 ? { quantity } : null;
  if (value === undefined || value === null) return { quantity: 0, reviewText: "" };
  if (typeof value !== "string") return null;
  const text = value.trim();
  const whole = parseMeasurementNumber(text);
  if (/^-|^\+?(nan|infinity)\b|\/\s*0+(?![.,]?\d)|^0+(?:[.,]0+)?(?:\s|$)/i.test(text) ||
      (whole !== null && whole <= 0)) return null;
  return { quantity: 0, reviewText: text.slice(0, 120) };
}

/** A saved quantity that can be counted, or null when it must be reviewed. */
export function storedShoppingAmount(value: unknown): number | null {
  if (typeof value !== "string" && typeof value !== "number") return null;
  const amount = parseMeasurementNumber(value);
  return amount !== null && amount > 0 ? amount : null;
}

/** Request body shape for a list row; unresolved rows say so explicitly. */
export function shoppingRequestRow<T extends { quantity: number; quantityReview?: string }>(item: T) {
  const { quantityReview, ...row } = item;
  return quantityReview === undefined ? row : { ...row, quantity: quantityReview, quantityReview: true };
}
