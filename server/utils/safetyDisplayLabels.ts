import spanish from "../../client/src/i18n/locales/es.json";
import {
  getSafetyAllergenKey,
  getSafetyDietKey,
} from "../../shared/safetyDisplayKeys";

const allergenLabels: Readonly<Record<string, string>> =
  spanish.allergenNames;

const dietLabels: Readonly<Record<string, string>> =
  spanish.editProfile.dietOptions;

export function getSpanishAllergenDisplay(allergen: string): string {
  const key = getSafetyAllergenKey(allergen);
  return key ? allergenLabels[key] ?? allergen : allergen;
}

export function getSpanishDietDisplay(diet: string): string {
  const key = getSafetyDietKey(diet);
  return key ? dietLabels[key] ?? diet : diet;
}
