/**
 * Shared regional configuration for My Perfect Meals.
 * Region defaults never override explicit customer preferences.
 * Billing, clinical units and current physical location remain independent.
 */

export const REGIONAL_CONFIG = {
  US: { isoCode: "US", defaultMeasurementSystem: "imperial" },
  CA: { isoCode: "CA", defaultMeasurementSystem: "metric" },
  AU: { isoCode: "AU", defaultMeasurementSystem: "metric" },
  UK: { isoCode: "GB", defaultMeasurementSystem: "metric" },
  NZ: { isoCode: "NZ", defaultMeasurementSystem: "metric" },
  IN: { isoCode: "IN", defaultMeasurementSystem: "metric" },
} as const;

export type SupportedCountryCode = keyof typeof REGIONAL_CONFIG;

export const SUPPORTED_COUNTRIES = Object.freeze(
  Object.keys(REGIONAL_CONFIG) as SupportedCountryCode[]
);

export function isSupportedCountry(
  value: unknown
): value is SupportedCountryCode {
  return typeof value === "string" &&
    Object.prototype.hasOwnProperty.call(REGIONAL_CONFIG, value);
}

export function getRegionalConfig(country: unknown) {
  return isSupportedCountry(country)
    ? REGIONAL_CONFIG[country]
    : undefined;
}


/**
 * Catalog market identity, independent of language, measurement
 * preferences, billing currency and confirmed physical location.
 */
export const REGIONAL_PRODUCT_MARKETS = {
  US: { name: "United States", offCountryTag: "en:united-states" },
  CA: { name: "Canada", offCountryTag: "en:canada" },
  AU: { name: "Australia", offCountryTag: "en:australia" },
  UK: { name: "United Kingdom", offCountryTag: "en:united-kingdom" },
  NZ: { name: "New Zealand", offCountryTag: "en:new-zealand" },
  IN: { name: "India", offCountryTag: "en:india" },
} as const satisfies Record<SupportedCountryCode, {
  name: string;
  offCountryTag: string;
}>;

export function resolveProductMarketCountry(
  country: unknown,
): SupportedCountryCode | undefined {
  if (typeof country !== "string") return undefined;
  const normalized = country.trim().toUpperCase();
  const code = normalized === "GB" ? "UK" : normalized;
  return isSupportedCountry(code) ? code : undefined;
}

export function getRegionalProductMarket(country: unknown) {
  const code = resolveProductMarketCountry(country);
  return code ? REGIONAL_PRODUCT_MARKETS[code] : undefined;
}

/**
 * Presentation locale only. Language remains independent of country.
 */
export function resolveRegionalLocale(
  language: string,
  country: unknown,
): string {
  const base = language.toLowerCase().split("-")[0];
  if (base === "es") return "es";
  const region = getRegionalConfig(country);
  return region ? `en-${region.isoCode}` : "en";
}
