import { canLogNutrition } from "@shared/knownNutrition";
import { useEffect, useState } from "react";
import { useConsumerCopy } from "@/i18n/useConsumerCopy";
import { useAuth } from "@/contexts/AuthContext";
import { useToast } from "@/hooks/use-toast";
import {
  normalizeBoardSlotForMacroLog,
  type BoardMealSlot,
} from "@/lib/mealSlots";
import { canLogMealToMacros, markMealLogged } from "@/lib/macroLogGuard";
import type { MacroSourceSlug } from "@/lib/macroSourcesConfig";
import { Check, Loader2 } from "lucide-react";
import { mealMacroSnapshot } from "@/lib/mealMacroSnapshot";

export type MacroSource = {
  protein: number;
  carbs: number;
  starchyCarbs?: number;
  fibrousCarbs?: number;
  fat: number;
  calories?: number;
  dateISO?: string;
  mealSlot?: BoardMealSlot | null;
  servings?: number;
};

function buildFingerprint(p: number, c: number, f: number, cal: number): string {
  return `bridge_${p}p_${c}c_${f}f_${cal}cal`;
}

export default function MacroBridgeButton({
  meal,
  label: customLabel,
  source,
}: {
  meal: MacroSource;
  label?: string;
  source?: MacroSourceSlug;
}) {
  const { t } = useConsumerCopy();
  const label = customLabel ?? t("Log Macros");
  const { user } = useAuth();
  const { toast } = useToast();
  const [status, setStatus] = useState<"idle" | "loading" | "logged">("idle");

  const snapshot = mealMacroSnapshot(meal);
  const p = snapshot.protein;
  const c = snapshot.carbs;
  const f = snapshot.fat;
  const cal = snapshot.calories;
  // Send null when no genuine starchy/fibrous split is available so the server's
  // fallback classifier can run (treats all carbs as starchy when split is unknown).
  const sc = snapshot.starchyCarbs == null ? null : snapshot.starchyCarbs;
  const fc = snapshot.fibrousCarbs == null ? null : snapshot.fibrousCarbs;

  const userId = user?.id ?? "";
  // Preserve existing daily logging identifiers without rounding stored nutrition.
  const fingerprint = buildFingerprint(
    Math.round(p),
    Math.round(c),
    Math.round(f),
    Math.round(cal),
  );

  useEffect(() => {
    if (userId && !canLogMealToMacros(userId, fingerprint)) {
      setStatus("logged");
    }
  }, [userId, fingerprint]);

  async function click() {
    if (status !== "idle") return;
    if (!canLogNutrition(meal)) {
      toast({ title: t("Review incomplete nutrition before logging."), variant: "destructive" });
      return;
    }
    setStatus("loading");
    try {
      const { post } = await import("@/lib/api");
      await post("/api/macros/log", {
        loggedAt: meal.dateISO ? `${meal.dateISO}T12:00:00.000Z` : new Date().toISOString(),
        mealType: normalizeBoardSlotForMacroLog(meal.mealSlot),
        kcal: cal,
        protein: p,
        carbs: c,
        fat: f,
        starchyCarbs: sc,
        fibrousCarbs: fc,
        source: source ?? "meal-card",
      });
      markMealLogged(userId, fingerprint);
      setStatus("logged");
      window.dispatchEvent(new CustomEvent("macros:updated"));
      toast({ title: t("Logged to Macros!"), description: t("{{label}} added to today's totals.", { label }) });
    } catch {
      setStatus("idle");
      toast({ title: t("Logging failed"), description: t("Could not log macros. Please try again."), variant: "destructive" });
    }
  }

  return (
    <button
      type="button"
      onClick={click}
      disabled={status !== "idle"}
      className="w-full px-3 py-2 rounded-2xl bg-gradient-to-r from-zinc-900 via-zinc-800 to-black text-white text-center text-sm border border-white/30 shadow-sm active:scale-[0.98] focus:outline-none focus:ring-2 focus:ring-white/30 disabled:opacity-70 disabled:cursor-not-allowed flex items-center justify-center gap-1.5"
      aria-label={label}
      data-testid="button-macrobridge"
    >
      {status === "loading" && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
      {status === "logged" && <Check className="w-3.5 h-3.5 text-emerald-400" />}
      {status === "logged" ? t("Logged ✓") : status === "loading" ? t("Logging…") : label}
    </button>
  );
}
