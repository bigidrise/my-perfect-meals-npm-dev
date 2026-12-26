import { useTranslation } from "react-i18next";

/** Says plainly that shown nutrition is not verified, with what the matched ingredients supply. */
export default function IncompleteNutritionNotice({ meal }: { meal: any }) {
  const { t } = useTranslation();
  const known = meal?.nutritionKnown?.perServing;
  return (
    <div role="status" className="rounded-xl border border-orange-400/50 bg-black/40 p-3 text-xs text-white">
      <p>{t("recipePreview.incomplete")}</p>
      {known?.calories > 0 && (
        <p className="mt-1 text-white/80">
          {t("recipePreview.knownSubtotal", {
            calories: Math.round(known.calories), protein: Math.round(known.protein),
            carbs: Math.round(known.carbs), fat: Math.round(known.fat),
          })}
        </p>
      )}
    </div>
  );
}
