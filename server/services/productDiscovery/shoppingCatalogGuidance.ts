import type { ProductCandidate, ProductEligibilityDecision } from "../../../shared/productCandidateContract";
import { canonicalShoppingIngredient, type ShoppingCatalogDecision, type ShoppingIngredientRequest } from "../../../shared/shoppingProductSelection";
import type { ProductSubjectSnapshot } from "./subjectAuthority";
import { isGLP1CompositionSensitiveCheese } from "../../../shared/glp1CheesePolicy";

/** Presentation only: these flags never award eligibility or alter catalog ranking. */
export function shoppingCatalogPresentation(
  candidate: ProductCandidate,
  decision: ProductEligibilityDecision,
  selection: ShoppingCatalogDecision,
  input: ShoppingIngredientRequest,
  unresolvedMandatoryCount = 0,
): { shoppingDisplay: "selectable" | "label_review" | "hidden"; shoppingCaution: string; mandatorySafetyUnresolved: boolean } {
  if (decision.status === "rejected" || decision.reasons.some(reason => reason.code === "hard_conflict")) {
    return { shoppingDisplay: "hidden", shoppingCaution: "", mandatorySafetyUnresolved: true };
  }
  if (decision.status === "eligible" && selection.eligible) {
    return { shoppingDisplay: "selectable", shoppingCaution: "Check the current package for ingredient or allergen changes.", mandatorySafetyUnresolved: false };
  }
  // Reuse the existing catalog's minimum useful information, without inventing
  // a nutritional threshold or treating a marketing claim as compatibility.
  if (!candidate.identity.name.trim() || !candidate.identity.brand.trim() ||
      !["ingredients", "nutrition"].every(kind =>
        candidate.facts.some(fact => fact.kind === kind && fact.statement.trim()))) {
    return { shoppingDisplay: "hidden", shoppingCaution: "", mandatorySafetyUnresolved: true };
  }
  const explicit = canonicalShoppingIngredient(input).requirements.filter(r => r.origin !== "profile_guidance");
  const hasUnresolvedMandatorySafety =
    unresolvedMandatoryCount > 0 ||
    decision.reasons.some(reason =>
      Boolean(reason.requirementId) ||
      reason.code === "context_unavailable" ||
      reason.code === "policy_unavailable" ||
      reason.code === "assessment_missing"
    );
  return {
    shoppingDisplay: "label_review",
    mandatorySafetyUnresolved: hasUnresolvedMandatorySafety || explicit.length > 0,
    shoppingCaution: explicit.length
      ? `The requested ${explicit.map(r => r.value).join(", ")} requirement hasn't been verified. Check the current label.`
      : hasUnresolvedMandatorySafety
        ? "Required safety or dietary checks aren't confirmed. Check the current label."
        : "Some catalog details are incomplete. Check the current label.",
  };
}

/** Read existing directions, not condition labels. Never derives a numeric limit. */
function hasReductionGuidance(guidance: readonly string[], nutrient: string): boolean {
  return guidance.some(block => block.split(/[.!?\n;]/).some(sentence => {
    const words = sentence.toLowerCase().replace(/[-_]/g, " ");
    if (!words.includes(nutrient)) return false;
    if (new RegExp(`(?:no|without)\\s+${nutrient}\\s+(?:limit|restriction)|${nutrient}\\s+(?:is\\s+)?unrestricted|(?:do not|don't)\\s+(?:reduce|restrict|limit)\\s+${nutrient}`).test(words)) return false;
    return new RegExp(`(?:lower|low|reduc\\w*|restrict\\w*|limit\\w*|minimi\\w*|moderate)\\b.{0,60}\\b${nutrient}\\b|\\b${nutrient}\\b.{0,60}\\b(?:reduc\\w*|restrict\\w*|limit\\w*|moderation)\\b`).test(words);
  }));
}

/** One generic shopping tip from the already-resolved profile or explicit request. */
export function shoppingCatalogTip(input: ShoppingIngredientRequest, subject: ProductSubjectSnapshot): string {
  const ingredient = canonicalShoppingIngredient(input);
  if (subject.status === "resolved" && subject.glp1Active &&
      isGLP1CompositionSensitiveCheese(ingredient.originalName)) {
    return "Keep the recipe's cheese type and measured amount. Compare label fat and protein at that amount within the whole meal; a low-fat claim isn't clearance. Missing amounts or label facts remain unverified.";
  }
  const explicit = ingredient.requirements.filter(r => r.origin !== "profile_guidance");
  const requestsLowerSodium = explicit.some(r =>
    /^(?:low sodium|reduced sodium|no added salt|sodium free|salt free)$/i.test(r.value.trim().replace(/[-_]/g, " ")));
  if (requestsLowerSodium) {
    return "Compare sodium across lower-sodium varieties using the same serving size; the front-label claim alone isn't enough.";
  }
  const guidance = subject.status === "resolved" ? subject.shoppingGuidance ?? [] : [];
  const sodium = hasReductionGuidance(guidance, "sodium");
  const saturatedFat = hasReductionGuidance(guidance, "saturated fat") ||
    explicit.some(r => /^(?:low|lower|reduced) saturated fat$/i.test(r.value.trim().replace(/[-_]/g, " ")));
  if (sodium && saturatedFat) return "Compare sodium and saturated fat using the same serving size.";
  if (sodium) return "Compare sodium using the same serving size.";
  if (saturatedFat) return "Compare saturated fat using the same serving size.";
  return `For ${ingredient.originalName}, compare ingredient lists and nutrition using the same serving size. Check the current allergen statement.`;
}
