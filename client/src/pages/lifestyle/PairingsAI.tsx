import { BackNavigationLabel } from "@/components/navigation/BackNavigationLabel";
import { useState, useEffect } from "react";
import { useTranslation } from "react-i18next";
import { motion } from "framer-motion";
import { useLocation } from "wouter";
import { ArrowLeft, Sparkles, Wine, Beer } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { DietCuisineControlRow } from "@/components/ui/DietCuisineControlRow";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { GlassButton } from "@/components/glass";
import CometBar from "@/components/CometBar";
import MealGenerationProgress from "@/components/MealGenerationProgress";
import { useToast } from "@/hooks/use-toast";
import { apiUrl } from "@/lib/resolveApiBase";
import { getAuthHeaders } from "@/lib/auth";
import PhaseGate from "@/components/PhaseGate";
import { useCopilotPageExplanation } from "@/components/copilot/useCopilotPageExplanation";
import { SafetyGuardToggle } from "@/components/SafetyGuardToggle";
import { SafetyGuardBanner } from "@/components/SafetyGuardBanner";
import { GlucoseGuardToggle } from "@/components/GlucoseGuardToggle";
import { useSafetyGuardPrecheck } from "@/hooks/useSafetyGuardPrecheck";
import { useIsDesktop } from "@/hooks/useIsDesktop";
import PairingResultCard from "@/components/pairings/PairingResultCard";
import { PillButton } from "@/components/ui/pill-button";
import { HowThisWorksLink } from "@/components/ui/HowThisWorksLink";
import {
  isAllergyRelatedError,
  formatAllergyAlertDescription,
} from "@/utils/allergyAlert";

type Mode = "pairing" | "discovery";
type Category = "wine" | "beer" | "both";

const STORAGE_KEY = "mpm_pairings_ai_results";

function loadPersistedResults(): { results: any; input: string; mode: Mode; category: Category } | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function persistResults(results: any, input: string, mode: Mode, category: Category) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ results, input, mode, category }));
  } catch {}
}

function clearPersistedResults() {
  localStorage.removeItem(STORAGE_KEY);
}

