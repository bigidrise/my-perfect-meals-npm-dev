import type { ProductEvidenceProvenance } from "./productCandidateContract";

/** Source nutrient identity is deliberately separate from clinical authority. */
export const PRODUCT_BENEFIT_NUTRIENTS = {
  sodium: "mg", saturated_fat: "g", added_sugars: "g", total_sugars: "g",
  fiber: "g", protein: "g", fat: "g", carbs: "g", calories: "kcal",
  monounsaturated_fat: "g", polyunsaturated_fat: "g",
  potassium: "mg", phosphorus: "mg", calcium: "mg", iron: "mg",
  magnesium: "mg", zinc: "mg", folate: "ug", vitamin_d: "ug",
  omega3: "g", ala: "g", epa: "g", dha: "g",
} as const;
export type ProductBenefitNutrient = keyof typeof PRODUCT_BENEFIT_NUTRIENTS;

/** Existing comparative significance policy, not a clinical threshold. */
export function isMeaningfulProductNutrientDifference(
  value: number, referenceValue: number, unit: string,
): boolean {
  if (!Number.isFinite(value) || !Number.isFinite(referenceValue) ||
      value < 0 || referenceValue < 0 ||
      !["g", "mg", "ug", "kcal"].includes(unit)) return false;
  const delta = Math.abs(value - referenceValue);
  return delta + 1e-9 >= (unit === "g" ? .1 : 1) &&
    delta / Math.max(value, referenceValue, 1e-9) >= .1;
}

/** Presentation provenance from existing resolved authority, never a diagnosis. */
export interface ProductBenefitOrigin {
  kind: "protocol" | "selected_priority" | "professional" | "goal";
  id: string;
  label: string;
}
export interface ProductNutritionalBenefit {
  version: "product-benefit.v1";
  productKey: string;
  nutrient: ProductBenefitNutrient;
  direction: "lower" | "higher";
  /** Exact authoritative guidance used; not a condition-name inference. */
  priority: { subjectFingerprint: string; guidance: string; origins?: ProductBenefitOrigin[] };
  evidence: { factIds: string[]; provenance: ProductEvidenceProvenance[] };
  comparison: {
    productKey: string;
    productName: string;
    factIds: string[];
    provenance: ProductEvidenceProvenance[];
    basis: "per_100g" | "per_100ml";
    unit: string;
    value: number;
    referenceValue: number;
  };
}

/** Individual nutritional evidence, not a comparative benefit or safety clearance. */
export interface ProductNutritionalObservation {
  version: "product-observation.v1";
  productKey: string;
  nutrient: ProductBenefitNutrient;
  direction: "lower" | "higher";
  priority: ProductNutritionalBenefit["priority"];
  evidence: ProductNutritionalBenefit["evidence"];
  measurement: {
    basis: "per_100g" | "per_100ml";
    unit: string;
    value: number;
  };
}

/** Closed translation keys; never send benefit text to translation inference. */
export const PRODUCT_BENEFIT_LABELS: Record<ProductBenefitNutrient, readonly [string, string]> = {
  sodium: ["Lower sodium", "Higher sodium"],
  saturated_fat: ["Lower saturated fat", "Higher saturated fat"],
  added_sugars: ["Lower added sugar", "Higher added sugar"],
  total_sugars: ["Lower total sugar", "Higher total sugar"],
  fiber: ["Lower fiber", "Higher fiber"], protein: ["Lower protein", "Higher protein"],
  fat: ["Lower total fat", "Higher total fat"], carbs: ["Lower carbohydrates", "Higher carbohydrates"],
  calories: ["Lower calories", "Higher calories"],
  monounsaturated_fat: ["Lower monounsaturated fat", "Higher monounsaturated fat"],
  polyunsaturated_fat: ["Lower polyunsaturated fat", "Higher polyunsaturated fat"],
  potassium: ["Lower potassium", "Higher potassium"], phosphorus: ["Lower phosphorus", "Higher phosphorus"],
  calcium: ["Lower calcium", "Higher calcium"], iron: ["Lower iron", "Higher iron"],
  magnesium: ["Lower magnesium", "Higher magnesium"], zinc: ["Lower zinc", "Higher zinc"],
  folate: ["Lower folate", "Higher folate"], vitamin_d: ["Lower vitamin D", "Higher vitamin D"],
  omega3: ["Lower omega-3", "Higher omega-3"], ala: ["Lower ALA", "Higher ALA"],
  epa: ["Lower EPA", "Higher EPA"], dha: ["Lower DHA", "Higher DHA"],
};

export const PRODUCT_OBSERVATION_LABELS: Record<ProductBenefitNutrient, string> = {
  "sodium": "Sodium",
  "saturated_fat": "Saturated fat",
  "added_sugars": "Added sugar",
  "total_sugars": "Total sugar",
  "fiber": "Fiber",
  "protein": "Protein",
  "fat": "Total fat",
  "carbs": "Carbohydrates",
  "calories": "Calories",
  "monounsaturated_fat": "Monounsaturated fat",
  "polyunsaturated_fat": "Polyunsaturated fat",
  "potassium": "Potassium",
  "phosphorus": "Phosphorus",
  "calcium": "Calcium",
  "iron": "Iron",
  "magnesium": "Magnesium",
  "zinc": "Zinc",
  "folate": "Folate",
  "vitamin_d": "Vitamin D",
  "omega3": "Omega-3",
  "ala": "ALA",
  "epa": "EPA",
  "dha": "DHA"
};
