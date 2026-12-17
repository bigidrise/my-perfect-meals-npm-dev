import { useConsumerCopy } from "@/i18n/useConsumerCopy";
import { productAttributionLabel } from "@/i18n/productAttributionCopy";
import {
  formatProductBenefitNumber,
  presentProductNutritionalBenefits,
  productBenefitBasisLabel,
} from "@/lib/productBenefitPresentation";
import type { ProductNutritionalBenefit } from "@shared/productNutritionalBenefits";

/** Pure deterministic presentation. Not an eligibility or safety badge. */
export function ProductNutritionalBenefitLabels({ benefits, productKey }: {
  benefits?: readonly ProductNutritionalBenefit[]; productKey?: string;
}) {
  const { t, i18n } = useConsumerCopy();
  const visible = presentProductNutritionalBenefits(benefits, productKey);
  if (!visible.length) return null;
  return <ul data-testid="product-nutritional-benefits" className="mt-1.5 flex flex-wrap gap-2">
    {visible.map(({ benefit, labelKey, amount, percentage, referenceName, originLabel: rawOriginLabel }) => {
      const originLabel = productAttributionLabel(rawOriginLabel, i18n.resolvedLanguage ?? i18n.language);
      const direction = benefit.direction === "lower" ? "less" : "more";
      const comparison = benefit.comparison;
      const reference = t("Compared with {{product}} per {{basis}}", {
        product: referenceName,
        basis: t(productBenefitBasisLabel(comparison.basis)),
      });
      const difference = t("{{amount}} {{unit}} {{direction}} per {{basis}}", {
        amount: formatProductBenefitNumber(amount, i18n.resolvedLanguage ?? i18n.language),
        unit: comparison.unit,
        direction: t(direction),
        basis: t(productBenefitBasisLabel(comparison.basis)),
      });
      const percent = percentage === null ? "" : ` (${formatProductBenefitNumber(percentage, i18n.resolvedLanguage ?? i18n.language)}% ${t(direction)})`;
      const attribution = originLabel
        ? t("Supports {{origin}}", { origin: t(originLabel) })
        : t("Based on your nutritional guidance");
      return <li key={`${benefit.nutrient}-${benefit.direction}`} className="rounded-lg border border-emerald-500/35 bg-emerald-500/15 px-2.5 py-1.5 text-xs font-medium text-emerald-300" title={reference}>
        <span aria-hidden="true">✓ </span><span>{t(labelKey)}</span> · {difference}{percent}
        <span className="block pl-4 text-[10px] font-normal text-emerald-200/85">{attribution}</span>
        <span className="block pl-4 text-[10px] font-normal text-white/65">{reference}</span>
      </li>;
    })}
  </ul>;
}
