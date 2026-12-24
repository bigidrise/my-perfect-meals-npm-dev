/**
 * MetabolicConsiderations Component v1.0
 *
 * User-facing section for the Macro Calculator that displays
 * metabolic and hormonal considerations that may affect macro needs.
 *
 * V1 Conditions (LOCKED):
 * - Menopause / Hormone Therapy
 * - Suspected Insulin Resistance
 * - High Stress / Poor Sleep
 */

import { useState, useRef, useEffect } from "react";
import { useMacroCalculatorCopy as useConsumerCopy } from "@/i18n/useMacroCalculatorCopy";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { PillButton } from "@/components/ui/pill-button";
import { useCalculatorVoice as useChefVoice } from "./useCalculatorVoice";
import { MACRO_CALC_METABOLIC_OPEN } from "@/components/copilot/scripts/macroCalculatorScripts";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import {
  Heart,
  Info,
  ChevronDown,
  ChevronUp,
  AlertCircle,
  Check,
  X,
} from "lucide-react";
import {
  ADVISORY_DEFINITIONS,
  ADVISORY_KEYS,
  ClinicalAdvisoryState,
  AdvisoryConditionKey,
  MacroTargets,
  MacroDeltas,
  calculateAdvisorySuggestions,
  aggregateDeltas,
  formatDeltaPercent,
  loadUserAdvisory,
  saveUserAdvisory,
  hasAnyActiveAdvisory,
} from "@/lib/clinicalAdvisory";

interface MetabolicConsiderationsProps {
  baseTargets: MacroTargets;
  onApplyAdjustments?: (deltas: MacroDeltas) => void;
  serverManaged?: boolean;
  serverComparison?: MacroDeltas;
  comparisonPending?: boolean;
  onFlagsChange?: (flags: ClinicalAdvisoryState) => void;
}

