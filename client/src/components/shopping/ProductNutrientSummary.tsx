import { useConsumerCopy } from "@/i18n/useConsumerCopy";
import { formatProductBenefitNumber, presentProductNutritionalBenefits, presentProductNutritionalObservations, productBenefitBasisLabel } from "@/lib/productBenefitPresentation";
import type { ProductNutritionalBenefit, ProductNutritionalObservation } from "@shared/productNutritionalBenefits";

type Measurement = { value: number; unit: string; basis: "per_100g" | "per_100ml" };

/** Actual catalog measurements only. No comparison, profile attribution or safety claim. */
export function ProductNutrientSummary({ productKey, statements = [], observations, benefits }: {
  productKey?: string;
  statements?: readonly string[];
  observations?: readonly ProductNutritionalObservation[];
  benefits?: readonly ProductNutritionalBenefit[];
}) {
  const { t, i18n } = useConsumerCopy();
  if (!productKey?.trim()) return null;
  const measurements = new Map<string, Measurement>();
  for (const { observation } of presentProductNutritionalObservations(observations, productKey)) {
    measurements.set(observation.nutrient, observation.measurement);
  }
  for (const { benefit } of presentProductNutritionalBenefits(benefits, productKey)) {
    measurements.set(benefit.nutrient, benefit.comparison);
  }
  // These are the application's existing USDA/OFF source statements, not
  // free-form AI explanations. Never infer a missing number or serving basis.
  const sourced = new Map<string, Measurement>();
  const ambiguous = new Set<string>();
  for (const statement of statements) {
    const raw = statement.replace(/^Catalog nutrition \([^)]+\): /, "");
    const match = raw.match(/^(Protein|proteins(?:_100g)?|Carbohydrate, by difference|Carbohydrates?|carbohydrates_100g): ([+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?) g per (100g|100ml) \((?:USDA exact record|USDA record|OFF record)\)$/i);
    if (!match) continue;
    const nutrient = /^protein/i.test(match[1]) ? "protein" : "carbs";
    const measurement: Measurement = {
      value: Number(match[2]), unit: "g",
      basis: match[3].toLowerCase() === "100ml" ? "per_100ml" : "per_100g",
    };
    if (!Number.isFinite(measurement.value) || measurement.value < 0 || measurement.value > 100) continue;
    const prior = sourced.get(nutrient);
    if (prior && (prior.value !== measurement.value || prior.basis !== measurement.basis)) ambiguous.add(nutrient);
    sourced.set(nutrient, measurement);
  }
  for (const [nutrient, measurement] of sourced) measurements.set(nutrient, measurement);
  for (const nutrient of ambiguous) measurements.delete(nutrient);
  const visible = ["protein", "carbs"].filter(nutrient => measurements.has(nutrient));
  if (!visible.length) return null;
  return <ul className="my-2 space-y-1" data-testid="product-nutrient-summary">
    {visible.map(nutrient => {
      const measurement = measurements.get(nutrient)!;
      return <li key={nutrient} className="text-xs leading-snug text-white/85">
        {t("{{nutrient}}: {{amount}} {{unit}} per {{basis}}", {
          nutrient: t(nutrient === "protein" ? "Protein" : "Carbohydrates"),
          amount: formatProductBenefitNumber(measurement.value, i18n.resolvedLanguage ?? i18n.language),
          unit: measurement.unit, basis: t(productBenefitBasisLabel(measurement.basis)),
        })}
      </li>;
    })}
  </ul>;
}
