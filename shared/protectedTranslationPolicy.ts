import type { TranslationRisk } from "./translationIntegrity";

export interface ProtectedTranslationPolicy {
  readonly risk: TranslationRisk;
  readonly sourceText: string;
  readonly protectedTokens: readonly string[];
}

/**
 * Authoritative translation review requirements.
 *
 * Classification belongs to the message owner, not the
 * translation verification record.
 *
 * Unclassified messages retain the highest review requirement.
 * This policy does not modify clinical enforcement.
 */
const policies: Readonly<Record<string, ProtectedTranslationPolicy>> = {
  "getaway.menu_evidence_notice": {
    risk: "evidence",
    sourceText: "Illustrative meal ideas — not verified menu offerings. Restaurants, dishes, ingredients, preparation, availability and nutrition have not been verified. Confirm with venue staff, especially for allergies or clinical requirements.",
    protectedTokens: [],
  },
  "getaway.ingredientCaution": {
    risk: "evidence",
    sourceText: "Full restaurant ingredients are unverified. These are practical dining suggestions, not confirmation of Anti-Inflammatory compliance. Ask about preparation, sauces and substitutions.",
    protectedTokens: [],
  },
};

export function getProtectedTranslationPolicy(
  messageKey: string,
  sourceText: string,
): ProtectedTranslationPolicy {
  const policy = Object.prototype.hasOwnProperty.call(
    policies,
    messageKey,
  ) ? policies[messageKey] : undefined;

  if (policy && policy.sourceText === sourceText) {
    return policy;
  }

  return {
    risk: "clinical_boundary",
    sourceText,
    protectedTokens: [],
  };
}
