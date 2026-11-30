import type { ProductCandidate } from "../../../shared/productCandidateContract";
import { PRODUCT_BENEFIT_NUTRIENTS, type ProductBenefitNutrient, type ProductNutritionalBenefit } from "../../../shared/productNutritionalBenefits";
import { productNutritionIsPlausible } from "../../../shared/productNutritionIntegrity";
import { PREGNANCY_CUSTOMER_AVAILABLE } from "../../../shared/pregnancyAvailability";
import type { ProductSubjectSnapshot } from "./subjectAuthority";
import { practicalSelectionEnabled } from "./practicalProductSelection";
import { shoppingCatalogPreservesIntent } from "./shoppingCatalogIntent";

const aliases: Record<ProductBenefitNutrient, string> = {
  sodium: "sodium", saturated_fat: "saturated fat", added_sugars: "added sugars?",
  total_sugars: "total sugars?", fiber: "(?:fiber|fibre)", protein: "protein",
  fat: "(?:total fat|dietary fat|fat)", carbs: "(?:carbohydrates?|carbs?)", calories: "(?:calories|energy)",
  monounsaturated_fat: "monounsaturated fat", polyunsaturated_fat: "polyunsaturated fat",
  potassium: "potassium", phosphorus: "phosphorus", calcium: "calcium", iron: "iron",
  magnesium: "magnesium", zinc: "zinc", folate: "folate", vitamin_d: "vitamin d",
  omega3: "omega 3", ala: "ala", epa: "epa", dha: "dha",
};

/** Bounded reading of explicit directions already authorized by the envelope.
 * No condition lookup, shadow directives, inferred supplementation or new limits.
 * Ambiguous/negated or opposing directions suppress the affected nutrient.
 */
