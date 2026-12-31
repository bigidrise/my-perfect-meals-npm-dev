import { BackNavigationLabel } from "@/components/navigation/BackNavigationLabel";
import { useState, useEffect } from "react";
import { useTranslation } from "react-i18next";
import { motion } from "framer-motion";
import { useLocation } from "wouter";
import { ArrowLeft, BookOpen, Award } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { GlassButton } from "@/components/glass";
import CometBar from "@/components/CometBar";
import { useToast } from "@/hooks/use-toast";
import { apiUrl } from "@/lib/resolveApiBase";
import { getAuthHeaders } from "@/lib/auth";
import PhaseGate from "@/components/PhaseGate";
import { useCopilotPageExplanation } from "@/components/copilot/useCopilotPageExplanation";
import { SafetyGuardToggle } from "@/components/SafetyGuardToggle";
import { SafetyGuardBanner } from "@/components/SafetyGuardBanner";
import { useSafetyGuardPrecheck } from "@/hooks/useSafetyGuardPrecheck";
import { useIsDesktop } from "@/hooks/useIsDesktop";
import { HowThisWorksLink } from "@/components/ui/HowThisWorksLink";
import CultureBadge from "@/components/CultureBadge";
import PairingResultCard from "@/components/pairings/PairingResultCard";
import { VoiceInputButton } from "@/components/voice/VoiceInputButton";

const STORAGE_KEY = "mpm_wine_list_helper_results";

function loadPersistedResults(): { results: any; wineListText: string; mealContext: string } | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function persistResults(results: any, wineListText: string, mealContext: string) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ results, wineListText, mealContext }));
  } catch {}
}

function clearPersistedResults() {
  localStorage.removeItem(STORAGE_KEY);
}

