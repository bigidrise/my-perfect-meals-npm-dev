// Restaurant Guide presentation resources.
const messages = {
  "en": {
    "cuisineLength": "Enter a cuisine name of at most 80 characters.",
    "selectDestination": "Please select the destination again and enter the restaurant or dining venue you want.",
    "restaurantAndCravingRequired": "Restaurant name and craving are required",
    "zipRequired": "Valid 5-digit ZIP code is required",
    "profileUnavailable": "Your current profile preferences could not be loaded. Please try again.",
    "venueCategoryUnknown": "This venue's dining category could not be identified. Enter an identifiable restaurant or dining concept, such as a burger restaurant or buffet. General Getaway advice remains available.",
    "generationFailed": "Failed to generate restaurant recommendations",
    "cuisineMenuUnavailable": "No {{cuisine}} dishes could be verified against this menu and your dietary and clinical requirements. Choose another restaurant or change the cuisine for this request.",
    "cuisineSuggestionsUnavailable": "No {{cuisine}} recommendations could be established for this restaurant under your dietary and clinical requirements. No other cuisine was substituted. Confirm its menu or choose another restaurant.",
    "cuisineEvidenceConflict": "The restaurant listing and menu provider disagree about its cuisine. Please confirm the restaurant or choose another location; no dishes were substituted.",
    "suggestionDescription": "Suggested meal option",
    "suggestionReason": "Suggested for your request",
    "suggestionModifications": "Ask about preparation options"
  },
  "es": {
    "cuisineLength": "Introduce un tipo de cocina de un máximo de 80 caracteres.",
    "selectDestination": "Vuelve a seleccionar el destino e introduce el restaurante o establecimiento donde deseas comer.",
    "restaurantAndCravingRequired": "Introduce el nombre del restaurante y lo que te apetece comer.",
    "zipRequired": "Introduce un código postal válido de cinco dígitos.",
    "profileUnavailable": "No se pudieron cargar las preferencias actuales de tu perfil. Vuelve a intentarlo.",
    "venueCategoryUnknown": "No se pudo identificar el tipo de cocina de este establecimiento. Introduce un restaurante o tipo de establecimiento identificable, como una hamburguesería o un bufé. Puedes seguir consultando las recomendaciones generales para tu viaje.",
    "generationFailed": "No se pudieron generar recomendaciones del restaurante.",
    "cuisineMenuUnavailable": "No se pudieron verificar platos del tipo de cocina solicitado que coincidan con este menú y cumplan tus requisitos dietéticos y clínicos. Elige otro restaurante o cambia el tipo de cocina para esta solicitud.",
    "cuisineSuggestionsUnavailable": "No se pudieron establecer recomendaciones del tipo de cocina solicitado que cumplan tus requisitos dietéticos y clínicos en este restaurante. No se sustituyó por otro tipo de cocina. Confirma su menú o elige otro restaurante.",
    "cuisineEvidenceConflict": "La información del restaurante y la del proveedor del menú no coinciden en el tipo de cocina. Confirma el restaurante o elige otro establecimiento. No se sustituyó ningún plato.",
    "suggestionDescription": "Opción de comida sugerida",
    "suggestionReason": "Sugerencia para tu solicitud",
    "suggestionModifications": "Pregunta por las opciones de preparación"
  }
} as const;

export function getRestaurantGuideMessage(
  language: string,
  key: keyof typeof messages.en,
  params: { cuisine?: string } = {},
): string {
  const locale = language.split("-")[0].toLowerCase();
  const selected = Object.prototype.hasOwnProperty.call(messages, locale)
    ? messages[locale as keyof typeof messages]
    : messages.en;
  return selected[key].replace("{{cuisine}}", () => params.cuisine ?? "");
}
