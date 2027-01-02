import { DisclosureChevron } from "@/components/ui/disclosure-chevron";
/**
 * SavedMealRow
 *
 * Renders one row in the Favorites list. Owns the translation hook so
 * translations fire lazily on first expand and are cached permanently.
 *
 * All nutrition values, allergen identifiers, and structured safety data
 * always come from the canonical mealData — never from the translation payload.
 */
import { maskUnknownNutrition } from "@shared/knownNutrition";
import { useState, useRef, useEffect } from "react";
import { IngredientDisplay } from "@/components/IngredientDisplay";
import { ChevronDown, ChevronRight, Loader2 } from "lucide-react";
import { AlertTriangle } from "lucide-react";
import { useTranslation } from "react-i18next";
import { MealImageSlot } from "@/components/ui/MealImageSlot";
import AddToMealPlanButton from "@/components/AddToMealPlanButton";
import MealCardActions, { MealCardAction } from "@/components/MealCardActions";
import { normalizeInstructions } from "@/utils/normalizeInstructions";
import { useMeasurementSystem } from "@/hooks/useMeasurementSystem";
import { formatCookingTemperatureText } from "@shared/units";
import { formatCookingInstruction } from "@/lib/cookingInstructionDisplay";
import { setQuickView } from "@/lib/macrosQuickView";
import { buildBiometricsUrl } from "@/lib/biometricsNavigation";
import { useTranslatedMeal } from "@/hooks/useTranslatedMeal";
import AlphaGalBadge from "@/components/AlphaGalBadge";
import DiabetesProtocolIndicator from "@/components/DiabetesProtocolIndicator";
import { GroceryCoachMacroTiles } from "./shopping/GroceryCoachMacroTiles";
import { mealMacroSnapshot } from "@/lib/mealMacroSnapshot";
import TrashButton from "@/components/ui/TrashButton";
import { readRecipePackage } from "@shared/recipePackage";
import { recipePackagesEnabled } from "@/lib/recipePackageGate";
import { useConsumerCopy } from "@/i18n/useConsumerCopy";
import { resolveRecipeYield, resolveNutritionBasis } from "@shared/recipeServingContract";

interface Props {
  row: any;

  sourceLabel: (sourceType: string, mealData?: unknown) => string;

  onRemove: (row: any) => void;

  onAddToMacros: (row: any) => void;

  onAddToPlanSuccess?: () => void;
  /** When true, the row auto-expands and scrolls into view (deep-link support) */
  isInitiallyExpanded?: boolean;
  initialExpanded?: boolean;
  /** A package child is a recipe snapshot, not an independently saved row. */
  embeddedMeal?: boolean;
  onAddToKitchen?: (row: any) => void;
  kitchenBusy?: boolean;
  kitchenAdding?: boolean;
  kitchenAdded?: boolean;

}

