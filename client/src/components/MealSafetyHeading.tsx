import { useTranslation } from "react-i18next";

export function MealSafetyHeading() {
  const { t } = useTranslation();

  return (
    <span className="text-xs text-white/60 block mb-2">
      {t("safetyGuard.mealSafety")}
    </span>
  );
}
