import { PRODUCT_BENEFIT_LABELS, PRODUCT_BENEFIT_NUTRIENTS, isMeaningfulProductNutrientDifference, type ProductNutritionalBenefit, type ProductNutritionalObservation } from "@shared/productNutritionalBenefits";

function isTypedArray<T>(
  value: readonly T[] | undefined,
): value is readonly T[] {
  return Array.isArray(value);
}

type BenefitOrigin = {
  kind: "protocol" | "selected_priority" | "professional" | "goal";
  id: string;
  label: string;
};

export type PresentedProductBenefit = {
  benefit: ProductNutritionalBenefit;
  labelKey: string;
  amount: number;
  percentage: number | null;
  referenceName: string;
  originLabel: string | null;
};

type BenefitWithOrigins = ProductNutritionalBenefit & {
  priority: ProductNutritionalBenefit["priority"] & { origins?: BenefitOrigin[] };
};

function validProvenance(
  provenance: unknown,
  factIds: unknown,
  expectedProductKey: string,
): boolean {
  if (!Array.isArray(factIds) || factIds.length === 0 ||
      !factIds.every(id => typeof id === "string" && id.trim().length > 0) ||
      !Array.isArray(provenance) || provenance.length === 0) return false;
  return provenance.every((entry: any) =>
    entry && typeof entry.identityKey === "string" &&
    entry.identityKey === expectedProductKey &&
    entry.exactVariantMatch === true &&
    ["usda_branded", "open_food_facts", "manufacturer", "current_package_label"].includes(entry.source) &&
    typeof entry.sourceRecordId === "string" && entry.sourceRecordId.trim().length > 0
  );
}

function validBenefit(benefit: ProductNutritionalBenefit, productKey: string): boolean {
  if (!benefit || typeof benefit !== "object") return false;
  const row = benefit as BenefitWithOrigins;
  const comparison = row.comparison;
  if (!comparison || benefit.version !== "product-benefit.v1" ||
      benefit.productKey !== productKey || typeof benefit.nutrient !== "string" || !Object.prototype.hasOwnProperty.call(PRODUCT_BENEFIT_LABELS, benefit.nutrient) ||
      (benefit.direction !== "lower" && benefit.direction !== "higher") ||
      typeof benefit.priority?.subjectFingerprint !== "string" || !benefit.priority.subjectFingerprint.trim() ||
      typeof comparison.productKey !== "string" || !comparison.productKey.trim() || comparison.productKey === productKey ||
      typeof comparison.productName !== "string" || !comparison.productName.trim() ||
      (comparison.basis !== "per_100g" && comparison.basis !== "per_100ml") ||
      comparison.unit !== PRODUCT_BENEFIT_NUTRIENTS[benefit.nutrient] ||
      !Number.isFinite(comparison.value) || comparison.value < 0 ||
      !Number.isFinite(comparison.referenceValue) || comparison.referenceValue < 0 ||
      !validProvenance(benefit.evidence?.provenance, benefit.evidence?.factIds, productKey) ||
      !validProvenance(comparison.provenance, comparison.factIds, comparison.productKey)) return false;

  if (!isMeaningfulProductNutrientDifference(comparison.value, comparison.referenceValue, comparison.unit)) return false;

  const delta = comparison.referenceValue - comparison.value;
  if (delta === 0 || (benefit.direction === "lower" && delta < 0) ||
      (benefit.direction === "higher" && delta > 0)) return false;

  return true;
}

