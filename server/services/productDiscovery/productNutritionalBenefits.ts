import type { ProductCandidate } from "../../../shared/productCandidateContract";
import type { ProductNutritionalBenefit, ProductNutritionalObservation } from "../../../shared/productNutritionalBenefits";
import { productNutritionIsPlausible } from "../../../shared/productNutritionIntegrity";
import { isTrivialNutrientForCategory, productCategoryNutrientProfile } from "../../../shared/catalogFoodCategories";
import { PREGNANCY_CUSTOMER_AVAILABLE } from "../../../shared/pregnancyAvailability";
import type { ProductSubjectSnapshot } from "./subjectAuthority";
import { practicalSelectionEnabled } from "./practicalProductSelection";
import { shoppingCatalogPreservesIntent } from "./shoppingCatalogIntent";
import { resolveProductNutritionalPriorities } from "./productNutritionalPriorities";
import { compareProductNutrient, readProductNutrientMeasurement } from "./productNutritionalComparison";

export const nutritionalBenefitPriorities = resolveProductNutritionalPriorities;

/** Annotation only: does not change ranking, search, eligibility or saving.
 * References must be surviving same-request food-category candidates.
 */
export function buildProductNutritionalBenefits(
  candidate: ProductCandidate, references: readonly ProductCandidate[], subject: ProductSubjectSnapshot, requestedFood?: string,
): ProductNutritionalBenefit[] {
  if (!practicalSelectionEnabled() || subject.status !== "resolved" ||
      (subject.pregnancyActive && !PREGNANCY_CUSTOMER_AVAILABLE) ||
      candidate.identity.match !== "exact_variant" || !productNutritionIsPlausible(candidate.facts)) return [];
  const benefits: ProductNutritionalBenefit[] = [];
  for (const priority of nutritionalBenefitPriorities(subject)) {
    for (const reference of references) {
      if (reference.identity.key === candidate.identity.key || reference.identity.match !== "exact_variant" ||
          !productNutritionIsPlausible(reference.facts)) continue;
      if (requestedFood
        ? ![candidate, reference].every(p => shoppingCatalogPreservesIntent(requestedFood, p.identity))
        : candidate.identity.name.toLowerCase() !== reference.identity.name.toLowerCase()) continue;
      const comparison = compareProductNutrient(candidate, reference, priority.nutrient);
      if (comparison && comparison.delta * (priority.direction === "higher" ? 1 : -1) > 0) {
        const { left: a, right: b, basis, unit } = comparison;
        benefits.push({
          version: "product-benefit.v1", productKey: candidate.identity.key,
          nutrient: priority.nutrient, direction: priority.direction,
          priority: { subjectFingerprint: subject.fingerprint, guidance: priority.guidance, origins: priority.origins },
          evidence: { factIds: a.facts.map(f => f.id), provenance: a.facts.map(f => f.provenance) },
          comparison: { productKey: reference.identity.key,
            productName: `${reference.identity.brand} ${reference.identity.name}`,
            factIds: b.facts.map(f => f.id), provenance: b.facts.map(f => f.provenance),
            basis, unit, value: a.value, referenceValue: b.value },
        });
        break;
      }
    }
    if (benefits.length === 2) break;
  }
  return benefits;
}

/** Individual profile-relevant measurements, without comparative or safety claims. */
export function buildProductNutritionalObservations(candidate: ProductCandidate, subject: ProductSubjectSnapshot): ProductNutritionalObservation[] | undefined {
  if (!practicalSelectionEnabled() || subject.status !== "resolved" || !subject.fingerprint || (subject.pregnancyActive && !PREGNANCY_CUSTOMER_AVAILABLE)) return undefined;
  const priorities = nutritionalBenefitPriorities(subject);
  if (!priorities.length) return undefined;
  const categoryProfile = productCategoryNutrientProfile(candidate.identity.category, candidate.identity.name);
  const observations: ProductNutritionalObservation[] = [];
  for (const priority of priorities) {
    const observed = readProductNutrientMeasurement(candidate, priority.nutrient);
    if (!observed) continue;
    if (isTrivialNutrientForCategory(categoryProfile.kind, priority.nutrient, observed.value, priority.direction)) continue;
    observations.push({
      version: "product-observation.v1",
      productKey: candidate.identity.key,
      nutrient: priority.nutrient,
      direction: priority.direction,
      priority: { subjectFingerprint: subject.fingerprint, guidance: priority.guidance, origins: priority.origins },
      evidence: { factIds: observed.facts.map(f => f.id), provenance: observed.facts.map(f => f.provenance) },
      measurement: { basis: observed.basis, unit: observed.unit, value: observed.value },
    });
    if (observations.length === 2) break;
  }
  return observations;
}
