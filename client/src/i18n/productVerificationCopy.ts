/** Exact application-owned verification messages; never rewrite catalog evidence. */
export const productVerificationSpanish: Record<string, string> = {
  "Catalog checks only": "Solo verificaciones del catálogo",
  "Personalized analysis unavailable": "Análisis personalizado no disponible",
  "Catalog options, when available, are separate from personalized nutritional analysis.": "Las opciones del catálogo, cuando están disponibles, son independientes del análisis nutricional personalizado.",
  "Personalized category guidance is not allergy, medical or current-package clearance.": "La orientación personalizada sobre una categoría no confirma la seguridad para alergias, condiciones médicas ni la composición actual del envase.",
  "An exact catalog product with ingredient and nutrition information is available for comparison.": "Hay un producto exacto del catálogo con información de ingredientes y nutrición disponible para comparar.",
  "A nutritional alignment grade is not allergy, medical or current-package clearance.": "Una calificación de adecuación nutricional no confirma la seguridad para alergias, condiciones médicas ni la composición actual del envase.",
  "Product details could not be verified. Compatibility is unknown.": "No se pudieron verificar los detalles del producto. Se desconoce su compatibilidad.",
  "Your current food profile could not be confirmed. Compatibility is unknown.": "No se pudo confirmar tu perfil alimentario actual. Se desconoce la compatibilidad.",
  "Applicable product verification rules aren't available. Compatibility is unknown.": "Las reglas de verificación aplicables al producto no están disponibles. Se desconoce su compatibilidad.",
  "Product identity or ingredient/nutrition evidence is insufficient. Compatibility is unknown.": "La información sobre la identidad, los ingredientes o los valores nutricionales del producto es insuficiente. Se desconoce su compatibilidad.",
  "Personalized analysis is unavailable. Catalog product checks are not a nutritional grade.": "El análisis personalizado no está disponible. Las verificaciones del producto en el catálogo no constituyen una calificación nutricional.",
  "Passed the current product checks. Check the current package for changes.": "Superó las verificaciones actuales del producto. Revisa el envase actual para detectar cambios.",
  "Product details not fully verified. Compatibility is not confirmed.": "Los detalles del producto no se han verificado por completo. No se ha confirmado su compatibilidad.",
  "Compatibility has not been confirmed.": "No se ha confirmado la compatibilidad.",
  "Available information shows a conflict with your food requirements.": "La información disponible indica un conflicto con tus requisitos alimentarios.",
  "This product conflicts with your food requirements.": "Este producto entra en conflicto con tus requisitos alimentarios.",
  "Do not use this product while the identified conflict applies.": "No utilices este producto mientras persista el conflicto identificado.",
  "Catalog information is not permanent medical or current-package approval.": "La información del catálogo no constituye una aprobación médica permanente ni una aprobación del producto en su envase actual.",
};

export const isProductVerificationCopy = (text: string) =>
  Object.prototype.hasOwnProperty.call(productVerificationSpanish, text);
