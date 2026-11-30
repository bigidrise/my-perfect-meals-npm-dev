import { useConsumerCopy } from "@/i18n/useConsumerCopy";
import {
  formatProductBenefitNumber,
  presentProductNutritionalBenefits,
  productBenefitBasisLabel,
} from "@/lib/productBenefitPresentation";
import type { ProductNutritionalBenefit } from "@shared/productNutritionalBenefits";

const SOURCE_COPY: Record<string, string> = {
  current_package_label: "Current package label",
  manufacturer: "Manufacturer",
  usda_branded: "USDA Branded",
  open_food_facts: "Open Food Facts",
  user_entered: "User entered",
  model_suggestion: "Model suggestion",
};

/** Evidence block to place inside an existing, initially collapsed details section. */
export function ProductNutritionalBenefitDetails({ benefits, productKey }: {
  benefits?: readonly ProductNutritionalBenefit[];
  productKey?: string;
}) {
  const { t, i18n } = useConsumerCopy();
  const presented = presentProductNutritionalBenefits(benefits, productKey);
  if (!presented.length) return null;

  return <div className="space-y-2" data-testid="product-nutritional-benefit-details">
    {presented.map(({ benefit, labelKey }) => {
      const comparison = benefit.comparison;
      const basis = t(productBenefitBasisLabel(comparison.basis));
      const candidateSources = [...new Set(benefit.evidence.provenance.map(item =>
        `${t(SOURCE_COPY[item.source] ?? item.source)} · ${item.sourceRecordId}`
      ))];
      const referenceSources = [...new Set(comparison.provenance.map(item =>
        `${t(SOURCE_COPY[item.source] ?? item.source)} · ${item.sourceRecordId}`
      ))];

      return <section key={`${benefit.nutrient}-${benefit.direction}`} className="rounded-lg border border-white/10 bg-black/10 p-2.5 text-[11px] text-white/65">
        <p className="font-semibold text-white/80">{t("Nutritional comparison evidence")}: {t(labelKey)}</p>
        <dl className="mt-1.5 grid grid-cols-[auto_1fr] gap-x-2 gap-y-1">
          <dt>{t("Candidate")}</dt>
          <dd>{formatProductBenefitNumber(comparison.value, i18n.resolvedLanguage ?? i18n.language)} {comparison.unit} {t("per")} {basis}</dd>
          <dt>{t("Reference")}</dt>
          <dd>{comparison.productName} — {formatProductBenefitNumber(comparison.referenceValue, i18n.resolvedLanguage ?? i18n.language)} {comparison.unit} {t("per")} {basis}</dd>
          <dt>{t("Comparison product")}</dt>
          <dd>{comparison.productName}</dd>
          <dt>{t("Candidate source(s)")}</dt>
          <dd>{candidateSources.join("; ")}</dd>
          <dt>{t("Reference source(s)")}</dt>
          <dd>{referenceSources.join("; ")}</dd>
          <dt>{t("Supporting fact IDs")}</dt>
          <dd>{[...benefit.evidence.factIds, ...comparison.factIds].join(", ")}</dd>
        </dl>
      </section>;
    })}
  </div>;
}
