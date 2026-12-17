import { CatalogClassificationAttribution } from "./CatalogClassificationAttribution";
import { catalogProductLabel } from "@/lib/groceryCoachPackagedIngredients";
import type { CatalogProductMatch } from "./GroceryStoreCoachSheet";
import { BetterAlternativesSection } from "@/components/biometrics/IngredientIntelligenceSheet";
import type { ReactNode } from "react";
import { useConsumerCopy } from "@/i18n/useConsumerCopy";
import { catalogAssessmentPresentation } from "@/lib/catalogAssessmentPresentation";
import { ProductDietaryGuidance } from "./ProductDietaryGuidance";
import { ProductNutrientSummary } from "./ProductNutrientSummary";
import { ProductNutritionalBenefitDetails } from "./ProductNutritionalBenefitDetails";
import { ProductNutritionalBenefitLabels } from "./ProductNutritionalBenefitLabels";

interface Props {
  products: CatalogProductMatch[];
  selectedLabel?: string;
  onSelect?: (product: CatalogProductMatch) => void;
  shoppingOnly?: boolean;
  compactShopping?: boolean;
  disabled?: boolean;
  renderAdditionalActions?: (product: CatalogProductMatch) => ReactNode;
}

/** Shared catalog cards; compact Smart Grocery distinguishes view-only leads from selections. */
export default function ProductCatalogChoices({ products, selectedLabel, onSelect, shoppingOnly = false, compactShopping = false, disabled = false, renderAdditionalActions }: Props) {
  const { t } = useConsumerCopy();
  const visible = compactShopping
    ? products.filter(product => {
      const display = product.shoppingDisplay;
      return display !== "hidden" && (
        display === "label_review" ||
        (product.shoppingSelection?.eligible === true && !!product.shoppingSelection.selection)
      );
    })
    : shoppingOnly
      ? products.filter(product => product.shoppingSelection?.eligible === true && !!product.shoppingSelection.selection)
      : products;
  if (compactShopping) {
    // Catalog fallback uses the very same cards as Product Scan. Catalog facts
    // still govern eligibility, but are not dumped into the recommendation UI.
    // Missing explanations remain missing: do not fabricate benefits or stores.
    return <BetterAlternativesSection
      alternatives={visible.map(product => ({
        category: catalogProductLabel(product),
        productKey: product.productKey,
        catalogProduct: product,
        dietaryGuidance: product.dietaryGuidance,
        nutritionalBenefits: product.nutritionalBenefits,
        nutritionalObservations: product.nutritionalObservations,
        whyBetter: product.recommendationExplanation?.whyBetter ?? [],
        targetCriteria: product.recommendationExplanation?.targetCriteria ?? "",
      }))}
      branded
      query=""
      educationalFooter=""
      source="grocery-coach"
      badgeLabel={t("Shopping options")}
      showEvidenceNote={false}
      observationsInDetails
      cardTestId={(_alternative, index) => `catalog-choice-${visible[index].productKey}`}
      renderAction={(_alternative, index) => {
        const product = visible[index];
        const reviewOnly = product.shoppingDisplay === "label_review";
        return <div className="mt-2">
          {reviewOnly && <p className="text-xs text-amber-100/85">{t("Check the current label")}</p>}
          <p className="mt-1 text-xs leading-relaxed text-white/65">
            {product.shoppingCaution?.trim() ? t(product.shoppingCaution.trim()) : t("Package details can change; check the current label before buying.")}
          </p>
          {!reviewOnly && onSelect && <button type="button" disabled={disabled}
            className="shopping-picker-choice-button mt-3 rounded-2xl border border-orange-500/30 px-3 py-3 text-xs font-semibold text-orange-200 hover:bg-orange-500/10 disabled:opacity-50"
            onClick={() => onSelect(product)}>
            {selectedLabel === catalogProductLabel(product) ? t("Selected for shopping") : t("Choose this option")}
          </button>}
          {renderAdditionalActions?.(product)}
        </div>;
      }}
    />;
  }
  return (
    <div className="space-y-3">
      {visible.map(product => {
        const label = catalogProductLabel(product);
        const assessment = catalogAssessmentPresentation(product);
        return (
          <article key={product.productKey} data-testid={`catalog-choice-${product.productKey}`} className="rounded-xl border border-white/15 bg-black/20 p-4 text-sm text-white/80">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="font-semibold text-white">{label}</h3>
                <ProductDietaryGuidance guidance={product.dietaryGuidance} productKey={product.productKey} />
                <ProductNutritionalBenefitLabels benefits={product.nutritionalBenefits} productKey={product.productKey} />
                <ProductNutrientSummary statements={product.nutrition?.map(fact => fact.statement)} observations={product.nutritionalObservations} benefits={product.nutritionalBenefits} productKey={product.productKey} category={product.category} productName={product.name} />
                <p className={`mt-1 text-xs ${assessment.matched ? "text-white/75" : "text-orange-300"}`}>
                  {shoppingOnly && !product.needsProfileReview && !product.policyUnresolved
                    ? t("Evidence-supported catalog option")
                    : t(assessment.label)}
                </p>
              </div>
              {product.shoppingSelection?.eligible && !product.needsProfileReview && !product.policyUnresolved && <span className="shrink-0 rounded-full border border-white/15 bg-white/5 px-2 py-1 text-[10px] font-medium text-white/75">{t("Evidence supported")}</span>}
            </div>
            {product.profileInsight && <p className="mt-2 text-xs text-orange-100/85">{t(product.profileInsight)}</p>}
            {product.shoppingCaution?.trim() && (
              <p className="mt-1.5 text-xs leading-relaxed text-white/65">{t(product.shoppingCaution.trim())}</p>
            )}
            <details className="mt-2 rounded-lg border border-white/10 p-2 text-white">
            <summary className="cursor-pointer text-xs font-medium text-orange-300">{t("Product Details")}</summary>
            <p className="mt-2 text-xs leading-relaxed text-white/80">{t(product.verificationMessage)}</p>
            <p className="mt-1 text-xs text-white/60">{product.evidenceStatus === "eligible" ? t("Supporting catalog evidence available") : t("Further label verification required")}</p>
            <CatalogClassificationAttribution />
            <ProductNutritionalBenefitDetails benefits={product.nutritionalBenefits} productKey={product.productKey} />
            <p className="mt-2 text-[11px] text-white">{t("Source:")} {product.source} · {t("Record:")} {product.sourceRecordId}</p>
            {product.ingredients && <p className="mt-2 text-xs text-white"><span className="text-white">{t("Ingredients:")} </span>{product.ingredients}</p>}
            {!!product.nutrition?.length && <ul className="mt-2 space-y-1 text-xs text-white">{product.nutrition.map((fact, index) => <li key={`${fact.source}-${index}`}>{fact.statement} <span className="text-white">({fact.source})</span></li>)}</ul>}
            {!!product.allergenInformation?.length && <ul className="mt-2 space-y-1 text-xs text-white">{product.allergenInformation.map((fact, index) => <li key={`${fact.source}-${index}`}>{fact.statement} <span className="text-white">({fact.source})</span></li>)}</ul>}
            {product.serving && <p className="mt-2 text-xs text-white">{t("Catalog serving: {{serving}} (not the recipe quantity)", { serving: product.serving })}</p>}
            </details>
            {onSelect && <button type="button" disabled={disabled} className="mt-3 rounded-lg border border-orange-200/30 bg-orange-300/10 px-3 py-2 text-xs font-semibold text-orange-100 hover:bg-orange-300/20 disabled:opacity-50" onClick={() => onSelect(product)}>
              {selectedLabel === label ? t("Selected for shopping") : !shoppingOnly && product.recommendationStatus === "review" ? t("Choose for shopping — label review needed") : t("Choose for shopping")}
            </button>}
          </article>
        );
      })}
    </div>
  );
}
