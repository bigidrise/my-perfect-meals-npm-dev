import { useConsumerCopy as usePageTitleCopy } from "@/i18n/useConsumerCopy";
import { BackNavigationLabel } from "@/components/navigation/BackNavigationLabel";
/**
 * My Perfect Buffet
 *
 * User describes the foods at a buffet (free-form or by category).
 * AI builds THREE distinct protein-centered plates from those foods,
 * honoring the user's full active nutrition profile. User picks one to log.
 *
 * No Google Places. No Restaurant Intelligence Engine. No chain menu data.
 * Source: "buffet" · nutritionStatus: "estimated"
 * Renders exclusively through AwayFromHomeMealCard.
 */

import { useState, useEffect } from "react";
import { useLocation } from "wouter";
import { motion, AnimatePresence } from "framer-motion";
import { useIsDesktop } from "@/hooks/useIsDesktop";
import { ChefHat, Loader2, RotateCcw, ChevronDown, ChevronUp, ArrowLeft } from "lucide-react";
import { apiRequest } from "@/lib/queryClient";
import { useAuth } from "@/contexts/AuthContext";
import { usePageTitle } from "@/contexts/PageTitleContext";
import AwayFromHomeMealCard from "@/components/away-from-home/AwayFromHomeMealCard";
import MealImageWithChefFallback from "@/components/away-from-home/GetawayMealImage";
import VoiceInputButton from "@/components/voice/VoiceInputButton";
import type { AwayFromHomeRecommendation } from "@shared/awayFromHome";
import { BC_GRADIENT, BC_HEADER } from "@/components/BusinessCenterShell";
import { HowThisWorksLink } from "@/components/ui/HowThisWorksLink";

const BUFFET_CACHE_KEY = "mpm.buffet.cache.v2";

const PLATE_LETTERS = ["A", "B", "C"];

const CATEGORY_KEYS = ["proteins", "vegetables", "starches", "sauces", "desserts", "beverages"];

