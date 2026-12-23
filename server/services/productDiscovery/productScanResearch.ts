import { createHash } from "node:crypto";
import type { ProductCandidate, ProductSearchIntent } from "../../../shared/productCandidateContract";
import { parseProductScanGradeEvidence, type ProductScanResearch } from "../../../shared/productScanResearch";
import type { ProductNutritionalBenefit } from "../../../shared/productNutritionalBenefits";
import { PRODUCT_BENEFIT_NUTRIENTS } from "../../../shared/productNutritionalBenefits";
import { compareProductNutrient, readProductNutrientMeasurement } from "./productNutritionalComparison";
import { resolveProductNutritionalPriorities } from "./productNutritionalPriorities";
import type { ProductSubjectSnapshot } from "./subjectAuthority";

export interface ProductScanDiscovery {
  research: ProductScanResearch;
  reference?: ProductCandidate;
}
/** Server-owned current-profile checks; never supplied by a browser or a model. */
export type ProductScanRequirementCheck = (candidate: ProductCandidate) => {
  knownConflict: string | null;
  missingEvidence?: string;
};

export function sufficientScannedNutrition(reference: ProductCandidate | undefined, evidence?: unknown): boolean {
  if (!reference) return false;
  // A contradiction is not repaired by citing a different, valid measurement.
  const measured = reference.facts.filter(fact => fact.kind === "nutrition" && fact.nutritionMeasurement);
  if (measured.some(fact => {
    const nutrient = Object.keys(PRODUCT_BENEFIT_NUTRIENTS).find(key => fact.target?.startsWith(`${key}_${PRODUCT_BENEFIT_NUTRIENTS[key as keyof typeof PRODUCT_BENEFIT_NUTRIENTS]}_`));
    return nutrient && !readProductNutrientMeasurement(reference, nutrient as keyof typeof PRODUCT_BENEFIT_NUTRIENTS);
  })) return false;
  const basis = parseProductScanGradeEvidence(evidence);
  if (basis) {
    const declaration = normalize(reference.facts.filter(fact => fact.kind === "ingredients").map(fact => fact.statement).join(", "));
    if (basis.ingredients.some(ingredient => !` ${declaration} `.includes(` ${normalize(ingredient)} `))) return false;
    if (basis.basis === "ingredients") return basis.ingredients.length > 0 && basis.nutrients.length === 0;
    return basis.nutrients.length > 0 && basis.nutrients.every(nutrient => !!readProductNutrientMeasurement(reference, nutrient));
  }
  if (evidence !== undefined) return false;
  // Backward-compatible complete-panel evidence for already generated scans.
  return (["calories", "protein", "carbs", "fat", "sodium"] as const)
    .every(nutrient => !!readProductNutrientMeasurement(reference, nutrient));
}

