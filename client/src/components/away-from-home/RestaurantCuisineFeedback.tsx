import { useTranslation } from "react-i18next";
import { restaurantResultContextMatches, type RestaurantResultContext } from "@shared/restaurantCuisine";
import { Button } from "@/components/ui/button";

/** Historical meals remain available; this never regenerates or deletes them. */
export default function RestaurantCuisineFeedback({ previous, current, cuisineNotice, compositionNotice, showCompositionNotice = true, onRegenerate }: {
  previous?: RestaurantResultContext;
  current: RestaurantResultContext;
  cuisineNotice?: string | null;
  compositionNotice?: string | null;
  showCompositionNotice?: boolean;
  onRegenerate: () => void;
}) {
  const { t } = useTranslation();
  const localizeNotice = (notice: string) => {
    const keys: Record<string, () => string> = {
      "This restaurant's cuisine could not be verified. Any suggestions are unverified ideas, not confirmation of its current menu. Confirm availability and ingredients with the venue.": () => t("restaurantPortions.unknownCuisine"),
      "Unverified suggestions, not confirmed menu items. Confirm current availability, complete ingredients, preparation and nutrition with the restaurant.": () => t("restaurantPortions.unverifiedSuggestions"),
      "Menu availability, complete ingredients, preparation, and nutrition were not verified. Nutrition numbers are estimates; confirm details with the restaurant.": () => t("restaurantPortions.unverifiedComposition"),
    };
    const key = Object.prototype.hasOwnProperty.call(keys, notice.trim())
    ? keys[notice.trim()]
    : undefined;
    return key ? key() : notice;
  };

  const historical = !restaurantResultContextMatches(previous, current);
  if (!historical && !cuisineNotice && !showCompositionNotice) return null;
  return (
    <div role="status" className="mb-4 space-y-2 rounded-lg border border-orange-300/40 p-3 text-sm text-white">
      {historical && <p>{t("restaurant.historicalCuisineResults", { defaultValue: "Previous recommendations — these were generated with different or unknown cuisine preferences. They have not been refreshed. Your saved meals are unchanged." })}</p>}
      {cuisineNotice && <p>{localizeNotice(cuisineNotice)}</p>}
      {showCompositionNotice && <p>{(compositionNotice ? localizeNotice(compositionNotice) : null) || t("restaurant.restoredEvidenceUnknown", { defaultValue: "Restored recommendations: menu availability and ingredient evidence have not been rechecked." })}</p>}
      {historical && <Button onClick={onRegenerate} variant="outline" className="text-white border-white/40">
        {t("restaurant.reviewCuisineAndRegenerate", { defaultValue: "Review cuisine and generate again" })}
      </Button>}
    </div>
  );
}
