import type { SafetyAssessment } from "../services/safetyProfileService";
import { resolveRequestLanguagePreference } from "./languageInstruction";
import { SPANISH_DISH_WARNINGS } from "./safetyDishWarnings";
import {
  getSpanishAllergenDisplay,
  getSpanishDietDisplay,
} from "./safetyDisplayLabels";

export function safetyDisplayCopy(
  assessment: SafetyAssessment,
  preference: string | null | undefined
): Pick<SafetyAssessment, "message" | "suggestion" | "recommendedAlternative"> {
  const original = {
    message: assessment.message,
    suggestion: assessment.suggestion,
    recommendedAlternative: assessment.recommendedAlternative,
  };

  if (resolveRequestLanguagePreference(preference) !== "es") {
    return original;
  }

  const term = assessment.blockedTerms[0];
  const category = assessment.blockedCategories[0];
  const food = assessment.requestedFood || term;
  const reason = assessment.reasonCode || "";
  const displayTerm = term ? getSpanishAllergenDisplay(term) : "";
  const displayCategory = category ? getSpanishAllergenDisplay(category) : "";
  const displayFood = food ? getSpanishAllergenDisplay(food) : "";
  const diet = assessment.diet || (
    reason.startsWith("dietary_identity:")
      ? reason.slice("dietary_identity:".length)
      : ""
  );
  const displayDiet = diet ? getSpanishDietDisplay(diet) : "";

  if (assessment.result === "BLOCKED" && term && category) {
    return {
      ...original,
      message: `Alerta de seguridad: tu solicitud incluye "${displayTerm}", que entra en conflicto con tu restricción de ${displayCategory}. Por tu seguridad, no se puede generar esta comida.`,
    };
  }

  if (assessment.result === "AMBIGUOUS") {
    const dish = assessment.ambiguousTerms[0];
    const key = dish?.trim().toLowerCase();
    const warning = key && Object.prototype.hasOwnProperty.call(
      SPANISH_DISH_WARNINGS, key
    ) ? SPANISH_DISH_WARNINGS[key] : undefined;

    if (!warning) {
      return original;
    }

    return {
      ...original,
      message: `Advertencia: ${warning} Según tu perfil de alergias, especifica una versión más segura.`,
    };
  }

  if (assessment.result === "ADVISORY" && reason.startsWith("avoidance:") && food) {
    return {
      message: `Has indicado que deseas evitar "${displayFood}", por lo que Chef recomienda elegir otro alimento.`,
      suggestion: `Elige otro ingrediente o continúa con "${displayFood}" para esta solicitud.`,
      recommendedAlternative: "Elige una proteína u otro ingrediente compatible con tus preferencias guardadas.",
    };
  }

  if (assessment.result === "ADVISORY" && reason.startsWith("dietary_identity:") && food) {
    return {
      message: displayDiet
        ? `El alimento "${displayFood}" no es compatible con tu plan de alimentación (${displayDiet}).`
        : `El alimento "${displayFood}" no es compatible con tu plan de alimentación actual.`,
      suggestion: `Chef puede crear una alternativa compatible con tu plan de alimentación, o puedes decidir continuar con "${displayFood}".`,
      recommendedAlternative: "Crear una versión compatible con tu plan de alimentación que conserve las características del plato solicitado.",
    };
  }

  if (assessment.result === "DIET_ADAPT") {
    return {
      message: displayDiet
        ? `Tu solicitud no es compatible con tu plan de alimentación (${displayDiet}).`
        : "Tu solicitud no es compatible con tu plan de alimentación actual.",
      suggestion: "Chef puede crear una versión compatible con tu plan de alimentación.",
      recommendedAlternative: assessment.recommendedAlternative,
    };
  }

  return original;
}
