import { isCustomerLanguage } from "@/i18n/languagePreference";
import { useConsumerCopy } from "@/i18n/useConsumerCopy";
import { usePreferenceDisplay } from "@/lib/preferenceDisplay";
/**
 * AwayFromHomeMealCard
 *
 * The single shared UI component for all Meals Away From Home features.
 * Accepts only AwayFromHomeRecommendation — no feature-specific props.
 *
 * This card does not know whether the recommendation came from:
 *   - Restaurant Guide
 *   - Fast Food Guide
 *   - Find Meals Near Me
 *   - My Perfect Buffet
 *
 * Features rendered from the model:
 *   - Restaurant identity + match label
 *   - Meal name + description
 *   - Macro display with correct disclosure (official / estimated / mixed)
 *   - "How to Order" structured block
 *   - Medical waiter script
 *   - Protocol badges
 *   - Buffet plate breakdown
 *   - Language translation (all user-visible text fields)
 *   - Log to Macros / Add to Plan actions (via MacroConfirmSheet)
 */

import { useState } from "react";
import { useLocation } from "wouter";
import { ChefHat, MapPin, Star, Info, ShoppingBag, Languages, RotateCcw, Loader2 } from "lucide-react";
import type {
  AwayFromHomeRecommendation,
  NutritionDataStatus,
  MedicalBadge,
} from "@shared/awayFromHome";
import { getNutritionDisclosure } from "@shared/awayFromHome";
import { macroLabel } from "./awayFromHomeTranslator";
import MacroConfirmSheet from "./MacroConfirmSheet";
import { cn } from "@/lib/utils";
import { apiRequest } from "@/lib/queryClient";
import { setQuickView } from "@/lib/macrosQuickView";
import { buildBiometricsUrl } from "@/lib/biometricsNavigation";
import { ChefFlowImage } from "@/components/ChefFlowImage";
import RestaurantPortions from "./RestaurantPortions";
import PlateItems from "./PlateItems";

// ── Translation types ─────────────────────────────────────────────────────────

interface AFHTranslation {
  lang: string;
  langLabel: string;
  mealName: string;
  mealDescription: string;
  reason: string;
  askFor: string;
  modifications: string[];
  swaps: string[];
  waiterScript: string;
  buffetFoods: string[];
}

const TRANSLATE_LANGS = [
  { code: "es", label: "Español" },
  { code: "fr", label: "Français" },
  { code: "de", label: "Deutsch" },
  { code: "zh", label: "中文" },
  { code: "ja", label: "日本語" },
  { code: "pt", label: "Português" },
  { code: "ar", label: "العربية" },
  { code: "hi", label: "हिन्दी" },
];

// ── Sub-components ────────────────────────────────────────────────────────────

function MacroCell({
  label,
  value,
  unit,
  status,
}: {
  label: string;
  value: number | undefined;
  unit: string;
  status: NutritionDataStatus;
}) {
  const display = macroLabel(value, status, unit);
  return (
    <div className="flex flex-col items-center">
      <span className="text-lg font-bold text-white leading-tight">{display}</span>
      <span className="text-[10px] text-white/80 uppercase tracking-wide">{label}</span>
    </div>
  );
}

function BadgePill({ badge }: { badge: MedicalBadge }) {
  // Resolve the three-state signal. Prefer `status` (server's authoritative field)
  // over the legacy `compatible: boolean` so alpha-gal protected meals render green
  // instead of red when the server omits the old `compatible` field.
  //
  //   protected   → green ✓  (no mammalian content detected)
  //   verify      → amber ⚠  (source uncertain — confirm with restaurant)
  //   incompatible → red ✕   (hard conflict — contains mammalian meat/fat)
  const state: "protected" | "verify" | "incompatible" = badge.status
    ? badge.status
    : badge.compatible
    ? "protected"
    : badge.color === "yellow"
    ? "verify"
    : "incompatible";

  const colorClass =
    state === "protected"
      ? "bg-emerald-600/30 text-emerald-300"
      : state === "verify"
      ? "bg-amber-600/30 text-amber-300"
      : "bg-red-600/30 text-red-300";
  const icon = state === "protected" ? "✓" : state === "verify" ? "⚠" : "✕";

  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold",
        colorClass
      )}
    >
      <span>{icon}</span>
      {badge.label || badge.condition}
    </span>
  );
}

function SectionLabel({ children }: { children: React.ReactNode }) {
  return (
    <p className="text-[10px] text-white/75 uppercase tracking-wider mb-1.5">{children}</p>
  );
}

