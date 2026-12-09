import type { GetawayLocalizedMessage } from "./getawayAvailability";
import { validateTranslationIntegrity } from "./translationIntegrity";
import { getProtectedTranslationPolicy } from "./protectedTranslationPolicy";


// Protected presentation resources; never controls clinical enforcement.
// English source wording is authoritative until qualified review.
export const getawayProtectedEnglish = {
  "coachbubble.professional_boundary_notice": "These are suggestions to help you make an informed choice right now. If you're working with a coach, dietitian, or physician, please follow their guidance and check with them about concerns or changes to your nutrition or health plan.",
  "restaurantPortions.clinicalVerificationNotice": "Restaurant ingredients, preparation, and nutrition are not fully verified. Nutrition numbers are estimates, not proof of clinical compliance; confirm details with the restaurant.",
  "getawayAvailability.menuCandidates": "Published chain-menu candidates: {{items}}. Ingredients, clinical suitability and availability at this outlet still need confirmation.",
  "getawayAvailability.legacyMenuNotice": "Saved menu information requires confirmation. Ask the restaurant about current availability, ingredients, preparation and suitability for your dietary and clinical requirements.",
  "getaway.menu_evidence_notice": "Illustrative meal ideas — not verified menu offerings. Restaurants, dishes, ingredients, preparation, availability and nutrition have not been verified. Confirm with venue staff, especially for allergies or clinical requirements.",
  "getaway.profile_protocol_intro": "Get picks matched to your health profile, goals, and any medical protocols",
  "getawayvenuemeals.profile_evidence_intro": "Enter the restaurant or dining concept you intend to visit. Its presence and current menu are not independently verified. Your saved nutrition profile applies.",
  "getawayvenuemeals.menu_ingredient_evidence": "Menu items were found. Complete ingredients and clinical nutrient compliance remain unverified.",
  "getawayvenuemeals.cuisine_evidence": "Cuisine-based meal suggestions, not a confirmed current menu.",
  "getawayvenuemeals.nutrition_evidence_footer": "Nutrition refers to one serving; estimates are labeled on the cards. Confirm availability and preparation with the venue.",
  "restaurant.foodContextUnresolved": "Food context could not be resolved safely.",
  "restaurant.acknowledgementExpired": "This acknowledgement expired or does not match the current food request. Please review the recommendation again.",
  "restaurant.safetyInformationUnavailable": "Your active food-safety information is unavailable. Please try again.",
  "restaurant.verifiedIngredientsUnavailable": "This restaurant has no verified menu ingredients for your active food-safety restrictions. Ask the venue for complete ingredients or choose a restaurant with verified details.",
  "restaurant.recommendationsUnavailable": "Suitable meal recommendations could not be verified. Please try again or confirm ingredients with the restaurant.",
  "restaurant.menuIngredientsIncomplete": "This restaurant menu does not provide complete verified ingredients for your active food-safety restrictions. Confirm details with the venue.",
  "restaurant.unverifiedSuggestions": "Unverified suggestions, not confirmed menu items. Confirm current availability, complete ingredients, preparation and nutrition with the restaurant.",
  "restaurant.menuCompositionUnverified": "Menu items were found. Complete ingredients, preparation and clinical nutrient compliance were not verified.",
  "restaurant.alphaGalEvidenceUnavailable": "The restaurant's complete ingredients and preparation have not been verified for Alpha-gal.",
  "restaurant.processingUncertain.ai": "Processing classification is uncertain because restaurant ingredients and preparation were not verified.",
  "restaurant.processingUncertain.verifiedMenu": "Processing classification is uncertain because restaurant ingredients and preparation were not verified.",
  "restaurant.glucoseProduceAdvisory": "Restaurant ingredient details were not verified. Ask to use only your approved glucose-state fruits and vegetables, and do not assume unlisted produce is suitable.",
  "awayFromHome.disclosure.official": "Based on published nutrition. May vary by location, customization, or preparation.",
  "awayFromHome.disclosure.estimated": "Estimates are based on typical preparation and serving size.",
  "awayFromHome.disclosure.mixed": "Based on published nutrition with requested modifications applied.",
  "getaway.rejectedChoices": "No meal suggestions passed the checks for this request. {{reasons}}",
  "getaway.dietaryConflict": "A suggested food conflicts with your required dietary pattern ({{reasons}}).",
  "getaway.allergyConflict": "A suggested food contains a known allergy term ({{allergens}}).",
  "getaway.preparationConflict": "Preparation conflicts with your active rules: \"{{phrase}}\".",
  "getaway.glp1FatCeiling": "A meal's estimated fat ({{fat}} g) exceeds your active GLP-1 per-meal limit ({{limit}} g).",
  "wholeFood.clearProductPattern": "A clearly ultra-processed product pattern was identified and a stronger practical alternative should be used.",
  "wholeFood.industrialAdditives": "Multiple industrial additive markers suggest an ultra-processed formulation.",
  "wholeFood.undocumentedPurpose": "A processed nutrition product was identified without a documented matching need.",
  "wholeFood.packagedProductPattern": "A packaged or ultra-processed product pattern was identified and a stronger practical alternative should be used.",
  "wholeFood.preserveDishIdentity": "Preserve the dish identity and required nutrition purpose while using a stronger practical form.",
  "getaway.alphaGalIngredientEvidence": "Ingredient details are required to verify this food against the active Alpha-gal allergy.",
  "getaway.pregnancyIngredientEvidence": "Ingredient details are required to verify pregnancy food safety.",
  "getaway.pregnancyPause": "My Perfect Pregnancy — Coming Soon in Clinical. Existing Pregnancy settings are preserved. Daily calorie and macro targets are not pregnancy-adjusted. Breastfeeding/postpartum-specific automated guidance is paused; follow your healthcare provider's advice.",
  "thyroid.hardBlock": "Hard block: {{label}}",
  "thyroid.pseudoscience": "Pseudoscientific claim detected: {{label}}",
  "thyroid.iodineSupplement": "Iodine supplement (kelp/seaweed supplement)",
  "thyroid.alcohol": "Alcohol",
  "thyroid.energyDrink": "Energy drink",
  "thyroid.sodaEnergyDrink": "Soda / energy drink",
  "thyroid.deepFried": "Deep fried preparation",
  "thyroid.fastFood": "Fast food",
  "thyroid.detoxClaim": "'thyroid detox' claim",
  "thyroid.cleanseClaim": "'thyroid cleanse' claim",
  "thyroid.healClaim": "'heal your thyroid' claim",
  "thyroid.reverseHashimotoClaim": "'reverse Hashimoto's' claim",
  "thyroid.boostClaim": "'boost your thyroid' claim",
  "thyroid.cureClaim": "'cure thyroid' claim",
  "thyroid.healingProtocolClaim": "'thyroid healing protocol' claim",
  "thyroid.fixClaim": "'fix your thyroid' claim",
  "thyroid.naturalTreatmentClaim": "'naturally treat thyroid' claim",
  "thyroid.superfoodClaim": "'thyroid superfood' wellness trope",
  "getaway.ingredientCaution": "Full restaurant ingredients are unverified. These are practical dining suggestions, not confirmation of Anti-Inflammatory compliance. Ask about preparation, sauces and substitutions.",
  "getaway.processingUncertain": "Processing classification is uncertain because venue ingredients and preparation were not verified.",
  "getaway.nutritionUnavailable": "Nutrition guidance is temporarily unavailable. Please try again.",
  "getaway.safetyUnavailable": "Your food safety information could not be verified. No food was generated; please retry.",
  "getaway.clinicalUnavailable": "Clinical guidance temporarily unavailable. Please try again.",
  "getaway.glp1TargetsUnavailable": "GLP-1 clinical targets temporarily unavailable. Please try again.",
  "getaway.restaurantCompositionEstimated": "Menu availability, complete ingredients, preparation, and nutrition were not verified. Nutrition numbers are estimates; confirm details with the restaurant.",
  "getaway.restaurantCompositionUnverified": "Menu items were found, but complete ingredients, preparation, and clinical nutrient compliance were not verified. Confirm details with the restaurant."
} as const;

