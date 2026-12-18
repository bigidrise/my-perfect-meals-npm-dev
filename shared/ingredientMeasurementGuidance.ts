/**
 * Shared culinary measurement guidance.
 * Measurement instructions only; never overrides safety or nutrition validation.
 */

export const INGREDIENT_MEASUREMENT_GUIDANCE = [
  "Every ingredient must have a name, an explicit positive numeric quantity, and a supported measurement unit.",
  "Use g, kg, oz, lb, cup, tbsp, tsp, ml, l, or fl oz for measured ingredients.",
  "Prefer weight for solids and volume for liquids where appropriate.",
  "Use measured weight or volume as the default across all cuisines.",
  "Use culinary count units only for established supported ingredient and unit combinations.",
  "When support for a counted portion is uncertain, use a realistic measured quantity from the first generation attempt.",
  "For variable-size prepared foods such as tortillas, wraps, roti, naan, injera, dumplings, buns, and other regional breads, prefer measured weight rather than an unspecified count.",
  "Preserve useful serving counts in preparation instructions when known, without treating them as verified weight conversions.",
  "Use product-specific serving weights when available and distinguish estimated quantities from verified measurements.",
  "Never use vague quantities or units such as to taste, as needed, dash, handful, or serving.",
  "For adjustable ingredients, provide a positive measured starting quantity and put adjustment guidance in the preparation instructions.",
  "Preserve the requested ingredient identity, dish, cuisine, serving count, and all active allergy, dietary, cultural, physician, and clinical restrictions.",
  "Calculate nutrition consistently from the final ingredient quantities.",
].join(" ");

export function buildIngredientMeasurementRepairHint(
  offendingRows: readonly string[] = [],
): string {
  return [
    "INGREDIENT MEASUREMENT CORRECTION REQUIRED.",
    INGREDIENT_MEASUREMENT_GUIDANCE,
    "Replace rejected counts or units with realistic equivalent measured quantities.",
    "Do not repeat a rejected count or unit.",
    "Preserve compatible ingredients and reconcile affected preparation instructions and nutrition.",
    "Do not invent unsupported conversions or claim estimated weights are exact.",
    offendingRows.length
      ? `Correct these exact ingredient rows: ${offendingRows.join("; ")}.`
      : "",
  ].filter(Boolean).join(" ");
}
