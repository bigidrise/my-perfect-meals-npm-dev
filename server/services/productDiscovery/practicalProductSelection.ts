import type { ProductCandidate } from "../../../shared/productCandidateContract";
import type { ProductSubjectSnapshot } from "./subjectAuthority";
import { evaluateWholeFoodCandidate } from "../wholeFoodStandard";
import { resolveProductNutritionalPriorities } from "./productNutritionalPriorities";
import { compareProductNutrient, readProductNutrientMeasurement } from "./productNutritionalComparison";
import { catalogCategorySearchVocabulary } from "../../../shared/catalogFoodCategories";
import { approvedProductDiscoveryEnabled } from "../../../shared/productDiscoveryCapability";

/** Runtime-independent approval; candidate evidence and safety remain separate. */
export const practicalSelectionEnabled = approvedProductDiscoveryEnabled;

const NON_ESSENTIAL_PREP_NOTE = new RegExp(
  "^(?:" +
    "for\\s+(?:cooking|frying|deep\\s+frying|pan\\s+frying|stir\\s+frying|sauteing|saute|roasting|baking|grilling|greasing|brushing|drizzling|dusting|coating|dredging|garnish|garnishing|serving|topping|dipping|finishing|simmering|searing|basting|boiling|steaming|the\\s+\\w+)" +
    "|to\\s+(?:serve|taste|garnish|cook|fry|roast|bake|grill)" +
    "|as\\s+needed" +
    "|para\\s+(?:cocinar|freir|hornear|asar|saltear|decorar|servir|engrasar|dorar|cubrir)" +
    "|al\\s+gusto|segun\\s+sea\\s+necesario" +
    "|(?:(?:finely|coarsely|thinly|thickly|freshly|lightly|roughly|well|gently)\\s+)?(?:" +
      "divided|optional|minced|diced|chopped|sliced|grated|shredded|crushed|peeled|seeded|deseeded|pitted|cored|halved|quartered|cubed|beaten|whisked|melted|softened|chilled|cooled|warmed|thawed|defrosted|drained|rinsed|trimmed|hulled|julienned|mashed|pureed|zested|squeezed|pressed|toasted|sifted|crumbled|torn" +
      "|room\\s+temperature|at\\s+room\\s+temperature" +
      "|cut\\s+into\\b.*|broken\\s+into\\b.*" +
      "|drained\\s+and\\s+rinsed|rinsed\\s+and\\s+drained" +
      "|peeled\\s+and\\s+(?:diced|chopped|sliced|minced|grated|deveined)" +
      "|cored\\s+and\\s+(?:diced|chopped|sliced)" +
      "|seeded\\s+and\\s+(?:diced|chopped|minced|sliced)" +
      "|trimmed\\s+and\\s+(?:halved|chopped|sliced)" +
      "|dividid[oa]s?|opcional|picad[oa]s?|rallad[oa]s?|rebanad[oa]s?|cortad[oa]s?.*|derretid[oa]s?|suavizad[oa]s?|escurrid[oa]s?|enjuagad[oa]s?|escurrid[oa]s?\\s+y\\s+enjuagad[oa]s?|pelad[oa]s?|deshuesad[oa]s?|a\\s+temperatura\\s+ambiente" +
    ")" +
  ")$",
  "i",
);

/**
 * Strip nonessential recipe preparation/usage notes (e.g. "(for cooking)",
 * "(drained and rinsed)", ", finely chopped") for catalog lookup only.
 * Preserves dietary qualifiers (e.g. "(low sodium)", "(gluten-free)", "(vegan)")
 * and never alters the customer's saved shopping-list ingredient name.
 */
export function stripNonEssentialPrepNotes(query: string): string {
  const normalized = query.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  let stripped = normalized.replace(/\(([^()]+)\)/g, (full, inner: string) => {
    const cleaned = inner.replace(/\s+/g, " ").trim();
    return NON_ESSENTIAL_PREP_NOTE.test(cleaned) ? " " : full;
  });
  const commaParts = stripped.split(",");
  if (commaParts.length > 1) {
    const kept = [commaParts[0]];
    for (let i = 1; i < commaParts.length; i += 1) {
      const part = commaParts[i].replace(/\s+/g, " ").trim();
      if (part && !NON_ESSENTIAL_PREP_NOTE.test(part)) kept.push(commaParts[i]);
    }
    stripped = kept.join(",");
  }
  const result = stripped.replace(/\s+/g, " ").trim();
  return result || normalized.trim();
}

