import { useConsumerCopy } from "@/i18n/useConsumerCopy";
import { formatProductBenefitNumber, presentProductNutritionalBenefits, presentProductNutritionalObservations, productBenefitBasisLabel } from "@/lib/productBenefitPresentation";
import { PRODUCT_OBSERVATION_LABELS, type ProductBenefitNutrient, type ProductNutritionalBenefit, type ProductNutritionalObservation } from "@shared/productNutritionalBenefits";
import { isTrivialNutrientForCategory, productCategoryNutrientProfile } from "@shared/catalogFoodCategories";

type Measurement = { value: number; unit: string; basis: "per_100g" | "per_100ml" };

const STATEMENT_PARSERS: readonly {
  nutrient: ProductBenefitNutrient;
  pattern: RegExp;
  unit: "g" | "mg" | "kcal";
  max: number;
}[] = [
  { nutrient: "protein", pattern: /^(?:Protein|proteins(?:_100g)?)$/i, unit: "g", max: 100 },
  { nutrient: "carbs", pattern: /^(?:Carbohydrate, by difference|Carbohydrates?|carbohydrates_100g)$/i, unit: "g", max: 100 },
  { nutrient: "fat", pattern: /^(?:Total lipid \(fat\)|Total fat|fat(?:_100g)?)$/i, unit: "g", max: 100 },
  { nutrient: "saturated_fat", pattern: /^(?:Fatty acids, total saturated|Saturated fat|saturated[- ]fat(?:_100g)?)$/i, unit: "g", max: 100 },
  { nutrient: "monounsaturated_fat", pattern: /^(?:Fatty acids, total monounsaturated|Monounsaturated fat|monounsaturated[- ]fat(?:_100g)?)$/i, unit: "g", max: 100 },
  { nutrient: "polyunsaturated_fat", pattern: /^(?:Fatty acids, total polyunsaturated|Polyunsaturated fat|polyunsaturated[- ]fat(?:_100g)?)$/i, unit: "g", max: 100 },
  { nutrient: "fiber", pattern: /^(?:Fiber, total dietary|Dietary fiber|Fiber|fiber(?:_100g)?)$/i, unit: "g", max: 100 },
  { nutrient: "total_sugars", pattern: /^(?:Sugars, total including NLEA|Sugars, total|Total sugars?|Sugars?|sugars(?:_100g)?)$/i, unit: "g", max: 100 },
  { nutrient: "added_sugars", pattern: /^(?:Sugars, added|Added sugars?|added[- ]sugars(?:_100g)?)$/i, unit: "g", max: 100 },
  { nutrient: "sodium", pattern: /^(?:Sodium, Na|Sodium|sodium(?:_100g)?)$/i, unit: "mg", max: 50_000 },
  { nutrient: "calories", pattern: /^(?:Energy|Calories|energy[- ]kcal(?:_100g)?)$/i, unit: "kcal", max: 1_000 },
];

/** Actual catalog measurements only. No comparison, profile attribution or safety claim. */
export function ProductNutrientSummary({ productKey, category, productName, statements = [], observations, benefits }: {
  productKey?: string;
  category?: string;
  productName?: string;
  statements?: readonly string[];
  observations?: readonly ProductNutritionalObservation[];
  benefits?: readonly ProductNutritionalBenefit[];
}) {
  const { t, i18n } = useConsumerCopy();
  if (!productKey?.trim()) return null;
  const measurements = new Map<ProductBenefitNutrient, Measurement>();
  const presentedObservations = presentProductNutritionalObservations(observations, productKey);
  const presentedBenefits = presentProductNutritionalBenefits(benefits, productKey);
  for (const { observation } of presentedObservations) {
    measurements.set(observation.nutrient, observation.measurement);
  }
  for (const { benefit } of presentedBenefits) {
    measurements.set(benefit.nutrient, benefit.comparison);
  }
  // These are the application's existing USDA/OFF source statements, not
  // free-form AI explanations. Never infer a missing number or serving basis.
  const sourced = new Map<ProductBenefitNutrient, Measurement>();
  const ambiguous = new Set<ProductBenefitNutrient>();
  for (const statement of statements) {
    const raw = statement.replace(/^Catalog nutrition \([^)]+\): /, "");
    const match = raw.match(/^([^:]+): ([+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?) (g|mg|kcal) per (100g|100ml) \((?:USDA exact record|USDA record|OFF record)\)$/i);
    if (!match) continue;
    const label = match[1].trim();
    const unit = match[3].toLowerCase() as "g" | "mg" | "kcal";
    const parser = STATEMENT_PARSERS.find(entry => entry.unit === unit && entry.pattern.test(label));
    if (!parser) continue;
    const measurement: Measurement = {
      value: Number(match[2]),
      unit: parser.unit,
      basis: match[4].toLowerCase() === "100ml" ? "per_100ml" : "per_100g",
    };
    if (!Number.isFinite(measurement.value) || measurement.value < 0 || measurement.value > parser.max) continue;
    const prior = sourced.get(parser.nutrient);
    if (prior && (prior.value !== measurement.value || prior.basis !== measurement.basis)) ambiguous.add(parser.nutrient);
    sourced.set(parser.nutrient, measurement);
  }
  for (const [nutrient, measurement] of sourced) measurements.set(nutrient, measurement);
  for (const nutrient of ambiguous) measurements.delete(nutrient);

  let visible: ProductBenefitNutrient[];
  if (category?.trim() || productName?.trim()) {
    const profile = productCategoryNutrientProfile(category, productName);
    const ordered: ProductBenefitNutrient[] = [];
    const addIfValid = (nutrient: ProductBenefitNutrient, direction?: "lower" | "higher") => {
      if (ordered.includes(nutrient) || !measurements.has(nutrient)) return;
      const m = measurements.get(nutrient)!;
      if (isTrivialNutrientForCategory(profile.kind, nutrient, m.value, direction)) return;
      ordered.push(nutrient);
    };
    for (const { benefit } of presentedBenefits) addIfValid(benefit.nutrient, benefit.direction);
    for (const { observation } of presentedObservations) addIfValid(observation.nutrient, observation.direction);
    for (const nutrient of profile.nutrients) addIfValid(nutrient);
    visible = ordered.slice(0, 3);
  } else {
    visible = (["protein", "carbs"] as const).filter(nutrient => measurements.has(nutrient));
  }

  if (!visible.length) return null;
  const locale = i18n.resolvedLanguage ?? i18n.language;
  return <ul className="my-2 space-y-1" data-testid="product-nutrient-summary">
    {visible.map(nutrient => {
      const measurement = measurements.get(nutrient)!;
      return <li key={nutrient} className="text-xs leading-snug text-white/85">
        {t("{{nutrient}}: {{amount}} {{unit}} per {{basis}}", {
          nutrient: t(PRODUCT_OBSERVATION_LABELS[nutrient]),
          amount: formatProductBenefitNumber(measurement.value, locale, measurement.unit),
          unit: measurement.unit,
          basis: t(productBenefitBasisLabel(measurement.basis)),
        })}
      </li>;
    })}
  </ul>;
}
