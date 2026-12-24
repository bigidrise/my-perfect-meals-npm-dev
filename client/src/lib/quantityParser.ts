import { parseMeasurementNumber } from "@shared/units";

/**
 * Compatibility adapter for legacy ingredient quantities.
 * Never invent a quantity when parsing fails.
 */
export function parseQuantity(input: string | number): number {
  const quantity = parseMeasurementNumber(input);

  return quantity !== null && quantity >= 0
    ? quantity
    : Number.NaN;
}
