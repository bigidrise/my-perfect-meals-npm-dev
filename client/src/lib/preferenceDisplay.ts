import { useConsumerCopy } from "@/i18n/useConsumerCopy";
import { normalizeRestaurantCuisine } from "@shared/restaurantCuisine";

/** Display localization only. Never modifies saved preferences or safety rules. */
export function usePreferenceDisplay() {
  const { t } = useConsumerCopy();

  function getCuisinePreferenceDisplay(value: string): string {
    switch (normalizeRestaurantCuisine(value)) {
      case "american": return t("restaurant.cuisineLabels.american", { defaultValue: value });
      case "soul food": return t("restaurant.cuisineLabels.soul food", { defaultValue: value });
      case "mexican": return t("restaurant.cuisineLabels.mexican", { defaultValue: value });
      case "italian": return t("restaurant.cuisineLabels.italian", { defaultValue: value });
      case "indian": return t("restaurant.cuisineLabels.indian", { defaultValue: value });
      case "chinese": return t("restaurant.cuisineLabels.chinese", { defaultValue: value });
      case "chinese-american": return t("restaurant.cuisineLabels.chinese-american", { defaultValue: value });
      case "japanese": return t("restaurant.cuisineLabels.japanese", { defaultValue: value });
      case "mediterranean": return t("restaurant.cuisineLabels.mediterranean", { defaultValue: value });
      case "thai": return t("restaurant.cuisineLabels.thai", { defaultValue: value });
      case "korean": return t("restaurant.cuisineLabels.korean", { defaultValue: value });
      case "middle eastern": return t("restaurant.cuisineLabels.middle eastern", { defaultValue: value });
      case "greek": return t("restaurant.cuisineLabels.greek", { defaultValue: value });
      case "french": return t("restaurant.cuisineLabels.french", { defaultValue: value });
      case "caribbean": return t("restaurant.cuisineLabels.caribbean", { defaultValue: value });
      case "vietnamese": return t("restaurant.cuisineLabels.vietnamese", { defaultValue: value });
      case "ethiopian": return t("restaurant.cuisineLabels.ethiopian", { defaultValue: value });
      default: return value;
    }
  }

  /** Recognized dietary labels are localized; unknown values remain unchanged. */
  function getDietPreferenceDisplay(value: string): string {
    switch (value.trim().toLowerCase().replace(/[\s-]+/g, "_")) {
      case "none": return t("editProfile.dietOptions.none", { defaultValue: value });
      case "low_carb": return t("editProfile.dietOptions.low_carb", { defaultValue: value });
      case "keto": return t("editProfile.dietOptions.keto", { defaultValue: value });
      case "carnivore": return t("editProfile.dietOptions.carnivore", { defaultValue: value });
      case "mediterranean": return t("editProfile.dietOptions.mediterranean", { defaultValue: value });
      case "paleo": return t("editProfile.dietOptions.paleo", { defaultValue: value });
      case "vegan": return t("editProfile.dietOptions.vegan", { defaultValue: value });
      case "vegetarian": return t("editProfile.dietOptions.vegetarian", { defaultValue: value });
      case "pescatarian": return t("editProfile.dietOptions.pescatarian", { defaultValue: value });
      case "kosher": return t("editProfile.dietOptions.kosher", { defaultValue: value });
      case "halal": return t("editProfile.dietOptions.halal", { defaultValue: value });
      case "custom": return t("editProfile.dietOptions.custom", { defaultValue: value });
      default: return value;
    }
  }

  return {
    getCuisinePreferenceDisplay,
    getDietPreferenceDisplay,
  };
}
