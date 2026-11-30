import { useConsumerCopy } from "@/i18n/useConsumerCopy";
import { PRODUCT_BENEFIT_LABELS, type ProductNutritionalBenefit } from "@shared/productNutritionalBenefits";

/** Pure deterministic presentation. Not an eligibility or safety badge. */
export function ProductNutritionalBenefitLabels({ benefits, productKey }: {
  benefits?: readonly ProductNutritionalBenefit[]; productKey?: string;
}) {
  const { t } = useConsumerCopy();
  const visible = (benefits ?? []).filter(b => b.version === "product-benefit.v1" &&
    !!productKey && b.productKey === productKey && PRODUCT_BENEFIT_LABELS[b.nutrient] &&
    ["lower", "higher"].includes(b.direction) && !!b.priority?.subjectFingerprint &&
    !!b.evidence?.factIds.length && !!b.comparison?.factIds.length &&
    b.comparison.productKey !== productKey).slice(0, 2);
  if (!visible.length) return null;
  return <ul data-testid="product-nutritional-benefits" className="mt-1 flex flex-wrap gap-x-3 gap-y-1">
    {visible.map(b => {
      const label = t(PRODUCT_BENEFIT_LABELS[b.nutrient][b.direction === "lower" ? 0 : 1]);
      const reference = t("Compared with {{product}} per {{basis}}", {
        product: b.comparison.productName,
        basis: b.comparison.basis === "per_100g" ? "100 g" : "100 mL",
      });
      return <li key={`${b.nutrient}-${b.direction}`} className="text-xs font-medium text-emerald-300" title={reference}>
        <span aria-hidden="true">✓ </span>{label}<span className="sr-only"> — {reference}</span>
      </li>;
    })}
  </ul>;
}
