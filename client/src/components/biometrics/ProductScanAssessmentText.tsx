import { useTranslation } from "react-i18next";
import { productScanBlockedIngredients } from "@/lib/ingredientAnalysisPresentation";
import { IngredientAnalysisText } from "./IngredientAnalysisTranslation";

/** Display only: the original assessment, saved evidence and restrictions stay intact. */
export function ProductScanAssessmentText({ text, analysisProfile = [] }: {
  text: string;
  analysisProfile?: string[];
}) {
  const { t, i18n } = useTranslation();
  const names = productScanBlockedIngredients(text);
  if (!names) return <IngredientAnalysisText text={text} />;
  const ingredients = new Intl.ListFormat(i18n.resolvedLanguage ?? i18n.language, {
    style: "long", type: "conjunction",
  }).format(names.map(name => t(`productScanConflictIngredients.${name}`, { defaultValue: name })));
  // The legacy string has no rule attribution. Name a plan only when the saved
  // assessment lists that single protocol; otherwise retain the broader scope.
  const antiInflammatoryOnly = analysisProfile.length === 1 &&
    analysisProfile[0] === "Anti-inflammatory protocol";
  return <>{t(antiInflammatoryOnly
    ? "productScanBlockedAntiInflammatory"
    : "productScanBlockedIngredient", { ingredients, count: names.length })}</>;
}
