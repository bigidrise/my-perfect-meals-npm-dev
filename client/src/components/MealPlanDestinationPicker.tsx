import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { ChevronLeft } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Drawer, DrawerContent, DrawerHeader, DrawerTitle } from "@/components/ui/drawer";
import { apiUrl } from "@/lib/resolveApiBase";
import { getAuthHeaders } from "@/lib/auth";
import { getActiveBuilderNs } from "@/lib/activeBuilderNs";
import { formatDateDisplay, getTodayISOSafe, getWeekStartFromDate } from "@/utils/midnight";
import { getRolling14Days, getRolling7Days } from "@/utils/dateRange";
import { getMyPerfectMenuSlotGuidance, getMyPerfectMenuSlotInstruction, isMyPerfectMenuSuggestedSlot } from "@/lib/myPerfectMenuSlotGuidance";
import { useConsumerCopy } from "@/i18n/useConsumerCopy";
import { useMenuDisplayCopy } from "@/i18n/useMenuDisplayCopy";
import {
  MY_PERFECT_MENU_BUILDERS,
  type MyPerfectMenuBuilderKey,
} from "@shared/builderNamespaces";

const TZ = "America/Chicago";

export type MealPlanSlot =
  | "breakfast"
  | "lunch"
  | "dinner"
  | "meal4"
  | "meal5"
  | "meal6"
  | "snacks";

export interface MealPlanDestination {
  dateISO: string;
  slot: MealPlanSlot;
  builderType: string;
  householdProfileId?: string;
  builderKey?: MyPerfectMenuBuilderKey;
}

const SLOT_OPTIONS: Array<{ value: MealPlanSlot; label: string; emoji: string }> = [
  { value: "breakfast", label: "Meal 1", emoji: "1️⃣" },
  { value: "lunch", label: "Meal 2", emoji: "2️⃣" },
  { value: "dinner", label: "Meal 3", emoji: "3️⃣" },
  { value: "meal4", label: "Meal 4", emoji: "4️⃣" },
  { value: "meal5", label: "Meal 5", emoji: "5️⃣" },
  { value: "meal6", label: "Meal 6", emoji: "6️⃣" },
  { value: "snacks", label: "Snack", emoji: "🍎" },
];

interface MealPlanDestinationPickerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  busy?: boolean;
  busyLabel?: string;
  busyContent?: ReactNode;
  builderKey?: MyPerfectMenuBuilderKey;
  householdProfileId?: string;
  resolvedNamespace?: string;
  authorityRequired?: boolean;
  authorityReady?: boolean;
  authoritySubjectId?: string;
  authorityLoading?: boolean;
  onRetryAuthority?: () => Promise<void>;
  /** Opt-in Menu guidance only; other callers retain their existing behavior. */
  menuIdeaType?: string;
  /** Day and slot already chosen on a Builder; applied once its board is checked. */
  initialDestination?: { dateISO: string; slot: MealPlanSlot } | null;
  onSelect: (destination: MealPlanDestination) => void | Promise<void>;
}

