import type { TranslationRisk, TranslationTier } from "./translationIntegrity";

export interface ProtectedTranslationPolicyDefinition {
  readonly risk: TranslationRisk;
  readonly tier: TranslationTier;
  readonly sourceText: string;
  readonly protectedTokens: readonly string[];
  readonly glossaryTerms?: readonly string[];
  readonly productionHumanReviewRequired: boolean;
}

export interface ProtectedTranslationPolicy extends ProtectedTranslationPolicyDefinition {
  readonly registered: boolean;
}

const t1 = (
  risk: "informational" | "evidence",
  sourceText: string,
  opts: { protectedTokens?: readonly string[]; glossaryTerms?: readonly string[] } = {},
): ProtectedTranslationPolicyDefinition => ({
  risk,
  tier: "tier_1_informational_evidence",
  sourceText,
  protectedTokens: opts.protectedTokens ?? [],
  glossaryTerms: opts.glossaryTerms,
  productionHumanReviewRequired: false,
});

const t2 = (
  sourceText: string,
  opts: { protectedTokens?: readonly string[]; glossaryTerms?: readonly string[] } = {},
): ProtectedTranslationPolicyDefinition => ({
  risk: "safety_warning",
  tier: "tier_2_safety_outcomes_thresholds",
  sourceText,
  protectedTokens: opts.protectedTokens ?? [],
  glossaryTerms: opts.glossaryTerms,
  productionHumanReviewRequired: true,
});

const t3 = (
  sourceText: string,
  opts: { protectedTokens?: readonly string[]; glossaryTerms?: readonly string[] } = {},
): ProtectedTranslationPolicyDefinition => ({
  risk: "clinical_boundary",
  tier: "tier_3_care_boundary_legal",
  sourceText,
  protectedTokens: opts.protectedTokens ?? [],
  glossaryTerms: opts.glossaryTerms,
  productionHumanReviewRequired: true,
});

/**
 * Authoritative platform-wide three-tier protected translation policy registry.
 *
 * Classification belongs to the message owner, not the translation record.
 * Unregistered, unknown, or source-modified messages ALWAYS fail closed to
 * Tier 3 (clinical_boundary, registered: false), requiring clinical_linguistic_reviewer.
 * This policy never modifies clinical enforcement, thresholds, or physician authority.
 */