export function productScanSearchPaths(research: ProductScanResearch, subject: ProductSubjectSnapshot) {
  const active = [...subject.allergies, ...subject.dietaryIdentity, ...subject.explicitAvoidances].map(normalize);
  const allowed = (restriction: string) => !restriction.trim() || active.includes(normalize(restriction));
  const primary = productScanSearchIntent(research, subject).searchCategories;
  const paths = [
    ...primary.map(item => ({ stage: "category", category: item.category })),
    ...(research.searchPaths ?? []).filter(path => allowed(path.substitutionFor))
      .map(path => ({ stage: path.stage, category: path.category })),
    ...research.alternatives.filter(path => allowed(path.substitutionFor))
      .map(path => ({ stage: path.substitutionFor ? "substitute" : "variant", category: path.category })),
  ];
  const seen = new Set<string>();
  return paths.filter(path => {
    const key = normalize(path.category);
    if (seen.has(key)) return false;
    seen.add(key); return true;
  }).slice(0, 6).map(path => ({
    ...path, intent: { requestedFood: research.category, purpose: research.purpose,
      searchCategories: [{ category: path.category, preservesPurpose: true, adaptationReasonRequirementIds: [] }] } satisfies ProductSearchIntent,
  }));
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

/** Reject explicit culinary-form contradictions even when no numeric comparison
 * is requested. Unknown form remains reviewable, never comparative evidence. */
export function scanAlternativeFormCompatible(candidate: ProductCandidate, research: ProductScanResearch) {
  const title = normalize(`${candidate.identity.name} ${candidate.identity.category ?? ""}`);
  if (research.form === "unknown") return true;
  const dry = /\b(dry|dried|dehydrated|powder|powdered|concentrate|concentrated)\b/.test(title);
  if (dry && research.form !== "dry") return false;
  if (research.form === "dry" && /\b(canned|prepared|ready to eat)\b/.test(title)) return false;
  if (research.form === "liquid" && research.purpose === "drink" &&
      /\b(cream|creamer|condensed|evaporated|sauce|dessert|ice cream)\b/.test(title)) return false;
  return true;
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
  fat: /(?:total\s*)?fat|grasa|total lipid/i, saturated_fat: /saturat|saturad/i,
  sodium: /sodium|sodio/i, added_sugars: /added.*sugar|az[uú]cares.*a[nñ]adid/i,
  total_sugars: /sugar|az[uú]car/i, fiber: /fib(?:er|re|ra)/i,
};
const numbers = (text: string) => (text.match(/\d+(?:[.,]\d+)?/g) ?? []).map(value => Number(value.replace(",", ".")));

/** Literal text extraction, not food-knowledge estimation. Require a printed
 * basis or an explicit Nutrition Facts serving mass/volume. */
export function nutritionPanelFromText(text: string): unknown {
  if (/\b(?:per|por)\s*100\s*g\b/i.test(text) && /\b(?:per|por)\s*100\s*ml\b/i.test(text)) return;
  const per100 = text.match(/\b(?:per|por)\s*100\s*(ml|g)\b/i);
  const servingMatch = text.match(/(?:serving size|tama[nñ]o de (?:la )?porci[oó]n|porci[oó]n)[^\n]*?(\d+(?:[.,]\d+)?)\s*(ml|g)\b/i);
  if (!per100 && (!servingMatch || !/nutrition facts|nutrition information|informaci[oó]n nutricional/i.test(text))) return;
  const rows: { nutrient: string; value: number; unit: string; text: string }[] = [];
  for (const line of text.split(/[\n;]/)) {
    for (const [nutrient, name] of Object.entries(rowNames)) {
      if (!name.test(line) || (nutrient === "fat" && /saturat|saturad/i.test(line)) ||
          (nutrient === "total_sugars" && /added|a[nñ]adid/i.test(line))) continue;
      const match = line.match(new RegExp(`(?:${name.source})[^\\d\\n]*?(\\d+(?:[.,]\\d+)?)\\s*(kcal|mg|g)?\\b`, "i"));
      if (!match) continue;
      const unit = match[2]?.toLowerCase() ?? (nutrient === "calories" ? "kcal" : "");
      if (nutrient === "calories" && !match[2] && !/calor/i.test(line)) continue;
      if (!unit) continue;
      rows.push({ nutrient, value: Number(match[1].replace(",", ".")), unit, text: line });
    }
  }
  return {
    text, rows, basis: per100 ? (per100[1].toLowerCase() === "ml" ? "per_100ml" : "per_100g") : "per_serving",
    serving: servingMatch ? { value: Number(servingMatch[1].replace(",", ".")),
      unit: servingMatch[2].toLowerCase(), text: servingMatch[0] } : undefined,
    preparationState: /as prepared|preparad[oa]/i.test(text) ? "as_prepared" : "as_sold",
  };
}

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
  const labelText = suppliedLabelText ?? input.text;
  const containsText = (part: string) => labelText.toLowerCase().replace(/\s+/g, " ")
    .includes(part.toLowerCase().replace(/\s+/g, " "));
  const basis = input.basis;
  if (!["per_100g", "per_100ml", "per_serving"].includes(basis)) return ingredientReference;
  const serving = input.serving;
  const servingValid = serving && Number.isFinite(serving.value) && serving.value > 0 &&
    ["g", "ml"].includes(serving.unit) && typeof serving.text === "string" &&
    containsText(serving.text) && numbers(serving.text).includes(serving.value) &&
    new RegExp(`(?:^|[^a-z])${serving.unit}\\b`, "i").test(serving.text);
  if (basis === "per_serving" && !servingValid) return ingredientReference;
  // A basis is evidence too; never trust an unanchored per-100 assertion.
  if (basis !== "per_serving" && !new RegExp(`100\\s*${basis === "per_100g" ? "g" : "ml"}\\b`, "i").test(labelText)) return ingredientReference;
  const key = `scan-label:${createHash("sha256").update(JSON.stringify([productName, input.text, observedAt])).digest("hex")}`;
  const provenance = { source: "current_package_label" as const, sourceRecordId: key, observedAt,
    identityKey: key, exactVariantMatch: true, captureConfidence: "high" as const, labelCompletenessConfirmed: false };
  const facts: ProductCandidate["facts"][number][] = [];
  const seen = new Set<string>();
  for (const row of input.rows.slice(0, 20)) {
    if (!row || !rowNames[row.nutrient] || typeof row.text !== "string" ||
      !containsText(row.text) || !rowNames[row.nutrient].test(row.text) ||
      !Number.isFinite(row.value) || row.value < 0 || !numbers(row.text).includes(row.value) ||
      numbers(row.text.replace(/\b(?:per|por)\s*100\s*(?:ml|g)\b/gi, ""))[0] !== row.value ||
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
        preparationStatement: labelText } });
  }
  if (!facts.length) return ingredientReference;
  return {
    identity: { key, name: productName, brand: "", variant: productName, match: "exact_variant", provenance },
    facts: [...facts, { id: `${key}:ingredients`, kind: "ingredients", statement: ingredients.join(", "),
      completeness: "partial", provenance }],
  };
}
