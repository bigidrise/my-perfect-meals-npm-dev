import type { ProductCandidate } from "../../../shared/productCandidateContract";
import type { ProductSubjectSnapshot } from "./subjectAuthority";
import { evaluateWholeFoodCandidate } from "../wholeFoodStandard";

/** Assignment 2 is approved for Development review, not Production activation. */
export const practicalSelectionEnabled = () =>
  ["development", "test"].includes(process.env.NODE_ENV ?? "") && !process.env.REPLIT_DEPLOYMENT;

/** Search vocabulary only. Never translate or rewrite a manufacturer's evidence. */
export function catalogSearchVocabulary(query: string): string {
  const aliases: [RegExp, string][] = [
    [/\b(?:mantequilla|crema) de (?:cacahuate|cacahuete|mani)\b/gi, "peanut butter"],
    [/\baderezo (?:para|de) ensalada\b/gi, "salad dressing"],
    [/\baceite de oliva\b/gi, "olive oil"],
    [/\byogur(?:t)?\b/gi, "yogurt"],
    [/\bqueso\b/gi, "cheese"],
    [/\bsalsa (?:para|de) pasta\b/gi, "pasta sauce"],
  ];
  let text = query.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  for (const [pattern, replacement] of aliases) text = text.replace(pattern, replacement);
  return text;
}

/** A positive culinary contradiction, not a missing-evidence safety verdict. */
export function catalogDeclarationContradictsFood(candidate: ProductCandidate): boolean {
  const name = catalogSearchVocabulary(candidate.identity.name).toLowerCase();
  if (!/\b(?:olive|avocado|coconut|sunflower|canola) oil\b/.test(name) ||
      /\b(?:dressing|mayonnaise|mayo|sauce|spray|blend)\b/.test(name)) return false;
  const declaration = candidate.facts.find(f => f.kind === "ingredients")?.statement.toLowerCase();
  if (!declaration) return false;
  if (/\bpropellant\b/.test(declaration)) return true; // A spray is not plain cooking oil.
  const first = catalogSearchVocabulary(declaration.replace(/^ingredients?\s*:\s*/, "").split(/[,;(]/)[0]);
  // A title saying oil with water/egg/vinegar as its principal declared
  // ingredient is a materially different food. Missing evidence stays unknown.
  const namedOil = name.match(/\b(?:olive|avocado|coconut|sunflower|canola) oil\b/)![0];
  return !first.includes(namedOil) &&
    /\b(?:water|egg|eggs|vinegar|mayonnaise|mustard|soybean oil|canola oil|sunflower oil|olive oil|avocado oil|coconut oil)\b/.test(first);
}

type Direction = { target: string; sign: 1 | -1 };

/** Read established directions, never infer a restriction from a condition name. */
export function productOptimizationDirections(subject: ProductSubjectSnapshot): Direction[] {
  const guidance = subject.shoppingGuidance ?? [];
  const directions: Direction[] = [];
  for (const [nutrient, target, sign] of [
    ["sodium", "sodium", -1], ["saturated fat", "saturated_fat", -1],
    ["added sugar", "added_sugars", -1], ["fiber", "fiber", 1],
    ["protein", "protein", 1], ["fat", "fat", -1], ["(?:energy|calories)", "calories", 1],
  ] as const) {
    const desired = sign < 0 ? "lower|low|reduc\\w*|limit\\w*|moderate|minimi\\w*|avoid|no added"
      : "higher|high|increase\\w*|prioriti\\w*|more|adequate";
    if (guidance.some(block => block.split(/[.!?\n;]/).some(sentence => {
      let text = sentence.toLowerCase().replace(/[-_]/g, " ");
      if (nutrient === "fat") text = text.replace(/\bsaturated fat\b/g, "");
      if (/\b(?:do not|don't|not required|no need|unrestricted|no restriction|without restriction)\b/.test(text)) return false;
      return new RegExp(`\\b(?:${desired})\\b.{0,45}\\b${nutrient}s?\\b|\\b${nutrient}s?\\b.{0,45}\\b(?:${desired})\\b`).test(text);
    }))) directions.push({ target, sign });
  }
  if (subject.dietaryIdentity.some(d => /^(?:low[ _-]?carb|keto)$/i.test(d))) {
    directions.push({ target: "carbs", sign: -1 });
  }
  return directions;
}

function comparable(candidate: ProductCandidate, target: string, basis: "per_100g" | "per_100ml") {
  const fact = candidate.facts.find(f => f.kind === "nutrition" &&
    f.target?.startsWith(`${target}_`) && f.nutritionMeasurement?.basis === basis);
  const m = fact?.nutritionMeasurement;
  if (!m || !Number.isFinite(m.value) || m.value < 0 ||
      !(target === "calories" ? m.unit === "kcal" : ["g", "mg"].includes(m.unit))) return null;
  return m.unit === "mg" ? m.value / 1000 : m.value;
}

/** Relative preference only; no cutoffs, health grade, eligibility or new search. */
export function compareProductOptimization(
  a: ProductCandidate, b: ProductCandidate, subject: ProductSubjectSnapshot, includePersonalTaste = true,
): number {
  let preference = 0;
  for (const direction of productOptimizationDirections(subject)) {
    for (const basis of ["per_100g", "per_100ml"] as const) {
      const av = comparable(a, direction.target, basis), bv = comparable(b, direction.target, basis);
      if (av !== null && bv !== null) {
        preference += Math.sign(bv - av) * direction.sign;
        break;
      }
    }
  }
  if (preference) return preference;
  // Reuse Whole-Food classification; do not add another prohibited-food list.
  // Prefer simpler declarations within the SAME food; never ban sugar products.
  const ingredientPenalty = (candidate: ProductCandidate) => {
    const ingredients = candidate.facts.find(f => f.kind === "ingredients")?.statement.toLowerCase();
    if (!ingredients) return null;
    const wholeFood = evaluateWholeFoodCandidate({
      name: candidate.identity.name, isPackagedProduct: true, ingredientLabel: [ingredients],
    }, { recommendationSurface: "grocery_product_selection" });
    return Number(wholeFood.classification === "substitute_when_practical") +
      Number(/\b(?:sugar|cane syrup|corn syrup|glucose syrup|dextrose|molasses)\b/.test(ingredients) &&
        !/\bno added sugar\b/.test(ingredients));
  };
  const ap = ingredientPenalty(a), bp = ingredientPenalty(b);
  if (ap !== null && bp !== null) preference += Math.sign(ap - bp);
  if (preference) return preference;
  if (!includePersonalTaste) return 0;
  // Explicit personal tastes are a final soft tie-break, never a hard filter.
  const taste = (candidate: ProductCandidate) => {
    const name = ` ${candidate.identity.name.toLowerCase().replace(/[^a-z0-9]+/g, " ")} `;
    const hasPhrase = (phrase: string) => {
      const text = phrase.trim().toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
      return !!text && name.includes(` ${text} `);
    };
    return (subject.preferences ?? []).filter(hasPhrase).length -
      (subject.dislikes ?? []).filter(hasPhrase).length;
  };
  preference = taste(b) - taste(a);
  return preference;
}
