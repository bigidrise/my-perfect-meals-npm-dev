import { resolveGetawayLocalizedMessage } from "./getawayProtectedMessages";
import type { GetawayAvailability, GetawayLocalizedMessage } from "./getawayAvailability";

/** Restaurant listings and menu descriptions are not full recipe evidence. */
export const GETAWAY_MENU_NOTICE =
  "Illustrative meal ideas — not verified menu offerings. Restaurants, dishes, ingredients, preparation, availability and nutrition have not been verified. Confirm with venue staff, especially for allergies or clinical requirements.";

export const GETAWAY_MENU_NOTICE_ES =
  "Ideas de comidas ilustrativas, no ofertas verificadas del menú. No se han verificado los restaurantes, platos, ingredientes, preparación, disponibilidad ni información nutricional. Confirma estos datos con el personal del establecimiento, especialmente si tienes alergias o requisitos clínicos.";

export function getGetawayMenuNotice(language = "en"): string {
  return resolveGetawayLocalizedMessage(
    language,
    { key: "getaway.menu_evidence_notice" },
    GETAWAY_MENU_NOTICE,
  );
}

export const GETAWAY_EVIDENCE_INSTRUCTIONS = [
  "MENU EVIDENCE LIMIT: No verified menu, ingredient list, preparation record or nutrition data is supplied by this workflow.",
  "Catalog venues and Google Places identify locations only. Named catalog dining areas and general model knowledge are not current menu evidence.",
  "Offer 2-3 illustrative food types to ask about, not claims that named dishes or outlets actually exist or are available.",
  "Use conditional wording such as 'Ask whether available'; do not claim allergy safety or clinical compliance from an unknown recipe.",
  "Do not invent calories, protein, fat, macros or ingredient-backed nutrient values. Return null for estimated nutrition fields without source evidence.",
  "Never infer an unprovided venue, terminal, deck or dining area. Ask the member to refine an unidentified location.",
].join("\n");

function sanitizeText(value: unknown, language: string): string {
  if (typeof value !== "string") return "";
  const spanish = language.split("-")[0].toLowerCase() === "es";
  const warning = spanish ? "[información nutricional no verificada]" : "[nutrition unverified]";
  // Do not pass model-authored numeric nutrition through as menu evidence.
  return value
    .replace(/\b(?:calories?|energy)\s*[:=]\s*\d+(?:\.\d+)?(?:\s*(?:kcal|kj))?\b/gi, warning)
    .replace(/\b\d+(?:\.\d+)?\s*(?:kcal|calories?|kilojoules?|(?:g|grams?)\s+(?:of\s+)?(?:protein|fat|carb(?:ohydrate)?s?|fiber|sugars?)|(?:mg|milligrams?)\s+(?:of\s+)?(?:sodium|potassium))\b/gi, warning)
    .replace(/\b(?:protein|fat|carb(?:ohydrate)?s?|fiber|sugars?|sodium|potassium)\s*[:=]?\s*\d+(?:\.\d+)?\s*(?:g|mg|grams?|milligrams?)\b/gi, warning)
    .replace(/\b(?:calor[ií]as?|energ[ií]a)\s*[:=]\s*\d+(?:[.,]\d+)?(?:\s*(?:kcal|kj))?\b/giu, warning)
    .replace(/\b\d+(?:[.,]\d+)?\s*(?:calor[ií]as?|kilojulios?|(?:g|gramos?)\s*(?:de\s+)?(?:prote[ií]nas?|grasas?|carbohidratos?|hidratos de carbono|fibra|az[uú]cares?)|(?:mg|miligramos?)\s*(?:de\s+)?(?:sodio|potasio))\b/giu, warning)
    .replace(/\b(?:prote[ií]nas?|grasas?|carbohidratos?|hidratos de carbono|fibra|az[uú]cares?|sodio|potasio)\s*[:=]?\s*\d+(?:[.,]\d+)?\s*(?:g|mg|gramos?|miligramos?)\b/giu, warning);
}

/**
 * Language-independent availability message contracts.
 * Translation identifiers cannot be supplied arbitrarily by model or cache data.
 */
const AVAILABILITY_SUMMARY_MESSAGES = {
  location_required: {
    "getawayAvailability.locationRequired": [],
  },
  unavailable: {
    "getawayAvailability.listingsUnavailable": ["location"],
    "getawayAvailability.searchUnavailable": ["location"],
  },
  no_matches_found: {
    "getawayAvailability.noMatches": ["location"],
    "getawayAvailability.noMatchesWithAlternatives": ["location"],
  },
  listings_found: {
    "getawayAvailability.listingsFound": ["location"],
  },
} as const;

