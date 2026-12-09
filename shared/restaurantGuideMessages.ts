const messages = {
  "en": {
    "cuisineLength": "Enter a cuisine name of at most 80 characters.",
    "selectDestination": "Please select the destination again and enter the restaurant or dining venue you want.",
    "restaurantAndCravingRequired": "Restaurant name and craving are required",
    "zipRequired": "Valid 5-digit ZIP code is required",
    "profileUnavailable": "Your current profile preferences could not be loaded. Please try again.",
    "venueCategoryUnknown": "This venue's dining category could not be identified. Enter an identifiable restaurant or dining concept, such as a burger restaurant or buffet. General Getaway advice remains available.",
    "generationFailed": "Failed to generate restaurant recommendations"
  },
  "es": {
    "cuisineLength": "Introduce un tipo de cocina de un máximo de 80 caracteres.",
    "selectDestination": "Vuelve a seleccionar el destino e introduce el restaurante o establecimiento donde deseas comer.",
    "restaurantAndCravingRequired": "Introduce el nombre del restaurante y lo que te apetece comer.",
    "zipRequired": "Introduce un código postal válido de cinco dígitos.",
    "profileUnavailable": "No se pudieron cargar las preferencias actuales de tu perfil. Vuelve a intentarlo.",
    "venueCategoryUnknown": "No se pudo identificar el tipo de cocina de este establecimiento. Introduce un restaurante o tipo de establecimiento identificable, como una hamburguesería o un bufé. Puedes seguir consultando las recomendaciones generales para tu viaje.",
    "generationFailed": "No se pudieron generar recomendaciones del restaurante."
  }
} as const;

export function getRestaurantGuideMessage(language: string, key: keyof typeof messages.en): string {
  return messages[language.split("-")[0].toLowerCase() === "es" ? "es" : "en"][key];
}
