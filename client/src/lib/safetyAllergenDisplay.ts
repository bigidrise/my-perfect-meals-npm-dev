import type { TFunction } from "i18next";
import { getSafetyAllergenKey } from "../../../shared/safetyDisplayKeys";

export function getSafetyAllergenDisplay(
  allergen: string,
  t: TFunction
): string {
  const key = getSafetyAllergenKey(allergen);

  return key
    ? t(`allergenNames.${key}`, { defaultValue: allergen })
    : allergen;
}
