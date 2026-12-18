import type { CoachResponse } from "../../../shared/coaching/types";
import {
  REGIONAL_EMERGENCY_NUMBERS,
  REGIONAL_CRISIS_SUPPORT,
} from "../../../shared/regionalEmergency";

const emergencyNumbers = new Set<string>(
  Object.values(REGIONAL_EMERGENCY_NUMBERS)
);

const crisisNumbers = new Set<string>([
  ...Object.values(REGIONAL_CRISIS_SUPPORT)
    .map(service => service.number.replace(/\D/g, "")),
  "741741",
]);

/**
 * Normalize explicit telephone instructions without confusing
 * emergency dispatch with crisis support.
 * Never infer the member's physical location.
 */
export function protectRegionalContactInstructions(
  text: string,
  emergency = false,
): string {
  function replacement(
    match: string,
    number: string,
    spanish: boolean,
    messaging = false,
  ): string {
    const digits = number.replace(/\D/g, "");
    const crisis = crisisNumbers.has(digits);
    const dispatch = emergencyNumbers.has(digits);

    let result: string;

    if (dispatch) {
      result = spanish
        ? "llama al servicio local de emergencias"
        : "call local emergency services";
    } else if (crisis || messaging) {
      result = spanish
        ? "contacta con un servicio local de apoyo en crisis"
        : "contact a local crisis support service";
    } else if (emergency) {
      result = spanish
        ? "llama al servicio local de emergencias"
        : "call local emergency services";
    } else {
      result = spanish
        ? "contacta con el servicio local correspondiente"
        : "contact the appropriate local service";
    }

    return /^[A-ZÁÉÍÓÚ]/u.test(match)
      ? result.charAt(0).toUpperCase() + result.slice(1)
      : result;
  }

  return text
    .replace(
      /\b(call(?:\s+or\s+text)?|dial|phone|ring)\s+(?:at\s+)?(\+?\(?\d[\d(). -]{1,18}\d)(?![\d\w]|[ .-]+\d)(?!(?:[ \t]*(?:mg|mcg|mmol|ml|grams?|units?|IU|mg\/dL)\b))/giu,
      (match, action, number) =>
        replacement(match, number, false, /text/i.test(action)),
    )
    .replace(
      /\b(llama(?:\s+o\s+envía\s+un\s+mensaje(?:\s+de\s+texto)?)?|llame|marque|marca|telefonea)\s+(?:al?\s+)?(\+?\(?\d[\d(). -]{1,18}\d)(?![\d\w]|[ .-]+\d)(?!(?:[ \t]*(?:mg|mcg|mmol|ml|gramos?|unidades?|UI|mg\/dL)\b))/giu,
      (match, action, number) =>
        replacement(match, number, true, /mensaje/i.test(action)),
    )
    .replace(
      /\b(text|send a text to|send an SMS to)\s+(?:[A-Z]{2,20}\s+to\s+)?(\d{3,6})\b/giu,
      (match, action, number) =>
        replacement(match, number, false, true),
    )
    .replace(
      /\b(envía|envíe|manda|mande)\s+(?:un\s+)?(?:mensaje(?:\s+de\s+texto)?|SMS)\s+(?:al?\s+)?(\d{3,6})\b/giu,
      (match, action, number) =>
        replacement(match, number, true, true),
    );
}


/**
 * Protect generated response text before persistence and delivery.
 * Deterministic safety responses already have their own protection.
 * Preserve structured navigation, actions and clinical metadata.
 */
export function protectRegionalCoachResponse(
  response: CoachResponse,
): CoachResponse {
  const protect = (value: string): string =>
    typeof value === "string"
      ? protectRegionalContactInstructions(value)
      : value;

  return {
    ...response,
    whatIFound: protect(response.whatIFound),
    whatItCouldMean: protect(response.whatItCouldMean),
    ...(response.presentation ? {
      presentation: {
        ...response.presentation,
        message: protect(response.presentation.message),
      },
    } : {}),
    todayPlan: {
      ...response.todayPlan,
      why: protect(response.todayPlan.why),
      successMetric: protect(response.todayPlan.successMetric),
      nextCheckIn: protect(response.todayPlan.nextCheckIn),
      items: response.todayPlan.items.map(item => ({
        ...item,
        text: protect(item.text),
      })),
    },
    learningOpportunity: response.learningOpportunity === null
      ? null
      : protect(response.learningOpportunity),
  };
}
