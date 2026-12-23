import type { IngredientScanResult, BetterAlternative } from "../ingredientScanService";
import type { UserProtocolEnvelope } from "../protocolEnvelope";
import type { PersonalFitAssessment } from "../../../shared/productPersonalFit";
import { parseProductScanGradeEvidence } from "../../../shared/productScanResearch";

export interface PersonalFitEvidence {
  profileVerified: boolean;
  envelope: UserProtocolEnvelope | null;
  originalBound: boolean;
  nutritionSupported: boolean;
  unresolvedRequirements: boolean;
  originalCompatibilityVerified?: boolean;
  /** Only the current ingredient declaration scanned by the established rule engine. */
  ingredientViolations: { category: string; term: string; reason: string }[];
}

const softPreference = (category: string) =>
  !/^allergy(?::|$)|^dietary(?::|$)/i.test(category) && /avoid|dislik|prefer|palate|heat|spic/i.test(category);

/** Pure resolution of a fresh assessment. Never regrades restored historical snapshots. */
export function assessProductPersonalFit(
  result: IngredientScanResult, evidence: PersonalFitEvidence,
): PersonalFitAssessment {
  const requirements = evidence.ingredientViolations.filter(v => !softPreference(v.category)).slice(0, 24);
  const basis = parseProductScanGradeEvidence(result.productScanGradeEvidence);
  const base = {
    version: "personal-fit.v1" as const,
    medicationCoverage: "established_profile_rules_only" as const,
    requirements: [] as PersonalFitAssessment["requirements"],
    nutrientFocus: [] as string[],
  };
  const unknown = (reasonCode: PersonalFitAssessment["reasonCode"], reason: string): PersonalFitAssessment =>
    ({ ...base, grade: null, status: "needs_information", reasonCode, reason });
  if (!evidence.profileVerified)
    return unknown("current_profile", "Your current food requirements could not be verified. A personal-fit grade is not available.");
  if (!evidence.originalBound || result.isFrontLabel || result.productNameMissing || result.ocrConfidenceLow)
    return unknown("original_product", "The original product and its label facts could not be verified. Scan its ingredient and Nutrition Facts labels, or provide its exact brand and product name.");
  if (!result.extractedIngredients.some(value => value.trim()))
    return unknown("ingredients", "The original product's ingredient declaration is needed to check your saved food requirements.");
  // One independently established conflict is sufficient for D. Neither a model's
  // favorable letter nor an unrelated missing nutrient can cancel that conflict.
  if (requirements.length) {
    const reason = requirements.map(item => {
      if (/^allergy:/i.test(item.category))
        return `Contains ${item.term}, which conflicts with your ${item.category.slice(8)} allergy.`;
      if (/^dietary:/i.test(item.category))
        return `Contains ${item.term}, which conflicts with your ${item.category.slice(8)} dietary requirement.`;
      return item.reason;
    }).join(" ");
    return { ...base, grade: "D", status: "assessed", reasonCode: "confirmed_conflict",
      reason: reason.slice(0, 2000), requirements };
  }
  if (evidence.unresolvedRequirements)
    return unknown("ingredients", "Some applicable food requirements could not be checked against this product's declaration. Review the current label before a personal-fit grade is assigned.");
  if (evidence.envelope?.allergies?.length && !evidence.originalCompatibilityVerified)
    return unknown("allergy_review", "No declared allergy conflict was established, but this original product has not passed the required allergy checks. Missing allergen evidence is not confirmation that it is suitable.");
  if ((evidence.envelope?.medicalHardLimits?.length ||
      evidence.envelope?.providerProductGuidance?.hardLimits?.length) && !evidence.originalCompatibilityVerified)
    return unknown("clinical_review", "The original product's fit with your established clinical requirements could not be verified. No clinical limit or clearance was invented.");
  // There is no comprehensive medication-interaction registry in this path.
  // Disclosed medications therefore need review before a favorable overall grade;
  // do not invent interactions or treat medication names as food prohibitions.
  if (evidence.envelope?.thyroidMedication ||
      evidence.envelope?.therapeuticSupportContext?.medications?.length)
    return unknown("medication_review", "Medication-related food requirements need review before a personal-fit grade can be assigned. Product Scan does not comprehensively check medication interactions.");
  if (!evidence.nutritionSupported)
    return unknown("nutrition", "There is not enough verified product evidence to assess its nutritional fit with your saved guidance. No grade was invented.");
  if (result.fallbackUsed || result.gradeUnavailable ||
      !["A", "B", "C"].includes(result.alignmentGrade) || !result.gradeReason?.trim())
    return unknown("supported_assessment", "A supported personal-fit assessment was not established. A D grade requires a confirmed requirement conflict, not missing information.");
  const preferences = evidence.ingredientViolations.filter(item => softPreference(item.category));
  const preferenceReason = preferences.length
    ? ` Contains ${[...new Set(preferences.map(item => item.term))].join(", ")}, which does not match your saved food preference; this is not a medical conflict.`
    : "";
  return {
    ...base, grade: preferences.length && result.alignmentGrade === "A" ? "B" : result.alignmentGrade,
    status: "assessed", reasonCode: "supported_fit",
    reason: `${result.gradeReason.trim()}${preferenceReason}`.slice(0, 2000),
    nutrientFocus: basis?.basis === "nutrition" ? basis.nutrients : [],
  };
}

/** Catalog verification remains authoritative. Only supported comparisons to the
 * original can be called improvements; an appropriate equivalent is still useful. */
export function personalFitAlternatives(
  alternatives: BetterAlternative[], assessment: PersonalFitAssessment,
  originalKey?: string,
): BetterAlternative[] {
  return alternatives.map(alternative => {
    const supported = (alternative.nutritionalBenefits ?? []).filter(benefit =>
      benefit.comparison.productKey === originalKey && assessment.nutrientFocus.includes(benefit.nutrient));
    return { ...alternative, personalFitComparison: {
      version: "personal-fit.v1" as const,
      status: supported.length ? "supported_improvement" as const :
        assessment.grade === "C" ? "improvement_not_established" as const : "same_requirements" as const,
      nutrients: [...new Set(supported.map(benefit => benefit.nutrient))],
    } };
  }).sort((left, right) => Number(right.personalFitComparison.status === "supported_improvement") -
    Number(left.personalFitComparison.status === "supported_improvement"));
}
