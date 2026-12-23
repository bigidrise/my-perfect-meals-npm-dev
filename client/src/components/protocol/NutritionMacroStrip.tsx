import { useConsumerCopy as useTranslation } from "@/i18n/useConsumerCopy";
import type { NutritionPersonalizationSummary } from "@/types/nutritionSummary";

/** Shared presentation for saved self-profile and full-summary macro values. */
export function NutritionMacroStrip({
  macros: m,
}: {
  macros: NutritionPersonalizationSummary["activeInputs"]["macros"];
}) {
  const { t } = useTranslation("nutritionPlan");
  if (!m || !(m.calories || m.proteinG)) return null;
  const hasCarbSplit = !!(m.starchyCarbsG || m.fibrousCarbsG);
  const pills = hasCarbSplit
    ? [
        { label: t("Cal"), value: m.calories ? m.calories.toLocaleString() : "—" },
        { label: t("Protein"), value: m.proteinG ? `${m.proteinG}g` : "—" },
        { label: t("Starchy"), value: m.starchyCarbsG ? `${m.starchyCarbsG}g` : "—" },
        { label: t("Fibrous"), value: m.fibrousCarbsG ? `${m.fibrousCarbsG}g` : "—" },
        { label: t("Fat"), value: m.fatG ? `${m.fatG}g` : "—" },
      ]
    : [
        { label: t("Cal"), value: m.calories ? m.calories.toLocaleString() : "—" },
        { label: t("Protein"), value: m.proteinG ? `${m.proteinG}g` : "—" },
        { label: t("Carbs"), value: m.carbsG ? `${m.carbsG}g` : "—" },
        { label: t("Fat"), value: m.fatG ? `${m.fatG}g` : "—" },
      ];
  return (
    <div className="px-4 pb-3">
      <div className={`grid gap-1.5 ${hasCarbSplit ? "grid-cols-5" : "grid-cols-4"}`}>
        {pills.map(p => (
          <div key={p.label} className="bg-white/5 rounded-lg py-1.5 text-center border border-white/8">
            <p className="text-white font-semibold text-xs leading-none">{p.value}</p>
            <p className="text-green-400 text-[9px] mt-0.5 uppercase tracking-wide">{p.label}</p>
          </div>
        ))}
      </div>
    </div>
  );
}