export default function WineListHelper() {
  const { t } = useTranslation();
  const localizedPageTitle = t("pairingTools.wineTitle");
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const isDesktop = useIsDesktop();
  useCopilotPageExplanation();

  const persisted = loadPersistedResults();

  const [wineListText, setWineListText] = useState(persisted?.wineListText ?? "");
  const [mealContext, setMealContext] = useState(persisted?.mealContext ?? "");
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
    let interval: NodeJS.Timeout;
    if (isGenerating) {
      setProgress(0);
      interval = setInterval(() => {
        setProgress((prev) => (prev >= 90 ? prev : prev + Math.random() * 6));
      }, 500);
    }
    return () => clearInterval(interval);
  }, [isGenerating]);

  async function handleGenerate(overrideSafety = false, overrideToken?: string) {
    if (!wineListText.trim()) {
      toast({ title: t("pairingTools.pleasePasteWine"), variant: "destructive" });
      return;
    }

    if (safetyEnabled && !overrideSafety) {
      const safe = await checkSafety(wineListText.trim(), "wine-list-helper");
      if (!safe) return;
    }

    setIsGenerating(true);
    setResults(null);

    try {
      const res = await fetch(apiUrl("/api/ai/wine-list-helper"), {
        method: "POST",
        headers: { "Content-Type": "application/json", ...getAuthHeaders() },
        credentials: "include",
        body: JSON.stringify({
          wineListText: wineListText.trim(),
          ...(mealContext.trim() ? { mealContext: mealContext.trim() } : {}),
          ...(overrideToken ? { safetyMode: "CUSTOM_AUTHENTICATED", overrideToken } : {}),
        }),
      });

      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        if (err.safety) {
          toast({ title: err.safety.message || t("pairingTools.safetyFailed"), variant: "destructive" });
          setIsGenerating(false);
          return;
        }
        throw new Error(err.error || t("pairingTools.generationFailed"));
      }

      const data = await res.json();
      setProgress(100);
      setResults(data);
      persistResults(data, wineListText.trim(), mealContext.trim());
    } catch (err: any) {
      toast({ title: err.message || t("pairingTools.somethingWentWrong"), variant: "destructive" });
    } finally {
      setIsGenerating(false);
    }
  }

  function handleStartOver() {
    setResults(null);
    setWineListText("");
    setMealContext("");
    clearPersistedResults();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  return (
    <PhaseGate phase="PHASE_1_CORE" feature="pairings-hub">
      <motion.div
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.6 }}
        className="min-h-screen pb-safe-nav"
        style={{
          backgroundImage: "linear-gradient(rgba(0,0,0,0.44), rgba(0,0,0,0.40)), url('/images/wine-list-helper-bg.jpg')",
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
                  <BookOpen className="h-5 w-5 text-orange-400" />
                  {t("pairingTools.translateWineList")}
                  <div className="flex-grow" />
                  <HowThisWorksLink
                    featureKey="wineListTranslator"
                    labelKey="tutorialControl.howItWorks"
                  />
                </CardTitle>
                <CultureBadge className="mt-1" />
              </CardHeader>

              <CardContent className="space-y-4">
                <div>
                  <label className="block text-md font-medium text-white mb-1">
                    {t("pairingTools.pasteWineList")} <span className="text-orange-400">*</span>
                  </label>
                  <textarea
                    value={wineListText}
                    onChange={(e) => setWineListText(e.target.value)}
                    placeholder={t("pairingTools.wineListExample")}
                    className="w-full bg-black text-white border border-white/30 px-3 py-2 rounded-lg text-sm placeholder:text-white/50 min-h-[120px] resize-y"
                    maxLength={8000}
                  />
                  <VoiceInputButton
                    value={wineListText}
                    onChange={setWineListText}
                    mode="append"
                    separator="\n"
                    maxLength={8000}
                    label={t("pairingTools.voiceWine")}
                    className="mt-2"
                  />
                </div>

                <div>
                  <label className="block text-md font-medium text-white mb-1">
                    {t("pairingTools.whatEating")} <span className="text-white/40">{t("pairingTools.optional")}</span>
                  </label>
                  <input
                    value={mealContext}
                    onChange={(e) => setMealContext(e.target.value)}
                    placeholder={t("pairingTools.mealExample")}
                    className="w-full bg-black text-white border border-white/30 px-3 py-2 rounded-lg text-sm placeholder:text-white/50"
                    maxLength={200}
                  />
                  <VoiceInputButton
                    value={mealContext}
                    onChange={setMealContext}
                    mode="append"
                    separator=" "
                    maxLength={200}
                    label={t("pairingTools.voiceMeal")}
                    className="mt-2"
                  />
                </div>

                <SafetyGuardBanner
                  alert={safetyAlert}
                  mealRequest={wineListText.trim()}
                  onDismiss={clearSafetyAlert}
                  onOverrideSuccess={(token) => handleGenerate(true, token)}
                />

                <div className="py-2 px-3 bg-black/30 rounded-lg border border-white/10 space-y-2">
                  <span className="text-xs text-white/60 block mb-2">{t("pairingTools.safety")}</span>
                  <SafetyGuardToggle
                    safetyEnabled={safetyEnabled}
                    onSafetyChange={handleSafetyOverride}
                    disabled={isGenerating || safetyChecking}
                  />
                </div>

                {isGenerating || safetyChecking ? (
                  <div className="max-w-md mx-auto mb-4 flex justify-center">
                    <CometBar label={safetyChecking ? t("pairingTools.checkingSafety") : t("pairingTools.scanningWine")} />
                  </div>
                ) : (
                  <GlassButton
                    onClick={() => handleGenerate()}
                    className="w-full bg-orange-600 flex items-center justify-center"
                  >
                    {t("pairingTools.translateButton")}
                  </GlassButton>
                )}
              </CardContent>
            </Card>

            {results && (
              <div className="space-y-6">
                {results.bestChoice && (
                  <Card className="bg-orange-600/20 backdrop-blur-lg border border-orange-500/30 w-full max-w-xl mx-auto">
                    <CardContent className="p-4 flex items-start gap-3">
                      <Award className="h-6 w-6 text-orange-400 flex-shrink-0 mt-0.5" />
                      <div>
                        <h3 className="text-base font-semibold text-white mb-1">
                          {t("pairingTools.bestChoice", { name: results.bestChoice.name })}
                        </h3>
                        <p className="text-sm text-white/80">{results.bestChoice.explanation}</p>
                      </div>
                    </CardContent>
                  </Card>
                )}

                {results.pairings && results.pairings.length > 0 && (
                  <>
                    <h2 className="text-xl font-bold text-white">{t("pairingTools.wineExplained")}</h2>
                    {results.pairings.map((pairing: any, idx: number) => (
                      <PairingResultCard
                        key={`wine-${pairing.name}-${idx}`}
                        pairing={pairing}
                        foodContext={mealContext || "wine list"}
                        sourceType="wine-list-helper"
                      />
                    ))}
                  </>
                )}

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
