import { createHash } from "node:crypto";
import type { ProductCandidate, ProductSearchIntent } from "../../../shared/productCandidateContract";
import type { ProductScanResearch } from "../../../shared/productScanResearch";
import type { ProductNutritionalBenefit } from "../../../shared/productNutritionalBenefits";
import { PRODUCT_BENEFIT_NUTRIENTS } from "../../../shared/productNutritionalBenefits";
import { compareProductNutrient, readProductNutrientMeasurement } from "./productNutritionalComparison";
import { resolveProductNutritionalPriorities } from "./productNutritionalPriorities";
import type { ProductSubjectSnapshot } from "./subjectAuthority";

export interface ProductScanDiscovery {
  research: ProductScanResearch;
  reference?: ProductCandidate;
}

export function sufficientScannedNutrition(reference: ProductCandidate | undefined): boolean {
  return !!reference && (["calories", "protein", "carbs", "fat", "sodium"] as const)
    .every(nutrient => !!readProductNutrientMeasurement(reference, nutrient));
}

const normalize = (value: string) => value.toLowerCase().normalize("NFKD")
  .replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim();

export function authorizedScanSubstitutions(research: ProductScanResearch, subject: ProductSubjectSnapshot) {
  const restrictions = [...subject.allergies, ...subject.dietaryIdentity, ...subject.explicitAvoidances].map(normalize);
  return research.alternatives.filter(option => {
    const label = normalize(option.substitutionFor);
    return label && restrictions.some(restriction => restriction === label);
  });
}

export function productScanSearchIntent(research: ProductScanResearch, subject: ProductSubjectSnapshot): ProductSearchIntent {
  const substitutions = authorizedScanSubstitutions(research, subject);
  const categories = substitutions.length ? substitutions : [
    { category: research.category, substitutionFor: "" },
    ...research.alternatives.filter(option => !option.substitutionFor.trim()),
  ];
  return {
    requestedFood: research.category, purpose: research.purpose,
    searchCategories: [...new Set(categories.map(option => option.category))].slice(0, 3).map(category => ({
      category, preservesPurpose: true, adaptationReasonRequirementIds: [],
    })),
  };
}

/** Conservative form equivalence; neither a culinary hint nor equal units
 * alone permits comparing dried/prepared foods. Unknown state means no claim. */
export function scanComparisonFormMatches(candidate: ProductCandidate, research: ProductScanResearch) {
  const title = normalize(`${candidate.identity.name} ${candidate.identity.category ?? ""}`);
  const states = candidate.facts.flatMap(fact => fact.nutritionMeasurement?.preparationState
    ? [fact.nutritionMeasurement.preparationState] : []);
  if (research.form === "unknown" || states.includes("unknown")) return false;
  if (states.includes("as_prepared") && research.form !== "as_prepared") return false;
  if (/\b(dry|dried|dehydrated|powder|powdered|concentrate|concentrated)\b/.test(title))
    return research.form === "dry";
  if (research.form === "dry") return false;
  if (research.form === "as_prepared") return states.includes("as_prepared");
  if (research.form === "liquid") return !/\b(cream|creamer|condensed|evaporated|sauce|dessert|ice cream)\b/.test(title);
  return /\b(canned|ready to eat|prepared|sauce|yogurt|cheese|burger|patties|patty)\b/.test(title);
}

/** Compare only to the scanned package, never to an arbitrary catalog peer. */
export function buildProductScanBenefits(candidate: ProductCandidate, reference: ProductCandidate | undefined,
  research: ProductScanResearch, subject: ProductSubjectSnapshot): ProductNutritionalBenefit[] {
  if (!reference || subject.status !== "resolved" || !scanComparisonFormMatches(reference, research) ||
    !scanComparisonFormMatches(candidate, research)) return [];
  const result: ProductNutritionalBenefit[] = [];
  for (const priority of resolveProductNutritionalPriorities(subject)) {
    const comparison = compareProductNutrient(candidate, reference, priority.nutrient);
    if (!comparison || comparison.delta * (priority.direction === "higher" ? 1 : -1) <= 0) continue;
    result.push({
      version: "product-benefit.v1", productKey: candidate.identity.key,
      nutrient: priority.nutrient, direction: priority.direction,
      priority: { subjectFingerprint: subject.fingerprint, guidance: priority.guidance, origins: priority.origins },
      evidence: { factIds: comparison.left.facts.map(fact => fact.id), provenance: comparison.left.facts.map(fact => fact.provenance) },
      comparison: {
        productKey: reference.identity.key, productName: reference.identity.name,
        factIds: comparison.right.facts.map(fact => fact.id), provenance: comparison.right.facts.map(fact => fact.provenance),
        basis: comparison.basis, unit: comparison.unit, value: comparison.left.value, referenceValue: comparison.right.value,
      },
    });
    if (result.length === 2) break;
  }
  return result;
}