export type GetawayProtectedMessageKey = keyof typeof getawayProtectedEnglish;

export interface ApprovedGetawayTranslation {
  sourceText: string;
  translation: string;
  reviewer: string;
  reviewedAt: string;
}

// Pending translations must not be added to this runtime catalog.
export const getawayApprovedTranslations: Readonly<Record<string,
  Readonly<Partial<Record<GetawayProtectedMessageKey, ApprovedGetawayTranslation>>>
>> = {
  es: {
    "getaway.menu_evidence_notice": {
      sourceText: getawayProtectedEnglish["getaway.menu_evidence_notice"],
      translation: "Ideas de comidas orientativas, no platos de un menú verificado. No se han verificado los restaurantes, los platos, los ingredientes, la preparación, la disponibilidad ni la información nutricional. Confírmalo con el personal del establecimiento, especialmente si tienes alergias o requisitos clínicos.",
      reviewer: "AI-assisted linguistic assessment (founder wording accepted)",
      reviewedAt: "2026-12-09T16:46:06.591Z",
    },
    "getaway.profile_protocol_intro": {
      sourceText: getawayProtectedEnglish["getaway.profile_protocol_intro"],
      translation: "Recibe opciones adaptadas a tu perfil de salud, tus objetivos y los protocolos médicos que sigas",
      reviewer: "AI-assisted linguistic assessment (founder wording accepted)",
      reviewedAt: "2026-12-09T17:03:21.433Z",
    },
    "getawayvenuemeals.profile_evidence_intro": {
      sourceText: getawayProtectedEnglish["getawayvenuemeals.profile_evidence_intro"],
      translation: "Introduce el restaurante o tipo de establecimiento que piensas visitar. Su presencia y su menú actual no se han verificado de forma independiente. Se aplica tu perfil de nutrición guardado.",
      reviewer: "AI-assisted linguistic assessment (founder wording accepted)",
      reviewedAt: "2026-12-09T17:03:21.433Z",
    },
    "getawayvenuemeals.menu_ingredient_evidence": {
      sourceText: getawayProtectedEnglish["getawayvenuemeals.menu_ingredient_evidence"],
      translation: "Se encontraron platos del menú. Los ingredientes completos y el cumplimiento de los requisitos clínicos de nutrientes siguen sin verificarse.",
      reviewer: "AI-assisted linguistic assessment (founder wording accepted)",
      reviewedAt: "2026-12-09T17:03:21.433Z",
    },
    "getawayvenuemeals.cuisine_evidence": {
      sourceText: getawayProtectedEnglish["getawayvenuemeals.cuisine_evidence"],
      translation: "Sugerencias de comidas basadas en el tipo de cocina, no en un menú actual confirmado.",
      reviewer: "AI-assisted linguistic assessment (founder wording accepted)",
      reviewedAt: "2026-12-09T17:03:21.433Z",
    },
    "getawayvenuemeals.nutrition_evidence_footer": {
      sourceText: getawayProtectedEnglish["getawayvenuemeals.nutrition_evidence_footer"],
      translation: "La información nutricional corresponde a una porción; las estimaciones se indican en las tarjetas. Confirma la disponibilidad y la preparación con el establecimiento.",
      reviewer: "AI-assisted linguistic assessment (founder wording accepted)",
      reviewedAt: "2026-12-09T17:03:21.433Z",
    },
    "awayFromHome.disclosure.official": {
      sourceText: getawayProtectedEnglish["awayFromHome.disclosure.official"],
      translation: "Basado en información nutricional publicada. Puede variar según el establecimiento, la personalización o la preparación.",
      reviewer: "AI-assisted linguistic assessment (founder wording accepted)",
      reviewedAt: "2026-12-09T17:15:21.314Z",
    },
    "awayFromHome.disclosure.estimated": {
      sourceText: getawayProtectedEnglish["awayFromHome.disclosure.estimated"],
      translation: "Las estimaciones se basan en la preparación habitual y el tamaño de la porción.",
      reviewer: "AI-assisted linguistic assessment (founder wording accepted)",
      reviewedAt: "2026-12-09T17:15:21.314Z",
    },
    "awayFromHome.disclosure.mixed": {
      sourceText: getawayProtectedEnglish["awayFromHome.disclosure.mixed"],
      translation: "Basado en información nutricional publicada, con las modificaciones solicitadas.",
      reviewer: "AI-assisted linguistic assessment (founder wording accepted)",
      reviewedAt: "2026-12-09T17:15:21.314Z",
    },
    "getaway.ingredientCaution": {
      sourceText: getawayProtectedEnglish["getaway.ingredientCaution"],
      translation: "No se ha verificado la lista completa de ingredientes del restaurante. Estas son sugerencias prácticas para comer fuera, no una confirmación de que cumplan con el protocolo antiinflamatorio. Pregunta por la preparación, las salsas y las sustituciones.",
      reviewer: "AI-assisted linguistic assessment (founder wording accepted)",
      reviewedAt: "2026-12-09T17:15:21.314Z",
    },
    "getaway.processingUncertain": {
      sourceText: getawayProtectedEnglish["getaway.processingUncertain"],
      translation: "La clasificación del grado de procesamiento es incierta porque no se han verificado los ingredientes ni la preparación en el establecimiento.",
      reviewer: "AI-assisted linguistic assessment (founder wording accepted)",
      reviewedAt: "2026-12-09T17:15:21.314Z",
    },
    "getaway.nutritionUnavailable": {
      sourceText: getawayProtectedEnglish["getaway.nutritionUnavailable"],
      translation: "La orientación nutricional no está disponible temporalmente. Vuelve a intentarlo.",
      reviewer: "AI-assisted linguistic assessment (founder wording accepted)",
      reviewedAt: "2026-12-09T17:15:21.314Z",
    },
    "getaway.safetyUnavailable": {
      sourceText: getawayProtectedEnglish["getaway.safetyUnavailable"],
      translation: "No se pudo verificar tu información de seguridad alimentaria. No se generaron recomendaciones de alimentos. Vuelve a intentarlo.",
      reviewer: "AI-assisted linguistic assessment (founder wording accepted)",
      reviewedAt: "2026-12-09T17:15:21.314Z",
    },
    "getaway.clinicalUnavailable": {
      sourceText: getawayProtectedEnglish["getaway.clinicalUnavailable"],
      translation: "La orientación clínica no está disponible temporalmente. Vuelve a intentarlo.",
      reviewer: "AI-assisted linguistic assessment (founder wording accepted)",
      reviewedAt: "2026-12-09T17:15:21.314Z",
    },
    "getaway.glp1TargetsUnavailable": {
      sourceText: getawayProtectedEnglish["getaway.glp1TargetsUnavailable"],
      translation: "Los objetivos clínicos de GLP-1 no están disponibles temporalmente. Vuelve a intentarlo.",
      reviewer: "AI-assisted linguistic assessment (founder wording accepted)",
      reviewedAt: "2026-12-09T17:15:21.314Z",
    },
    "getaway.restaurantCompositionEstimated": {
      sourceText: getawayProtectedEnglish["getaway.restaurantCompositionEstimated"],
      translation: "No se han verificado la disponibilidad del menú, todos los ingredientes, la preparación ni la información nutricional. Los valores nutricionales son estimaciones; confirma los detalles con el restaurante.",
      reviewer: "AI-assisted linguistic assessment (founder wording accepted)",
      reviewedAt: "2026-12-09T17:15:21.314Z",
    },
    "getaway.restaurantCompositionUnverified": {
      sourceText: getawayProtectedEnglish["getaway.restaurantCompositionUnverified"],
      translation: "Se encontraron platos del menú, pero no se han verificado todos los ingredientes, la preparación ni el cumplimiento de los requisitos clínicos de nutrientes. Confirma los detalles con el restaurante.",
      reviewer: "AI-assisted linguistic assessment (founder wording accepted)",
      reviewedAt: "2026-12-09T17:15:21.314Z",
    },
    "restaurantPortions.clinicalVerificationNotice": {
      sourceText: getawayProtectedEnglish["restaurantPortions.clinicalVerificationNotice"],
      translation: "Los ingredientes, la preparación y la información nutricional del restaurante no se han verificado por completo. Los valores nutricionales son estimaciones y no demuestran el cumplimiento de los requisitos clínicos; confirma los detalles con el restaurante.",
      reviewer: "AI-assisted linguistic assessment (founder wording accepted)",
      reviewedAt: "2026-12-09T17:15:21.314Z",
    },
    "getawayAvailability.menuCandidates": {
      sourceText: getawayProtectedEnglish["getawayAvailability.menuCandidates"],
      translation: "Posibles opciones del menú publicado de la cadena: {{items}}. Aún deben confirmarse los ingredientes, la idoneidad clínica y la disponibilidad en este establecimiento.",
      reviewer: "AI-assisted linguistic assessment (founder wording accepted)",
      reviewedAt: "2026-12-09T17:15:21.314Z",
    },
    "getawayAvailability.legacyMenuNotice": {
      sourceText: getawayProtectedEnglish["getawayAvailability.legacyMenuNotice"],
      translation: "La información guardada del menú requiere confirmación. Consulta con el restaurante sobre la disponibilidad actual, los ingredientes, la preparación y la idoneidad para tus requisitos alimentarios y clínicos.",
      reviewer: "AI-assisted linguistic assessment (founder wording accepted)",
      reviewedAt: "2026-12-09T17:15:21.314Z",
    },
    "restaurant.foodContextUnresolved": {
      sourceText: getawayProtectedEnglish["restaurant.foodContextUnresolved"],
      translation: "No se pudo determinar de forma segura el contexto alimentario.",
      reviewer: "AI-assisted linguistic assessment (founder wording accepted)",
      reviewedAt: "2026-12-09T17:15:21.314Z",
    },
    "restaurant.acknowledgementExpired": {
      sourceText: getawayProtectedEnglish["restaurant.acknowledgementExpired"],
      translation: "Esta confirmación ha caducado o no corresponde a la solicitud alimentaria actual. Vuelve a revisar la recomendación.",
      reviewer: "AI-assisted linguistic assessment (founder wording accepted)",
      reviewedAt: "2026-12-09T17:15:21.314Z",
    },
    "restaurant.safetyInformationUnavailable": {
      sourceText: getawayProtectedEnglish["restaurant.safetyInformationUnavailable"],
      translation: "La información sobre tus requisitos activos de seguridad alimentaria no está disponible. Vuelve a intentarlo.",
      reviewer: "AI-assisted linguistic assessment (founder wording accepted)",
      reviewedAt: "2026-12-09T17:15:21.314Z",
    },
    "restaurant.recommendationsUnavailable": {
      sourceText: getawayProtectedEnglish["restaurant.recommendationsUnavailable"],
      translation: "No se pudieron verificar recomendaciones de comidas adecuadas. Vuelve a intentarlo o confirma los ingredientes con el restaurante.",
      reviewer: "AI-assisted linguistic assessment (founder wording accepted)",
      reviewedAt: "2026-12-09T17:15:21.314Z",
    },
    "restaurant.unverifiedSuggestions": {
      sourceText: getawayProtectedEnglish["restaurant.unverifiedSuggestions"],
      translation: "Sugerencias no verificadas, no platos confirmados del menú. Confirma con el restaurante la disponibilidad actual, todos los ingredientes, la preparación y la información nutricional.",
      reviewer: "AI-assisted linguistic assessment (founder wording accepted)",
      reviewedAt: "2026-12-09T17:15:21.314Z",
    },
    "restaurant.menuCompositionUnverified": {
      sourceText: getawayProtectedEnglish["restaurant.menuCompositionUnverified"],
      translation: "Se encontraron platos del menú. No se verificaron todos los ingredientes, la preparación ni el cumplimiento de los requisitos clínicos de nutrientes.",
      reviewer: "AI-assisted linguistic assessment (founder wording accepted)",
      reviewedAt: "2026-12-09T17:15:21.314Z",
    },
    "getaway.rejectedChoices": {
      sourceText: getawayProtectedEnglish["getaway.rejectedChoices"],
      translation: "Ninguna sugerencia de comida superó las comprobaciones de esta solicitud. {{reasons}}",
      reviewer: "AI-assisted linguistic assessment (founder wording accepted)",
      reviewedAt: "2026-12-09T17:15:21.314Z",
    },
    "restaurant.processingUncertain.ai": {
      sourceText: getawayProtectedEnglish["restaurant.processingUncertain.ai"],
      translation: "La clasificación del grado de procesamiento es incierta porque no se verificaron los ingredientes ni la preparación del restaurante.",
      reviewer: "AI-assisted linguistic assessment (founder wording accepted)",
      reviewedAt: "2026-12-09T17:15:21.314Z",
    },
    "restaurant.processingUncertain.verifiedMenu": {
      sourceText: getawayProtectedEnglish["restaurant.processingUncertain.verifiedMenu"],
      translation: "La clasificación del grado de procesamiento es incierta porque no se verificaron los ingredientes ni la preparación del restaurante.",
      reviewer: "AI-assisted linguistic assessment (founder wording accepted)",
      reviewedAt: "2026-12-09T17:15:21.314Z",
    },
    "wholeFood.clearProductPattern": {
      sourceText: getawayProtectedEnglish["wholeFood.clearProductPattern"],
      translation: "Se identificó un patrón claramente asociado a productos ultraprocesados y se debería utilizar una alternativa práctica nutricionalmente más adecuada.",
      reviewer: "AI-assisted linguistic assessment (founder wording accepted)",
      reviewedAt: "2026-12-09T17:15:21.314Z",
    },
    "wholeFood.industrialAdditives": {
      sourceText: getawayProtectedEnglish["wholeFood.industrialAdditives"],
      translation: "Varios indicadores de aditivos industriales sugieren una formulación ultraprocesada.",
      reviewer: "AI-assisted linguistic assessment (founder wording accepted)",
      reviewedAt: "2026-12-09T17:15:21.314Z",
    },
    "wholeFood.undocumentedPurpose": {
      sourceText: getawayProtectedEnglish["wholeFood.undocumentedPurpose"],
      translation: "Se identificó un producto nutricional procesado sin una necesidad correspondiente documentada.",
      reviewer: "AI-assisted linguistic assessment (founder wording accepted)",
      reviewedAt: "2026-12-09T17:15:21.314Z",
    },
    "wholeFood.packagedProductPattern": {
      sourceText: getawayProtectedEnglish["wholeFood.packagedProductPattern"],
      translation: "Se identificó un patrón asociado a productos envasados o ultraprocesados y se debería utilizar una alternativa práctica nutricionalmente más adecuada.",
      reviewer: "AI-assisted linguistic assessment (founder wording accepted)",
      reviewedAt: "2026-12-09T17:15:21.314Z",
    },
    "wholeFood.preserveDishIdentity": {
      sourceText: getawayProtectedEnglish["wholeFood.preserveDishIdentity"],
      translation: "Conserva la identidad del plato y su finalidad nutricional requerida utilizando una alternativa práctica nutricionalmente más adecuada.",
      reviewer: "AI-assisted linguistic assessment (founder wording accepted)",
      reviewedAt: "2026-12-09T17:15:21.314Z",
    },
  },
};


