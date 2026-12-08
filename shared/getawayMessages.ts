// Getaway presentation messages, independent of recommendation enforcement.
// Additional languages belong in this resource, not in route conditionals.
const messages = {
  en: {
    venueQueryRequired: "q is required",
    venueDiscoveryFailed: "Failed to discover venue",
    messageRequired: "message is required",
    generationFailed: "Failed to generate getaway guidance",
    processingUncertain: "Processing classification is uncertain because venue ingredients and preparation were not verified.",
    responseParseFailed: "Failed to parse AI response",
    noSuggestions: "The food guidance service returned no meal suggestions. Please try again or refine your request.",
  },
  es: {
    venueQueryRequired: "Introduce un destino para buscar.",
    venueDiscoveryFailed: "No se pudo encontrar el destino.",
    messageRequired: "Introduce una solicitud.",
    generationFailed: "No se pudieron generar recomendaciones para tu viaje.",
    processingUncertain: "La clasificación del grado de procesamiento es incierta porque no se han verificado los ingredientes ni la preparación en el establecimiento.",
    responseParseFailed: "No se pudo procesar la respuesta del servicio.",
    noSuggestions: "El servicio de orientación alimentaria no devolvió sugerencias de comidas. Vuelve a intentarlo o ajusta tu solicitud.",
  },
} as const;

export type GetawayMessageKey = keyof typeof messages.en;

export function getGetawayMessage(
  language: string,
  key: GetawayMessageKey,
): string {
  const locale = language.split("-")[0].toLowerCase();
  const catalog = Object.prototype.hasOwnProperty.call(messages, locale)
    ? messages[locale as keyof typeof messages]
    : messages.en;
  return catalog[key];
}