const AVAILABILITY_MENU_MESSAGES = {
  unverified: {
    "getawayAvailability.menuUnverified": [],
    "getawayAvailability.menuOutdated": [],
  },
  published: {
    "getawayAvailability.menuCandidates": ["items"],
    "getawayAvailability.menuNoConfirmedItems": [],
  },
} as const;

function qualifyLocalizedMessage(
  value: unknown,
  allowed: Readonly<Record<string, readonly string[]>>,
  text: (value: unknown) => string,
): GetawayLocalizedMessage | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return undefined;
  }

  const message = value as Record<string, unknown>;
  const key = message.key;

  if (
    typeof key !== "string" ||
    !Object.prototype.hasOwnProperty.call(allowed, key)
  ) {
    return undefined;
  }

  const required = allowed[key];

  if (required.length === 0) return { key };

  const rawParams = message.params;

  if (
    !rawParams ||
    typeof rawParams !== "object" ||
    Array.isArray(rawParams)
  ) {
    return undefined;
  }

  const inputParams = rawParams as Record<string, unknown>;
  const params: Record<string, string> = {};

  for (const name of required) {
    if (!Object.prototype.hasOwnProperty.call(inputParams, name)) {
      return undefined;
    }

    const raw = inputParams[name];

    if (typeof raw !== "string" || !raw.trim()) {
      return undefined;
    }

    const sanitized = text(raw).trim();

    if (!sanitized) return undefined;

    params[name] = sanitized;
  }

  return { key, params };
}

/** Allowlisted response fields prevent model/cache claims from self-certifying. */
export function qualifyGetawayAdvice(input: any, language = "en") {
  const text = (value: unknown) => sanitizeText(value, language);
  const strings = (value: unknown): string[] => Array.isArray(value) ? value.map(text).filter(Boolean) : [];
  const rawStatus = input?.availability?.status;
  const availabilityStatus: GetawayAvailability["status"] =
    rawStatus === "listings_found" ||
    rawStatus === "no_matches_found" ||
    rawStatus === "location_required"
      ? rawStatus : "unavailable";

  return {
    ...(input?.availability && typeof input.availability.summary === "string" ? {
      availability: {
        status: availabilityStatus,
        summary: text(input.availability.summary),
        summaryMessage: qualifyLocalizedMessage(
          input.availability.summaryMessage,
          AVAILABILITY_SUMMARY_MESSAGES[availabilityStatus],
          text,
        ),
        preferences: { cuisine: text(input.availability.preferences?.cuisine) || null,
          diets: strings(input.availability.preferences?.diets) },
        restaurants: Array.isArray(input.availability.restaurants) ? input.availability.restaurants.slice(0, 3).map((item: any) => ({
          name: text(item.name), address: text(item.address),
          menuStatus: item.menuStatus === "published" ? "published" : "unverified",
          menuNote: text(item.menuNote),
          menuMessage: qualifyLocalizedMessage(
            item.menuMessage,
            AVAILABILITY_MENU_MESSAGES[
              item.menuStatus === "published" ? "published" : "unverified"
            ],
            text,
          ),
        })) : [],
      } as GetawayAvailability,
    } : {}),
    ...(Array.isArray(input?.diningCautions) ? { diningCautions: strings(input.diningCautions) } : {}),
    venue: text(input?.venue),
    venueType: text(input?.venueType),
    zone: typeof input?.zone === "string" ? text(input.zone) : null,
    bestChoices: Array.isArray(input?.bestChoices) ? input.bestChoices.map((choice: any) => ({
      name: text(choice?.name), where: text(choice?.where), why: text(choice?.why),
      evidenceStatus: "illustrative" as const,
    })) : [],
    whyTheyFit: strings(input?.whyTheyFit),
    avoid: Array.isArray(input?.avoid) ? input.avoid.map((item: any) => ({
      item: text(item?.item), reason: text(item?.reason),
    })) : [],
    familyNote: strings(input?.familyNote),
    coachNote: text(input?.coachNote),
    evidence: {
      version: 1 as const,
      menuStatus: "unverified" as const,
      nutritionStatus: "unverified" as const,
      notice: getGetawayMenuNotice(language),
    },
  };
}
