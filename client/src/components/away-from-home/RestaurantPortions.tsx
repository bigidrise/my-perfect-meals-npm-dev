import { currentRestaurantServing } from "@shared/restaurantServing";
import PlateItems from "./PlateItems";
import { useTranslation } from "react-i18next";

export default function RestaurantPortions({ serving, meal, noticeOnly = false }: {
  noticeOnly?: boolean;
  serving?: unknown;
  meal: { name: string; calories: number; protein: number; carbs: number; fat: number };
}) {
  const { t } = useTranslation();
  const current = currentRestaurantServing(serving, meal);
  if (!current) return null;
  const guidanceKeys: Record<string, string> = {
    "Suggested quantities and nutrition are estimates for this entire plate, including sides and sauces.": "restaurantPortions.estimatedPlateGuidance",
    "Portion breakdown unavailable: the model did not supply valid food-by-food quantities. This is a limited recommendation, not an established plate. Confirm portions before using its nutrition estimates.": "restaurantPortions.missingPortionGuidance",
    "Portion breakdown unavailable in this saved recommendation.": "restaurantPortions.savedPortionUnavailable",
    "Nutrition is copied from the source menu item. Requested changes have not been nutritionally recalculated; confirm the published serving and preparation.": "restaurantPortions.publishedPortionGuidance",
  };
  const guidanceKey = guidanceKeys[current.portionGuidance.trim()];
  const localizedGuidance = guidanceKey
    ? t(guidanceKey)
    : current.portionGuidance;

  return <section className="mt-3 text-xs text-white/85" aria-label={t("restaurantPortions.recommendedServing")}>
    {!noticeOnly && current.buffetItems.length > 0 && <>
      <h4 className="font-semibold text-orange-300">{t("restaurantPortions.yourPlate")}</h4>
      <PlateItems items={current.buffetItems} />
    </>}
    <p className="mt-2 text-white/65">{current.status === "complete"
      ? t("restaurantPortions.estimatedServing")
      : current.status === "published" ? t("restaurantPortions.publishedServing")
        : t("restaurantPortions.unestablishedServing")} {(!noticeOnly || !current.buffetItems.length) && localizedGuidance}</p>
  </section>;
}