export default function PairingsAI() {
  const { t } = useTranslation();
  const localizedPageTitle = t("pairingTools.pairingsTitle");
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const isDesktop = useIsDesktop();
  const { user } = useAuth();
  useCopilotPageExplanation();

  const persisted = loadPersistedResults();
  const [cuisineOverrideEnabled, setCuisineOverrideEnabled] = useState(false);
  const [cuisineOverrideValue, setCuisineOverrideValue] = useState("");
  const [dietOverrideEnabled, setDietOverrideEnabled] = useState(false);
  const [dietOverrideValue, setDietOverrideValue] = useState("");

  const [mode, setMode] = useState<Mode>(persisted?.mode ?? "pairing");
  const [category, setCategory] = useState<Category>(persisted?.category ?? "both");
  const [input, setInput] = useState(persisted?.input ?? "");
  const [isGenerating, setIsGenerating] = useState(false);
  const [progress, setProgress] = useState(0);
  const [results, setResults] = useState<any>(persisted?.results ?? null);

  const [safetyEnabled, setSafetyEnabled] = useState(true);
  const [pendingGeneration, setPendingGeneration] = useState(false);

  const {
    checking: safetyChecking,
    alert: safetyAlert,
    checkSafety,
    clearAlert: clearSafetyAlert,
    setAlert: setSafetyAlert,
    setOverrideToken,
    overrideToken,
    hasActiveOverride,
  } = useSafetyGuardPrecheck();

  const handleSafetyOverride = (enabled: boolean, token?: string) => {
    setSafetyEnabled(enabled);
    if (token) {
      setOverrideToken(token);
      clearSafetyAlert();
      setPendingGeneration(true);
    }
  };

  useEffect(() => {
    document.title = `${localizedPageTitle} | My Perfect Meals`;
  }, [localizedPageTitle]);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: "instant" });
  }, []);

  useEffect(() => {
    if (pendingGeneration && overrideToken && !isGenerating && !safetyChecking) {
      setPendingGeneration(false);
      handleGenerate(true, overrideToken);
    }
  }, [pendingGeneration, overrideToken, isGenerating, safetyChecking]);

  useEffect(() => {
    if (mode === "discovery" && category === "both") {
      setCategory("wine");
    }
  }, [mode, category]);

  useEffect(() => {
    let interval: NodeJS.Timeout;
    if (isGenerating) {
      setProgress(0);
      interval = setInterval(() => {
        setProgress((prev) => {
          if (prev >= 90) return prev;
          return prev + Math.random() * 8;
        });
      }, 400);
    }
    return () => clearInterval(interval);
  }, [isGenerating]);

  async function handleGenerate(overrideSafety = false, overrideToken?: string) {
    if (!input.trim()) {
      toast({ title: t("pairingTools.enterSomething"), variant: "destructive" });
      return;
    }

    if (safetyEnabled && !overrideSafety) {
      const safe = await checkSafety(input.trim(), "pairings-ai");
      if (!safe) return;
    }

    setIsGenerating(true);
    setResults(null);

    try {
      const res = await fetch(apiUrl("/api/ai/pairings"), {
        method: "POST",
        headers: { "Content-Type": "application/json", ...getAuthHeaders() },
        credentials: "include",
        body: JSON.stringify({
          mode,
          category,
          input: input.trim(),
          ...(overrideToken ? { safetyMode: "CUSTOM_AUTHENTICATED", overrideToken } : {}),
          ...(cuisineOverrideEnabled && cuisineOverrideValue ? { cultureOverride: cuisineOverrideValue } : {}),
          ...(dietOverrideEnabled && dietOverrideValue ? { dietaryRestrictions: [dietOverrideValue] } : {}),
        }),
      });

      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        if (err.safety && (err.safety.result === "BLOCKED" || err.safety.result === "AMBIGUOUS")) {
          handleSafetyOverride(false);
          toast({
            title: isAllergyRelatedError(err)
              ? formatAllergyAlertDescription(err)
              : err.safety.message || t("pairingTools.safetyFailed"),
            variant: "destructive",
            duration: 10000,
          });
          setIsGenerating(false);
          return;
        }
        throw new Error(err.error || t("pairingTools.generationFailed"));
      }

      const data = await res.json();
      setProgress(100);
      setResults(data);
      persistResults(data, input.trim(), mode, category);
    } catch (err: any) {
      toast({ title: err.message || t("pairingTools.somethingWentWrong"), variant: "destructive" });
    } finally {
      setIsGenerating(false);
    }
  }

  function handleStartOver() {
    setResults(null);
    setInput("");
    clearPersistedResults();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  const modePills: { value: Mode; label: string }[] = [
    { value: "pairing", label: t("pairingTools.pairFood") },
    { value: "discovery", label: t("pairingTools.similarDrinks") },
  ];

  const categoryPills: { value: Category; label: string; icon: any }[] =
    mode === "discovery"
      ? [
          { value: "wine", label: t("pairingTools.wine"), icon: Wine },
          { value: "beer", label: t("pairingTools.beer"), icon: Beer },
        ]
      : [
          { value: "wine", label: t("pairingTools.wine"), icon: Wine },
          { value: "beer", label: t("pairingTools.beer"), icon: Beer },
          { value: "both", label: t("pairingTools.both"), icon: Sparkles },
        ];

  const inputLabel = mode === "pairing" ? t("pairingTools.whatEating") : t("pairingTools.enterDrink");
  const inputPlaceholder =
    mode === "pairing"
      ? t("pairingTools.foodExample")
      : t("pairingTools.drinkExample");

  return (
    <PhaseGate phase="PHASE_1_CORE" feature="pairings-hub">
      <motion.div
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.6 }}
        className="min-h-screen pb-safe-nav"
        style={{
          backgroundImage: "linear-gradient(rgba(0,0,0,0.44), rgba(0,0,0,0.40)), url('/images/wine-pairing-bg.jpg')",
          backgroundSize: "cover",
          backgroundPosition: "center 30%",
        }}
      >
        {!isDesktop && (
          <div
            className="fixed top-0 left-0 right-0 z-40 bg-black/30 backdrop-blur-lg border-b border-white/10"
            style={{ paddingTop: "env(safe-area-inset-top, 0px)" }}
          >
            <div className="px-4 py-3 flex items-center gap-2">
              <button
                onClick={() => setLocation("/lifestyle/pairings-hub")}
                className="flex items-center gap-2 text-white hover:bg-white/10 transition-all duration-200 p-2 rounded-lg flex-shrink-0"
              >
                <ArrowLeft className="h-5 w-5" />
                <span className="text-sm font-medium"><BackNavigationLabel /></span>
              </button>
              <h1 className="text-lg font-bold text-white truncate">{localizedPageTitle}</h1>
            </div>
          </div>
        )}

        <div
          className="flex-1 px-4 py-8"
          style={{ paddingTop: isDesktop ? "0" : "calc(env(safe-area-inset-top, 0px) + 6rem)" }}
        >
          <div className="max-w-2xl mx-auto">
            {isDesktop && (
              <button
                onClick={() => setLocation("/lifestyle/pairings-hub")}
                className="flex items-center gap-2 text-orange-400 hover:text-orange-300 mb-6 transition-colors"
              >
                <ArrowLeft className="h-4 w-4" />
                <span className="text-sm font-medium"><BackNavigationLabel label="Pairings Hub" /></span>
              </button>
            )}
            <Card className="shadow-2xl bg-black/10 backdrop-blur-lg border border-white/20 w-full max-w-xl mx-auto mb-6">
              <CardHeader className="pb-3">
                <CardTitle className="flex flex-wrap items-center gap-2 text-lg text-white">
                  <Sparkles className="h-5 w-5 text-orange-400" />
                  {t("pairingTools.chooseAction")}
                  <div className="flex-grow" />
                  <HowThisWorksLink
                    featureKey="spiritsBeerWinePairings"
                    labelKey="tutorialControl.howItWorks"
                  />
                </CardTitle>
              </CardHeader>

              <CardContent className="space-y-4">
                <div className="flex flex-wrap gap-2">
                  {modePills.map((pill) => (
                    <PillButton
                      key={pill.value}
                      active={mode === pill.value}
                      variant="amber"
                      onClick={() => setMode(pill.value)}
                      className="text-[11px] px-5 py-1.5"
                    >
                      {pill.label}
                    </PillButton>
                  ))}
                </div>

                <div>
                  <label className="block text-sm font-medium text-white/80 mb-2">{t("pairingTools.category")}</label>
                  <div className="flex flex-wrap gap-2">
                    {categoryPills.map((pill) => (
                      <PillButton
                        key={pill.value}
                        active={category === pill.value}
                        variant="amber"
                        onClick={() => setCategory(pill.value)}
                        className="text-[11px] px-5 py-1.5"
                      >
                        <pill.icon className="h-3.5 w-3.5 mr-1" />
                        {pill.label}
                      </PillButton>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="block text-md font-medium text-white mb-1">
                    {inputLabel} <span className="text-orange-400">*</span>
                  </label>
                  <input
                    value={input}
                    onChange={(e) => setInput(e.target.value)}
                    placeholder={inputPlaceholder}
                    className="w-full bg-black text-white border border-white/30 px-3 py-2 rounded-lg text-sm placeholder:text-white/50"
                    maxLength={300}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && !isGenerating && !safetyChecking) {
                        handleGenerate();
                      }
                    }}
                  />
                </div>

                <SafetyGuardBanner
                  alert={safetyAlert}
                  mealRequest={input.trim()}
                  onDismiss={clearSafetyAlert}
                  onOverrideSuccess={(token) => handleGenerate(true, token)}
                />

                <DietCuisineControlRow
                  savedCuisine={user?.cuisinePreference}
                  dietOverrideEnabled={dietOverrideEnabled}
                  dietOverrideValue={dietOverrideValue}
                  onDietToggle={setDietOverrideEnabled}
                  onDietChange={setDietOverrideValue}
                  cuisineOverrideEnabled={cuisineOverrideEnabled}
                  cuisineOverrideValue={cuisineOverrideValue}
                  onCuisineToggle={setCuisineOverrideEnabled}
                  onCuisineChange={setCuisineOverrideValue}
                />

                <div className="py-2 px-3 bg-black/30 rounded-lg border border-white/10 space-y-2">
                  <span className="text-xs text-white/60 block mb-2">{t("pairingTools.safety")}</span>
                  <SafetyGuardToggle
                    safetyEnabled={safetyEnabled}
                    onSafetyChange={handleSafetyOverride}
                    disabled={isGenerating || safetyChecking}
                  />
                  <GlucoseGuardToggle disabled={isGenerating || safetyChecking} />
                </div>

                {isGenerating ? (
                  <div className="max-w-md mx-auto mb-4 flex justify-center">
                    <MealGenerationProgress
                      active={isGenerating}
                      context="pairing"
                      mode="pairing"
                    />
                  </div>
                ) : safetyChecking ? (
                  <div className="max-w-md mx-auto mb-4 flex justify-center">
                    <CometBar label={t("pairingTools.checkingSafety")} />
                  </div>
                ) : (
                  <GlassButton
                    onClick={() => handleGenerate()}
                    className="w-full bg-orange-600 flex items-center justify-center"
                  >
                    {t("pairingTools.generatePairings")}
                  </GlassButton>
                )}
              </CardContent>
            </Card>

            {results && results.pairings && results.pairings.length > 0 && (
              <div className="space-y-6">
                <h2 className="text-xl font-bold text-white">
                  {mode === "pairing"
                    ? t("pairingTools.pairingsFor", { food: input })
                    : t("pairingTools.drinksLike", { drink: input })}
                </h2>
                {results.compositionNote && (
                  <p className="text-sm text-amber-200" role="note">
                    {results.compositionNote}
                  </p>
                )}
                {results.pairings.map((pairing: any, idx: number) => (
                  <PairingResultCard
                    key={`${pairing.category}-${pairing.name}-${idx}`}
                    pairing={pairing}
                    foodContext={input}
                    sourceType="pairings-ai"
                  />
                ))}

                <div className="flex justify-center pt-4 pb-8">
                  <GlassButton
                    onClick={handleStartOver}
                    className="bg-white/10 border border-white/20"
                  >
                    {t("pairingTools.startOver")}
                  </GlassButton>
                </div>
              </div>
            )}
          </div>
        </div>
      </motion.div>
    </PhaseGate>
  );
}