export default function SavedMealRow({
  row,
  sourceLabel,
  onRemove,
  onAddToMacros,
  onAddToPlanSuccess,
  isInitiallyExpanded = false,
  initialExpanded = false,
  embeddedMeal = false,
  onAddToKitchen,
  kitchenBusy = false,
  kitchenAdding = false,
  kitchenAdded = false,
}: Props) {
  const { t, i18n } = useTranslation();
  const { t: foodCopy } = useConsumerCopy();
  const measurementSystem = useMeasurementSystem();
  // Support both prop names for backward compatibility
  const startExpanded = isInitiallyExpanded || initialExpanded;
  const rowRef = useRef<HTMLDivElement>(null);
  const [isExpanded, setIsExpanded] = useState(startExpanded);

  // Scroll the auto-expanded row into view after the first render
  useEffect(() => {
    if (startExpanded && !embeddedMeal && rowRef.current) {
      rowRef.current.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // ── Translation layer — fires on first expand for non-English locales ──
  const recipePackage = recipePackagesEnabled && !embeddedMeal ? readRecipePackage(row.mealData) : null;
  const { data: translation, isLoading: isTranslating } = useTranslatedMeal(
    row.id,
    isExpanded && !embeddedMeal && !recipePackage
  );

  const d = row.mealData as any;
  const canonicalInstructions = embeddedMeal ? d?.instructions || d?.cookingInstructions : d?.instructions;
  const perServingNutrition = maskUnknownNutrition(d, mealMacroSnapshot(d));
  const recipeYield = resolveRecipeYield(d);
  const isGroceryMeal = row.sourceType === "grocery-coach";

  // ── Nutrition always from canonical record ─────────────────────────────
  const calories = d?.nutrition?.calories || d?.calories || 0;
  const protein  = d?.nutrition?.protein  || d?.protein  || 0;
  const carbs    = d?.nutrition?.carbs    || d?.carbs    || 0;
  const fat      = d?.nutrition?.fat      || d?.fat      || 0;

  // ── Display fields: translated when available, original otherwise ──────
  const displayTitle        = translation?.translatedName ?? row.title;
  const displayDescription  = translation?.translatedDescription ?? d?.description;
  const displayInstructions = translation?.translatedInstructions
    ? translation.translatedInstructions
    : canonicalInstructions;

  /**
   * Merge translated ingredient text with original quantities/units.
   * Numbers, amounts, and units always come from the canonical record.
   */
  function displayIngredients(): any[] {
    const originals: any[] = d?.ingredients ?? [];
    const txIngredients = translation?.translatedIngredients;
    if (!txIngredients) return originals;

    return originals.map((orig: any, i: number) => {
      const tx = txIngredients[i];
      if (!tx) return orig;
      if (typeof orig === "string") return tx.item;
      return { ...orig, item: tx.item ?? orig.item, notes: tx.notes ?? orig.notes };
    });
  }

  return (
    <div id={`meal-card-${row.id}`} ref={rowRef} className="rounded-2xl border border-white/15 bg-black/40 backdrop-blur-sm overflow-hidden">
      {/* ── Header: metadata/actions first, full-width title second ─────── */}
      <div
        data-saved-meal-header
        className="relative px-3 pt-3"
      >
        <button
          data-walkthrough-target="favorites-open"
          type="button"
          onClick={() => setIsExpanded((e) => !e)}
          aria-expanded={isExpanded}
          aria-controls={`saved-meal-details-${row.id}`}
          className="block w-full !p-0 text-left active:scale-[0.99]"
        >
          <div className="flex min-h-11 items-center pr-[5.75rem]">
            <div
              data-saved-meal-metadata
              className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-0.5 text-sm leading-relaxed text-white"
            >
              <span>{sourceLabel(row.sourceType, row.mealData)}</span>
              <span aria-hidden="true" className="text-white/25">·</span>
              <span>{recipePackage
                ? t("savedMeals.recipeCount", { count: recipePackage.meals.length })
                : <>{perServingNutrition.calories == null ? "—" : Math.round(perServingNutrition.calories)} {t("savedMeals.cal")} / {recipeYield != null || d?.nutritionBasis === "per-serving"
                  ? t("savedMeals.serving") : foodCopy("recipe")}</>}</span>
              {!recipePackage && recipeYield != null && (
                <>
                  <span aria-hidden="true" className="text-white/25">·</span>
                  <span>
                    {recipeYield === 1
                      ? foodCopy("Total recipe yield: 1 serving")
                      : foodCopy("Total recipe yield: {{count}} servings", { count: recipeYield })}
                  </span>
                </>
              )}
            </div>
          </div>
          <div
            data-saved-meal-title
            className="whitespace-normal break-words [overflow-wrap:anywhere] pb-3 pt-1 text-left text-base font-semibold leading-snug text-white"
          >
            {displayTitle}
          </div>
        </button>
        <div data-saved-meal-controls className="pointer-events-none absolute right-3 top-3 flex h-11 items-center gap-0.5">
          {/* The chevron overlays the header button without intercepting its click target. */}
          <span aria-hidden="true" className="flex h-11 w-11 items-center justify-center text-white/55">
            <DisclosureChevron expanded={isExpanded} />
          </span>
          {!embeddedMeal && <div className="pointer-events-auto">
            <TrashButton
              onClick={() => onRemove(row)}
              ariaLabel={`${t("savedMeals.remove")}: ${displayTitle}`}
              title={t("savedMeals.remove")}
              size="sm"
              appearance="meal-card"
              className="shrink-0"
            />
          </div>}
        </div>
      </div>


      {!embeddedMeal && onAddToKitchen && (
        <div className="px-3 pb-3">
          <button
            type="button"
            disabled={kitchenBusy || kitchenAdded}
            onClick={() => onAddToKitchen(row)}
            className="w-full rounded-lg border border-orange-500/40 bg-orange-500/10 px-3 py-2.5 text-sm font-semibold text-orange-300 disabled:opacity-50"
          >
            {t(kitchenAdded ? "chefWorkspace.addedToKitchen"
              : kitchenAdding ? "chefWorkspace.addingToKitchen" : "chefWorkspace.addToKitchen")}
          </button>
        </div>
      )}

      {/* Keep the compact collapsed preview below the header; expanded image stays in the body. */}
      {!isExpanded && (!recipePackage || recipePackage.meals.length > 0) && (
        <div className="px-3 pb-3">
          <div className="cursor-pointer" onClick={() => setIsExpanded(true)}>
            <MealImageSlot
              imageUrl={row.thumbnailUrl || d?.imageUrl}
              mealName={row.title}
              ingredients={d?.ingredients}
              savedMealId={embeddedMeal ? undefined : row.id}
              mediaAssetId={row.mediaAssetId}
              height="h-36"
            />
          </div>
          <DiabetesProtocolIndicator memory={d?.diabeticMemory} compact />
        </div>
      )}

      {/* ── Expanded body ─────────────────────────────────────────────────── */}
      {isExpanded && recipePackage && (
        <div id={`saved-meal-details-${row.id}`} className="space-y-4 border-t border-white/10 p-4">
          <section aria-label={t("savedMeals.preparationGuide")} className="space-y-4">
            <h3 className="font-bold text-orange-400">{recipePackage.preparationGuide.title}</h3>
            {recipePackage.preparationGuide.sections.map((section, index) => (
              <div key={index}>
                <h4 className="font-semibold text-white">{section.heading}</h4>
                <p className="mt-1 whitespace-pre-wrap text-sm text-white/80">{section.text}</p>
              </div>
            ))}
          </section>
          {recipePackage.meals.map((meal, index) => (
            <SavedMealRow
              key={index}
              row={{
                id: `${row.id}:recipe:${index}`, title: meal.name,
                sourceType: row.sourceType, mealData: meal,
                mediaAssetId: meal.mediaAssetId,
              }}
              sourceLabel={sourceLabel}
              onRemove={onRemove}
              onAddToMacros={() => onAddToMacros({ ...row, title: meal.name, mealData: meal })}
              onAddToPlanSuccess={onAddToPlanSuccess}
              initialExpanded embeddedMeal
            />
          ))}
        </div>
      )}
      {isExpanded && !recipePackage && (
        <div id={`saved-meal-details-${row.id}`} className="space-y-4 border-t border-white/10 px-4 pb-4 pt-4">
          <MealImageSlot
            imageUrl={row.displayUrl || d?.imageUrl || row.thumbnailUrl}
            mealName={row.title}
            ingredients={d?.ingredients}
            savedMealId={embeddedMeal ? undefined : row.id}
            mediaAssetId={row.mediaAssetId}
            height="h-52"
          />

          {/* Alpha-gal protection badge — server-computed at generation time */}
          {d?.alphaGalBadge && (
            <AlphaGalBadge badge={d.alphaGalBadge} />
          )}

          {/* Diabetic BGL banner */}
          {row.dayMismatchNote && (
            <div className="rounded-lg bg-amber-950/60 border border-amber-700/40 px-3 py-2.5 flex gap-2.5 items-start">
              <AlertTriangle className="h-4 w-4 text-amber-400 shrink-0 mt-0.5" />
              <div className="space-y-0.5">
                <div className="text-amber-400 font-semibold tracking-wide uppercase text-[10px]">
                  {t("savedMeals.todayStrategy")}
                </div>
                <div className="text-white/80 text-xs">{row.dayMismatchNote}</div>
              </div>
            </div>
          )}

          <DiabetesProtocolIndicator memory={d?.diabeticMemory} />

          {/* Translation loading indicator */}
          {isTranslating && (
            <div className="flex items-center gap-2 text-xs text-white/40">
              <Loader2 className="h-3 w-3 animate-spin" />
              <span>{t("savedMeals.translating")}</span>
            </div>
          )}

          {/* Description — canonical nutrition values only below */}
          {displayDescription && (
            <p className="text-white/80 text-sm">{displayDescription}</p>
          )}

          {/* Macro strip — always from canonical record */}
          <GroceryCoachMacroTiles macros={perServingNutrition} servings={recipeYield} perServingConfirmed={resolveNutritionBasis(d) === "per-serving" || (resolveNutritionBasis(d) === "recipe-total" && recipeYield != null && recipeYield >= 1)}
            showReview={isGroceryMeal} review={d?.carbohydrateReview} ingredients={d?.ingredients} labels={{
            Calories: t("savedMeals.cal"), Protein: t("savedMeals.protein"), Fat: t("savedMeals.fat"),
            "Starchy Carbs": t("biometrics.starchyCarbs"),
            "Fibrous Carbs": t("biometrics.fibrousCarbs"),
          }} />

          {/* Ingredients — item/notes from translation, amounts from canonical */}
          {d?.ingredients && d.ingredients.length > 0 && (
            <div>
              <h4 className="text-sm font-semibold text-white/70 mb-2">
                {t("savedMeals.ingredients")}
              </h4>
              <p className="mb-2 text-sm leading-relaxed text-white">
                {foodCopy("Ingredient amounts for the full recipe")}
              </p>
              <ul className="space-y-1">
                {displayIngredients().map((ing: any, i: number) => (
                  <li key={i} className="text-sm text-white/80 flex items-start gap-2">
                    <span className="text-white/30 mt-1">•</span>
                    <span>
                      <IngredientDisplay ingredient={ing} legacyText={typeof ing === "string"
                        ? ing
                        : `${ing.amount || ing.quantity || ""} ${ing.unit || ""} ${ing.name || ing.item || ""}`.trim()} />
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Instructions */}
          {canonicalInstructions && (
            <div>
              <h4 className="text-sm font-semibold text-white/70 mb-2">
                {t("savedMeals.instructions")}
              </h4>
              <ol className="space-y-3">
                {normalizeInstructions(displayInstructions).map((step: string, i: number) => (
                  <li key={i} className="flex gap-3 text-sm text-white/80">
                    <span className="shrink-0 w-6 h-6 rounded-full bg-blue-600/70 flex items-center justify-center text-xs font-bold text-white">
                      {i + 1}
                    </span>
                    <span className="pt-0.5">{formatCookingTemperatureText(formatCookingInstruction(step, displayIngredients(), measurementSystem, i18n.language), measurementSystem)}</span>
                  </li>
                ))}
              </ol>
            </div>
          )}

          <div data-walkthrough-target="favorites-actions">
          <MealCardActions
            shoppingAddAndView
            shoppingRecipe={{
              ...d, id: d?.id || row.id, name: d?.name || row.title,
              shoppingRecipeYield: resolveRecipeYield(d),
            }}
            meal={{
              id: row.id,
              name: row.title,
              description: d?.description,
              instructions: canonicalInstructions,
              ingredients: d?.ingredients,
              nutrition: d?.nutrition || { calories, protein, carbs, fat },
              imageUrl: d?.imageUrl,
              servings: d?.servings,
              servingSize: d?.servingSize,
            }}
            source={row.sourceType}
            showTranslate={true}
            showPrepareButton={true}
          >
            <MealCardAction kind="plan">
              <AddToMealPlanButton
                meal={{
                  ...d,
                  id: row.id,
                  name: row.title,
                  title: row.title,
                  sourceType: row.sourceType,
                  instructions: canonicalInstructions,

                }}
                onSuccess={onAddToPlanSuccess}
              />
            </MealCardAction>
            <MealCardAction kind="macros">
              <button
                onClick={() => onAddToMacros(row)}
                className="w-full border border-white/30 bg-gradient-to-r from-zinc-900 via-zinc-800 to-black px-3 py-2 text-sm text-white rounded-lg active:scale-[0.98]"
              >
                {t("savedMeals.addToMacros")}
              </button>
            </MealCardAction>
          </MealCardActions>
          </div>
        </div>
      )}
    </div>
  );
}
