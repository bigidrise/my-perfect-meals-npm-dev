import { useState, useMemo, useCallback, useEffect } from "react";
import { useConsumerCopy as useTranslation } from "@/i18n/useConsumerCopy";
import { useMealShopping } from "@/hooks/useMealShopping";
import { canonicalShoppingRecipe } from "@/lib/mealShoppingApi";
import { selectionForRecipe } from "@shared/mealShoppingSelection";
import { classifyShoppingAmount } from "@shared/shoppingAmount";
import { useLocation } from "wouter";
import { ShoppingCart, CalendarDays, Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { useShoppingListStore } from "@/stores/shoppingListStore";
import { useIsDesktop } from "@/hooks/useIsDesktop";
import { DESKTOP_CONTENT_BAR } from "@/lib/desktopContentBar";
import { getDayLists, type WeekBoard } from "@/lib/boardApi";
import { normalizeIngredients, type ParsedIngredient } from "@/utils/ingredientParser";
import type { ShoppingIngredientMetadata } from "@shared/shoppingIngredientMetadata";
import { shoppingMetadataEnabled } from "@/lib/shoppingMetadataGate";
import { recipeIngredientTransfer } from "@/lib/shoppingIngredientTransfer";
import { formatDateDisplay, addDaysISOSafe, getWeekStartFromDate } from "@/utils/midnight";
import { getRolling7Days } from "@/utils/dateRange";
import { useWeekBoardCache } from "@/hooks/useWeekBoardCache";
import { apiUrl } from "@/lib/resolveApiBase";
import { getAuthHeaders } from "@/lib/auth";
import { getActiveBuilderNs } from "@/lib/activeBuilderNs";

const TZ = "America/Chicago";

type Props = {
  board: WeekBoard | null;
  activeDayISO: string | null;
  currentWeekStartISO: string;
  sourceSlug?: string;
};

export default function BuilderShoppingBar({
  board,
  activeDayISO,
  currentWeekStartISO,
  sourceSlug,
}: Props) {
  const { t, i18n } = useTranslation("shoppingTransfer");
  // Display-only localization; saved dates, TZ and shopping notes stay unchanged.
  const displayDay = (date: string, short = false) =>
    new Intl.DateTimeFormat(i18n.resolvedLanguage || i18n.language || "en", {
      timeZone: TZ, weekday: short ? "short" : "long",
      ...(short ? { month: "numeric" as const, day: "numeric" as const } : {}),
    }).format(new Date(`${date}T12:00:00Z`));
  const shopping = useMealShopping();
  const [shoppingError, setShoppingError] = useState("");
  const [location, setLocation] = useLocation();
  const { toast } = useToast();
  const isDesktop = useIsDesktop();

  const [pickerOpen, setPickerOpen] = useState(false);
  const [selectedDays, setSelectedDays] = useState<string[]>([]);
  const [fetchingWeeks, setFetchingWeeks] = useState(false);

  const { getWeek, setWeek, invalidateWeeks } = useWeekBoardCache();
  const [extraBoardsVersion, setExtraBoardsVersion] = useState(0);

  const anchorDateISO = activeDayISO ?? currentWeekStartISO;

  const rollingDates = useMemo(() => {
    if (!anchorDateISO) return [];
    return getRolling7Days(anchorDateISO);
  }, [anchorDateISO]);

  useEffect(() => {
    const handler = (e: Event) => {
      const detail = (e as CustomEvent).detail as { weekStartISO?: string; dateISO?: string } | undefined;
      if (!detail) return;
      const affectedWeek = detail.weekStartISO ||
        (detail.dateISO ? getWeekStartFromDate(detail.dateISO, TZ) : null);
      if (affectedWeek && affectedWeek !== currentWeekStartISO) {
        invalidateWeeks([affectedWeek]);
        setExtraBoardsVersion((v) => v + 1);
      }
    };
    window.addEventListener("mpm:board-slot-added", handler);
    return () => window.removeEventListener("mpm:board-slot-added", handler);
  }, [currentWeekStartISO, invalidateWeeks]);

  const fetchExtraWeeks = useCallback(async (dates: string[]) => {
    const weekStarts = [...new Set(dates.map((d) => getWeekStartFromDate(d, TZ)))];
    const missing = weekStarts.filter(
      (ws) => ws !== currentWeekStartISO && getWeek(ws) === undefined
    );
    if (missing.length === 0) return;

    setFetchingWeeks(true);
    try {
      await Promise.all(
        missing.map(async (ws) => {
          try {
            const ns = getActiveBuilderNs();
            const btParam = ns ? `&bt=${encodeURIComponent(ns)}` : "";
            const res = await fetch(
              apiUrl(`/api/weekly-board?week=${encodeURIComponent(ws)}${btParam}`),
              { credentials: "include", headers: { ...getAuthHeaders() } }
            );
            if (!res.ok) {
              setWeek(ws, null);
              return;
            }
            const json = await res.json();
            setWeek(ws, json?.week || null);
          } catch {
            setWeek(ws, null);
          }
        })
      );
      setExtraBoardsVersion((v) => v + 1);
    } finally {
      setFetchingWeeks(false);
    }
  }, [currentWeekStartISO, getWeek, setWeek]);

  function getDayListsMultiWeek(dateISO: string) {
    const ws = getWeekStartFromDate(dateISO, TZ);
    if (ws === currentWeekStartISO && board) {
      return getDayLists(board, dateISO);
    }
    const extraBoard = getWeek(ws);
    if (extraBoard) {
      return getDayLists(extraBoard, dateISO);
    }
    return { breakfast: [], lunch: [], dinner: [], snacks: [], meal4: [], meal5: [], meal6: [] };
  }

  const currentWeekMealCount = useMemo(() => {
    if (!board) return 0;
    const weekDates = Array.from({ length: 7 }, (_, i) =>
      addDaysISOSafe(currentWeekStartISO, i, TZ)
    );
    return weekDates.reduce((sum, date) => {
      const lists = getDayLists(board, date);
      return sum + lists.breakfast.length + lists.lunch.length + lists.dinner.length + lists.snacks.length;
    }, 0);
  }, [board, currentWeekStartISO]);

  // Never show inside the pro studio — trainers/physicians are building for clients, not their own list.
  const path = location || window.location.pathname;
  if (path.startsWith("/pro/") || path.startsWith("/care-team")) return null;

  if (!board || !activeDayISO || currentWeekMealCount === 0) return null;

  const dayMealCounts = rollingDates.reduce<Record<string, number>>((acc, date) => {
    const lists = getDayListsMultiWeek(date);
    acc[date] = lists.breakfast.length + lists.lunch.length + lists.dinner.length + lists.snacks.length;
    return acc;
  }, {});

  function collectIngredients(days: string[]): Array<ParsedIngredient & { ingredientMetadata?: ShoppingIngredientMetadata }> {
    const allMeals = days.flatMap((date) => {
      const lists = getDayListsMultiWeek(date);
      return [
        ...lists.breakfast,
        ...lists.lunch,
        ...lists.dinner,
        ...lists.snacks,
      ];
    });
    return shoppingMetadataEnabled
      ? allMeals.flatMap(m => (m.ingredients || []).map((ing: any) =>
          recipeIngredientTransfer(ing, { id: m.id, name: m.name, source: sourceSlug })))
      : normalizeIngredients(allMeals.flatMap((m) => m.ingredients || []));
  }

  async function sendDays(days: string[], label: string) {
    if (!shopping.checked || (!shopping.available && !shopping.legacyAllowed)) {
      setShoppingError(shopping.reason || t("Confirming shopping availability. Please retry."));
      return;
    }
    if (shopping.available) {
      setShoppingError("");
      const meals = days.flatMap(date => {
        const lists = getDayListsMultiWeek(date);
        return [...lists.breakfast, ...lists.lunch, ...lists.dinner, ...lists.snacks];
      });
      const selections = meals.map(meal => selectionForRecipe(
        canonicalShoppingRecipe(meal), sourceSlug || "meal-builder", { allowReview: true },
      ));
      const invalid = selections.find(value => !value.selection);
      if (!selections.length || invalid) {
        setShoppingError(invalid?.reason || t("No finalized meals were selected."));
        return;
      }
      const response = await shopping.send(selections.map(value => value.selection!), shopping.result?.committed === false);
      if (response?.committed) {
        toast({ title: t("addedTitle"), description: t("builderConfirmed") });
        setLocation(sourceSlug ? `/shopping-list-v2?from=${sourceSlug}` : "/shopping-list-v2");
        setPickerOpen(false); setSelectedDays([]);
      }
      return;
    }
    const ingredients = collectIngredients(days);
    if (ingredients.length === 0) {
      toast({
        title: t("No meals found"),
        description: t("Add meals to your plan first."),
        variant: "destructive",
      });
      return;
    }
    // Unresolved amounts travel with the list for review. An invalid value or a
    // missing name adds nothing, so a list is never silently partial.
    const amounts = ingredients.map((i) => classifyShoppingAmount(i.qty ?? (i as { original?: unknown }).original));
    if (ingredients.some((i, n) => !i.name?.trim() || !amounts[n])) {
      setShoppingError(t("Review ingredient names and quantities before adding to Shopping."));
      return;
    }
    setShoppingError("");
    const items = ingredients.map((i, n) => ({
      name: i.name,
      ...(shoppingMetadataEnabled && "ingredientMetadata" in i ? { ingredientMetadata: i.ingredientMetadata } : {}),
      quantity: amounts[n]!.quantity,
      ...(amounts[n]!.reviewText !== undefined ? { quantityReview: amounts[n]!.reviewText } : {}),
      unit: i.unit || "",
      notes: label,
    }));
    useShoppingListStore.getState().addItems(items);
    toast({
      title: t("Added to Shopping List"),
      description: [t("{{count}} items added to your Smart Grocery List", { count: ingredients.length }),
        amounts.some(a => a!.reviewText !== undefined)
          ? t("{{count}} need an amount. Review them on your list.", { count: amounts.filter(a => a!.reviewText !== undefined).length })
          : ""].filter(Boolean).join(" "),
    });
    const url = sourceSlug
      ? `/shopping-list-v2?from=${sourceSlug}`
      : "/shopping-list-v2";
    setLocation(url);
    setPickerOpen(false);
    setSelectedDays([]);
  }

  function handleSendDay() {
    if (!activeDayISO) return;
    const dayName = formatDateDisplay(activeDayISO, { weekday: "long" }, TZ);
    sendDays([activeDayISO], `${dayName} Meal Plan`);
  }

  function handleConfirmDays() {
    if (selectedDays.length === 0) return;
    const label =
      selectedDays.length === 1
        ? `${formatDateDisplay(selectedDays[0], { weekday: "long" }, TZ)} Meal Plan`
        : `${selectedDays.length}-Day Meal Plan`;
    sendDays(selectedDays, label);
  }

  function toggleDay(date: string) {
    setSelectedDays((prev) =>
      prev.includes(date) ? prev.filter((d) => d !== date) : [...prev, date]
    );
  }

  function handleOpenPicker() {
    const nowOpen = !pickerOpen;
    setPickerOpen(nowOpen);
    if (nowOpen) {
      setSelectedDays([]);
      fetchExtraWeeks(rollingDates);
    }
  }

  const activeDayName = displayDay(activeDayISO);

  const barStyle = isDesktop
    ? DESKTOP_CONTENT_BAR
    : {
        left: 0,
        right: 0,
        bottom: "calc(64px + var(--safe-bottom, 0px))",
      };

  return (
    <div className="fixed z-[60]" style={barStyle}>
      {pickerOpen && (
        <div className="bg-zinc-950/98 backdrop-blur-xl border-t border-white/20 px-4 py-4">
          <div className="container mx-auto">
            <div className="text-white text-sm font-semibold mb-1">
              {t("Choose days for your shopping list")}
            </div>
            <div className="text-white/40 text-xs mb-3">
              {fetchingWeeks ? t("Loading…") : t("Next 7 days from today's selected day")}
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mb-3">
              {rollingDates.map((date) => {
                const count = dayMealCounts[date] || 0;
                const selected = selectedDays.includes(date);
                const label = displayDay(date, true);
                return (
                  <button
                    key={date}
                    onClick={() => toggleDay(date)}
                    className={`flex items-center gap-2 px-3 py-2 rounded-lg border text-sm transition-all text-left ${
                      selected
                        ? "bg-emerald-600 border-emerald-400 text-white"
                        : count === 0
                          ? "bg-white/5 border-white/10 text-white/40 cursor-pointer"
                          : "bg-white/10 border-white/20 text-white hover:bg-white/15"
                    }`}
                  >
                    {selected ? (
                      <Check className="h-4 w-4 flex-shrink-0" />
                    ) : (
                      <div className="h-4 w-4 flex-shrink-0 rounded border border-white/30" />
                    )}
                    <div className="min-w-0">
                      <div className="font-medium truncate">{label}</div>
                      <div className="text-xs opacity-70">
                        {fetchingWeeks && getWeekStartFromDate(date, TZ) !== currentWeekStartISO
                          ? t("Loading…")
                          : count === 0
                            ? t("No meals")
                            : count === 1 ? t("{{count}} meal", { count }) : t("{{count}} meals", { count })}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
            <div className="flex gap-2">
              <Button
                variant="ghost"
                onClick={() => {
                  setPickerOpen(false);
                  setSelectedDays([]);
                }}
                className="flex-1 text-white/70 border border-white/20 hover:bg-white/10 min-h-[44px]"
              >
                {t("Cancel")}
              </Button>
              <Button
                onClick={handleConfirmDays}
                disabled={selectedDays.length === 0 || shopping.pending}
                className="flex-1 bg-emerald-600 hover:bg-emerald-700 text-white min-h-[44px]"
                data-testid="button-confirm-days-shopping"
              >
                <ShoppingCart className="h-4 w-4 mr-2" />
                {shopping.result?.committed === false ? t("Update Shopping") : selectedDays.length > 0
                  ? selectedDays.length === 1
                    ? t("Send {{count}} Day", { count: selectedDays.length })
                    : t("Send {{count}} Days", { count: selectedDays.length })
                  : t("Send Days")}
              </Button>
            </div>
          </div>
        </div>
      )}

      <div className="bg-gradient-to-r from-zinc-900/95 via-zinc-800/95 to-black/95 backdrop-blur-xl border-t border-white/20 shadow-2xl">
        {(shoppingError || shopping.message) && <p role="status" className="px-4 pt-2 text-xs text-white">{shoppingError || shopping.message}</p>}
        <div className="container mx-auto px-4 py-3">
          <div className="flex items-center gap-2">
            <div className="text-white text-sm font-semibold flex-1 hidden sm:block">
              {t("Shopping Ready")}
            </div>
            <Button
              onClick={handleSendDay}
              disabled={shopping.pending}
              className="flex-1 sm:flex-none min-h-[44px] bg-orange-600 hover:bg-orange-700 text-white border border-white/30"
              data-testid="button-send-day-shopping"
            >
              <ShoppingCart className="h-4 w-4 mr-2" />
              {shopping.result?.committed === false ? t("Update Shopping") : t("Send {{day}}", { day: activeDayName })}
            </Button>
            <Button
              onClick={handleOpenPicker}
              className={`flex-1 sm:flex-none min-h-[44px] border border-white/30 text-white ${
                pickerOpen
                  ? "bg-emerald-700 hover:bg-emerald-800"
                  : "bg-zinc-700 hover:bg-zinc-600"
              }`}
              data-testid="button-choose-days-shopping"
            >
              <CalendarDays className="h-4 w-4 mr-2" />
              {t("Choose Days")}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
