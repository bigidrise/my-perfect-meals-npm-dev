import { resolveGetawayLocalizedMessage } from "./getawayProtectedMessages";

// Getaway presentation messages, independent of recommendation enforcement.
// Additional languages belong in this resource, not in route conditionals.
const messages = {
  en: {
    // Protected wording: Spanish activation requires qualified review.
    rejectedChoices: "No meal suggestions passed the checks for this request. {{reasons}}",
    dietaryConflict: "A suggested food conflicts with your required dietary pattern ({{reasons}}).",
    allergyConflict: "A suggested food contains a known allergy term ({{allergens}}).",
    preparationConflict: "Preparation conflicts with your active rules: \"{{phrase}}\".",
    glp1FatCeiling: "A meal's estimated fat ({{fat}} g) exceeds your active GLP-1 per-meal limit ({{limit}} g).",
    venueSearchUnavailable: "Venue search is temporarily unavailable. Please try again later, or ask the coach for general guidance.",
    venueIdentityUnresolved: "We couldn't confidently identify this venue. Add its city, country, or full name and search again.",
    destinationMismatch: "The destination or dining area no longer matches. Please select it again.",
    venueQueryRequired: "q is required",
    venueDiscoveryFailed: "Failed to discover venue",
    messageRequired: "message is required",
    generationFailed: "Failed to generate getaway guidance",
    processingUncertain: "Processing classification is uncertain because venue ingredients and preparation were not verified.",
    responseParseFailed: "Failed to parse AI response",
    noSuggestions: "The food guidance service returned no meal suggestions. Please try again or refine your request.",
  },
  es: {
    // Protected wording: Spanish activation requires qualified review.
    rejectedChoices: "No meal suggestions passed the checks for this request. {{reasons}}",
    dietaryConflict: "A suggested food conflicts with your required dietary pattern ({{reasons}}).",
    allergyConflict: "A suggested food contains a known allergy term ({{allergens}}).",
    preparationConflict: "Preparation conflicts with your active rules: \"{{phrase}}\".",
    glp1FatCeiling: "A meal's estimated fat ({{fat}} g) exceeds your active GLP-1 per-meal limit ({{limit}} g).",
    venueSearchUnavailable: "La búsqueda de destinos no está disponible temporalmente. Inténtalo más tarde o pide orientación general al asistente.",
    venueIdentityUnresolved: "No pudimos identificar este destino con suficiente certeza. Añade la ciudad, el país o el nombre completo y vuelve a buscar.",
    destinationMismatch: "El destino o la zona de restauración ya no coincide. Vuelve a seleccionarlo.",
    venueQueryRequired: "Introduce un destino para buscar.",
    venueDiscoveryFailed: "No se pudo encontrar el destino.",
    messageRequired: "Introduce una solicitud.",
    generationFailed: "No se pudieron generar recomendaciones para tu viaje.",
    processingUncertain: "Processing classification is uncertain because venue ingredients and preparation were not verified.",
    responseParseFailed: "No se pudo procesar la respuesta del servicio.",
    noSuggestions: "El servicio de orientación alimentaria no devolvió sugerencias de comidas. Vuelve a intentarlo o ajusta tu solicitud.",
  },
} as const;

export type GetawayMessageKey = keyof typeof messages.en;

export function getGetawayMessage(
  language: string,
  key: GetawayMessageKey,
  params: Record<string, string | number> = {},
): string {
  if (key === "processingUncertain") {
    return resolveGetawayLocalizedMessage(
      language,
      { key: "getaway.processingUncertain" },
      messages.en.processingUncertain,
    );
  }
  const locale = language.split("-")[0].toLowerCase();
  const catalog = Object.prototype.hasOwnProperty.call(messages, locale)
    ? messages[locale as keyof typeof messages]
    : messages.en;
  return catalog[key].replace(
    /\{\{([a-zA-Z][a-zA-Z0-9_]*)\}\}/g,
    (placeholder, name: string) =>
      Object.prototype.hasOwnProperty.call(params, name)
        ? String(params[name])
        : placeholder,
  );
}