export default function MyPerfectBuffetPage() {
  const [, setLocation] = useLocation();
  const isDesktop = useIsDesktop();
  const { user } = useAuth();
  const { t: translatePageTitle } = usePageTitleCopy();
  usePageTitle(translatePageTitle("My Perfect Buffet", { defaultValue: "My Perfect Buffet" }));

  const categoryFields = [
    { key: "proteins", label: translatePageTitle("Proteins"), placeholder: translatePageTitle("grilled chicken, brisket, shrimp...") },
    { key: "vegetables", label: translatePageTitle("Vegetables"), placeholder: translatePageTitle("green beans, roasted broccoli, salad bar...") },
    { key: "starches", label: translatePageTitle("Starches / Grains"), placeholder: translatePageTitle("mashed potatoes, rice, rolls...") },
    { key: "sauces", label: translatePageTitle("Sauces & Condiments"), placeholder: translatePageTitle("gravy, ranch, butter, salsa...") },
    { key: "desserts", label: translatePageTitle("Desserts"), placeholder: translatePageTitle("cake, fruit, cookies...") },
    { key: "beverages", label: translatePageTitle("Beverages"), placeholder: translatePageTitle("water, sweet tea, lemonade...") },
  ];

  const [foodsDescription, setFoodsDescription] = useState("");
  const [categories, setCategories] = useState<Record<string, string>>({});
  const [showCategories, setShowCategories] = useState(false);

  const [loading, setLoading] = useState(false);
  const [recommendations, setRecommendations] = useState<AwayFromHomeRecommendation[]>([]);
  const [error, setError] = useState<string | null>(null);

  // Restore last recommendations on mount
  useEffect(() => {
    try {
      const raw = localStorage.getItem(BUFFET_CACHE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as AwayFromHomeRecommendation[];
        if (Array.isArray(parsed) && parsed.length > 0 && parsed[0]?.meal) {
          setRecommendations(parsed);
        }
      }
    } catch { /* corrupt cache — ignore */ }
  }, []);

  if (!user) return null;

  // ── Submit ─────────────────────────────────────────────────────────────────
  async function handleSubmit() {
    const hasInput =
      foodsDescription.trim() ||
      Object.values(categories).some((v) => v.trim());
    if (!hasInput) {
      setError(translatePageTitle("Describe what's available at the buffet."));
      return;
    }

    setLoading(true);
    setError(null);
    setRecommendations([]);

    try {
      const body: Record<string, unknown> = { foodsDescription };
      const catPayload: Record<string, string> = {};
      for (const key of CATEGORY_KEYS) {
        if (categories[key]?.trim()) catPayload[key] = categories[key].trim();
      }
      if (Object.keys(catPayload).length > 0) body.categories = catPayload;

      const data = await apiRequest("/api/buffet/recommend", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      }) as { recommendations: AwayFromHomeRecommendation[] };

      const recs = data.recommendations ?? [];
      setRecommendations(recs);
      try { localStorage.setItem(BUFFET_CACHE_KEY, JSON.stringify(recs)); } catch {}
    } catch {
      setError(translatePageTitle("Something went wrong. Please try again."));
    } finally {
      setLoading(false);
    }
  }

  function reset() {
    setRecommendations([]);
    setError(null);
    setFoodsDescription("");
    setCategories({});
    try { localStorage.removeItem(BUFFET_CACHE_KEY); } catch {}
  }

  return (
    <motion.div
      className="min-h-screen pb-28"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      style={{
        backgroundImage: "linear-gradient(rgba(0,0,0,0.44), rgba(0,0,0,0.40)), url('/images/buffet-bg.jpg')",
        backgroundSize: "cover",
        backgroundPosition: "center 30%",
      }}
    >
      {/* ── Header ───────────────────────────────────────────────────────── */}
      <div
        className={`fixed top-0 left-0 right-0 z-50 ${BC_HEADER}`}
        style={{ paddingTop: "env(safe-area-inset-top, 0px)" }}
      >
        <div className="px-4 py-3 flex items-center gap-3 max-w-2xl mx-auto">
          <button
            onClick={() => setLocation("/social-hub")}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/10 text-white text-xs font-medium active:scale-[0.95] transition-transform"
          >
            ← <BackNavigationLabel />
          </button>
          <div className="flex-1 min-w-0">
            <h1 className="text-base font-bold text-white">{translatePageTitle("My Perfect Buffet")}</h1>
            <p className="text-xs text-white/60">{translatePageTitle("AI plate-building from what's available")}</p>
          </div>
          <div className="h-9 w-9 rounded-xl bg-orange-500/20 border border-orange-500/30 flex items-center justify-center">
            <ChefHat className="h-5 w-5 text-orange-400" />
          </div>
        </div>
      </div>

      <div
        className="px-4 max-w-2xl mx-auto space-y-5"
        style={{ paddingTop: "calc(env(safe-area-inset-top, 0px) + 5.5rem)" }}
      >
        {isDesktop && (
          <button
            onClick={() => setLocation("/social-hub")}
            className="flex items-center gap-2 text-orange-400 hover:text-orange-300 mb-2 transition-colors"
          >
            <ArrowLeft className="h-4 w-4" />
            <span className="text-sm font-medium"><BackNavigationLabel label="Social Hub" /></span>
          </button>
        )}
        <div className="flex justify-end">
          <HowThisWorksLink featureKey="buffet" labelKey="tutorialControl.howItWorks" />
        </div>
        <AnimatePresence mode="wait">
          {recommendations.length === 0 ? (
            <motion.div
              key="input"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              className="space-y-4"
            >
              {/* ── Intro card ─────────────────────────────────────────── */}
              <div className="p-4 rounded-2xl bg-black/40 border border-white/10">
                <p className="text-sm text-white leading-relaxed">
                  {translatePageTitle("Tell me what foods are available and I'll build three complete plate options for your goals. You pick the one you actually ate and log it.")}
                </p>
              </div>

              {/* ── Free-form entry ────────────────────────────────────── */}
              <div className="rounded-2xl bg-black/50 border border-white/10 overflow-hidden">
                <div className="px-4 pt-4 pb-2">
                  <p className="text-xs text-white font-semibold uppercase tracking-wider mb-2">
                    {translatePageTitle("What's at the buffet?")}
                  </p>
                  <textarea
                    value={foodsDescription}
                    onChange={(e) => setFoodsDescription(e.target.value)}
                    placeholder={translatePageTitle("They have grilled chicken, brisket, mashed potatoes, mac and cheese, green beans, salad bar, rolls, fruit, and cake...")}
                    className="w-full bg-transparent text-sm text-white placeholder-white/40 resize-none outline-none leading-relaxed min-h-[96px]"
                    rows={4}
                  />
                </div>

                {/* Voice button */}
                <div className="px-4 pb-4 flex items-center gap-3">
                  <VoiceInputButton
                    value={foodsDescription}
                    onChange={setFoodsDescription}
                    separator=", "
                    disabled={loading}
                    label={translatePageTitle("Describe buffet foods by voice")}
                  />
                  {foodsDescription && (
                    <button
                      onClick={() => setFoodsDescription("")}
                      className="text-xs text-white/60 active:text-white"
                    >
                      {translatePageTitle("Clear")}
                    </button>
                  )}
                </div>
              </div>

              {/* ── Optional categories ────────────────────────────────── */}
              <button
                onClick={() => setShowCategories((v) => !v)}
                className="flex items-center gap-2 text-xs text-white/80 px-1 font-medium"
              >
                {showCategories ? (
                  <><ChevronUp className="h-3.5 w-3.5" /> {translatePageTitle("Hide categories")}</>
                ) : (
                  <><ChevronDown className="h-3.5 w-3.5" /> {translatePageTitle("Add by category (optional)")}</>
                )}
              </button>

              <AnimatePresence>
                {showCategories && (
                  <motion.div
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: "auto" }}
                    exit={{ opacity: 0, height: 0 }}
                    className="overflow-hidden"
                  >
                    <div className="space-y-2">
                      {categoryFields.map(({ key, label, placeholder }) => (
                        <div key={key} className="rounded-xl bg-black/40 border border-white/15 px-4 py-3">
                          <p className="text-[11px] text-white font-semibold uppercase tracking-wider mb-1.5">
                            {label}
                          </p>
                          <input
                            type="text"
                            value={categories[key] ?? ""}
                            onChange={(e) =>
                              setCategories((prev) => ({ ...prev, [key]: e.target.value }))
                            }
                            placeholder={placeholder}
                            className="w-full bg-transparent text-sm text-white placeholder-white/35 outline-none"
                          />
                        </div>
                      ))}
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>

              {/* ── Error ─────────────────────────────────────────────── */}
              {error && (
                <p className="text-sm text-red-400 px-1">{error}</p>
              )}

              {/* ── Submit ────────────────────────────────────────────── */}
              <button
                onClick={handleSubmit}
                disabled={loading}
                className="w-full py-4 rounded-2xl bg-orange-600 text-white font-bold text-sm disabled:opacity-50 disabled:cursor-not-allowed active:scale-[0.98] transition-transform flex items-center justify-center gap-2"
              >
                {loading ? (
                  <><Loader2 className="h-4 w-4 animate-spin" /> {translatePageTitle("Building your plates...")}</>
                ) : (
                  <><ChefHat className="h-4 w-4" /> {translatePageTitle("Build My Plates")}</>
                )}
              </button>

              <p className="text-center text-[10px] text-white/50 px-4 leading-relaxed">
                {translatePageTitle("Nutrition values are estimated. Review before logging.")}
              </p>
            </motion.div>
          ) : (
            <motion.div
              key="result"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              className="space-y-6"
            >
              {/* ── Results header ─────────────────────────────────────── */}
              <div className="flex items-start justify-between">
                <div>
                  <p className="text-sm text-white font-semibold">{translatePageTitle("Choose Your Plate")}</p>
                  <p className="text-xs text-white/60 mt-0.5">
                    {translatePageTitle("Three options built from what's available. Log the one you ate.")}
                  </p>
                </div>
                <button
                  onClick={reset}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/10 text-white text-xs font-medium active:scale-[0.95] transition-transform shrink-0 ml-3"
                >
                  <RotateCcw className="h-3 w-3" /> {translatePageTitle("New Search")}
                </button>
              </div>

              {/* ── Three plate cards ──────────────────────────────────── */}
              {recommendations.map((rec, i) => (
                <div key={rec.id} className="space-y-2">
                  <div className="flex items-center gap-2 px-1">
                    <span className="text-[11px] font-bold text-orange-400 uppercase tracking-widest">
                      {translatePageTitle("Option {{letter}}", { letter: PLATE_LETTERS[i] ?? i + 1 })}
                    </span>
                    <div className="flex-1 h-px bg-white/10" />
                  </div>
                  <AwayFromHomeMealCard recommendation={rec} logOnly={true}
                    mealImage={<MealImageWithChefFallback key={rec.meal.imageUrl || rec.id}
                      src={rec.meal.imageUrl} name={rec.meal.name} />} />
                </div>
              ))}

              <p className="text-center text-[10px] text-white/40 px-4 leading-relaxed pb-2">
                {translatePageTitle('Tap "Log Macros" on the plate you actually ate.')}
              </p>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </motion.div>
  );
}
