import { parseMeasurementNumber } from "@shared/units";

/** A shopping write with a quantity nobody can stand behind. Nothing is saved. */
export class ShoppingQuantityError extends Error {
  readonly code = "SHOPPING_QUANTITY_REVIEW";
}

/**
 * Only a manual entry may omit its quantity (a count of one). A supplied value
 * must be a positive, finite number or fraction.
 */
export function requestedShoppingQuantity(item: any, sourceBuilder?: unknown): number {
  const raw = item?.quantity ?? item?.qty;
  const source = sourceBuilder || item?.source || item?.sourceBuilder || "manual";
  if (raw === undefined || raw === null) {
    if (source === "manual") return 1;
    throw new ShoppingQuantityError();
  }
  const amount = typeof raw === "number" || typeof raw === "string" ? parseMeasurementNumber(raw) : null;
  if (amount === null || amount <= 0) throw new ShoppingQuantityError();
  return amount;
}

export function shoppingQuantityFailure(error: unknown, req: any, res: any): boolean {
  if (!(error instanceof ShoppingQuantityError)) return false;
  const spanish = String(req?.authUser?.preferredLanguage || req?.headers?.["accept-language"] || "").toLowerCase().startsWith("es");
  const message = spanish
    ? "Revisa los nombres y las cantidades de los ingredientes antes de agregarlos a Compras."
    : "Review ingredient names and quantities before adding to Shopping.";
  res.status(400).json({ ok: false, code: error.code, error: message, message });
  return true;
}