export function nutritionalBenefitPriorities(subject: ProductSubjectSnapshot) {
  const output: { nutrient: ProductBenefitNutrient; direction: "lower" | "higher"; guidance: string }[] = [];
  for (const nutrient of Object.keys(aliases) as ProductBenefitNutrient[]) {
    const directions = new Set<"lower" | "higher">();
    const evidence: string[] = [];
    let uncertain = false;
    const statements = [...(subject.shoppingGuidance ?? [])];
    if (nutrient === "carbs" && subject.dietaryIdentity.some(d => /^(?:low[ _-]?carb|keto)$/i.test(d)))
      statements.push("Lower carbohydrates (stored dietary identity).");
    for (const block of statements) {
      for (const sentence of block.split(/[.!?\n;]/)) {
        let text = sentence.toLowerCase().replace(/[-_]/g, " ");
        if (nutrient === "fat") text = text.replace(/\b(?:saturated|monounsaturated|polyunsaturated) fat\b/g, "");
        if (!new RegExp(`\\b${aliases[nutrient]}\\b`).test(text)) continue;
        if (/\b(?:not|don't|without|no need|unrestricted|depending|unless|if|may|as directed)\b/.test(text)) {
          uncertain = true; continue;
        }
        // Clause-local direction. "Reduce sodium and increase protein" must
        // not accidentally become lower protein or higher sodium.
        let inherited: ("lower" | "higher")[] = [];
        for (const clause of text.split(/\band\b|,/)) {
          const current: ("lower" | "higher")[] = [];
          if (/\b(?:lower|low|reduce|reduced|limit|restrict|minimize|moderate)\b/.test(clause)) current.push("lower");
          if (/\b(?:higher|high|increase|increased|more|prioritize)\b/.test(clause)) current.push("higher");
          if (/\b(?:but|while|whereas)\b/.test(clause)) { uncertain = true; continue; }
          if (current.length) inherited = current;
          if (!new RegExp(`\\b${aliases[nutrient]}\\b`).test(clause)) continue;
          for (const direction of inherited) { directions.add(direction); evidence.push(sentence.trim()); }
        }
      }
    }
    if (!uncertain && directions.size === 1) output.push({
      nutrient, direction: [...directions][0], guidance: [...new Set(evidence)].join("; "),
    });
  }
  return output;
}

function measurement(candidate: ProductCandidate, nutrient: ProductBenefitNutrient, basis: "per_100g" | "per_100ml") {
  const canonical = PRODUCT_BENEFIT_NUTRIENTS[nutrient];
  const units: Record<string, number> = { g: 1, mg: .001, ug: .000001 };
  const facts = candidate.facts.filter(f => f.kind === "nutrition" &&
    f.target?.match(new RegExp(`^${nutrient}_(?:g|mg|ug|kcal)_${basis}$`)));
  if (!facts.length) return null;
  const values = facts.map(f => {
    const m = f.nutritionMeasurement, p = f.provenance;
    if (!m || m.basis !== basis || !Number.isFinite(m.value) || m.value < 0 ||
        p.identityKey !== candidate.identity.key || !p.exactVariantMatch ||
        !["usda_branded", "open_food_facts", "manufacturer", "current_package_label"].includes(p.source)) return NaN;
    return canonical === "kcal" ? m.unit === "kcal" ? m.value : NaN
      : units[m.unit] ? m.value * units[m.unit] / units[canonical] : NaN;
  });
  if (values.some(v => !Number.isFinite(v) || Math.abs(v - values[0]) > 1e-6)) return null;
  return { value: values[0], facts };
}

/** Annotation only: does not change ranking, search, eligibility or saving.
 * References must be surviving same-request food-category candidates.
 */
export function buildProductNutritionalBenefits(
  candidate: ProductCandidate, references: readonly ProductCandidate[], subject: ProductSubjectSnapshot, requestedFood?: string,
): ProductNutritionalBenefit[] {
  if (!practicalSelectionEnabled() || subject.status !== "resolved" ||
      (subject.pregnancyActive && !PREGNANCY_CUSTOMER_AVAILABLE) ||
      candidate.identity.match !== "exact_variant" || !productNutritionIsPlausible(candidate.facts)) return [];
  const benefits: ProductNutritionalBenefit[] = [];
  for (const priority of nutritionalBenefitPriorities(subject)) {
    for (const reference of references) {
      if (reference.identity.key === candidate.identity.key || reference.identity.match !== "exact_variant" ||
          !productNutritionIsPlausible(reference.facts)) continue;
      if (requestedFood
        ? ![candidate, reference].every(p => shoppingCatalogPreservesIntent(requestedFood, p.identity))
        : candidate.identity.name.toLowerCase() !== reference.identity.name.toLowerCase()) continue;
      let matched = false;
      for (const basis of ["per_100g", "per_100ml"] as const) {
        const a = measurement(candidate, priority.nutrient, basis), b = measurement(reference, priority.nutrient, basis);
        if (!a || !b) continue;
        // OFF available carbohydrate and USDA carbohydrate-by-difference
        // are not interchangeable. Do not convert one definition into another.
        if (priority.nutrient === "carbs" && new Set([...a.facts, ...b.facts].map(f => f.provenance.source)).size !== 1) continue;
        const delta = priority.direction === "lower" ? b.value - a.value : a.value - b.value;
        // Display significance only, not a clinical or package-label threshold:
        // at least 10% of the larger value and a visible unit of precision.
        const unit = PRODUCT_BENEFIT_NUTRIENTS[priority.nutrient];
        const resolution = unit === "g" ? .1 : 1;
        if (delta + 1e-9 < resolution || delta / Math.max(a.value, b.value, 1e-9) < .1) continue;
        benefits.push({
          version: "product-benefit.v1", productKey: candidate.identity.key,
          nutrient: priority.nutrient, direction: priority.direction,
          priority: { subjectFingerprint: subject.fingerprint, guidance: priority.guidance },
          evidence: { factIds: a.facts.map(f => f.id), provenance: a.facts.map(f => f.provenance) },
          comparison: { productKey: reference.identity.key,
            productName: `${reference.identity.brand} ${reference.identity.name}`,
            factIds: b.facts.map(f => f.id), provenance: b.facts.map(f => f.provenance),
            basis, unit, value: a.value, referenceValue: b.value },
        });
        matched = true; break;
      }
      if (matched) break;
    }
    if (benefits.length === 2) break;
  }
  return benefits;
}
