import { useTranslation } from "react-i18next";
import type { PersonalFitAssessment } from "@shared/productPersonalFit";
import { ProductScanAssessmentText } from "./ProductScanAssessmentText";

export function ProductPersonalFitReason({ assessment, analysisProfile }: {
  assessment: PersonalFitAssessment; analysisProfile: string[];
}) {
  const { t } = useTranslation();
  if (assessment.status === "needs_information")
    return <>{t(`productPersonalFit.missing.${assessment.reasonCode}`)}</>;
  if (assessment.reasonCode !== "confirmed_conflict")
    return <ProductScanAssessmentText text={assessment.reason} analysisProfile={analysisProfile} />;
  if (assessment.requirements.every(requirement => requirement.category === "anti-inflammatory-support"))
    return <ProductScanAssessmentText text={assessment.reason} analysisProfile={analysisProfile} />;
  return <>{assessment.requirements.map((requirement, index) => {
    const allergy = requirement.category.startsWith("allergy:");
    const dietary = requirement.category.startsWith("dietary:");
    const term = t(`productScanConflictIngredients.${requirement.term.toLowerCase()}`, { defaultValue: requirement.term });
    const label = requirement.category.slice(8);
    return <span key={`${requirement.category}-${index}`} className="block">
      {allergy || dietary ? t(allergy ? "productPersonalFit.allergyConflict" : "productPersonalFit.dietConflict", {
        ingredient: term, requirement: t(`productPersonalFit.requirements.${label}`, { defaultValue: label }),
      }) : <ProductScanAssessmentText text={requirement.reason} analysisProfile={analysisProfile} />}
    </span>;
  })}</>;
}
