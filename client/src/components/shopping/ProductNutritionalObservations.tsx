import { useConsumerCopy } from "@/i18n/useConsumerCopy";
import { productAttributionLabel } from "@/i18n/productAttributionCopy";
import { formatProductBenefitNumber, presentProductNutritionalBenefits, presentProductNutritionalObservations, productBenefitBasisLabel } from "@/lib/productBenefitPresentation";
import { PRODUCT_OBSERVATION_LABELS, type ProductNutritionalBenefit, type ProductNutritionalObservation } from "@shared/productNutritionalBenefits";

/** Neutral profile-relevant evidence, never a safety or comparative advantage badge. */
export function ProductNutritionalObservations({ observations, benefits, productKey }: {
  observations?: readonly ProductNutritionalObservation[];
  benefits?: readonly ProductNutritionalBenefit[];
  productKey?: string;
}) {
  const { t, i18n } = useConsumerCopy();
  if (!productKey || observations === undefined) return null;
  const visible = presentProductNutritionalObservations(observations, productKey, benefits);
  if (!visible.length) {
    if (presentProductNutritionalBenefits(benefits, productKey).length) return null;
    return <p className="my-2 text-xs leading-snug text-white/65" data-testid="product-nutritional-observations-unavailable">{t("Available catalog information is insufficient to explain how this product addresses your nutritional priorities.")}</p>;
  }
  return <ul className="my-2 space-y-1.5" data-testid="product-nutritional-observations">
    {visible.map(({ observation, originLabel: rawOriginLabel }) => {
      const originLabel = productAttributionLabel(rawOriginLabel, i18n.resolvedLanguage ?? i18n.language);
      const measurement = observation.measurement;
      return <li key={observation.nutrient} className="text-xs leading-snug text-white/85">
        <span className="font-medium">{t("{{nutrient}}: {{amount}} {{unit}} per {{basis}}", {
          nutrient: t(PRODUCT_OBSERVATION_LABELS[observation.nutrient]),
          amount: formatProductBenefitNumber(measurement.value, i18n.resolvedLanguage ?? i18n.language),
          unit: measurement.unit,
          basis: t(productBenefitBasisLabel(measurement.basis)),
        })}</span>
        <span className="block text-[11px] text-white/65">{originLabel ? t("Relevant to {{origin}}", { origin: t(originLabel) }) : t("Relevant to your nutritional priorities")}</span>
      </li>;
    })}
  </ul>;
}
