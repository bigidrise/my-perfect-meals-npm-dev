import type { TFunction } from "i18next";
import { getSafetyDietKey } from "../../../shared/safetyDisplayKeys";

export function getSafetyDietDisplay(
  diet: string,
  t: TFunction
): string {
  const key = getSafetyDietKey(diet);

  if (key) {
    return t(`editProfile.dietOptions.${key}`);
  }

  return diet.charAt(0).toUpperCase() + diet.slice(1);
}
