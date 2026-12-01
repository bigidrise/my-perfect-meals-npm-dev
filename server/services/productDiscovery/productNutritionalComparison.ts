import type { ProductCandidate } from "../../../shared/productCandidateContract";
import { PRODUCT_BENEFIT_NUTRIENTS, isMeaningfulProductNutrientDifference, type ProductBenefitNutrient } from "../../../shared/productNutritionalBenefits";
import { productNutritionIsPlausible } from "../../../shared/productNutritionIntegrity";

function measurement(candidate: ProductCandidate, nutrient: ProductBenefitNutrient, basis: "per_100g" | "per_100ml") {
  const canonical = PRODUCT_BENEFIT_NUTRIENTS[nutrient];
  const units: Record<string, number> = { g: 1, mg: .001, ug: .000001 };
  const facts = candidate.facts.filter(f => f.kind === "nutrition" &&
    f.target?.match(new RegExp(`^${nutrient}_(?:g|mg|ug|kcal)_${basis}$`)));
  if (!facts.length) return null;
  const values = facts.map(f => {
    const m = f.nutritionMeasurement, p = f.provenance;
    if (!m || m.basis !== basis || !Number.isFinite(m.value) || m.value < 0 ||
        typeof f.id !== "string" || !f.id.trim() ||
        !p || p.identityKey !== candidate.identity.key || p.exactVariantMatch !== true ||
        typeof p.sourceRecordId !== "string" || !p.sourceRecordId.trim() ||
        !["usda_branded", "open_food_facts", "manufacturer", "current_package_label"].includes(p.source)) return NaN;
    return canonical === "kcal" ? m.unit === "kcal" ? m.value : NaN
      : units[m.unit] ? m.value * units[m.unit] / units[canonical] : NaN;
  });
  if (values.some(v => !Number.isFinite(v) || Math.abs(v - values[0]) > 1e-6)) return null;
  return { value: values[0], facts };
}

/** Validated individual observation; does not establish nutritional advantage or eligibility. */
export function readProductNutrientMeasurement(candidate: ProductCandidate, nutrient: ProductBenefitNutrient) {
  if (candidate.identity.match !== "exact_variant" || !productNutritionIsPlausible(candidate.facts)) return null;
  for (const basis of ["per_100g", "per_100ml"] as const) {
    const observed = measurement(candidate, nutrient, basis);
    if (observed) return { ...observed, basis, unit: PRODUCT_BENEFIT_NUTRIENTS[nutrient] };
  }
  return null;
}

/** Shared measurement and significance gate; no eligibility or clinical limits. */
export function compareProductNutrient(a: ProductCandidate, b: ProductCandidate, nutrient: ProductBenefitNutrient) {
  if (a.identity.key === b.identity.key || a.identity.match !== "exact_variant" || b.identity.match !== "exact_variant" ||
      !productNutritionIsPlausible(a.facts) || !productNutritionIsPlausible(b.facts)) return null;
  for (const basis of ["per_100g", "per_100ml"] as const) {
    const left = measurement(a, nutrient, basis), right = measurement(b, nutrient, basis);
    if (!left || !right) continue;
    if (nutrient === "carbs" && new Set([...left.facts, ...right.facts].map(f => f.provenance.source)).size !== 1) continue;
    const delta = left.value - right.value;
    const unit = PRODUCT_BENEFIT_NUTRIENTS[nutrient];
    if (!isMeaningfulProductNutrientDifference(left.value, right.value, unit)) continue;
    return { left, right, basis, unit, delta };
  }
  return null;
}
