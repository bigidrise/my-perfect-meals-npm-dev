import React from "react";
import { useConsumerCopy } from "@/i18n/useConsumerCopy";
import { groceryCoachCarbBreakdown } from "@shared/groceryCoachCarbs";
import type { GroceryCoachCarbReview } from "@shared/groceryCoachCarbReview";

export function GroceryCoachCarbStatus({ review, ingredients }: { review?: GroceryCoachCarbReview; ingredients?: any[] }) {
  const { t } = useConsumerCopy();
  // A later ingredient edit must not inherit verification from the old recipe.
  const identity = (row: any) => JSON.stringify([
    String(row?.name ?? row?.item ?? "").trim().toLowerCase(),
    String(row?.quantity ?? row?.amount ?? "").trim(),
    String(row?.unit ?? "").trim().toLowerCase(),
  ]);
  const evidenceMatches = !review?.evidence || !ingredients ||
    JSON.stringify(ingredients.map(identity).sort()) === JSON.stringify(review.evidence.map(identity).sort());
  return <p role="status" className="mt-2 text-sm text-white" data-testid="grocery-coach-carb-status">
    {review?.status === "validated" && evidenceMatches
      ? t("Carbohydrate breakdown verified from ingredient nutrition data.")
      : t("Carbohydrate breakdown unresolved — nutrition review incomplete.")}
  </p>;
}

export interface GroceryCoachMacros {
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
  starchyCarbs?: number | null;
  fibrousCarbs?: number | null;
}

type GroceryCoachDisplayMacros = {
  [K in keyof GroceryCoachMacros]: GroceryCoachMacros[K] | null;
};

export function GroceryCoachMacroTiles({ macros, servings, perServingConfirmed = false, labels, showReview = false, review, ingredients }: { macros: GroceryCoachDisplayMacros; servings?: number; perServingConfirmed?: boolean; labels?: Record<string, string>; showReview?: boolean; review?: GroceryCoachCarbReview; ingredients?: any[] }) {
  const { t } = useConsumerCopy();
  const { fibrousCarbs, starchyCarbs } = groceryCoachCarbBreakdown(macros);
  const tiles = [
    { label: labels?.["Calories"] ?? t("Calories"), value: macros.calories, unit: "" },
    { label: labels?.["Protein"] ?? t("Protein"), value: macros.protein, unit: "g" },
    { label: labels?.["Total Carbs"] ?? t("Total Carbs"), value: macros.carbs, unit: "g" },
    { label: labels?.["Fat"] ?? t("Fat"), value: macros.fat, unit: "g" },
    { label: labels?.["Starchy Carbs"] ?? t("Starchy Carbs"), value: starchyCarbs, unit: "g" },
    { label: labels?.["Fibrous Carbs"] ?? t("Fibrous Carbs"), value: fibrousCarbs, unit: "g" },
  ];
  return (
    <div>
      <div className="mb-3 space-y-1 text-sm text-white">
        {servings != null && Number.isFinite(servings) && servings > 0 && (
          <p className="font-semibold">
            {servings === 1
              ? t("Total recipe yield: 1 serving")
              : t("Total recipe yield: {{count}} servings", { count: servings })}
          </p>
        )}
        <p>{perServingConfirmed
          ? t("Nutrition per serving")
          : t("Nutrition serving basis needs review.")}</p>
      </div>
      <div data-testid="grocery-coach-macro-grid" style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 8 }}>
        {tiles.map(({ label, value, unit }) => (
          <div key={label} style={{ minWidth: 0, borderRadius: 12, background: "rgba(255,255,255,0.05)", border: "1px solid rgba(255,255,255,0.1)", padding: 12, textAlign: "center" }}>
            <div style={{ color: "white", fontWeight: 700, fontSize: 18, lineHeight: 1 }}>{value == null ? "—" : `${unit ? Math.round(value * 10) / 10 : Math.round(value)}${unit}`}</div>
            <div style={{ color: "white", fontSize: 14, marginTop: 6, fontWeight: 500 }}>{label}</div>
          </div>
        ))}
      </div>
      <div className="mt-2 space-y-1 text-sm text-white">
        {(fibrousCarbs === null || starchyCarbs === null) && (
          <p>{t("Carb breakdown partly unavailable.")}</p>
        )}
        {fibrousCarbs !== null && starchyCarbs !== null &&
          macros.carbs != null &&
          macros.carbs > starchyCarbs + fibrousCarbs + 1 && (
          <p>{t("Some total carbs are unclassified.")}</p>
        )}
        <p>{t("Estimated nutrition.")}</p>
        <p>{t("Fibrous carbs are not dietary fiber grams.")}</p>
      </div>
      {showReview && <GroceryCoachCarbStatus
        ingredients={ingredients}
        review={starchyCarbs !== null && fibrousCarbs !== null ? review : undefined} />}
    </div>
  );
}
