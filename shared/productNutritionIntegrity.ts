/** Physical data integrity, not a dietary/clinical limit or a nutrition repair. */
type Measurement = {
  value: number; unit: string; basis: "per_100g" | "per_100ml" | "per_serving" | "per_package";
  servingSize?: string;
};
type Fact = { kind?: string; target?: string; nutritionMeasurement?: Measurement };
export class InvalidProductNutritionError extends Error {
  constructor() { super("Catalog nutrition failed measurement plausibility checks."); }
}
const unitName = (unit: string) => unit.trim().toLowerCase()
  .replace(/^grams?$/, "g").replace(/^milligrams?$/, "mg");
function servingMass(text: string): number | null {
  // No volume-to-mass assumption. A household measure alone is not grams.
  const match = text.match(/(?:^|[\s(·])(\d+(?:\.\d+)?)(?:\s+(\d+)\/(\d+)|\/(\d+))?\s*(kg|mg|g|oz|lbs?|pounds?)\b/i);
  if (!match) return null;
  const scale: Record<string, number> = { kg: 1000, mg: .001, g: 1, oz: 28.349523125, lb: 453.59237, lbs: 453.59237, pound: 453.59237, pounds: 453.59237 };
  const amount = match[2] ? Number(match[1]) + Number(match[2]) / Number(match[3])
    : match[4] ? Number(match[1]) / Number(match[4]) : Number(match[1]);
  return Number.isFinite(amount) ? amount * scale[match[5].toLowerCase()] : NaN;
}
export function productNutritionIsPlausible(facts: readonly Fact[]): boolean {
  const macros = new Map<string, Map<string, number>>();
  const measurements = new Map<string, Map<string, number>>();
  for (const fact of facts) {
    const m = fact.nutritionMeasurement;
    if (!m) continue;
    if (!Number.isFinite(m.value) || m.value < 0) return false;
    const unit = unitName(m.unit);
    const comparableBasis = m.basis === "per_serving" || m.basis === "per_package"
      ? `${m.basis}:${m.servingSize}` : m.basis;
    const groupMeasurements = measurements.get(comparableBasis) ?? new Map<string, number>();
    const nutrient = fact.target?.match(/^(.+)_(?:g|mg|ug|kcal)_per_/)?.[1];
    if (nutrient && ["g", "mg", "ug", "kcal"].includes(unit)) {
      const normalized = unit === "mg" ? m.value / 1000 : unit === "ug" ? m.value / 1_000_000 : m.value;
      groupMeasurements.set(nutrient, normalized);
      measurements.set(comparableBasis, groupMeasurements);
    }
    const expectedUnit = fact.target?.match(/_(g|mg|ug|kcal)_per_/)?.[1];
    if (expectedUnit && unit !== expectedUnit) return false;
    const expectedBasis = fact.target?.match(/_per_(100g|100ml|serving|package)$/)?.[1];
    if (expectedBasis && m.basis !== `per_${expectedBasis}`) return false;
    const mass = m.basis === "per_100g" ? 100
      : m.basis === "per_serving" || m.basis === "per_package" ? servingMass(m.servingSize ?? "") : null;
    if (mass === null) continue;
    if (!(mass > 0)) return false;
    // Conservative gross-food-energy ceiling, not a dietary calorie target.
    if (unit === "kcal" && m.value > mass * 10 + 1e-6) return false;
    const grams = unit === "g" ? m.value : unit === "mg" ? m.value / 1000 : unit === "ug" ? m.value / 1_000_000 : null;
    if (grams !== null && grams > mass + 1e-6) return false;
    // Fiber/sugars/saturated fat are subsets, not additional macro mass.
    const macro = fact.target?.match(/^(protein|fat|carbs|carbohydrates)_g_per_/)?.[1];
    if (macro && unit === "g") {
      const key = m.basis === "per_serving" || m.basis === "per_package" ? `${m.basis}:${mass}` : m.basis;
      const group = macros.get(key) ?? new Map<string, number>();
      const canonical = macro === "carbohydrates" ? "carbs" : macro;
      group.set(canonical, Math.max(group.get(canonical) ?? 0, m.value));
      macros.set(key, group);
      if ([...group.values()].reduce((sum, value) => sum + value, 0) > mass + 1e-6) return false;
    }
  }
  for (const group of measurements.values()) {
    // Subsets cannot exceed their parent macronutrient on the same basis.
    for (const [child, parent] of [
      ["saturated_fat", "fat"], ["monounsaturated_fat", "fat"], ["polyunsaturated_fat", "fat"],
      ["ala", "fat"], ["epa", "fat"], ["dha", "fat"], ["omega3", "fat"],
      ["added_sugars", "carbs"], ["total_sugars", "carbs"], ["added_sugars", "total_sugars"],
    ]) {
      if (group.has(child) && group.has(parent) && group.get(child)! > group.get(parent)! + 1e-6) return false;
    }
  }
  return true;
}
export function assertProductNutritionPlausible(facts: readonly Fact[]): void {
  if (!productNutritionIsPlausible(facts)) throw new InvalidProductNutritionError();
}