export default function MetabolicConsiderations({
  baseTargets,
  onApplyAdjustments,
  onFlagsChange,
  serverManaged = false,
  serverComparison,
  comparisonPending = false,
}: MetabolicConsiderationsProps) {
  const { t } = useConsumerCopy();
  const [isOpen, setIsOpen] = useState(false);
  const [advisory, setAdvisory] = useState<ClinicalAdvisoryState>(
    () => loadUserAdvisory() || {},
  );
  const [showConfirmDialog, setShowConfirmDialog] = useState(false);
  const [pendingDeltas, setPendingDeltas] = useState<MacroDeltas | null>(null);

  // Voice explanation on first open only
  const hasSpokenRef = useRef(false);
  const { speak, stop, preload } = useChefVoice();

  // Preload voice on mount so it's ready when they tap
  useEffect(() => {
    preload?.();
  }, [preload]);

  const handleOpenChange = (open: boolean) => {
    setIsOpen(open);
    // Speak explanation on first open only
    if (open && !hasSpokenRef.current) {
      hasSpokenRef.current = true;
      speak(MACRO_CALC_METABOLIC_OPEN);
    }
  };

  const suggestions = calculateAdvisorySuggestions(advisory, baseTargets);
  const aggregated = serverManaged
    ? serverComparison ?? { protein: 0, carbs: 0, fat: 0 }
    : aggregateDeltas(suggestions);
  const hasActive = hasAnyActiveAdvisory(advisory);

  const handleToggle = (key: AdvisoryConditionKey, enabled: boolean) => {
    // Stop voice on any button interaction
    stop();
    const updated: ClinicalAdvisoryState = {
      ...advisory,
      [key]: {
        id: key,
        enabled,
        appliedAt: enabled ? new Date().toISOString() : undefined,
      },
    };
    setAdvisory(updated);
    saveUserAdvisory(updated);
    // Immediately push flags into the pipeline (no "Apply" needed for pipeline)
    onFlagsChange?.(updated);
  };

  const handlePreviewChanges = () => {
    if (serverManaged || suggestions.length === 0) return;
    setPendingDeltas(aggregated);
    setShowConfirmDialog(true);
  };

  const handleConfirmApply = () => {
    if (pendingDeltas) {
      onApplyAdjustments?.(pendingDeltas);
    }
    setShowConfirmDialog(false);
    setPendingDeltas(null);
  };

  const handleCancelApply = () => {
    setShowConfirmDialog(false);
    setPendingDeltas(null);
  };

  return (
    <Card className="bg-zinc-900/80 border border-white/30 text-white mt-5">
      <Collapsible open={isOpen} onOpenChange={handleOpenChange}>
        <CollapsibleTrigger asChild>
          <CardContent className="p-5 cursor-pointer hover:bg-white/5 transition-colors">
            <div className="flex items-center justify-between">
              <div className="flex flex-col">
                <h3 className="text-lg font-semibold flex items-center gap-2">
                  <Heart className="h-5 w-5 text-pink-400" />{t("Metabolic & Hormonal Considerations")}{hasActive && (
                    <span className="text-xs bg-black/60 text-pink-200 px-2 py-0.5 rounded-full ml-2">
                      {suggestions.length}{" "}{t("active")}</span>
                  )}
                </h3>
                {!isOpen && (
                  <span className="text-sm text-pink-300/80 ml-7 mt-1">{t("Tap to review & adjust (optional)")}</span>
                )}
              </div>
              {isOpen ? (
                <ChevronUp className="h-5 w-5 text-white/60" />
              ) : (
                <ChevronDown className="h-5 w-5 text-white/60" />
              )}
            </div>
          </CardContent>
        </CollapsibleTrigger>

        <CollapsibleContent>
          <CardContent className="pt-0 px-5 pb-5 space-y-4">
            <div className="mb-3">
              <div className="text-base text-white font-semibold">{t("Select any that apply to you (optional)")}</div>
              <div className="text-xs text-white/60 mt-1">{t("These adjust your macros for metabolic accuracy.")}</div>
            </div>
            <div className="p-3 bg-blue-900/20 border border-blue-500/30 rounded-lg">
              <div className="flex items-start gap-2">
                <Info className="h-4 w-4 text-blue-400 mt-0.5 flex-shrink-0" />
                <p className="text-xs text-blue-200/90">{t("They help fine-tune recommendations without overriding your goals.")}</p>
              </div>
            </div>

            <div className="space-y-3">
              {ADVISORY_KEYS.map((key) => {
                const def = ADVISORY_DEFINITIONS[key];
                const toggle = advisory[key];
                const isEnabled = toggle?.enabled || false;

                return (
                  <div
                    key={key}
                    className={`p-4 rounded-lg border transition-colors ${
                      isEnabled ? "bg-black/60" : "bg-white/5 border-white/10"
                    }`}
                  >
                    <div className="mb-2">
                      <div className="flex items-center gap-2 mb-2">
                        <span className="text-sm font-medium text-white">
                          {t(def.label)}
                        </span>
                      </div>
                      <PillButton
                        onClick={() => handleToggle(key, !isEnabled)}
                        active={isEnabled}
                      >
                        {isEnabled ? t("On") : t("Off")}
                      </PillButton>
                    </div>
                    <p className="text-xs text-white/60 mb-2">
                      {t(def.description)}
                    </p>

                    {isEnabled && !serverManaged && (
                      <div className="mt-3 p-3 bg-black/30 rounded-lg">
                        <div className="text-xs font-medium text-white/80 mb-2">{t("Suggested adjustment:")}</div>
                        <div className="flex gap-4 text-xs mb-2">
                          <span
                            className={
                              def.proteinDeltaPercent > 0
                                ? "text-green-400"
                                : def.proteinDeltaPercent < 0
                                  ? "text-red-400"
                                  : "text-white/60"
                            }
                          >{t("Protein:")}{" "}
                            {formatDeltaPercent(def.proteinDeltaPercent)}
                          </span>
                          <span
                            className={
                              def.carbDeltaPercent > 0
                                ? "text-green-400"
                                : def.carbDeltaPercent < 0
                                  ? "text-red-400"
                                  : "text-white/60"
                            }
                          >{t("Carbs:")}{" "}{formatDeltaPercent(def.carbDeltaPercent)}
                          </span>
                          <span
                            className={
                              def.fatDeltaPercent > 0
                                ? "text-green-400"
                                : def.fatDeltaPercent < 0
                                  ? "text-red-400"
                                  : "text-white/60"
                            }
                          >{t("Fat:")}{" "}{formatDeltaPercent(def.fatDeltaPercent)}
                          </span>
                        </div>
                        <p className="text-xs text-white/70 italic">
                          {t(def.userExplanation)}
                        </p>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {serverManaged && !comparisonPending && !serverComparison && (
              <p className="text-sm text-amber-300" role="status">
                {t("Adjustment details are unavailable. Please try again.")}
              </p>
            )}

            {serverManaged && comparisonPending && (
              <p className="text-sm text-white/70">
                {t("Calculating your targets…")}
              </p>
            )}

            {hasActive && suggestions.length > 0 &&
              (!serverManaged || (!comparisonPending && serverComparison)) && (
              <div className="mt-4 p-4 bg-black/60 rounded-lg">
                <div className="flex items-center justify-between mb-3">
                  <span className="text-sm font-medium text-white">{t("Combined adjustments:")}</span>
                </div>
                <div className="flex gap-4 text-sm mb-4">
                  <span
                    className={
                      aggregated.protein > 0
                        ? "text-green-400"
                        : aggregated.protein < 0
                          ? "text-red-400"
                          : "text-white/60"
                    }
                  >{t("Protein:")}{" "}{aggregated.protein > 0 ? "+" : ""}
                    {aggregated.protein}{t("g")}</span>
                  <span
                    className={
                      aggregated.carbs > 0
                        ? "text-green-400"
                        : aggregated.carbs < 0
                          ? "text-red-400"
                          : "text-white/60"
                    }
                  >{t("Carbs:")}{" "}{aggregated.carbs > 0 ? "+" : ""}
                    {aggregated.carbs}{t("g")}</span>
                  <span
                    className={
                      aggregated.fat > 0
                        ? "text-green-400"
                        : aggregated.fat < 0
                          ? "text-red-400"
                          : "text-white/60"
                    }
                  >{t("Fat:")}{" "}{aggregated.fat > 0 ? "+" : ""}
                    {aggregated.fat}{t("g")}</span>
                </div>
                {serverManaged ? (
                  <p className="text-sm text-white/80">
                    {t("Adjustment applied to your macros")}
                  </p>
                ) : (
                <Button
                  onClick={handlePreviewChanges}
                  className="w-full bg-lime-600  border border-2 border-lime-400 text-white"
                >{t("Preview Changes")}</Button>
                )}
              </div>
            )}

            <div className="mt-4 rounded-xl border border-white/15 bg-black/40 p-3 text-xs text-white/70">
              <div className="font-semibold text-white/80 mb-1">{t("Educational Notice")}</div>
              <p>{t("Metabolic and hormone-related insights are provided for educational and lifestyle guidance only. They do not diagnose, treat, or replace medical advice. Individual responses vary. Consult a qualified healthcare professional for medical concerns.")}</p>
            </div>
          </CardContent>
        </CollapsibleContent>
      </Collapsible>

      {showConfirmDialog && pendingDeltas && (
        <div className="fixed inset-0 bg-black/70 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <Card className="max-w-md w-full bg-zinc-900 border border-pink-500/50">
            <CardContent className="p-6">
              <div className="flex items-center gap-2 mb-4">
                <AlertCircle className="h-5 w-5 text-pink-400" />
                <h3 className="text-lg font-semibold text-white">{t("Apply Adjustments?")}</h3>
              </div>

              <p className="text-sm text-white/80 mb-4">{t("These adjustments will be applied to your calculated macro targets:")}</p>

              <div className="p-4 bg-black/30 rounded-lg mb-4">
                <div className="grid grid-cols-3 gap-4 text-center">
                  <div>
                    <div
                      className={`text-lg font-bold ${pendingDeltas.protein > 0 ? "text-green-400" : pendingDeltas.protein < 0 ? "text-red-400" : "text-white/60"}`}
                    >
                      {pendingDeltas.protein > 0 ? "+" : ""}
                      {pendingDeltas.protein}{t("g")}</div>
                    <div className="text-xs text-white/60">{t("Protein")}</div>
                  </div>
                  <div>
                    <div
                      className={`text-lg font-bold ${pendingDeltas.carbs > 0 ? "text-green-400" : pendingDeltas.carbs < 0 ? "text-red-400" : "text-white/60"}`}
                    >
                      {pendingDeltas.carbs > 0 ? "+" : ""}
                      {pendingDeltas.carbs}{t("g")}</div>
                    <div className="text-xs text-white/60">{t("Carbs")}</div>
                  </div>
                  <div>
                    <div
                      className={`text-lg font-bold ${pendingDeltas.fat > 0 ? "text-green-400" : pendingDeltas.fat < 0 ? "text-red-400" : "text-white/60"}`}
                    >
                      {pendingDeltas.fat > 0 ? "+" : ""}
                      {pendingDeltas.fat}{t("g")}</div>
                    <div className="text-xs text-white/60">{t("Fat")}</div>
                  </div>
                </div>
              </div>

              <div className="flex gap-3">
                <Button
                  variant="outline"
                  onClick={handleCancelApply}
                  className="flex-1 bg-black border-white/20 text-white"
                >
                  <X className="h-4 w-4 mr-2" />{t("Cancel")}</Button>
                <Button
                  onClick={handleConfirmApply}
                  className="flex-1 bg-lime-600 text-white"
                >
                  <Check className="h-4 w-4 mr-2" />{t("Apply")}</Button>
              </div>
            </CardContent>
          </Card>
        </div>
      )}
    </Card>
  );
}