/** Search vocabulary only. Never translate or rewrite a manufacturer's evidence. */
export function catalogSearchVocabulary(query: string): string {
  const aliases: [RegExp, string][] = [
    [/\btomates? triturados? (?:en lata|enlatados?)\b/gi, "canned crushed tomatoes"],
    [/\btomates? triturados?\b/gi, "crushed tomatoes"],
    [/\b(?:frijoles|judias|alubias) negr[oa]s? (?:en lata|enlatad[oa]s?)\b/gi, "canned black beans"],
    [/\b(?:frijoles|judias|alubias) negr[oa]s\b/gi, "black beans"],
    [/\b(?:mantequilla|crema) de (?:cacahuate|cacahuete|mani)\b/gi, "peanut butter"],
    [/\baderezo (?:para|de) ensalada\b/gi, "salad dressing"],
    [/\baceite de oliva\b/gi, "olive oil"],
    [/\byogur(?:t)? griego\b/gi, "greek yogurt"],
    [/\byogur(?:t)?\b/gi, "yogurt"],
    [/\bqueso\b/gi, "cheese"],
    [/\bsalsa (?:para|de) pasta\b/gi, "pasta sauce"],
    [/\bspaghetti (?:and |with )?meatballs\b/gi, "spaghetti meatballs"],
  ];
  let text = stripNonEssentialPrepNotes(query);
  for (const [pattern, replacement] of aliases) text = text.replace(pattern, replacement);
  return catalogCategorySearchVocabulary(text);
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
  return resolveProductNutritionalPriorities(subject).map(p => ({
    target: p.nutrient, sign: p.direction === "higher" ? 1 : -1,
  }));
}

/**
 * Independent personal preference score.
 * Higher values indicate a closer match to explicit personal tastes.
 * Never establishes nutritional superiority, compatibility or safety.
 */
export function productPersonalPreferenceScore(
  candidate: ProductCandidate,
  subject: ProductSubjectSnapshot,
): number {
  const normalize = (value: string) =>
    value.normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, " ")
      .trim();

  const name = ` ${normalize(candidate.identity.name)} `;
  const hasPhrase = (phrase: string) => {
    const text = normalize(phrase);
    return !!text && name.includes(` ${text} `);
  };

  return (subject.preferences ?? []).filter(hasPhrase).length -
    (subject.dislikes ?? []).filter(hasPhrase).length;
}

/**
 * Soft grocery preference only.
 * Missing composition evidence remains neutral.
 * Never rejects a product or establishes medical suitability.
 */
export function productWholeFoodPreferenceScore(
  candidate: ProductCandidate,
): number {
  const declaration = candidate.facts.find(
    fact => fact.kind === "ingredients" &&
      fact.statement.trim() &&
      fact.provenance.identityKey === candidate.identity.key &&
      fact.provenance.exactVariantMatch &&
      fact.completeness === "complete"
  );

  if (!declaration) return 0;

  const decision = evaluateWholeFoodCandidate({
    name: candidate.identity.name,
    isPackagedProduct: true,
    ingredientLabel: [declaration.statement],
  }, {
    recommendationSurface: "grocery_product_selection",
    practicalAlternativeAvailable: false,
  });

  return decision.classification === "substitute_when_practical" ? -1 : 0;
}

/**
 * Prefer evidence relevant to established nutritional priorities.
 * Coverage measures available information, not nutritional quality.
 * Never establishes eligibility or compares preparation states.
 */
export function productNutritionalEvidenceCoverage(
  candidate: ProductCandidate,
  subject: ProductSubjectSnapshot,
): number {
  if (subject.status !== "resolved") return 0;

  return resolveProductNutritionalPriorities(subject).filter(
    priority => readProductNutrientMeasurement(candidate, priority.nutrient) !== null
  ).length;
}

/** Relative preference only; no cutoffs, health grade, eligibility or new search. */
export function compareProductOptimization(
  a: ProductCandidate, b: ProductCandidate, subject: ProductSubjectSnapshot, includePersonalTaste = true,
): number {
  let preference = 0;
  const byAuthority = new Map<number, number>();
  for (const priority of resolveProductNutritionalPriorities(subject)) {
    const comparison = compareProductNutrient(a, b, priority.nutrient);
    if (comparison) byAuthority.set(priority.authorityRank, (byAuthority.get(priority.authorityRank) ?? 0) +
      Math.sign(comparison.delta) * (priority.direction === "higher" ? -1 : 1));
  }
  for (const authority of [...byAuthority.keys()].sort((a, b) => b - a)) {
    preference = byAuthority.get(authority)!;
    if (preference) break;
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
