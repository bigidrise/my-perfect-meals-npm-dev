import { useAuth } from "@/contexts/AuthContext";
import { useTranslation } from "react-i18next";
import { usePreferenceDisplay } from "@/lib/preferenceDisplay";

function capitalizeCuisine(cuisine: string): string {
  if (!cuisine) return "";
  const map: Record<string, string> = {
    "middle eastern": "Middle Eastern",
    "american": "American",
    "neutral_american": "No preference",
  };
  const lower = cuisine.toLowerCase();
  if (map[lower]) return map[lower];
  return cuisine.charAt(0).toUpperCase() + cuisine.slice(1);
}

interface CultureBadgeProps {
  className?: string;
}

export default function CultureBadge({ className = "" }: CultureBadgeProps) {
  const { user } = useAuth();
  const { t } = useTranslation();
  const { getCuisinePreferenceDisplay } = usePreferenceDisplay();
  const cuisine = user?.cuisinePreference;
  const intensity = user?.cuisineIntensity;

  const hasNoPref = !cuisine || cuisine === "neutral_american";

  const cuisineLabel = hasNoPref
    ? t("cultureBadge.noPreference")
    : getCuisinePreferenceDisplay(capitalizeCuisine(cuisine!));

  const intensityLabel =
    intensity?.toLowerCase() === "light"
      ? t("cultureBadge.light")
      : intensity?.toLowerCase() === "balanced"
      ? t("cultureBadge.balanced")
      : intensity?.toLowerCase() === "authentic"
      ? t("cultureBadge.authentic")
      : intensity;

  const displayText = t("cultureBadge.usingCulture", {
    cuisine: cuisineLabel,
  }) + (!hasNoPref && intensityLabel ? ` (${intensityLabel})` : "");

  return (
    <p className={`text-xs text-white/35 flex items-center gap-1 ${className}`}>
      <span>🌍</span>
      <span>{displayText}</span>
    </p>
  );
}