export function MealPlanDestinationPicker({
  open,
  onOpenChange,
  title,
  busy = false,
  busyLabel,
  busyContent,
  builderKey,
  householdProfileId,
  resolvedNamespace,
  authorityRequired = false,
  authorityReady = false,
  authoritySubjectId,
  authorityLoading = false,
  onRetryAuthority,
  menuIdeaType,
  initialDestination,
  onSelect,
}: MealPlanDestinationPickerProps) {
  const { t, i18n } = useConsumerCopy();
  const menuCopy = useMenuDisplayCopy();
  const busyCopy = busyLabel ?? t("Creating your meal…");
  const instructionCopy = menuCopy.instructions[menuIdeaType ?? ""];
  const todayISO = getTodayISOSafe(TZ);
  const dates = getRolling14Days(todayISO);
  const mobileDates = getRolling7Days(todayISO);
  const [selectedDate, setSelectedDate] = useState(todayISO);
  const [selectedSlot, setSelectedSlot] = useState<MealPlanSlot | null>(null);
  const [pendingSlot, setPendingSlot] = useState<{ dateISO: string; slot: MealPlanSlot } | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [slotGuidance, setSlotGuidance] = useState<ReturnType<typeof getMyPerfectMenuSlotGuidance>>();
  const slotGuidanceRef = useRef<HTMLDivElement>(null);
  const [boardDays, setBoardDays] = useState<Record<string, any> | null>(null);
  const [boardLoading, setBoardLoading] = useState(false);
  const [verifiedScopeKey, setVerifiedScopeKey] = useState<string | null>(null);
  const [boardError, setBoardError] = useState<string | null>(null);
  const cache = useRef<Record<string, Record<string, any> | null>>({});
  const requestSequence = useRef(0);
  const authoritativeNamespace = resolvedNamespace ?? (
    builderKey ? MY_PERFECT_MENU_BUILDERS[builderKey].namespace : undefined
  );
  const authorityBlocked = authorityRequired && (
    !authorityReady || !resolvedNamespace || !authoritySubjectId
  );

  const scopeKeyForDate = useCallback((dateISO: string) =>
    JSON.stringify([
      getWeekStartFromDate(dateISO, TZ),
      authoritySubjectId || householdProfileId || "owner",
      authoritativeNamespace || "legacy",
    ]),
    [authoritySubjectId, householdProfileId, authoritativeNamespace]
  );

  const previewVerified = !authorityRequired ||
    verifiedScopeKey === scopeKeyForDate(selectedDate);

  const fetchWeek = useCallback(async (dateISO: string) => {
    if (authorityBlocked) {
      ++requestSequence.current;
      setBoardDays(null);
      setVerifiedScopeKey(null);
      setConfirming(false);
      setSelectedSlot(null);
      setBoardLoading(false);
      return;
    }
    const weekStart = getWeekStartFromDate(dateISO, TZ);
    const scopeKey = scopeKeyForDate(dateISO);
    if (cache.current[scopeKey] !== undefined) {
      ++requestSequence.current;
      setBoardDays(cache.current[scopeKey]);
      setVerifiedScopeKey(scopeKey);
      setBoardLoading(false);
      setBoardError(null);
      return;
    }
    const sequence = ++requestSequence.current;
    setBoardLoading(true);
    setVerifiedScopeKey(null);
    setBoardDays(null);
    setBoardError(null);
    try {
      const params = new URLSearchParams({ week: weekStart });
      if (authorityRequired && !householdProfileId && resolvedNamespace) {
        params.set("bt", resolvedNamespace);
      } else if (builderKey) {
        params.set("mpmBuilderKey", builderKey);
        if (householdProfileId) params.set("householdProfileId", householdProfileId);
      } else {
        const builderType = getActiveBuilderNs();
        if (builderType) params.set("bt", builderType);
      }
      const response = await fetch(
        apiUrl(`/api/weekly-board?${params.toString()}`),
        { credentials: "include", cache: "no-store", headers: getAuthHeaders() },
      );
      if (!response.ok) throw new Error("We couldn't check your current meal plan.");
      const payload = await response.json();
      if (authorityRequired) {
        const expectedNamespace = householdProfileId
          ? `household:${householdProfileId}:${resolvedNamespace}`
          : resolvedNamespace;
        if (
          payload?.boardNamespace !== expectedNamespace ||
          payload?.subjectId !== authoritySubjectId
        ) {
          throw new Error("We couldn't check your current meal plan.");
        }
      }
      const days = payload?.week?.days ?? null;
      if (!days) {
        throw new Error("We couldn't check your current meal plan.");
      }
      if (sequence === requestSequence.current) {
        cache.current[scopeKey] = days;
        setBoardDays(days);
        setVerifiedScopeKey(scopeKey);
      }
    } catch (error) {
      if (sequence === requestSequence.current) {
        setBoardDays(null);
        setBoardError("We couldn't check your current meal plan.");
      }
    } finally {
      if (sequence === requestSequence.current) setBoardLoading(false);
    }
  }, [authoritativeNamespace, builderKey, householdProfileId, authorityBlocked, authorityRequired, resolvedNamespace, authoritySubjectId, scopeKeyForDate]);

  useEffect(() => {
    if (!open) return;
    cache.current = {};
    const preset = initialDestination && dates.includes(initialDestination.dateISO) ? initialDestination : null;
    setPendingSlot(preset);
    setSelectedDate(preset?.dateISO ?? todayISO);
    setSelectedSlot(null);
    setConfirming(false);
    setSlotGuidance(undefined);
    fetchWeek(todayISO);
  }, [open, todayISO, fetchWeek, menuIdeaType]);

  useEffect(() => {
    if (open) fetchWeek(selectedDate);
  }, [open, selectedDate, fetchWeek]);

  useEffect(() => {
    if (slotGuidance) slotGuidanceRef.current?.scrollIntoView?.({ block: "nearest" });
  }, [slotGuidance]);

  const existingMeal = selectedSlot ? boardDays?.[selectedDate]?.[selectedSlot]?.[0] : null;
  const boardErrorText = boardError === "We couldn't check your current meal plan."
    ? t("We couldn't check your current meal plan.") : boardError;

  const selectSlot = (slot: MealPlanSlot) => {
    if (busy || authorityBlocked || !previewVerified || boardLoading || boardError || !boardDays) return;
    setPendingSlot(null);
    const guidance = getMyPerfectMenuSlotGuidance(menuIdeaType, slot);
    if (guidance) {
      setSlotGuidance({ ...guidance });
      return;
    }
    setSlotGuidance(undefined);
    setSelectedSlot(slot);
    const occupied = slot !== "snacks" && (boardDays?.[selectedDate]?.[slot]?.length ?? 0) > 0;
    if (occupied) {
      setConfirming(true);
      return;
    }
    onSelect({
      dateISO: selectedDate,
      slot,
      builderType: authoritativeNamespace || getActiveBuilderNs() || "",
        householdProfileId,
        builderKey,
    });
  };

  useEffect(() => {
    if (!open || !pendingSlot || pendingSlot.dateISO !== selectedDate) return;
    if (busy || authorityBlocked || !previewVerified || boardLoading || boardError) return;
    if (!boardDays?.[pendingSlot.dateISO]) return;
    selectSlot(pendingSlot.slot);
  });

  return (
    <Drawer open={open} onOpenChange={(next) => !busy && onOpenChange(next)}>
      <DrawerContent className="max-h-[95dvh] overflow-y-auto border-t border-white/20 bg-black/95">
        {busy && busyContent ? (
          <div className="px-5 pb-10 pt-6">
            <DrawerHeader className="pb-2 text-center">
              <DrawerTitle className="text-lg text-white">{t("Preparing Your Meal")}</DrawerTitle>
              <p className="mt-1 truncate px-4 text-sm text-white/60">{title}</p>
            </DrawerHeader>
            {busyContent}
          </div>
        ) : confirming && !authorityBlocked && previewVerified ? (
          <div className="p-6 pb-10">
            <button type="button" onClick={() => setConfirming(false)} className="mb-5 flex items-center gap-1 text-sm text-white/50">
              <ChevronLeft className="h-4 w-4" /> {t("Back")}
            </button>
            <p className="text-center text-base font-semibold text-white">{t("Replace existing meal?")}</p>
            <p className="mb-6 mt-1 px-4 text-center text-sm text-white/50">
              {t("“{{name}}” is already in this slot.", { name: existingMeal?.title || existingMeal?.name || t("This meal") })}
            </p>
            <Button
              className="mb-3 h-14 w-full rounded-full bg-violet-600 text-base font-semibold text-white hover:bg-violet-500"
              disabled={busy || authorityBlocked || !previewVerified || boardLoading || Boolean(boardError) || !boardDays || !selectedSlot}
              onClick={() => selectedSlot && onSelect({
                dateISO: selectedDate,
                slot: selectedSlot,
                builderType: authoritativeNamespace || getActiveBuilderNs() || "",
        householdProfileId,
        builderKey,
              })}
            >
              {busy ? busyCopy : t("Replace and Create")}
            </Button>
            <Button variant="ghost" className="h-12 w-full text-base text-white/60" disabled={busy} onClick={() => setConfirming(false)}>
              {t("Cancel")}
            </Button>
          </div>
        ) : (
          <>
            <DrawerHeader className="pb-0 text-center">
              <DrawerTitle className="text-lg text-white">{t("Add to Plan")}</DrawerTitle>
              <p className="mt-1 truncate px-4 text-sm text-white/60">{title}</p>
              {getMyPerfectMenuSlotInstruction(menuIdeaType) && (
                <p className="mt-2 px-4 text-sm text-violet-100">
                  {instructionCopy?.pickerMessage}
                </p>
              )}
            </DrawerHeader>
            <div className="px-4 pb-2 pt-4">
              <p className="mb-2 text-xs uppercase tracking-widest text-white/40">{t("Day")}</p>
              <div className="grid grid-cols-4 gap-2 sm:hidden">
                {mobileDates.map((dateISO) => {
                  const active = selectedDate === dateISO;
                  const isToday = dateISO === todayISO;
                  return (
                    <button
                      type="button"
                      key={dateISO}
                      disabled={busy}
                      onClick={() => { setPendingSlot(null); setSelectedDate(dateISO); setSelectedSlot(null); setSlotGuidance(undefined); }}
                      className={`flex min-h-16 min-w-0 flex-col items-center justify-center rounded-xl border px-1 transition-all ${
                        active ? "border-violet-500 bg-violet-600 text-white" : "border-white/15 bg-white/5 text-white/80"
                      }`}
                    >
                      <span className={`whitespace-nowrap text-[11px] font-semibold uppercase leading-none ${active ? "text-white" : "text-white/60"}`}>
                        {isToday ? t("Today") : formatDateDisplay(dateISO, { weekday: "short" }, TZ, i18n.resolvedLanguage)}
                      </span>
                      <span className="mt-1 text-lg font-bold leading-none">{formatDateDisplay(dateISO, { day: "numeric" }, TZ, i18n.resolvedLanguage)}</span>
                    </button>
                  );
                })}
              </div>
              <div className="no-scrollbar hidden gap-2 overflow-x-auto pb-1 sm:flex">
                {dates.map((dateISO) => {
                  const active = selectedDate === dateISO;
                  const isToday = dateISO === todayISO;
                  return (
                    <button
                      type="button"
                      key={dateISO}
                      disabled={busy}
                      onClick={() => { setPendingSlot(null); setSelectedDate(dateISO); setSelectedSlot(null); setSlotGuidance(undefined); }}
                      className={`flex h-14 w-12 flex-shrink-0 flex-col items-center justify-center rounded-xl border transition-all ${
                        active ? "border-violet-600 bg-violet-600 text-white" : "border-white/15 bg-white/5 text-white/70"
                      }`}
                    >
                      <span className={`text-[10px] font-medium ${active ? "text-white/80" : "text-white/40"}`}>
                        {isToday ? t("Today") : formatDateDisplay(dateISO, { weekday: "short" }, TZ, i18n.resolvedLanguage)}
                      </span>
                      <span className="text-base font-bold leading-tight">{formatDateDisplay(dateISO, { day: "numeric" }, TZ, i18n.resolvedLanguage)}</span>
                    </button>
                  );
                })}
              </div>
            </div>
            <div className="px-4 pb-8 pt-3">
              <p className="mb-2 text-xs uppercase tracking-widest text-white/40">{t("Meal")}</p>
              {slotGuidance && (
                <div ref={slotGuidanceRef} role="status" aria-live="polite" className="mb-3 rounded-xl border border-violet-300/30 bg-violet-950/40 p-3 text-sm text-violet-100">
                  <p className="font-semibold">{menuCopy.guidance.title}</p>
                  <p className="mt-1">{menuCopy.guidance.message}</p>
                </div>
              )}
              {authorityBlocked && (
                <div role="status" aria-live="polite" className="mb-3 rounded-xl border border-white/20 bg-white/5 p-3 text-sm text-white">
                  <p>{authorityLoading
                    ? t("Checking your current food context…")
                    : t("We couldn't resolve the assigned Meal Builder. Please try again.")}</p>
                  {!authorityLoading && onRetryAuthority && (
                    <button
                      type="button"
                      onClick={() => { void onRetryAuthority(); }}
                      className="mt-2 font-semibold text-violet-200 underline"
                    >
                      {t("Try again")}
                    </button>
                  )}
                </div>
              )}
              {boardError && !authorityBlocked && (
                <div className="mb-3 rounded-xl border border-red-300/25 bg-red-950/40 p-3 text-sm text-red-100">
                  <p>{boardErrorText}</p>
                  <button type="button" onClick={() => fetchWeek(selectedDate)} className="mt-2 font-semibold text-violet-200 underline">
                    {t("Try again")}
                  </button>
                </div>
              )}
              <div className="space-y-2">
                {SLOT_OPTIONS.map((option) => {
                  const existing = previewVerified ? boardDays?.[selectedDate]?.[option.value]?.[0] : undefined;
                  const occupied = option.value !== "snacks" && Boolean(existing);
                  const suggested = isMyPerfectMenuSuggestedSlot(menuIdeaType, option.value);
                  return (
                    <button
                      type="button"
                      key={option.value}
                      disabled={busy || authorityBlocked || !previewVerified || boardLoading || Boolean(boardError) || !boardDays}
                      onClick={() => selectSlot(option.value)}
                      className={`flex w-full items-center gap-3 rounded-xl border px-4 py-3 transition-all hover:bg-white/10 disabled:opacity-60 ${
                        suggested
                          ? "border-violet-400 bg-violet-900/20 shadow-[0_0_12px_rgba(167,139,250,0.2)]"
                          : "border-white/15 bg-white/5"
                      }`}
                    >
                      <span className="text-2xl">{option.emoji}</span>
                      <div className="min-w-0 flex-1 text-left">
                         <p className="flex flex-wrap items-center gap-x-2 text-sm font-medium text-white">
                           <span>{menuCopy.slots[option.value] ?? option.label}</span>
                           {suggested && option.value !== "snacks" && (
                             <span className="text-xs font-semibold text-violet-200">{t("Suggested slot")}</span>
                           )}
                         </p>
                        {occupied && <p className="truncate text-xs text-white/40">{existing?.title || existing?.name}</p>}
                      </div>
                      <span className={`text-xs font-medium ${occupied ? "text-amber-400/80" : "text-violet-300"}`}>
                        {busy && selectedSlot === option.value ? busyCopy : authorityBlocked || !previewVerified || boardLoading || boardError || !boardDays ? "—" : occupied ? t("Replace") : t("Available")}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </>
        )}
      </DrawerContent>
    </Drawer>
  );
}