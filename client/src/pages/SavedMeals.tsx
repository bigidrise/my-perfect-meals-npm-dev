import { useAuth } from "@/contexts/AuthContext";
import { announceChefStudioCompletion } from "@/lib/chefStudioTrip";
import { get, post } from "@/lib/api";
import { canLogNutrition } from "@shared/knownNutrition";
import { WalkthroughPageButton } from "@/components/walkthrough/WalkthroughControls";
import { BackNavigationLabel } from "@/components/navigation/BackNavigationLabel";
import { useState, useEffect, useCallback } from "react";
import { useLocation } from "wouter";
import { useTranslation } from "react-i18next";
import { Heart, ArrowLeft, Loader2, ChevronDown } from "lucide-react";
import { useSavedMealsFeed, useDeleteSavedMeal } from "@/hooks/useSavedMeals";
import { useToast } from "@/hooks/use-toast";
import { setQuickView } from "@/lib/macrosQuickView";
import MobileHeaderGuard from "@/components/layout/MobileHeaderGuard";
import { HowThisWorksLink } from "@/components/ui/HowThisWorksLink";
import { buildBiometricsUrl } from "@/lib/biometricsNavigation";
import SavedMealRow from "@/components/SavedMealRow";
import { savedMealSourceLabel } from "@/lib/savedMealSource";
import { mealMacroSnapshot } from "@/lib/mealMacroSnapshot";

