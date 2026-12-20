import { useMemo, useState, useEffect, useCallback } from "react";
import { useConsumerCopy as useTranslation } from "@/i18n/useConsumerCopy";
import { useAuth } from "@/contexts/AuthContext";
import { resolveDisplayCarbTargets } from "@/lib/macroResolver";
import { useTodayMacros } from "@/hooks/useTodayMacros";
import {
  MPM_GLASS,
  MPM_STICKY_FOOTER,
  MPM_MACRO_COLORS,
  getMacroProgressColor,
} from "@/components/glass/mpmGlassStandard";
import { Flame, RefreshCw, X } from "lucide-react";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import { PillButton } from "@/components/ui/pill-button";
import { remainingBuilderMacro, formatBuilderMacro, type BuilderMacroKey } from "@/lib/builderMacroCalculation";

export interface ConsumedMacros {
  protein: number;
  carbs: number;
  fat: number;
  starchyCarbs?: number;
  fibrousCarbs?: number;
  uncertainFields?: BuilderMacroKey[];
  estimated?: boolean;
  issues?: string[];
  unclassifiedCarbs?: number;
}

export interface MacroTargets {
  protein_g: number;
  carbs_g: number;
  fat_g: number;
  starchyCarbs_g?: number;
  fibrousCarbs_g?: number;
  calories_kcal?: number;
}

interface RemainingMacrosFooterProps {
  userId?: string;
  onSaveDay?: () => void;
  showSaveButton?: boolean;
  className?: string;
  consumedOverride?: ConsumedMacros;
  targetsOverride?: MacroTargets;
  layoutMode?: "sticky" | "inline";
  /** When true, shows an inline note that targets were updated mid-day */
  prescriptionChangedMidDay?: boolean;
  /** Short label for what caused the change, e.g. "ProCare override" */
  prescriptionChangeReason?: string;
  /** When true, renders skeleton shimmer bars instead of the "Set your macros" prompt */
  isLoading?: boolean;
}

