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
  // Group A: Founder-accepted Getaways informational & evidence disclosures
  "getaway.menu_evidence_notice": {
    risk: "evidence",
    sourceText: "Illustrative meal ideas — not verified menu offerings. Restaurants, dishes, ingredients, preparation, availability and nutrition have not been verified. Confirm with venue staff, especially for allergies or clinical requirements.",
    protectedTokens: [],
  },
  "getaway.profile_protocol_intro": {
    risk: "informational",
    sourceText: "Get picks matched to your health profile, goals, and any medical protocols",
    protectedTokens: [],
  },
  "getawayvenuemeals.profile_evidence_intro": {
    risk: "evidence",
    sourceText: "Enter the restaurant or dining concept you intend to visit. Its presence and current menu are not independently verified. Your saved nutrition profile applies.",
    protectedTokens: [],
  },
  "getawayvenuemeals.menu_ingredient_evidence": {
    risk: "evidence",
    sourceText: "Menu items were found. Complete ingredients and clinical nutrient compliance remain unverified.",
    protectedTokens: [],
  },
  "getawayvenuemeals.cuisine_evidence": {
    risk: "evidence",
    sourceText: "Cuisine-based meal suggestions, not a confirmed current menu.",
    protectedTokens: [],
  },
  "getawayvenuemeals.nutrition_evidence_footer": {
    risk: "evidence",
    sourceText: "Nutrition refers to one serving; estimates are labeled on the cards. Confirm availability and preparation with the venue.",
    protectedTokens: [],
  },

  // Group B: Eligible Getaways & shared away-from-home informational & evidence disclosures
  "getaway.ingredientCaution": {
    risk: "evidence",
    sourceText: "Full restaurant ingredients are unverified. These are practical dining suggestions, not confirmation of Anti-Inflammatory compliance. Ask about preparation, sauces and substitutions.",
    protectedTokens: [],
  },
  "awayFromHome.disclosure.official": {
    risk: "evidence",
    sourceText: "Based on published nutrition. May vary by location, customization, or preparation.",
    protectedTokens: [],
  },
  "awayFromHome.disclosure.estimated": {
    risk: "evidence",
    sourceText: "Estimates are based on typical preparation and serving size.",
    protectedTokens: [],
  },
  "awayFromHome.disclosure.mixed": {
    risk: "evidence",
    sourceText: "Based on published nutrition with requested modifications applied.",
    protectedTokens: [],
  },
  "getaway.processingUncertain": {
    risk: "evidence",
    sourceText: "Processing classification is uncertain because venue ingredients and preparation were not verified.",
    protectedTokens: [],
  },
  "getaway.nutritionUnavailable": {
    risk: "informational",
    sourceText: "Nutrition guidance is temporarily unavailable. Please try again.",
    protectedTokens: [],
  },
  "getaway.safetyUnavailable": {
    risk: "informational",
    sourceText: "Your food safety information could not be verified. No food was generated; please retry.",
    protectedTokens: [],
  },
  "getaway.clinicalUnavailable": {
    risk: "informational",
    sourceText: "Clinical guidance temporarily unavailable. Please try again.",
    protectedTokens: [],
  },
  "getaway.glp1TargetsUnavailable": {
    risk: "informational",
    sourceText: "GLP-1 clinical targets temporarily unavailable. Please try again.",
    protectedTokens: [],
  },
  "getaway.restaurantCompositionEstimated": {
    risk: "evidence",
    sourceText: "Menu availability, complete ingredients, preparation, and nutrition were not verified. Nutrition numbers are estimates; confirm details with the restaurant.",
    protectedTokens: [],
  },
  "getaway.restaurantCompositionUnverified": {
    risk: "evidence",
    sourceText: "Menu items were found, but complete ingredients, preparation, and clinical nutrient compliance were not verified. Confirm details with the restaurant.",
    protectedTokens: [],
  },
  "restaurantPortions.clinicalVerificationNotice": {
    risk: "evidence",
    sourceText: "Restaurant ingredients, preparation, and nutrition are not fully verified. Nutrition numbers are estimates, not proof of clinical compliance; confirm details with the restaurant.",
    protectedTokens: [],
  },
  "getawayAvailability.menuCandidates": {
    risk: "evidence",
    sourceText: "Published chain-menu candidates: {{items}}. Ingredients, clinical suitability and availability at this outlet still need confirmation.",
    protectedTokens: [],
  },
  "getawayAvailability.legacyMenuNotice": {
    risk: "evidence",
    sourceText: "Saved menu information requires confirmation. Ask the restaurant about current availability, ingredients, preparation and suitability for your dietary and clinical requirements.",
    protectedTokens: [],
  },
  "restaurant.foodContextUnresolved": {
    risk: "informational",
    sourceText: "Food context could not be resolved safely.",
    protectedTokens: [],
  },
  "restaurant.acknowledgementExpired": {
    risk: "informational",
    sourceText: "This acknowledgement expired or does not match the current food request. Please review the recommendation again.",
    protectedTokens: [],
  },
  "restaurant.safetyInformationUnavailable": {
    risk: "informational",
    sourceText: "Your active food-safety information is unavailable. Please try again.",
    protectedTokens: [],
  },
  "restaurant.recommendationsUnavailable": {
    risk: "evidence",
    sourceText: "Suitable meal recommendations could not be verified. Please try again or confirm ingredients with the restaurant.",
    protectedTokens: [],
  },
  "restaurant.unverifiedSuggestions": {
    risk: "evidence",
    sourceText: "Unverified suggestions, not confirmed menu items. Confirm current availability, complete ingredients, preparation and nutrition with the restaurant.",
    protectedTokens: [],
  },
  "restaurant.menuCompositionUnverified": {
    risk: "evidence",
    sourceText: "Menu items were found. Complete ingredients, preparation and clinical nutrient compliance were not verified.",
    protectedTokens: [],
  },
  "restaurant.processingUncertain.ai": {
    risk: "evidence",
    sourceText: "Processing classification is uncertain because restaurant ingredients and preparation were not verified.",
    protectedTokens: [],
  },
  "restaurant.processingUncertain.verifiedMenu": {
    risk: "evidence",
    sourceText: "Processing classification is uncertain because restaurant ingredients and preparation were not verified.",
    protectedTokens: [],
  },
  "getaway.rejectedChoices": {
    risk: "informational",
    sourceText: "No meal suggestions passed the checks for this request. {{reasons}}",
    protectedTokens: [],
  },
  "wholeFood.clearProductPattern": {
    risk: "informational",
    sourceText: "A clearly ultra-processed product pattern was identified and a stronger practical alternative should be used.",
    protectedTokens: [],
  },
  "wholeFood.industrialAdditives": {
    risk: "informational",
    sourceText: "Multiple industrial additive markers suggest an ultra-processed formulation.",
    protectedTokens: [],
  },
  "wholeFood.undocumentedPurpose": {
    risk: "informational",
    sourceText: "A processed nutrition product was identified without a documented matching need.",
    protectedTokens: [],
  },
  "wholeFood.packagedProductPattern": {
    risk: "informational",
    sourceText: "A packaged or ultra-processed product pattern was identified and a stronger practical alternative should be used.",
    protectedTokens: [],
  },
  "wholeFood.preserveDishIdentity": {
    risk: "informational",
    sourceText: "Preserve the dish identity and required nutrition purpose while using a stronger practical form.",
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