function DisclosureRow({ status }: { status: NutritionDataStatus }) {
  const { i18n } = useConsumerCopy();
  const text = getNutritionDisclosure(
    status, i18n.resolvedLanguage || i18n.language
  );
  const color =
    status === "official"
      ? "text-white/70"
      : status === "mixed"
      ? "text-amber-400/70"
      : "text-orange-400/70";
  return (
    <div className={cn("flex items-start gap-1.5 text-[10px] leading-relaxed", color)}>
      <Info className="w-3 h-3 mt-0.5 shrink-0" />
      <span>{text}</span>
    </div>
  );
}

// ── Main Card ─────────────────────────────────────────────────────────────────

interface AwayFromHomeMealCardProps {
  /** Getaway supplies a static-only image fallback without changing other consumers. */
  mealImage?: import("react").ReactNode;
  recommendation: AwayFromHomeRecommendation;
  /** True while the page enriches this recommendation with a generated image. */
  imageLoading?: boolean;
  /** Optionally suppress actions (e.g., inside a preview or loading state). */
  actionsDisabled?: boolean;
  /** When true, only Log to Macros is available — Add to Meal Plan is hidden. */
  logOnly?: boolean;
  className?: string;
}

export default function AwayFromHomeMealCard({
  recommendation: rec,
  imageLoading = false,
  actionsDisabled = false,
  logOnly = false,
  className,
  mealImage,
}: AwayFromHomeMealCardProps) {
  const { t } = useConsumerCopy();
  const { getCuisinePreferenceDisplay, getMenuCategoryDisplay } = usePreferenceDisplay();
  const [, setLocation] = useLocation();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  // Translation state
  const [translateOpen, setTranslateOpen] = useState(false);
  const [translating, setTranslating] = useState(false);
  const [translated, setTranslated] = useState<AFHTranslation | null>(null);

  const { meal, recommendation, protocol, nutritionStatus, buffetItems } = rec;

  // Use translated text when available, otherwise fall through to original
  const displayName =
    rec.source === "buffet" &&
    !translated?.mealName &&
    (meal.name === "Recommended Plate" || meal.name === "Plato recomendado")
      ? t("Recommended Plate")
      : translated?.mealName || meal.name;
  const displayDescription = translated?.mealDescription || meal.description;
  const displayReason = translated?.reason || recommendation.reason;
  const originalAskFor = recommendation.howToOrder?.askFor;
  const displayAskFor =
    rec.source === "buffet" &&
    !translated?.askFor &&
    (originalAskFor === "Build Your Plate" || originalAskFor === "Arma tu plato")
      ? t("Build Your Plate")
      : translated?.askFor || originalAskFor;
  const displayModify = translated?.modifications || recommendation.howToOrder?.modify;
  const displaySwap = translated?.swaps || recommendation.howToOrder?.swap;
  const displayWaiterScript = translated?.waiterScript || recommendation.medicalWaiterScript;

  const hasHowToOrder =
    recommendation.howToOrder &&
    (recommendation.howToOrder.askFor ||
      recommendation.howToOrder.modify?.length ||
      recommendation.howToOrder.swap?.length);

  async function handleTranslate(langCode: string, langLabel: string) {
    if (translated?.lang === langCode) {
      setTranslateOpen(false);
      return;
    }
    setTranslating(true);
    setTranslateOpen(false);
    try {
      const content = {
        mealName: meal.name,
        mealDescription: meal.description || "",
        reason: recommendation.reason || "",
        askFor: recommendation.howToOrder?.askFor || "",
        modifications: recommendation.howToOrder?.modify || [],
        swaps: recommendation.howToOrder?.swap || [],
        waiterScript: recommendation.medicalWaiterScript || "",
        buffetFoods: buffetItems?.map((i) => i.food) || [],
      };
      const result = await apiRequest("/api/translate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ content, targetLanguage: langCode }),
      });
      setTranslated({
        lang: langCode,
        langLabel,
        mealName: result.mealName || meal.name,
        mealDescription: result.mealDescription || "",
        reason: result.reason || "",
        askFor: result.askFor || "",
        modifications: Array.isArray(result.modifications) ? result.modifications : [],
        swaps: Array.isArray(result.swaps) ? result.swaps : [],
        waiterScript: result.waiterScript || "",
        buffetFoods: Array.isArray(result.buffetFoods) ? result.buffetFoods : [],
      });
    } catch {
      // Fall back silently — original text remains
    } finally {
      setTranslating(false);
    }
  }

  function handleSuccess(action: "logged" | "planned") {
    setSuccessMessage(
      action === "logged"
        ? t("Logged to today's macros.")
        : t("Added to your meal plan.")
    );
    setTimeout(() => setSuccessMessage(null), 3000);
  }

  // Buffet (logOnly) — set QuickView and navigate to Biometrics for confirmation.
  // Values come directly from the plate the AI built; nothing is saved until
  // the user confirms from the Biometrics page.
  //
  // null = AI didn't know (shown as "—" on card) → passed as undefined to QuickView (unknown)
  // 0   = AI confirmed zero → passed as 0 (known absence)
  // number = known value → passed as-is
  function handleDirectLog() {
    const p  = rec.meal.proteinGrams            ?? 0;
    const sc = rec.meal.starchyCarbGrams;              // null | number | undefined
    const fc = rec.meal.fibrousCarbGrams;              // null | number | undefined
    const f  = rec.meal.fatGrams                ?? 0;
    const totalCarbs = rec.meal.carbohydrateGrams ?? ((sc ?? 0) + (fc ?? 0));
    const calories = Math.round(p * 4 + totalCarbs * 4 + f * 9);
    const dateISO = new Date().toISOString().slice(0, 10);
    setQuickView({
      ...(meal.serving ? { restaurantServing: meal.serving, title: meal.name } : {}),
      protein: p,
      carbs: totalCarbs,
      starchyCarbs: sc ?? undefined,
      fibrousCarbs: fc ?? undefined,
      fat: f,
      calories,
      ...(meal.serving ? { calories: meal.calories ?? calories } : {}),
      dateISO,
    });
    setLocation(buildBiometricsUrl({ section: "macros", from: "buffet" }));
  }

  return (
    <>
      <div
        className={cn(
          "rounded-2xl overflow-hidden text-white",
          "bg-gradient-to-br from-black/80 via-orange-950/60 to-black/90",
          "border border-white/8 shadow-xl",
          className
        )}
      >
        {/* ── Restaurant header ─────────────────────────────────────── */}
        <div className="px-4 pt-4 pb-3 border-b border-white/6">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 flex-wrap">
                <MapPin className="w-3 h-3 text-orange-400 shrink-0" />
                <span className="text-sm font-semibold text-white truncate">
                  {rec.restaurantName === "Buffet" ? t("Buffet") : rec.restaurantName}
                </span>
                {rec.restaurantCuisine && (
                  <span className="text-[10px] text-white/75">· {getCuisinePreferenceDisplay(rec.restaurantCuisine)}</span>
                )}
              </div>
              {rec.restaurantAddress && (
                <p className="text-[10px] text-white/75 mt-0.5 pl-4">{rec.restaurantAddress}</p>
              )}
              <div className="flex items-center gap-2 mt-1 pl-4 flex-wrap">
                {rec.restaurantRating != null && (
                  <span className="flex items-center gap-0.5 text-[10px] text-yellow-400">
                    <Star className="w-2.5 h-2.5 fill-yellow-400" />
                    {rec.restaurantRating.toFixed(1)}
                  </span>
                )}
                {rec.matchLabel && (
                  <span
                    className={cn(
                      "text-[10px] px-2 py-0.5 rounded-full font-medium",
                      rec.matchLabel === "Exact match"
                        ? "bg-emerald-600/25 text-emerald-300"
                        : rec.matchLabel === "Matches your diet"
                        ? "bg-orange-600/25 text-orange-300"
                        : "bg-white/10 text-white/80"
                    )}
                  >
                    {rec.matchLabel === "Exact match"
                      ? t("findMeals.exactMatch")
                      : rec.matchLabel === "Matches your diet"
                        ? t("findMeals.dietMatch")
                        : rec.matchLabel === "Limited match"
                          ? t("findMeals.limitedMatch")
                          : rec.matchLabel}
                  </span>
                )}
                {translated && (
                  <span className="text-[10px] px-2 py-0.5 rounded-full bg-blue-600/25 text-blue-300 font-medium">
                    🌐 {translated.langLabel}
                  </span>
                )}
              </div>
            </div>
            {rec.restaurantPhotoUrl && (
              <img
                src={rec.restaurantPhotoUrl}
                alt={rec.restaurantName}
                className="w-14 h-14 rounded-xl object-cover shrink-0 border border-white/10"
              />
            )}
          </div>
        </div>

        {/* ── Meal name + description ───────────────────────────────── */}
        <div className="px-4 pt-3">
          <div className="flex items-start gap-2">
            {mealImage ?? <ChefFlowImage
              src={meal.imageUrl}
              alt={meal.name}
              isLoading={imageLoading}
              className="w-16 h-16 rounded-xl shrink-0 border border-white/10"
            />}
            <div className="min-w-0">
              <p className="font-semibold text-white leading-snug">{displayName}</p>
              {displayDescription && (
                <p className="text-xs text-white/85 mt-0.5 leading-relaxed">{displayDescription}</p>
              )}
              {meal.category && (
                <span className="inline-block text-[10px] text-white/75 mt-1">
                  {getMenuCategoryDisplay(meal.category)}
                </span>
              )}
            </div>
          </div>
        </div>

        {/* ── Macros ───────────────────────────────────────────────── */}
        <div className="mx-4 mt-3 rounded-xl bg-black/30 border border-white/8 px-4 py-3">
          <div className="grid grid-cols-3 min-[480px]:grid-cols-5 gap-x-2 gap-y-3 text-center">
            <MacroCell label={t("Cal")}     value={meal.calories}                       unit=""  status={nutritionStatus} />
            <MacroCell label={t("Protein")} value={meal.proteinGrams}                   unit="g" status={nutritionStatus} />
            <MacroCell label={t("Starchy")} value={meal.starchyCarbGrams ?? undefined}  unit="g" status={nutritionStatus} />
            <MacroCell label={t("Fibrous")} value={meal.fibrousCarbGrams ?? undefined}  unit="g" status={nutritionStatus} />
            <MacroCell label={t("Fat")}     value={meal.fatGrams}                       unit="g" status={nutritionStatus} />
          </div>
          {meal.caloriesRange && (
            <p className="text-center text-[10px] text-orange-400/70 mt-1.5">
              {t("Range: {{low}}–{{high}} cal", { low: meal.caloriesRange.low, high: meal.caloriesRange.high })}
            </p>
          )}
        </div>

        {/* ── Recommendation reason ─────────────────────────────────── */}
        {displayReason && (
          <div className="px-4 mt-3">
            <p className="text-xs text-white/65 leading-relaxed">{displayReason}</p>
          </div>
        )}

        {/* ── Protocol badges ───────────────────────────────────────── */}
        {protocol.badges && protocol.badges.length > 0 && (
          <div className="px-4 mt-3">
            <div className="flex flex-wrap gap-1.5">
              {protocol.badges.map((b, i) => (
                <BadgePill key={i} badge={b} />
              ))}
            </div>
          </div>
        )}

        {/* ── How to order ──────────────────────────────────────────── */}
        {hasHowToOrder && (
          <div className="px-4 mt-4">
            <div className="bg-orange-950/30 border border-orange-900/30 rounded-xl px-3 py-3">
              <div className="flex items-center gap-1.5 mb-2">
                <ShoppingBag className="w-3.5 h-3.5 text-orange-400" />
                <SectionLabel>{t("How to order")}</SectionLabel>
              </div>
              {displayAskFor && (
                <p className="text-xs text-white font-medium mb-1">
                  {t("Ask for: {{request}}", { request: displayAskFor })}
                </p>
              )}
              {displayModify && displayModify.length > 0 && (
                <ul className="text-xs text-white/85 space-y-0.5 pl-1">
                  {displayModify.map((m, i) => (
                    <li key={i}>· {m}</li>
                  ))}
                </ul>
              )}
              {displaySwap && displaySwap.length > 0 && (
                <ul className="text-xs text-white/80 space-y-0.5 pl-1 mt-1">
                  {displaySwap.map((s, i) => (
                    <li key={i}>↔ {s}</li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        )}

        {/* ── Medical waiter script ─────────────────────────────────── */}
        {displayWaiterScript && (
          <div className="px-4 mt-3">
            <div className="bg-white/5 border border-white/8 rounded-xl px-3 py-2.5">
              <SectionLabel>{t("Say to your server")}</SectionLabel>
              <p className="text-xs text-white/90 leading-relaxed italic">
                "{displayWaiterScript}"
              </p>
            </div>
          </div>
        )}

        {/* ── Portion guidance ─────────────────────────────────────── */}
        {meal.serving && <div className="px-4"><RestaurantPortions noticeOnly serving={meal.serving} meal={{
          name: meal.name, calories: meal.calories!, protein: meal.proteinGrams!,
          carbs: meal.carbohydrateGrams!, fat: meal.fatGrams!,
        }} /></div>}
        {recommendation.portionGuidance && (
          <div className="px-4 mt-3">
            <p className="text-xs text-orange-300/70 leading-relaxed">
              {recommendation.portionGuidance}
            </p>
          </div>
        )}

        {/* ── Caution notes ─────────────────────────────────────────── */}
        {recommendation.cautionNotes && recommendation.cautionNotes.length > 0 && (
          <div className="px-4 mt-3">
            <div className="flex flex-col gap-1">
              {recommendation.cautionNotes.map((note, i) => (
                <p key={i} className="text-[11px] text-amber-400/80">
                  ⚠ {rec.source === "buffet" &&
                    (note === "Processing classification is uncertain because buffet ingredients and preparation were not verified." ||
                     note === "La clasificación del procesamiento es incierta porque no se verificaron los ingredientes ni la preparación del bufé.")
                      ? t("Processing classification is uncertain because buffet ingredients and preparation were not verified.")
                      : note}
                </p>
              ))}
            </div>
          </div>
        )}

        {/* ── Buffet plate breakdown ────────────────────────────────── */}
        {buffetItems && buffetItems.length > 0 && (
          <div className="px-4 mt-4">
            <SectionLabel>{t("Your plate")}</SectionLabel>
            <PlateItems items={buffetItems} translatedFoods={translated?.buffetFoods} />
          </div>
        )}

        {/* ── Disclosure ────────────────────────────────────────────── */}
        <div className="px-4 mt-3">
          <DisclosureRow status={nutritionStatus} />
        </div>

        {/* ── Translate ────────────────────────────────────────────── */}
        <div className="px-4 mt-3">
          {translating ? (
            <div className="flex items-center gap-2 py-2">
              <Loader2 className="w-3.5 h-3.5 text-blue-400 animate-spin" />
              <span className="text-xs text-blue-400">{t("Translating…")}</span>
            </div>
          ) : translateOpen ? (
            <div className="space-y-2">
              <p className="text-[10px] text-white/80 uppercase tracking-wider">{t("Translate to")}</p>
              <div className="flex flex-wrap gap-2">
                {TRANSLATE_LANGS.filter(lang => isCustomerLanguage(lang.code)).map(({ code, label }) => (
                  <button
                    key={code}
                    onClick={() => handleTranslate(code, label)}
                    className={cn(
                      "px-3 py-1.5 rounded-full text-xs font-medium transition-colors",
                      translated?.lang === code
                        ? "bg-blue-600 text-white"
                        : "bg-white/15 text-white"
                    )}
                  >
                    {label}
                  </button>
                ))}
                {translated && (
                  <button
                    onClick={() => { setTranslated(null); setTranslateOpen(false); }}
                    className="px-3 py-1.5 rounded-full text-xs font-medium bg-white/10 text-white/80 flex items-center gap-1"
                  >
                    <RotateCcw className="w-3 h-3" />
                    {t("Reset")}
                  </button>
                )}
                <button
                  onClick={() => setTranslateOpen(false)}
                  className="px-3 py-1.5 rounded-full text-xs font-medium bg-white/10 text-white/80"
                >
                  {t("Cancel")}
                </button>
              </div>
            </div>
          ) : (
            <button
              onClick={() => setTranslateOpen(true)}
              className="flex items-center gap-1.5 text-[11px] text-white bg-white/15 border border-white/25 px-3 py-1.5 rounded-full"
            >
              <Languages className="w-3 h-3" />
              {translated ? t("Translated: {{language}}", { language: translated.langLabel }) : t("Translate")}
            </button>
          )}
        </div>

        {/* ── Actions ───────────────────────────────────────────────── */}
        {!actionsDisabled && (
          <div className="px-4 mt-4 pb-4">
            {successMessage ? (
              <div className="w-full py-3 rounded-xl bg-emerald-900/40 border border-emerald-600/30 text-center">
                <span className="text-sm text-emerald-300 font-medium">{successMessage}</span>
              </div>
            ) : (
              <button
                onClick={logOnly ? handleDirectLog : () => setConfirmOpen(true)}
                className={`w-full py-3 rounded-xl text-white font-semibold text-sm ${logOnly
                  ? "bg-gradient-to-r from-zinc-900 via-zinc-800 to-black hover:from-zinc-800 hover:via-zinc-700 hover:to-zinc-900 border border-white/30 shadow-sm"
                  : "bg-orange-600"}`}
              >
                {logOnly ? t("Log Macros") : t("Log or Add to Plan")}
              </button>
            )}
          </div>
        )}
      </div>

      {/* ── Confirm sheet — only for non-buffet features (Restaurant / Fast Food / Find Meals) */}
      {!logOnly && (
        <MacroConfirmSheet
          recommendation={rec}
          open={confirmOpen}
          onClose={() => setConfirmOpen(false)}
          onSuccess={handleSuccess}
          logOnly={false}
        />
      )}
    </>
  );
}