/** Validate and calculate display-only comparisons; this never changes eligibility or ranking. */
export function presentProductNutritionalBenefits(
  benefits: readonly ProductNutritionalBenefit[] | undefined,
  productKey: string | undefined,
): PresentedProductBenefit[] {
  if (typeof productKey !== "string" || !productKey.trim() || !isTypedArray(benefits)) return [];
  const result: PresentedProductBenefit[] = [];
  const covered = new Set<string>();
  for (const benefit of benefits) {
    if (!validBenefit(benefit, productKey) || covered.has(benefit.nutrient)) continue;
    const comparison = benefit.comparison;
    const directionIndex = benefit.direction === "lower" ? 0 : 1;
    const roundedAmount = Number(Math.abs(comparison.referenceValue - comparison.value).toFixed(2));
    if (!Number.isFinite(roundedAmount) || roundedAmount === 0) continue;

    let percentage: number | null = null;
    if (comparison.referenceValue !== 0) {
      const exactDifference = Math.abs(comparison.referenceValue - comparison.value);
      const roundedPercentage = Number((exactDifference / comparison.referenceValue * 100).toFixed(1));
      if (Number.isFinite(roundedPercentage) && roundedPercentage > 0) percentage = roundedPercentage;
    }
    const row = benefit as BenefitWithOrigins;
    const origin = (Array.isArray(row.priority.origins) ? row.priority.origins : []).find(candidate =>
      candidate && ["protocol", "selected_priority", "professional", "goal"].includes(candidate.kind) &&
      typeof candidate.id === "string" && candidate.id.trim().length > 0 &&
      typeof candidate.label === "string" && candidate.label.trim().length > 0
    );
    result.push({
      benefit,
      labelKey: PRODUCT_BENEFIT_LABELS[benefit.nutrient][directionIndex],
      amount: roundedAmount,
      percentage,
      referenceName: comparison.productName.trim(),
      originLabel: origin?.label.trim() ?? null,
    });
    covered.add(benefit.nutrient);
    if (result.length === 2) break;
  }
  return result;
}

export function formatProductBenefitNumber(value: number, locale = "en"): string {
  return new Intl.NumberFormat(locale.startsWith("es") ? "es" : "en", {
    maximumFractionDigits: 10,
    minimumFractionDigits: 0,
  }).format(value);
}

export function productBenefitBasisLabel(basis: "per_100g" | "per_100ml"): string {
  return basis === "per_100g" ? "100 g" : "100 mL";
}

export type PresentedProductObservation = {
  observation: ProductNutritionalObservation;
  originLabel: string | null;
};

/** Display individual measurements without implying comparative advantage or safety. */
export function presentProductNutritionalObservations(
  observations: readonly ProductNutritionalObservation[] | undefined,
  productKey: string | undefined,
  benefits?: readonly ProductNutritionalBenefit[],
): PresentedProductObservation[] {
  if (typeof productKey !== "string" || !productKey.trim() || !isTypedArray(observations)) return [];
  const covered = new Set(presentProductNutritionalBenefits(benefits, productKey).map(row => row.benefit.nutrient));
  const result: PresentedProductObservation[] = [];
  for (const observation of observations) {
    if (!observation || observation.version !== "product-observation.v1" || observation.productKey !== productKey || typeof observation.nutrient !== "string" || !Object.prototype.hasOwnProperty.call(PRODUCT_BENEFIT_NUTRIENTS, observation.nutrient) || covered.has(observation.nutrient)) continue;
    const measurement = observation.measurement;
    if (!measurement || (measurement.basis !== "per_100g" && measurement.basis !== "per_100ml") || measurement.unit !== PRODUCT_BENEFIT_NUTRIENTS[observation.nutrient] || !Number.isFinite(measurement.value) || measurement.value < 0 || (observation.direction !== "lower" && observation.direction !== "higher") || typeof observation.priority?.subjectFingerprint !== "string" || !observation.priority.subjectFingerprint.trim() || !validProvenance(observation.evidence?.provenance, observation.evidence?.factIds, productKey)) continue;
    const origins = observation.priority.origins;
    const origin = Array.isArray(origins) ? origins.find(candidate => candidate && ["protocol", "selected_priority", "professional", "goal"].includes(candidate.kind) && typeof candidate.id === "string" && candidate.id.trim() && typeof candidate.label === "string" && candidate.label.trim()) : undefined;
    result.push({ observation, originLabel: origin?.label.trim() ?? null });
    covered.add(observation.nutrient);
    if (result.length === 2) break;
  }
  return result;
}