export function RemainingMacrosFooter({
  userId,
  onSaveDay,
  showSaveButton = false,
  className = "",
  consumedOverride,
  targetsOverride,
  layoutMode = "sticky",
  prescriptionChangedMidDay,
  prescriptionChangeReason,
  isLoading = false,
}: RemainingMacrosFooterProps) {
  const { t } = useTranslation();
  const { user } = useAuth();
  const effectiveUserId = userId ?? user?.id ?? "";
  const todayMacros = useTodayMacros(effectiveUserId);

  // Re-compute targets whenever proStore/localStorage gets updated by the sync hook
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const handleUpdate = () => setTick(t => t + 1);
    window.addEventListener("mpm:targetsUpdated", handleUpdate);
    return () => window.removeEventListener("mpm:targetsUpdated", handleUpdate);
  }, []);

  // Dismiss state for the mid-day prescription changed banner
  const todayKey = new Date().toISOString().slice(0, 10); // YYYY-MM-DD
  const storageKey = `mpm:prescriptionBannerDismissed:${todayKey}`;
  // localStorage is intentional: survives a same-tab force-refresh AND a tab close,
  // but the key includes the current date (YYYY-MM-DD) so the dismissal naturally
  // expires at midnight when the key changes. sessionStorage would show the banner
  // again on any hard reload, which is worse UX.
  const [bannerDismissed, setBannerDismissed] = useState(() => {
    try {
      return localStorage.getItem(storageKey) === "1";
    } catch {
      return false;
    }
  });
  const dismissBanner = useCallback(() => {
    try {
      localStorage.setItem(storageKey, "1");
    } catch {
      // localStorage unavailable — suppress silently
    }
    setBannerDismissed(true);
  }, [storageKey]);

  // Presentation component — never resolves nutrition internally.
  // The parent workflow page must supply targetsOverride with pre-resolved targets.
  // When no targets are provided the component renders a "Set your macros" prompt.
  const targets = useMemo(() => {
    if (!targetsOverride) return { protein_g: 0, carbs_g: 0, fat_g: 0, starchyCarbs_g: 0, fibrousCarbs_g: 0 };
    const { starchyCarbs_g, fibrousCarbs_g } = resolveDisplayCarbTargets(targetsOverride);
    return { ...targetsOverride, starchyCarbs_g, fibrousCarbs_g };
  }, [targetsOverride, tick]);

  const hasTargets = targets.protein_g > 0 || targets.carbs_g > 0 || targets.fat_g > 0;

  const consumed = useMemo(() => {
    if (consumedOverride) {
      return {
        ...consumedOverride,
        starchyCarbs: consumedOverride.starchyCarbs ?? 0,
        fibrousCarbs: consumedOverride.fibrousCarbs ?? 0,
      };
    }
    return {
      protein: todayMacros.protein,
      carbs: todayMacros.starchyCarbs + todayMacros.fibrousCarbs,
      fat: todayMacros.fat,
      starchyCarbs: todayMacros.starchyCarbs ?? 0,
      fibrousCarbs: todayMacros.fibrousCarbs ?? 0,
    };
  }, [consumedOverride, todayMacros]);

  const remaining = useMemo(() => ({
    protein: remainingBuilderMacro(targets.protein_g, consumed.protein),
    carbs: remainingBuilderMacro(targets.carbs_g, consumed.carbs),
    fat: remainingBuilderMacro(targets.fat_g, consumed.fat),
    starchyCarbs: remainingBuilderMacro(targets.starchyCarbs_g ?? 0, consumed.starchyCarbs),
    fibrousCarbs: remainingBuilderMacro(targets.fibrousCarbs_g ?? 0, consumed.fibrousCarbs),
  }), [targets, consumed]);

  const colorState = useMemo(() => ({
    protein: getMacroProgressColor(consumed.protein, targets.protein_g),
    carbs: getMacroProgressColor(consumed.carbs, targets.carbs_g),
    fat: getMacroProgressColor(consumed.fat, targets.fat_g),
    starchyCarbs: getMacroProgressColor(consumed.starchyCarbs, targets.starchyCarbs_g ?? 0),
    fibrousCarbs: getMacroProgressColor(consumed.fibrousCarbs, targets.fibrousCarbs_g ?? 0),
  }), [consumed, targets]);

  const isInline = layoutMode === "inline";
  const containerClass = isInline 
    ? `w-full ${className}`
    : `${MPM_STICKY_FOOTER.container} ${className}`;
  const innerClass = isInline
    ? `${MPM_GLASS.medium} rounded-2xl p-4`
    : `${MPM_GLASS.medium} border-t border-white/10 ${MPM_STICKY_FOOTER.safeArea}`;
  const contentClass = isInline
    ? ""
    : MPM_STICKY_FOOTER.content;

  if (isLoading) {
    return (
      <div className={containerClass}>
        <div className={`${innerClass} px-4 py-3`}>
          <div className="flex items-center justify-center mb-2">
            <span className="text-white/70 text-xs font-medium uppercase tracking-wide">
              {t("remainingMacros.remainingToday")}
            </span>
          </div>
          <div className="grid gap-2 grid-cols-4">
            {[
              t("remainingMacros.protein"),
              t("remainingMacros.starchy"),
              t("remainingMacros.fibrous"),
              t("remainingMacros.fat"),
            ].map((label) => (
              <div key={label} className="flex flex-col items-center rounded-lg px-1.5 py-1.5 bg-black/20">
                <div className="text-[10px] uppercase tracking-wide mb-0.5 text-white/50">{label}</div>
                <div className="animate-pulse h-6 w-10 rounded bg-white/10 mb-1" />
                <div className="w-full h-1 bg-black/30 rounded-full overflow-hidden mt-1">
                  <div className="animate-pulse h-full w-1/3 bg-white/10 rounded-full" />
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  if (!hasTargets) {
    return (
      <div className={containerClass}>
        <div className={`${innerClass} px-4 py-3`}>
          <div className="flex items-center justify-center gap-2 text-white/60 text-sm">
            <Flame className="w-4 h-4" />
            <span>{t("remainingMacros.setMacrosPrompt")}</span>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className={containerClass} data-walkthrough-target="builder-remaining">
      <div className={innerClass}>
        <div className={contentClass}>
          {showSaveButton && onSaveDay && (
            <button
              onClick={() => {
                sessionStorage.setItem("biometrics:returnTo", window.location.pathname + window.location.search);
                sessionStorage.setItem("biometrics:showGuide", "1");
                onSaveDay();
              }}
              className="w-full mb-3 py-2.5 bg-gradient-to-r from-zinc-900 to-zinc-900 hover:from-zinc-900 hover:to-zinc-900 text-white text-sm font-semibold rounded-xl transition-all active:scale-[0.98] shadow-lg border-2 border-zinc-700/90"
            >
              {t("remainingMacros.saveDay")}
            </button>
          )}

          {prescriptionChangedMidDay && !bannerDismissed && (
            <div className="flex items-center gap-1.5 mb-2 px-1 py-1 rounded-lg bg-amber-500/10 border border-amber-500/20">
              <RefreshCw className="w-3 h-3 text-amber-400 shrink-0" />
              <span className="text-amber-300 text-xs flex-1">
                {prescriptionChangeReason
                  ? t("remainingMacros.targetsUpdatedReason", { reason: prescriptionChangeReason })
                  : t("remainingMacros.targetsUpdated")}
              </span>
              <button
                onClick={dismissBanner}
                aria-label={t("remainingMacros.dismiss")}
                className="text-amber-400/60 hover:text-amber-300 transition-colors p-0.5 shrink-0"
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          )}

          <div className="flex items-center justify-center mb-2 gap-1.5">
            <span className="text-white/70 text-xs font-medium uppercase tracking-wide">
              {t("remainingMacros.remainingToday")}
            </span>
            <MacroCoachSheet />
          </div>

          {/* 4-column layout: Protein, Starchy, Fibrous, Fat - NO CALORIES per product doctrine */}
          <div className="grid gap-2 grid-cols-4">
            <MacroCell
              label={t("remainingMacros.protein")}
              remaining={remaining.protein}
              target={targets.protein_g}
              consumed={consumed.protein}
              colorState={colorState.protein}
              incomplete={consumedOverride?.uncertainFields?.includes("protein")}
              suffix="g"
            />
            <MacroCell
              label={t("remainingMacros.starchy")}
              remaining={remaining.starchyCarbs}
              target={targets.starchyCarbs_g ?? 0}
              consumed={consumed.starchyCarbs}
              colorState={colorState.starchyCarbs}
              incomplete={consumedOverride?.uncertainFields?.includes("starchyCarbs")}
              suffix="g"
              isKeyMacro
            />
            <MacroCell
              label={t("remainingMacros.fibrous")}
              remaining={remaining.fibrousCarbs}
              target={targets.fibrousCarbs_g ?? 0}
              consumed={consumed.fibrousCarbs}
              colorState={colorState.fibrousCarbs}
              incomplete={consumedOverride?.uncertainFields?.includes("fibrousCarbs")}
              suffix="g"
            />
            <MacroCell
              label={t("remainingMacros.fat")}
              remaining={remaining.fat}
              target={targets.fat_g}
              consumed={consumed.fat}
              colorState={colorState.fat}
              incomplete={consumedOverride?.uncertainFields?.includes("fat")}
              suffix="g"
            />
          </div>
          {(consumedOverride?.estimated || consumedOverride?.issues?.length ||
            (consumedOverride?.unclassifiedCarbs ?? 0) > 0.01) && (
            <p className="text-[10px] text-white/60 mt-2">
              {consumedOverride?.estimated && t("Carb split estimated. ")}
              {(consumedOverride?.unclassifiedCarbs ?? 0) > 0.01 &&
                t("{{grams}}g other/unclassified carbs. ", { grams: Math.round(consumedOverride!.unclassifiedCarbs!) })}
              {consumedOverride?.issues?.join(". ")}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}

interface MacroCellProps {
  label: string;
  remaining: number;
  target: number;
  consumed: number;
  colorState: keyof typeof MPM_MACRO_COLORS;
  suffix?: string;
  isKeyMacro?: boolean;
  incomplete?: boolean;
}

function MacroCell({
  label,
  remaining,
  target,
  consumed,
  colorState,
  suffix = "",
  isKeyMacro = false,
  incomplete = false,
}: MacroCellProps) {
  const { t } = useTranslation();
  const isOver = consumed > target;
  const color = MPM_MACRO_COLORS[isOver ? "over" : colorState];
  const percentage = target > 0 ? Math.min(100, (consumed / target) * 100) : 0;

  return (
    <div className={`flex flex-col items-center rounded-lg px-1.5 py-1.5 ${
      isKeyMacro
        ? isOver
          ? "bg-red-950/40 border border-red-500/50"
          : "bg-amber-950/30 border border-amber-500/30"
        : "bg-black/20"
    }`}>
      <div className={`text-[10px] uppercase tracking-wide mb-0.5 ${isKeyMacro ? "text-amber-400 font-bold" : "text-white/50"}`}>
        {label}
      </div>
      <div className={`text-base font-bold ${isOver ? color.text : "text-white"}`}>
        {incomplete ? (isOver ? "≥ " : "≤ ") : ""}
        {isOver ? `+${formatBuilderMacro(-remaining)}` : formatBuilderMacro(remaining)}
        <span className="text-[10px] font-normal text-white/60">{suffix}</span>
      </div>
      {incomplete && <span className="text-[9px] text-white/60">{t("Incomplete")}</span>}
      <div className="w-full h-1 bg-black/30 rounded-full overflow-hidden mt-1">
        <div
          className={`h-full ${color.bg} transition-all duration-300`}
          style={{ width: `${percentage}%` }}
        />
      </div>
      {isKeyMacro && (
        <div className={`text-[9px] font-bold uppercase tracking-wider mt-1 ${isOver ? "text-red-400" : "text-amber-500/80"}`}>
          {isOver ? t("remainingMacros.overLimit") : t("remainingMacros.limit")}
        </div>
      )}
      {!isKeyMacro && isOver && <span className="text-[9px] text-pink-400">{t("Over limit")}</span>}
    </div>
  );
}

function MacroCoachSheet() {
  const { t } = useTranslation();
  return (
    <Sheet>
      <SheetTrigger asChild>
        <PillButton aria-label={t("remainingMacros.coach.infoAria")}>{t("remainingMacros.coach.info")}</PillButton>
      </SheetTrigger>
      <SheetContent
        side="bottom"
        className="bg-zinc-950 border-t border-white/10 text-white max-h-[80vh] overflow-y-auto rounded-t-3xl px-6 pb-10"
      >
        <SheetHeader className="text-left pt-6 pb-5 border-b border-white/10">
          <SheetTitle className="text-white text-lg font-bold">
            {t("remainingMacros.coach.title")}
          </SheetTitle>
          <p className="text-white/60 text-sm leading-relaxed mt-1">
            {t("remainingMacros.coach.subtitle")}
          </p>
        </SheetHeader>

        <div className="pt-5 space-y-5">
          <div className="bg-amber-500/10 border border-amber-500/25 rounded-2xl p-4">
            <div className="flex items-center gap-2 mb-2">
              <span className="text-lg">🟡</span>
              <span className="text-amber-400 font-semibold text-sm">{t("remainingMacros.coach.starchyTitle")}</span>
            </div>
            <ul className="text-white/75 text-sm space-y-1 leading-relaxed pl-1">
              <li>{t("remainingMacros.coach.starchy1")}</li>
              <li>{t("remainingMacros.coach.starchy2")}</li>
              <li>{t("remainingMacros.coach.starchy3")}</li>
            </ul>
          </div>

          <div className="bg-emerald-500/10 border border-emerald-500/25 rounded-2xl p-4">
            <div className="flex items-center gap-2 mb-2">
              <span className="text-lg">🟢</span>
              <span className="text-emerald-400 font-semibold text-sm">{t("remainingMacros.coach.flexTitle")}</span>
            </div>
            <ul className="text-white/75 text-sm space-y-1 leading-relaxed pl-1">
              <li>{t("remainingMacros.coach.flex1")}</li>
              <li>{t("remainingMacros.coach.flex2")}</li>
            </ul>
          </div>

          <div className="bg-white/5 border border-white/10 rounded-2xl p-4">
            <div className="flex items-center gap-2 mb-2">
              <span className="text-lg">⚪</span>
              <span className="text-white/80 font-semibold text-sm">{t("remainingMacros.coach.fatTitle")}</span>
            </div>
            <ul className="text-white/75 text-sm space-y-1 leading-relaxed pl-1">
              <li>{t("remainingMacros.coach.fat1")}</li>
              <li>{t("remainingMacros.coach.fat2")}</li>
            </ul>
          </div>

          <div className="bg-zinc-900 rounded-2xl p-4 text-center space-y-2">
            <p className="text-white/90 text-sm font-medium leading-relaxed">
              {t("remainingMacros.coach.closing1")}
            </p>
            <p className="text-white/40 text-xs">
              {t("remainingMacros.coach.closing2")}
            </p>
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
}