const rowNames: Record<string, RegExp> = {
  calories: /calor|energ/i, protein: /protein|prote[ií]na/i, carbs: /carbohydrat|carbohidrat/i,
  fat: /(?:total\s*)?fat|grasa/i, saturated_fat: /saturat|saturad/i,
  sodium: /sodium|sodio/i, added_sugars: /added.*sugar|az[uú]cares.*a[nñ]adid/i,
  total_sugars: /sugar|az[uú]car/i, fiber: /fib(?:er|re|ra)/i,
};
const numbers = (text: string) => (text.match(/\d+(?:[.,]\d+)?/g) ?? []).map(value => Number(value.replace(",", ".")));

/** OCR transcription is a captured-package reference, not catalog eligibility.
 * Values must occur in the supplied panel text and their own nutrient row.
 * Serving normalization requires an explicit mass/volume on that same panel. */
export function scannedNutritionReference(productName: string, ingredients: string[], panel: unknown,
  confidence: string, observedAt: string, suppliedLabelText?: string): ProductCandidate | undefined {
  if (confidence !== "high" || !productName.trim()) return;
  const captureKey = `scan-label:${createHash("sha256").update(JSON.stringify([productName, ingredients, panel, observedAt])).digest("hex")}`;
  const captureProvenance = { source: "current_package_label" as const, sourceRecordId: captureKey, observedAt,
    identityKey: captureKey, exactVariantMatch: true, captureConfidence: "high" as const, labelCompletenessConfirmed: false };
  const ingredientReference: ProductCandidate = {
    identity: { key: captureKey, name: productName, brand: "", variant: productName, match: "exact_variant", provenance: captureProvenance },
    facts: [{ id: `${captureKey}:ingredients`, kind: "ingredients", statement: ingredients.join(", "),
      completeness: "partial", provenance: captureProvenance }],
  };
  if (!panel || typeof panel !== "object") return ingredientReference;
  const input = panel as Record<string, any>;
  if (typeof input.text !== "string" || input.text.length > 6000 || !Array.isArray(input.rows)) return ingredientReference;
  if (suppliedLabelText !== undefined && !suppliedLabelText.includes(input.text)) return ingredientReference;
  const basis = input.basis;
  if (!["per_100g", "per_100ml", "per_serving"].includes(basis)) return ingredientReference;
  const serving = input.serving;
  const servingValid = serving && Number.isFinite(serving.value) && serving.value > 0 &&
    ["g", "ml"].includes(serving.unit) && typeof serving.text === "string" &&
    input.text.includes(serving.text) && numbers(serving.text).includes(serving.value) &&
    new RegExp(`(?:^|[^a-z])${serving.unit}\\b`, "i").test(serving.text);
  if (basis === "per_serving" && !servingValid) return ingredientReference;
  // A basis is evidence too; never trust an unanchored per-100 assertion.
  if (basis !== "per_serving" && !new RegExp(`100\\s*${basis === "per_100g" ? "g" : "ml"}\\b`, "i").test(input.text)) return ingredientReference;
  const key = `scan-label:${createHash("sha256").update(JSON.stringify([productName, input.text, observedAt])).digest("hex")}`;
  const provenance = { source: "current_package_label" as const, sourceRecordId: key, observedAt,
    identityKey: key, exactVariantMatch: true, captureConfidence: "high" as const, labelCompletenessConfirmed: false };
  const facts: ProductCandidate["facts"][number][] = [];
  const seen = new Set<string>();
  for (const row of input.rows.slice(0, 20)) {
    if (!row || !rowNames[row.nutrient] || typeof row.text !== "string" ||
      !input.text.includes(row.text) || !rowNames[row.nutrient].test(row.text) ||
      !Number.isFinite(row.value) || row.value < 0 || !numbers(row.text).includes(row.value) ||
      row.unit !== PRODUCT_BENEFIT_NUTRIENTS[row.nutrient as keyof typeof PRODUCT_BENEFIT_NUTRIENTS] ||
      (row.unit !== "kcal" && !new RegExp(`(?:^|[^a-z])${row.unit}\\b`, "i").test(row.text)) ||
      (row.nutrient === "fat" && /saturat|saturad/i.test(row.text)) ||
      (row.nutrient === "total_sugars" && /added|a[nñ]adid/i.test(row.text))) continue;
    const normalizedBasis = basis === "per_serving" ? (serving.unit === "ml" ? "per_100ml" : "per_100g") : basis;
    const value = basis === "per_serving" ? row.value * 100 / serving.value : row.value;
    const target = `${row.nutrient}_${row.unit}_${normalizedBasis}`;
    // Contradictory rows remain separate so the shared comparator rejects them.
    const identity = `${target}:${value}`;
    if (seen.has(identity)) continue;
    seen.add(identity);
    facts.push({ id: `${key}:${facts.length}`, kind: "nutrition", target, statement: row.text,
      completeness: "partial", provenance,
      nutritionMeasurement: { value, unit: row.unit, basis: normalizedBasis,
        preparationState: input.preparationState === "as_prepared" ? "as_prepared" : "as_sold",
        preparationStatement: input.text } });
  }
  if (!facts.length) return ingredientReference;
  return {
    identity: { key, name: productName, brand: "", variant: productName, match: "exact_variant", provenance },
    facts: [...facts, { id: `${key}:ingredients`, kind: "ingredients", statement: ingredients.join(", "),
      completeness: "partial", provenance }],
  };
}