const policies: Record<string, ProtectedTranslationPolicyDefinition> = {
  // Tier 1: Informational & Evidence Disclosures (34 Getaways / Away-From-Home keys)
  "getaway.menu_evidence_notice": t1("evidence", "Illustrative meal ideas — not verified menu offerings. Restaurants, dishes, ingredients, preparation, availability and nutrition have not been verified. Confirm with venue staff, especially for allergies or clinical requirements.", { glossaryTerms: ["allergy"] }),
  "getaway.profile_protocol_intro": t1("informational", "Get picks matched to your health profile, goals, and any medical protocols"),
  "getawayvenuemeals.profile_evidence_intro": t1("evidence", "Enter the restaurant or dining concept you intend to visit. Its presence and current menu are not independently verified. Your saved nutrition profile applies."),
  "getawayvenuemeals.menu_ingredient_evidence": t1("evidence", "Menu items were found. Complete ingredients and clinical nutrient compliance remain unverified."),
  "getawayvenuemeals.cuisine_evidence": t1("evidence", "Cuisine-based meal suggestions, not a confirmed current menu."),
  "getawayvenuemeals.nutrition_evidence_footer": t1("evidence", "Nutrition refers to one serving; estimates are labeled on the cards. Confirm availability and preparation with the venue."),
  "getaway.ingredientCaution": t1("evidence", "Full restaurant ingredients are unverified. These are practical dining suggestions, not confirmation of Anti-Inflammatory compliance. Ask about preparation, sauces and substitutions.", { glossaryTerms: ["anti_inflammatory"] }),
  "awayFromHome.disclosure.official": t1("evidence", "Based on published nutrition. May vary by location, customization, or preparation."),
  "awayFromHome.disclosure.estimated": t1("evidence", "Estimates are based on typical preparation and serving size."),
  "awayFromHome.disclosure.mixed": t1("evidence", "Based on published nutrition with requested modifications applied."),
  "getaway.processingUncertain": t1("evidence", "Processing classification is uncertain because venue ingredients and preparation were not verified."),
  "getaway.nutritionUnavailable": t1("informational", "Nutrition guidance is temporarily unavailable. Please try again."),
  "getaway.safetyUnavailable": t1("informational", "Your food safety information could not be verified. No food was generated; please retry."),
  "getaway.clinicalUnavailable": t1("informational", "Clinical guidance temporarily unavailable. Please try again."),
  "getaway.glp1TargetsUnavailable": t1("informational", "GLP-1 clinical targets temporarily unavailable. Please try again.", { glossaryTerms: ["glp1"] }),
  "getaway.restaurantCompositionEstimated": t1("evidence", "Menu availability, complete ingredients, preparation, and nutrition were not verified. Nutrition numbers are estimates; confirm details with the restaurant."),
  "getaway.restaurantCompositionUnverified": t1("evidence", "Menu items were found, but complete ingredients, preparation, and clinical nutrient compliance were not verified. Confirm details with the restaurant."),
  "restaurantPortions.clinicalVerificationNotice": t1("evidence", "Restaurant ingredients, preparation, and nutrition are not fully verified. Nutrition numbers are estimates, not proof of clinical compliance; confirm details with the restaurant."),
  "getawayAvailability.menuCandidates": t1("evidence", "Published chain-menu candidates: {{items}}. Ingredients, clinical suitability and availability at this outlet still need confirmation."),
  "getawayAvailability.legacyMenuNotice": t1("evidence", "Saved menu information requires confirmation. Ask the restaurant about current availability, ingredients, preparation and suitability for your dietary and clinical requirements."),
  "restaurant.foodContextUnresolved": t1("informational", "Food context could not be resolved safely."),
  "restaurant.acknowledgementExpired": t1("informational", "This acknowledgement expired or does not match the current food request. Please review the recommendation again."),
  "restaurant.safetyInformationUnavailable": t1("informational", "Your active food-safety information is unavailable. Please try again."),
  "restaurant.recommendationsUnavailable": t1("evidence", "Suitable meal recommendations could not be verified. Please try again or confirm ingredients with the restaurant."),
  "restaurant.unverifiedSuggestions": t1("evidence", "Unverified suggestions, not confirmed menu items. Confirm current availability, complete ingredients, preparation and nutrition with the restaurant."),
  "restaurant.menuCompositionUnverified": t1("evidence", "Menu items were found. Complete ingredients, preparation and clinical nutrient compliance were not verified."),
  "restaurant.processingUncertain.ai": t1("evidence", "Processing classification is uncertain because restaurant ingredients and preparation were not verified."),
  "restaurant.processingUncertain.verifiedMenu": t1("evidence", "Processing classification is uncertain because restaurant ingredients and preparation were not verified."),
  "getaway.rejectedChoices": t1("informational", "No meal suggestions passed the checks for this request. {{reasons}}"),
  "wholeFood.clearProductPattern": t1("informational", "A clearly ultra-processed product pattern was identified and a stronger practical alternative should be used."),
  "wholeFood.industrialAdditives": t1("informational", "Multiple industrial additive markers suggest an ultra-processed formulation."),
  "wholeFood.undocumentedPurpose": t1("informational", "A processed nutrition product was identified without a documented matching need."),
  "wholeFood.packagedProductPattern": t1("informational", "A packaged or ultra-processed product pattern was identified and a stronger practical alternative should be used."),
  "wholeFood.preserveDishIdentity": t1("informational", "Preserve the dish identity and required nutrition purpose while using a stronger practical form."),

  // Tier 2: Pre-Authored Safety Outcomes, Restrictions & Thresholds (29 keys)
  "getaway.dietaryConflict": t2("A suggested food conflicts with your required dietary pattern ({{reasons}})."),
  "getaway.allergyConflict": t2("A suggested food contains a known allergy term ({{allergens}}).", { glossaryTerms: ["allergy"] }),
  "getaway.preparationConflict": t2("Preparation conflicts with your active rules: \"{{phrase}}\"."),
  "getaway.glp1FatCeiling": t2("A meal's estimated fat ({{fat}} g) exceeds your active GLP-1 per-meal limit ({{limit}} g).", { protectedTokens: ["g"], glossaryTerms: ["glp1"] }),
  "getaway.alphaGalIngredientEvidence": t2("Ingredient details are required to verify this food against the active Alpha-gal allergy.", { glossaryTerms: ["alpha_gal", "allergy"] }),
  "getaway.pregnancyIngredientEvidence": t2("Ingredient details are required to verify pregnancy food safety.", { glossaryTerms: ["pregnancy"] }),
  "restaurant.verifiedIngredientsUnavailable": t2("This restaurant has no verified menu ingredients for your active food-safety restrictions. Ask the venue for complete ingredients or choose a restaurant with verified details."),
  "restaurant.menuIngredientsIncomplete": t2("This restaurant menu does not provide complete verified ingredients for your active food-safety restrictions. Confirm details with the venue."),
  "restaurant.alphaGalEvidenceUnavailable": t2("The restaurant's complete ingredients and preparation have not been verified for Alpha-gal.", { glossaryTerms: ["alpha_gal"] }),
  "restaurant.glucoseProduceAdvisory": t2("Restaurant ingredient details were not verified. Ask to use only your approved glucose-state fruits and vegetables, and do not assume unlisted produce is suitable.", { glossaryTerms: ["glucose"] }),
  "thyroid.hardBlock": t2("Hard block: {{label}}"),
  "thyroid.pseudoscience": t2("Pseudoscientific claim detected: {{label}}"),
  "thyroid.iodineSupplement": t2("Iodine supplement (kelp/seaweed supplement)"),
  "thyroid.alcohol": t2("Alcohol"),
  "thyroid.energyDrink": t2("Energy drink"),
  "thyroid.sodaEnergyDrink": t2("Soda / energy drink"),
  "thyroid.deepFried": t2("Deep fried preparation"),
  "thyroid.fastFood": t2("Fast food"),
  "thyroid.detoxClaim": t2("'thyroid detox' claim", { glossaryTerms: ["thyroid"] }),
  "thyroid.cleanseClaim": t2("'thyroid cleanse' claim", { glossaryTerms: ["thyroid"] }),
  "thyroid.healClaim": t2("'heal your thyroid' claim", { glossaryTerms: ["thyroid"] }),
  "thyroid.reverseHashimotoClaim": t2("'reverse Hashimoto's' claim", { glossaryTerms: ["hashimoto"] }),
  "thyroid.boostClaim": t2("'boost your thyroid' claim", { glossaryTerms: ["thyroid"] }),
  "thyroid.cureClaim": t2("'cure thyroid' claim", { glossaryTerms: ["thyroid"] }),
  "thyroid.healingProtocolClaim": t2("'thyroid healing protocol' claim", { glossaryTerms: ["thyroid"] }),
  "thyroid.fixClaim": t2("'fix your thyroid' claim", { glossaryTerms: ["thyroid"] }),
  "thyroid.naturalTreatmentClaim": t2("'naturally treat thyroid' claim", { glossaryTerms: ["thyroid"] }),
  "thyroid.superfoodClaim": t2("'thyroid superfood' wellness trope", { glossaryTerms: ["thyroid"] }),

  // Tier 3: Care-Boundary & Legal/Medical Scope Disclaimers (2 registered keys)
  "coachbubble.professional_boundary_notice": t3("These are suggestions to help you make an informed choice right now. If you're working with a coach, dietitian, or physician, please follow their guidance and check with them about concerns or changes to your nutrition or health plan."),
  "getaway.pregnancyPause": t3("My Perfect Pregnancy — Coming Soon in Clinical. Existing Pregnancy settings are preserved. Daily calorie and macro targets are not pregnancy-adjusted. Breastfeeding/postpartum-specific automated guidance is paused; follow your healthcare provider's advice.", { glossaryTerms: ["my_perfect_pregnancy", "clinical_brand", "pregnancy"] }),
};