type ProtectedCatalog = typeof getawayApprovedTranslations;

function hasOwn(object: object, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(object, key);
}

export function resolveGetawayLocalizedMessage(
  language: string,
  message: GetawayLocalizedMessage,
  fallbackReason: string,
  catalog: ProtectedCatalog = getawayApprovedTranslations,
): string {
  const locale = language.split("-")[0].toLowerCase();

  if (locale === "en" || !hasOwn(catalog, locale)) {
    return fallbackReason;
  }

  const entries = catalog[locale];

  function approvedText(key: string): string | undefined {
    if (!hasOwn(getawayProtectedEnglish, key) || !hasOwn(entries, key)) {
      return undefined;
    }

    const typedKey = key as GetawayProtectedMessageKey;
    const entry = entries[typedKey];

    if (
      !entry ||
      entry.sourceText !== getawayProtectedEnglish[typedKey] ||
      !entry.translation.trim() ||
      !validateTranslationIntegrity({
        sourceText: getawayProtectedEnglish[typedKey],
        recordedSourceText: entry.sourceText,
        translation: entry.translation,
        protectedTokens: getProtectedTranslationPolicy(
          typedKey,
          getawayProtectedEnglish[typedKey],
        ).protectedTokens,
      }).valid ||
      !entry.reviewer.trim() ||
      !entry.reviewedAt.trim()
    ) {
      return undefined;
    }

    return entry.translation;
  }

  const template = approvedText(message.key);
  if (!template) return fallbackReason;

  const params = { ...message.params };
  let guidance = "";

  if (hasOwn(params, "labelKey")) {
    if (typeof params.labelKey !== "string") return fallbackReason;
    const label = approvedText(params.labelKey);
    if (!label || /\{\{|\}\}/.test(label)) return fallbackReason;
    params.label = label;
    delete params.labelKey;
  }

  if (hasOwn(params, "guidanceKey")) {
    if (typeof params.guidanceKey !== "string") return fallbackReason;
    const resolved = approvedText(params.guidanceKey);
    if (!resolved || /\{\{|\}\}/.test(resolved)) return fallbackReason;
    guidance = resolved;
    delete params.guidanceKey;
  }

  let missingParameter = false;

  const rendered = template.replace(
    /\{\{([a-zA-Z][a-zA-Z0-9_]*)\}\}/g,
    (placeholder, name: string) => {
      if (!hasOwn(params, name)) {
        missingParameter = true;
        return placeholder;
      }
      const value = params[name];
      if (
        !(typeof value === "string" && value.trim().length > 0) &&
        !(typeof value === "number" && Number.isFinite(value))
      ) {
        missingParameter = true;
        return placeholder;
      }
      return String(value);
    },
  );

  const result = guidance ? `${rendered.trim()} ${guidance.trim()}` : rendered;

  if (
    missingParameter ||
    !result.trim() ||
    /\{\{|\}\}/.test(result) ||
    /\b(?:getaway|wholeFood|thyroid|awayFromHome|restaurant|getawayvenuemeals|coachbubble|restaurantPortions|getawayAvailability)\.[a-zA-Z][a-zA-Z0-9_]*/.test(result)
  ) {
    return fallbackReason;
  }

  return result;
}