export default function SavedMeals() {
  const [, setLocation] = useLocation();
  const { t } = useTranslation();
  const { data, isLoading, fetchNextPage, hasNextPage, isFetchingNextPage } = useSavedMealsFeed(20);
  const deleteMeal = useDeleteSavedMeal();
  const { toast } = useToast();
  const { user } = useAuth();
  const [kitchenBusyId, setKitchenBusyId] = useState<string | null>(null);
  const [kitchenIds, setKitchenIds] = useState<string[]>([]);

  useEffect(() => {
    setKitchenIds([]);
    if (!user?.isCreator) return;
    let current = true;
    get("/api/creator/me")
      .then(data => {
        if (current) setKitchenIds(ids => [...ids, ...(data?.kitchenSavedMealIds ?? [])]);
      })
      .catch(() => {}); // The server still refuses duplicates.
    return () => { current = false; };
  }, [user?.id, user?.isCreator]);

  async function addToKitchen(row: any) {
    if (!user?.isCreator || kitchenBusyId) return;

    setKitchenBusyId(row.id);
    try {
      await post("/api/creator/catalog/draft-from-saved", {
        savedMealId: row.id,
      });
      setKitchenIds(ids => [...ids, row.id]);

      toast({
        title: t("chefWorkspace.draftAdded"),
        description: t("chefWorkspace.draftDescription"),
      });
      announceChefStudioCompletion();
    } catch {
      toast({
        title: t("chefWorkspace.draftFailed"),
        variant: "destructive",
      });
    } finally {
      setKitchenBusyId(null);
    }
  }


  // Flatten pages into a single list
  const allMeals = data?.pages.flatMap(p => p.meals) ?? [];
  const totalCount = data?.pages[0]?.total ?? 0;

  function sourceLabel(sourceType: string, mealData?: unknown): string {
    return savedMealSourceLabel(sourceType, mealData,
      (key, fallback) => t(key, { defaultValue: fallback }));
  }

  // ── Diabetic BGL sections ─────────────────────────────────────────────────
  const BGL_SECTIONS = [
    {
      key: "low",
      label: t("savedMeals.lowBGL"),
      sublabel: t("savedMeals.lowBGLDesc"),
      accent: "text-sky-400",
      border: "border-sky-700/40",
      bg: "bg-sky-950/60",
      dot: "bg-sky-400",
      buckets: ["low"],
    },
    {
      key: "in-range",
      label: t("savedMeals.inRangeBGL"),
      sublabel: t("savedMeals.inRangeBGLDesc"),
      accent: "text-lime-400",
      border: "border-lime-700/40",
      bg: "bg-lime-950/60",
      dot: "bg-lime-400",
      buckets: ["in-range"],
    },
    {
      key: "elevated",
      label: t("savedMeals.elevatedBGL"),
      sublabel: t("savedMeals.elevatedBGLDesc"),
      accent: "text-amber-400",
      border: "border-amber-700/40",
      bg: "bg-amber-950/60",
      dot: "bg-amber-400",
      buckets: ["elevated", "high"],
    },
  ] as const;

  const [returnPath] = useState<string | null>(
    () => new URLSearchParams(window.location.search).get("from")
  );
  const [deepLinkMealId] = useState<string | null>(
    () => new URLSearchParams(window.location.search).get("mealId")
  );

  useEffect(() => {
    if (returnPath || deepLinkMealId) {
      window.history.replaceState(null, "", window.location.pathname);
    }
  }, [returnPath, deepLinkMealId]);

  // Expand and scroll to the deep-linked meal once the list has loaded
  useEffect(() => {
    if (!deepLinkMealId || !allMeals.length) return;
    setTimeout(() => {
      document
        .getElementById(`meal-card-${deepLinkMealId}`)
        ?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 120);
  }, [deepLinkMealId, allMeals.length]); // eslint-disable-line react-hooks/exhaustive-deps



  const handleRemove = (row: any) => {
    deleteMeal.mutate(row.id, {
      onSuccess: () => {
        toast({
          title: t("savedMeals.removed"),
          description: t("savedMeals.removedDescription", { title: row.title }),
        });
      },
    });
  };

  const handleAddToMacros = (row: any) => {
    const d = row.mealData || row;
    if (!canLogNutrition(d)) {
      toast({ title: t("savedMeals.nutritionIncompleteNoLog"), variant: "destructive" });
      return;
    }
    const { protein, carbs, fat, starchyCarbs, fibrousCarbs, calories } = mealMacroSnapshot(d);

    setQuickView({
      title: row.title,
      mealId: row.id,
      source: "saved_meal",
      protein: protein,
      carbs: carbs,
      starchyCarbs: starchyCarbs == null ? undefined : starchyCarbs,
      fibrousCarbs: fibrousCarbs == null ? undefined : fibrousCarbs,
      fat: fat,
      calories: calories,
      dateISO: new Date().toISOString().slice(0, 10),
      mealSlot: null,
    });
    setLocation(buildBiometricsUrl({ section: "macros", from: "saved-meals", highlight: true }));
  };

  const diabeticMeals = allMeals.filter((r: any) => r.savedFromDiabeticBuilder === true);
  const otherMeals    = allMeals.filter((r: any) => r.savedFromDiabeticBuilder !== true);
  const hasDiabetic   = diabeticMeals.length > 0;

  const handleLoadMore = useCallback(() => {
    if (hasNextPage && !isFetchingNextPage) fetchNextPage();
  }, [hasNextPage, isFetchingNextPage, fetchNextPage]);

  return (
    <div className="min-h-screen bg-gradient-to-b from-gray-950 via-gray-900 to-gray-950 text-white pb-24 flex flex-col">
      <MobileHeaderGuard>
        <div
          className="fixed top-0 left-0 right-0 z-40 bg-black/30 backdrop-blur-lg border-b border-white/10"
          style={{ paddingTop: "env(safe-area-inset-top, 0px)" }}
        >
          <div className="max-w-lg mx-auto px-4 py-3 flex items-center gap-3">
            <button
              onClick={() => setLocation(
                returnPath === "/business-center/creator-studio/workspace"
                  ? returnPath
                  : "/dashboard"
              )}
              className="p-2 rounded-lg bg-white/10 active:scale-[0.98]"
            >
              <ArrowLeft className="h-5 w-5 text-white" /><span className="sr-only"><BackNavigationLabel /></span>
            </button>
            <h1 className="text-xl font-bold flex items-center gap-2 flex-1">
              <Heart className="h-6 w-6 text-red-500" fill="currentColor" />
              {t("savedMeals.pageTitle")}
            </h1>
            {!isLoading && totalCount > 0 && (
              <span className="text-xs text-white/40">{allMeals.length} / {totalCount}</span>
            )}
          </div>
        </div>
      </MobileHeaderGuard>

      <div
        className="max-w-lg mx-auto px-4 space-y-4 w-full"
        style={{ paddingTop: "calc(env(safe-area-inset-top, 0px) + 5rem)" }}
      >
        <div className="flex flex-wrap items-center justify-end gap-3">
          <HowThisWorksLink featureKey="savedMeals" labelKey="tutorialControl.howItWorks" />
          <WalkthroughPageButton />
        </div>
        {returnPath === "/business-center/creator-studio/workspace" && user?.isCreator && (
          <button
            type="button"
            onClick={() => setLocation("/business-center/creator-studio/workspace")}
            className="w-full rounded-lg border border-orange-500/30 bg-orange-500/10 p-3 text-orange-300 font-semibold text-sm"
          >
            {t("chefWorkspace.backToStudio")}
          </button>
        )}
        {isLoading && (
          <div className="flex justify-center py-12">
            <Loader2 className="h-8 w-8 animate-spin text-white/50" />
          </div>
        )}

        {!isLoading && allMeals.length === 0 && (
          <div data-walkthrough-target="favorites-empty" className="text-center py-16 space-y-3">
            <Heart className="h-12 w-12 mx-auto text-white/20" />
            <p className="text-white text-lg">{t("savedMeals.noMeals")}</p>
            <p className="text-white text-sm">{t("savedMeals.noMealsHint")}</p>
          </div>
        )}

        {!isLoading && allMeals.length > 0 && (
          <div className="space-y-6">

            {/* Diabetic BGL sections */}
            {hasDiabetic &&
              BGL_SECTIONS.map((section) => {
                const sectionMeals = diabeticMeals.filter((r: any) =>
                  (section.buckets as readonly string[]).includes(r.bglBucket)
                );
                if (sectionMeals.length === 0) return null;
                return (
                  <div key={section.key} className="space-y-2">
                    <div className="flex items-center gap-2 px-1 pt-2">
                      <span className={`w-2 h-2 rounded-full ${section.dot} shrink-0`} />
                      <div>
                        <div className={`text-sm font-semibold ${section.accent}`}>
                          {section.label}
                        </div>
                        <div className="text-sm text-white">{section.sublabel}</div>
                      </div>
                    </div>
                    <div className="space-y-2">
                      {sectionMeals.map((row: any) => (
                        <SavedMealRow
                          key={row.id}
                          row={row}
                          sourceLabel={sourceLabel}
                          onRemove={handleRemove}
                          onAddToMacros={handleAddToMacros}
                          isInitiallyExpanded={deepLinkMealId === row.id}
                          onAddToKitchen={user?.isCreator ? addToKitchen : undefined}
                          kitchenBusy={kitchenBusyId !== null}
                          kitchenAdding={kitchenBusyId === row.id}
                          kitchenAdded={kitchenIds.includes(row.id)}
                        />
                      ))}
                    </div>
                  </div>
                );
              })}

            {/* General meals */}
            {otherMeals.length > 0 && (
              <div className="space-y-2">
                {hasDiabetic && (
                  <div className="flex items-center gap-2 px-1 pt-2">
                    <span className="w-2 h-2 rounded-full bg-white/30 shrink-0" />
                    <div>
                      <div className="text-sm font-semibold text-white/60">
                        {t("savedMeals.otherMeals")}
                      </div>
                      <div className="text-sm text-white">
                        {t("savedMeals.otherMealsDesc")}
                      </div>
                    </div>
                  </div>
                )}
                <div className="space-y-2">
                  {otherMeals.map((row: any) => (
                    <SavedMealRow
                      key={row.id}
                      row={row}
                      sourceLabel={sourceLabel}
                      onRemove={handleRemove}
                      onAddToMacros={handleAddToMacros}
                      isInitiallyExpanded={deepLinkMealId === row.id}
                          onAddToKitchen={user?.isCreator ? addToKitchen : undefined}
                          kitchenBusy={kitchenBusyId !== null}
                          kitchenAdding={kitchenBusyId === row.id}
                          kitchenAdded={kitchenIds.includes(row.id)}
                    />
                  ))}
                </div>
              </div>
            )}

            {/* Load more */}
            {hasNextPage && (
              <div className="flex justify-center pt-2 pb-4">
                <button
                  onClick={handleLoadMore}
                  disabled={isFetchingNextPage}
                  className="flex items-center gap-2 px-6 py-2.5 rounded-xl bg-white/10 hover:bg-white/15 active:scale-[0.98] text-sm text-white/70 disabled:opacity-50 transition-all"
                >
                  {isFetchingNextPage
                    ? <Loader2 className="h-4 w-4 animate-spin" />
                    : <ChevronDown className="h-4 w-4" />
                  }
                  {isFetchingNextPage
                    ? t("savedMeals.loadingMore")
                    : t("savedMeals.loadMore", { count: totalCount - allMeals.length })}
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