/**
 * Allows any feature domain to register its authoritative protected translation
 * policies into the shared platform registry without creating a new engine.
 * Existing keys cannot be silently overwritten with a different definition.
 */
export function registerProtectedTranslationPolicies(
  domainPolicies: Readonly<Record<string, ProtectedTranslationPolicyDefinition>>,
): void {
  for (const [key, def] of Object.entries(domainPolicies)) {
    if (Object.prototype.hasOwnProperty.call(policies, key)) {
      const existing = policies[key];
      if (
        existing.sourceText !== def.sourceText ||
        existing.risk !== def.risk ||
        existing.tier !== def.tier
      ) {
        throw new Error(
          `Protected translation policy conflict for key "${key}".`,
        );
      }
      continue;
    }
    policies[key] = def;
  }
}

export function listRegisteredProtectedTranslationPolicies(): Readonly<
  Record<string, ProtectedTranslationPolicyDefinition>
> {
  return { ...policies };
}

export function getProtectedTranslationPolicy(
  messageKey: string,
  sourceText: string,
): ProtectedTranslationPolicy {
  const policy = Object.prototype.hasOwnProperty.call(
    policies,
    messageKey,
  ) ? policies[messageKey] : undefined;

  if (policy && policy.sourceText === sourceText) {
    return { ...policy, registered: true };
  }

  return {
    risk: "clinical_boundary",
    tier: "tier_3_care_boundary_legal",
    sourceText,
    protectedTokens: [],
    productionHumanReviewRequired: true,
    registered: false,
  };
}
