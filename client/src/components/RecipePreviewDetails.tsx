import { useTranslation } from "react-i18next";
import { IngredientDisplay } from "@/components/IngredientDisplay";

/**
 * A recipe whose nutrition could not be verified. It deliberately shows no
 * numbers and offers no way to save, plan or log it.
 */
export function RecipePreviewDetails({ meal, showName = true }: { meal: any; showName?: boolean }) {
  const { t } = useTranslation();
  const steps: string[] = Array.isArray(meal?.instructions)
    ? meal.instructions : String(meal?.instructions ?? "").split("\n").filter(Boolean);
  return (
    <div className="space-y-3 text-left" data-testid="recipe-preview">
      <div className="rounded-xl bg-orange-950/70 border border-orange-500/50 px-3 py-2.5">
        <p className="text-orange-300 font-semibold text-sm">{t("recipePreview.title")}</p>
        <p className="text-white/80 text-xs leading-relaxed">{t("recipePreview.note")}</p>
      </div>
      {showName && <h3 className="font-bold text-white text-lg">{meal?.title || meal?.name}</h3>}
      <ul className="list-disc pl-5 space-y-1 text-sm text-white/80">
        {(meal?.ingredients ?? []).map((item: any, index: number) => {
          const quantity = item?.quantity ?? item?.amount ?? "";
          const text = [quantity, item?.unit, item?.name].filter(Boolean).join(" ");
          return (
            <li key={index}>
              <IngredientDisplay ingredient={{ quantity, unit: item?.unit, name: item?.name }} legacyText={text} />
            </li>
          );
        })}
      </ul>
      <ol className="list-decimal pl-5 space-y-1 text-sm text-white/80">
        {steps.map((step, index) => <li key={index}>{step}</li>)}
      </ol>
    </div>
  );
}
