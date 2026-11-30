import { parseMeasurementNumber } from "../../shared/units";

export function scaleIngredientQuantity(
  quantity: unknown,
  servings: number,
): string | unknown {
  const parsed = typeof quantity === "string" || typeof quantity === "number"
    ? parseMeasurementNumber(quantity) : null;
  if (parsed == null) return quantity;
  return String(parsed * servings);
}