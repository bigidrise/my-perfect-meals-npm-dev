import { IngredientAnalysisText, useIngredientAnalysisTranslationContext } from "@/components/biometrics/IngredientAnalysisTranslation";
import { MapPin } from "lucide-react";
import { useConsumerCopy } from "@/i18n/useConsumerCopy";
import { shoppingCatalogPresentation } from "@/lib/shoppingCatalogPresentation";
import { CatalogClassificationAttribution } from "./CatalogClassificationAttribution";
import { ProductNutritionalBenefitDetails } from "./ProductNutritionalBenefitDetails";
import { ProductNutritionalObservations } from "./ProductNutritionalObservations";
import { ProductNutrientSummary } from "./ProductNutrientSummary";
import type { ProductNutritionalBenefit, ProductNutritionalObservation } from "@shared/productNutritionalBenefits";
import type { PersonalFitComparison } from "@shared/productPersonalFit";
import { useTranslation } from "react-i18next";

/** Shared Find a Product explanation; never renders a save or selection action. */
export function ProductRecommendationExplanation({ whyBetter, targetCriteria, marker, highlightAvailability = false, observationsInDetails = false, nutritionalBenefits, nutritionalObservations, productKey, productCategory, productName, nutritionStatements, personalFitComparison }: {
  whyBetter: readonly string[];
  targetCriteria: string;
  marker?: string;
  highlightAvailability?: boolean;
  observationsInDetails?: boolean;
  nutritionalBenefits?: readonly ProductNutritionalBenefit[];
  nutritionalObservations?: readonly ProductNutritionalObservation[];
  productKey?: string;
  productCategory?: string;
  productName?: string;
  nutritionStatements?: readonly string[];
  personalFitComparison?: PersonalFitComparison;
}) {
  const { t, i18n } = useConsumerCopy();
  const { t: translate } = useTranslation();
  const translation = useIngredientAnalysisTranslationContext();
  const explanation = (text: string) => {
    const catalog = shoppingCatalogPresentation(text, t, i18n?.resolvedLanguage ?? i18n?.language ?? "en");
    if (catalog === null) return <IngredientAnalysisText text={text} />;
    if (text.startsWith("Catalog ingredient declaration (")) {
      const translated = translation.text(text);
      return translated !== text ? (
        <span>
          {translated}
          <span className="block mt-1 text-white font-normal">
            {t("Original catalog declaration:")} {text}
          </span>
        </span>
      ) : catalog;
    }
    return catalog;
  };
  const isCatalogEvidence = (text: string) =>
    /^(?:(Catalog ingredient declaration|Catalog ingredients|Catalog nutrition) \(|Product Scan rationale:)/.test(text);
  const evidence = whyBetter.filter(isCatalogEvidence);
  const reasons = whyBetter.filter(text => !isCatalogEvidence(text) &&
    text !== "An exact catalog product with ingredient and nutrition information is available for comparison.");
  const isUnverifiedNotice =
    targetCriteria === "Product details not fully verified." ||
    targetCriteria === "Product details not fully verified. Compatibility is not confirmed." ||
    targetCriteria === "Compatibility is not confirmed.";

  return <>
    {!observationsInDetails && (
      <ProductNutrientSummary statements={nutritionStatements ?? evidence} observations={nutritionalObservations} benefits={nutritionalBenefits} productKey={productKey} category={productCategory} productName={productName} />
    )}
    {reasons.length > 0 && (
      <div className="my-2 rounded-lg border border-emerald-500/35 bg-emerald-500/12 px-3 py-2 space-y-1">
        {reasons.map((why, index) => (
          <p key={`${index}-${why}`} className={index === 0 ? "text-sm font-medium text-emerald-200 leading-snug" : "text-xs text-emerald-100/85 leading-snug"}>
            {explanation(why)}
          </p>
        ))}
      </div>
    )}
    {(isUnverifiedNotice || evidence.length > 0 || !!nutritionalBenefits?.length || personalFitComparison || (observationsInDetails && nutritionalObservations !== undefined)) && (
      <details className="mb-2 rounded-lg border border-white/10 p-2">
        <summary className="cursor-pointer text-xs font-medium text-orange-300">
          {t("Product Details")}
        </summary>
        <div className="mt-2 space-y-2">
          {observationsInDetails ? (
            <>
              <ProductNutrientSummary statements={nutritionStatements ?? evidence} observations={nutritionalObservations} benefits={nutritionalBenefits} productKey={productKey} category={productCategory} productName={productName} />
              {!!nutritionalObservations?.length && <ProductNutritionalObservations observations={nutritionalObservations} benefits={nutritionalBenefits} productKey={productKey} />}
              <ProductNutritionalBenefitDetails benefits={nutritionalBenefits} productKey={productKey} />
              {evidence
                .filter(fact => /^(?:Catalog ingredient declaration|Catalog ingredients) \(/.test(fact))
                .map((fact, index) => (
                  <p key={`${index}-${fact}`} className="text-xs text-white/85 leading-relaxed break-words">
                    {explanation(fact)}
                  </p>
                ))}
            </>
          ) : (
            <>
              {isUnverifiedNotice && (
                <p className="text-xs text-white leading-snug">
                  {t("Product details not fully verified.")}
                </p>
              )}
              {personalFitComparison?.version === "personal-fit.v1" && (
                <p className="text-sm text-white leading-relaxed" data-testid="personal-fit-comparison">
                  {translate(`productPersonalFit.comparison.${personalFitComparison.status}`)}
                </p>
              )}
              <CatalogClassificationAttribution />
              <ProductNutritionalBenefitDetails benefits={nutritionalBenefits} productKey={productKey} />
              {evidence.map((fact, index) => (
                <p key={`${index}-${fact}`} className="text-xs text-white leading-relaxed break-words">
                  {explanation(fact)}
                </p>
              ))}
            </>
          )}
        </div>
      </details>
    )}
    {targetCriteria && !isUnverifiedNotice && <p className={`text-[11px] leading-snug pt-1 ${highlightAvailability ? "font-medium text-[#FACC15]" : "text-white/50"}`}>
      {highlightAvailability ? <MapPin aria-hidden="true" className="mr-1 inline-block h-3.5 w-3.5 align-text-bottom text-[#FACC15]" /> : marker}
      {explanation(targetCriteria)}
    </p>}
  </>;
}
