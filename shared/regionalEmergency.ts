import {
  isSupportedCountry,
  type SupportedCountryCode,
} from "./regionalConfig";

/**
 * Emergency contacts depend on confirmed physical location.
 * Never substitute account country, language, billing country,
 * timezone or measurement preferences.
 */
export const REGIONAL_EMERGENCY_NUMBERS = Object.freeze({
  US: "911",
  CA: "911",
  UK: "999",
  AU: "000",
  NZ: "111",
  IN: "112",
} satisfies Record<SupportedCountryCode, string>);

export function resolveEmergencyNumber(
  confirmedPhysicalCountry?: unknown,
): string | undefined {
  if (typeof confirmedPhysicalCountry !== "string") return undefined;

  const normalized = confirmedPhysicalCountry.trim().toUpperCase();
  const country = normalized === "GB" ? "UK" : normalized;

  return isSupportedCountry(country)
    ? REGIONAL_EMERGENCY_NUMBERS[country]
    : undefined;
}

export function emergencyContactLabel(
  confirmedPhysicalCountry?: unknown,
  language: "en" | "es" = "en",
): string {
  const number = resolveEmergencyNumber(confirmedPhysicalCountry);

  if (language === "es") {
    return number
      ? `el número local de emergencias (${number})`
      : "el número local de emergencias";
  }

  return number
    ? `your local emergency number (${number})`
    : "your local emergency number";
}

/** Verified support services, not replacements for emergency dispatch. */
export const REGIONAL_CRISIS_SUPPORT = Object.freeze({
  CA: {
    name: "Suicide Crisis Helpline",
    number: "988",
    textAvailable: true,
    source: "https://988.ca/get-help/help-right-now",
  },
  UK: {
    name: "Samaritans",
    number: "116 123",
    textAvailable: false,
    source: "https://www.samaritans.org/how-we-can-help/contact-samaritan/",
  },
  AU: {
    name: "Lifeline",
    number: "13 11 14",
    textAvailable: false,
    source: "https://www.lifeline.org.au/get-help/",
  },
  US: {
    name: "988 Suicide & Crisis Lifeline",
    number: "988",
    textAvailable: true,
    source: "https://988lifeline.org/get-help/",
  },
  IN: {
    name: "Tele-MANAS",
    number: "14416",
    textAvailable: false,
    source: "https://telemanas.mohfw.gov.in/about/tele-manas",
  },
  NZ: {
    name: "Need to Talk?",
    number: "1737",
    textAvailable: true,
    source: "https://www.1737.org.nz/",
  },
} satisfies Partial<Record<SupportedCountryCode, {
  name: string;
  number: string;
  textAvailable: boolean;
  source: string;
}>>);

export function crisisSupportLabel(
  confirmedPhysicalCountry?: unknown,
  language: "en" | "es" = "en",
): string | undefined {
  if (typeof confirmedPhysicalCountry !== "string") return undefined;
  const normalized = confirmedPhysicalCountry.trim().toUpperCase();
  const country = normalized === "GB" ? "UK" : normalized;
  if (!Object.prototype.hasOwnProperty.call(REGIONAL_CRISIS_SUPPORT, country)) {
    return undefined;
  }

  const service = REGIONAL_CRISIS_SUPPORT[
    country as keyof typeof REGIONAL_CRISIS_SUPPORT
  ];

  const action = language === "es"
    ? (service.textAvailable ? "Llama o envía un mensaje de texto al" : "Llama al")
    : (service.textAvailable ? "Call or text" : "Call");

  return `${action} ${service.number} (${service.name}).`;
}
