import { WalkthroughPageButton } from "@/components/walkthrough/WalkthroughControls";
import { resolveNutritionTimezone } from "@/components/BuilderCalendarBoundary";
import { getTodayISOSafe } from "@/utils/midnight";
import { MeasurementInput } from "@/components/macro-targeting/MeasurementInput";
import { BackNavigationLabel } from "@/components/navigation/BackNavigationLabel";
// client/src/pages/MacroCounter.tsx
import React, { useEffect, useMemo, useState, useCallback, useRef } from "react";
import { Calculator } from "lucide-react";
import { useLocation } from "wouter";
import { estimateBodyFatHybrid } from "@/lib/bodyFatEstimation";
import { motion, AnimatePresence } from "framer-motion";
import { useCalculatorVoice as useChefVoice } from "@/components/macro-targeting/useCalculatorVoice";
import {
  MACRO_CALC_ENTRY,
  MACRO_CALC_GOAL,
  MACRO_CALC_COMMITMENT_LEVEL,
  MACRO_CALC_BODY_TYPE,
  MACRO_CALC_UNITS,
  MACRO_CALC_SEX,
  MACRO_CALC_AGE,
  MACRO_CALC_HEIGHT,
  MACRO_CALC_WEIGHT,
  MACRO_CALC_WAIST,
  MACRO_CALC_ACTIVITY,
  MACRO_CALC_SYNC_WEIGHT,
  MACRO_CALC_METABOLIC,
  MACRO_CALC_RESULTS,
  MACRO_CALC_STARCH,
  MACRO_CALC_STARCH_COUNT,
  MACRO_CALC_CLINICAL_CONTEXT,
  MACRO_CALC_BODY_COMPOSITION,
  MACRO_CALC_SAVE,
  MACRO_CALC_SAVE_CONTEST_PREP,
  MACRO_CALC_CONTEST_PREP,
  MACRO_CALC_DONE,
} from "@/components/copilot/scripts/macroCalculatorScripts";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { PillButton } from "@/components/ui/pill-button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import MobileHeaderGuard from "@/components/layout/MobileHeaderGuard";
import {
  Activity,
  User2,
  Info,
  Ruler,
  Scale,
  LifeBuoy,
  Target,
  Compass,
  X,
  Home,
  ChefHat,
  Check,
  Sparkles,
  ArrowLeft,
  ChevronDown,
  ChevronUp,
  Save,
} from "lucide-react";

// Guided flow step type
import {
  macroCalculatorStorageKeys, readMacroCalculatorResumeStep,
  type MacroCalculatorStep as GuidedStep,
} from "@/lib/macroCalculatorResume";
import { shouldTreatMacroSetupAsExisting } from "@/lib/macroCalculatorCompletion";
import { STARCH_MEAL_COUNTS, STARCH_TIMING_OPTIONS, legacyStarchMealCount, starchPreviewGrams } from "@shared/starchPreferences";
import { useToast } from "@/hooks/use-toast";
import {
  setMacroTargets,
  getMacroTargets,
  type StarchStrategy,
  type CutIntensity,
  type CutStyle,
} from "@/lib/dailyLimits";
import ReadOnlyNote from "@/components/ReadOnlyNote";
import { useAuth } from "@/contexts/AuthContext";
import { useHousehold } from "@/contexts/HouseholdContext";
import { IS_DEVELOPMENT } from "@/lib/developmentAuthRoutes";
import { beginWorkflowSave, personalWorkflowSaveEnabled } from "@/lib/guidedJourney/workflow";
import { GuidedWorkflowNextStep } from "@/components/guided/GuidedWorkflowNextStep";
import { getAuthHeaders } from "@/lib/auth";
import { hasActivePaidSubscription } from "@/lib/subscriptionCheck";
import { apiRequest } from "@/lib/queryClient";
import { useQuickTour } from "@/hooks/useQuickTour";
import { useSavedMacroSetup } from "@/hooks/useSavedMacroSetup";
import { QuickTourModal, TourStep } from "@/components/guided/QuickTourModal";
import { QuickTourButton } from "@/components/guided/QuickTourButton";
import { HowThisWorksLink } from "@/components/ui/HowThisWorksLink";
import { useCopilot } from "@/components/copilot/CopilotContext";
import { getAssignedBuilderFromStorage } from "@/lib/assignedBuilder";
import MetabolicConsiderations from "@/components/macro-targeting/MetabolicConsiderations";
import BodyCompositionSection from "@/components/macro-targeting/BodyCompositionSection";
import WaistRiskSection from "@/components/macro-targeting/WaistRiskSection";
import { useMacroCalculatorCopy as useTranslation } from "@/i18n/useMacroCalculatorCopy";
import {
  MacroDeltas,
  AdvisorySources,
  ClinicalAdvisoryState,
  sumAdvisorySources,
  capCombinedDeltas,
  loadUserAdvisory,
} from "@/lib/clinicalAdvisory";
import { MedicalSourcesInfo } from "@/components/MedicalSourcesInfo";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { calculateWaistHeightRatio, classifyWaistRisk } from "@shared/waistRisk";
import { isGuestMode, markMacrosCompleted } from "@/lib/guestMode";
import { getCurrentUser } from "@/lib/auth";
import { apiUrl } from "@/lib/resolveApiBase";
import { buildBiometricsUrl } from "@/lib/biometricsNavigation";
import { useMeasurementSystem } from "@/hooks/useMeasurementSystem";
import { restoreBodyMeasurementDraft } from "@/lib/units";
import { convertServingDisplay, measurementPreference, resolveMeasurementSystem, type MeasurementPreference } from "@shared/units";
import { saveMeasurementPreferences } from "@/lib/measurementPreferences";

type Goal = "loss" | "maint" | "gain" | "contest_prep";
type Sex = "male" | "female";
type Units = "imperial" | "metric";
type BodyType = "ecto" | "meso" | "endo" | "mix";
type UserType = "flexible" | "consistent" | "performance";
type CutIntensity = "hard" | "moderate" | "none";
type CutStyle = "balanced" | "lowCarb";
type ActivityLevel = "sedentary" | "light" | "moderate" | "very" | "extra";

type MacroComputeResult = {
  bmr: number;
  tdee: number;
  target: number;
  macros: {
    calories: number;
    protein: { g: number; kcal: number };
    fat: { g: number; kcal: number };
    carbs: { g: number; kcal: number; starchy: number; fibrous: number };
    vegetableCupsPerMeal?: number;
    vegetableCupsPerDay?: number;
    safetyFloorUnmet?: boolean;
    safetyFloorReason?: string;
  };
};

const toNum = (v: string | number) => {
  const n = typeof v === "string" ? v.trim() : v;
  const out = Number(n || 0);
  return Number.isFinite(out) ? out : 0;
};

const kgFromLbs = (lbs: number) => lbs * 0.45359237;
const cmFromFeetInches = (ft: number, inch: number) => ft * 30.48 + inch * 2.54;

function WaistEducationBlock({ waistCm, heightCm }: { waistCm: number; heightCm: number }) {
  const { t } = useTranslation();
  const [isOpen, setIsOpen] = React.useState(false);

  const hasRatio = waistCm > 0 && heightCm > 0;
  const ratio = hasRatio ? calculateWaistHeightRatio(waistCm, heightCm) : 0;
  const risk = hasRatio ? classifyWaistRisk(ratio) : null;

  const riskColorMap = {
    green: "text-emerald-400",
    yellow: "text-yellow-400",
    red: "text-red-400",
  };
  const riskBgMap = {
    green: "bg-emerald-500/10 border-emerald-500/20",
    yellow: "bg-yellow-500/10 border-yellow-500/20",
    red: "bg-red-500/10 border-red-500/20",
  };

  return (
    <div className="space-y-2">
      <p className="text-xs text-white/50">{t("Healthy guideline: your waist should be less than half your height.")}</p>

      {hasRatio && risk && (
        <div className={`flex items-center gap-3 p-2.5 rounded-lg border ${riskBgMap[risk.level]}`}>
          <div>
            <span className="text-xs text-white/50">{t("Waist-to-Height Ratio:")}{" "}</span>
            <span className={`text-sm font-bold ${riskColorMap[risk.level]}`}>
              {ratio.toFixed(2)}
            </span>
          </div>
          <div className={`text-xs font-medium px-2 py-0.5 rounded-full ${riskColorMap[risk.level]} bg-white/5`}>
            {t(risk.label)}
          </div>
        </div>
      )}

      <Collapsible open={isOpen} onOpenChange={setIsOpen}>
        <CollapsibleTrigger asChild>
          <button className="w-full flex items-center justify-between text-xs text-white/40 hover:text-white/60 transition-colors py-1.5">
            <span className="flex items-center gap-1.5">
              <Info className="h-3 w-3" />{t("Why does My Perfect Meals ask for waist size?")}</span>
            {isOpen ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
          </button>
        </CollapsibleTrigger>
        <CollapsibleContent>
          <div className="bg-black/30 border border-white/10 rounded-lg p-3 mt-1 space-y-2 text-xs text-white/70 leading-relaxed">
            <p>{t("Doctors and nutrition scientists use waist circumference to estimate visceral fat. Visceral fat is the fat stored around your organs, and it is strongly linked to heart disease, insulin resistance, and metabolic syndrome.")}</p>
            <p>{t("Instead of using BMI alone, My Perfect Meals uses a measurement called the waist-to-height ratio.")}</p>
            <p>{t("Research from organizations such as the World Health Organization (WHO), National Institutes of Health (NIH), and American Diabetes Association (ADA) shows that keeping your waist less than half of your height is associated with better metabolic health.")}</p>
            <p>{t("Your waist measurement helps My Perfect Meals:")}</p>
            <ul className="list-disc list-inside space-y-1 pl-1">
              <li>{t("Estimate visceral fat risk")}</li>
              <li>{t("Adjust carbohydrate targets when necessary")}</li>
              <li>{t("Improve macro precision for long-term metabolic health")}</li>
            </ul>
            <p className="text-white/50 italic">{t("This measurement does not diagnose disease. It simply helps the system make smarter nutrition recommendations.")}</p>
          </div>
        </CollapsibleContent>
      </Collapsible>
    </div>
  );
}

// [P3.2] Macro calculation engine moved server-side to protect proprietary IP.
// BMR (Mifflin-St Jeor), tiered protein model, adaptive fibrous carb system,
// clinical adjustments (insulin resistance, menopause, high stress, waist risk),
// body-type tilt, strategy layer, and safety pass live exclusively in:
//   server/services/macroCalculatorEngine.ts
// Results are fetched via POST /api/macro-calculator/compute.


function BodyTypeSilhouette({ type }: { type: BodyType }) {
  const cx = 25;
  const configs: Record<string, { sw: number; ww: number; hw: number }> = {
    ecto: { sw: 12, ww: 8,  hw: 10 },
    meso: { sw: 16, ww: 11, hw: 15 },
    endo: { sw: 20, ww: 16, hw: 21 },
    mix:  { sw: 17, ww: 12, hw: 17 },
  };
  const { sw, ww, hw } = configs[type] ?? configs.meso;
  const neckW = 4;
  const pts = [
    `${cx - neckW},20`, `${cx - sw},25`,
    `${cx - ww},46`,    `${cx - hw},59`,
    `${cx - 5},82`,     `${cx + 5},82`,
    `${cx + hw},59`,    `${cx + ww},46`,
    `${cx + sw},25`,    `${cx + neckW},20`,
  ].join(" ");
  return (
    <svg viewBox="0 0 50 90" className="w-10 h-16 mx-auto opacity-70" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round">
      <circle cx={cx} cy={10} r={8} />
      <polygon points={pts} />
    </svg>
  );
}

function goalLabel(g: Goal): string {
  if (g === "loss") return "Lose Fat";
  if (g === "maint") return "Maintain Weight";
  if (g === "gain") return "Build Muscle";
  if (g === "contest_prep") return "Contest Prep";
  return g;
}

function bodyTendencyLabel(bt: BodyType): string {
  if (bt === "ecto") return "Naturally Lean";
  if (bt === "meso") return "Naturally Athletic";
  if (bt === "endo") return "Naturally Fuller Build";
  if (bt === "mix") return "Combination Build";
  return bt;
}

function BodyTypeGuide() {
  const { t } = useTranslation();
  return (
    <div className="mb-3">
      <details
        data-wt="mc-bodytype-info"
        className="rounded-xl border border-white/15 bg-white/5 p-3"
      >
        <summary className="cursor-pointer select-none text-sm font-semibold text-white/90">{t("About body tendencies (tap to expand)")}</summary>

        <div className="mt-2 space-y-3 text-sm text-white/80">
          <div>
            <div className="font-semibold text-white">{t("Naturally Lean")}{" "}<span className="font-normal text-white/50 text-xs ml-1">{t("Ectomorphic tendency")}</span></div>
            <p className="mt-1 leading-relaxed">{t("You've always been on the thinner side or struggle to gain weight and muscle. Smaller frame, faster metabolism.")}{" "}
              <span className="text-white/90">{t("Strategy:")}</span>{" "}{t("slightly more calories and carbs to support growth.")}</p>
          </div>

          <div>
            <div className="font-semibold text-white">{t("Naturally Athletic")}{" "}<span className="font-normal text-white/50 text-xs ml-1">{t("Mesomorphic tendency")}</span></div>
            <p className="mt-1 leading-relaxed">{t("You build muscle and lose fat fairly easily with training. Medium frame, responds well to nutrition changes.")}{" "}
              <span className="text-white/90">{t("Strategy:")}</span>{" "}{t("balanced calories and macros, adjusted for your goal.")}</p>
          </div>

          <div>
            <div className="font-semibold text-white">{t("Naturally Fuller Build")}{" "}<span className="font-normal text-white/50 text-xs ml-1">{t("Endomorphic tendency")}</span></div>
            <p className="mt-1 leading-relaxed">{t("You gain body weight more readily and fat loss may take more effort. Often benefits from mindful carb choices.")}{" "}
              <span className="text-white/90">{t("Strategy:")}</span>{" "}{t("slightly fewer starchy carbs, a bit more fat for satiety.")}</p>
          </div>

          <div>
            <div className="font-semibold text-white">{t("Combination Build")}{" "}<span className="font-normal text-white/50 text-xs ml-1">{t("Mixed tendency")}</span></div>
            <p className="mt-1 leading-relaxed">{t("You share traits from more than one description. This is very common — body composition changes over time.")}{" "}
              <span className="text-white/90">{t("Strategy:")}</span>{" "}{t("balanced starting split, adjusted as you see results.")}</p>
          </div>

          <div className="rounded-lg border border-white/10 bg-black/30 p-2">
            <p className="text-[12px] text-white/60 leading-relaxed">{t("Most people are a combination. These descriptions set a starting point for your nutrition split — not a permanent identity. Choose the one that fits you best right now.")}</p>
          </div>
        </div>
      </details>
    </div>
  );
}

// Advance the guided tour to the next step
const advance = (step: string) => {
  const coachMode = localStorage.getItem("coachMode") === "guided";
  if (!coachMode) return;

  window.dispatchEvent(new CustomEvent("macro:nextStep", { detail: { step } }));
};

function BodyCompositionGuidedStep({
  sex,
  goal,
  getStarchyCarbs: getStarch,
  onSkip,
  onContinue,
  onApplyAdjustments,
}: {
  sex: Sex;
  goal: Goal;
  getStarchyCarbs: (s: Sex, g: Goal) => number;
  onSkip: () => void;
  onContinue: () => void;
  onApplyAdjustments?: (deltas: MacroDeltas) => void;
}) {
  const { t } = useTranslation();
  const [bodyCompData, setBodyCompData] = useState<{
    currentBF: number;
    goalBF: number | null;
  } | null>(null);

  const userId = getCurrentUser()?.id;

  useEffect(() => {
    if (!userId) return;
    const poll = async () => {
      try {
        const data = await apiRequest(`/api/users/${userId}/body-composition/latest`);
        if (data.entry) {
          setBodyCompData({
            currentBF: parseFloat(data.entry.currentBodyFatPct),
            goalBF: data.entry.goalBodyFatPct ? parseFloat(data.entry.goalBodyFatPct) : null,
          });
        }
      } catch {}
    };
    poll();
    const interval = setInterval(poll, 2000);
    return () => clearInterval(interval);
  }, [userId]);

  const baseStarch = getStarch(sex, goal);

  const getStarchImpact = () => {
    if (!bodyCompData || bodyCompData.goalBF === null) return null;
    const { currentBF, goalBF } = bodyCompData;
    if (isNaN(currentBF) || isNaN(goalBF)) return null;
    const diff = currentBF - goalBF;

    if (diff >= 5) {
      return {
        direction: "reduce" as const,
        slots: -1,
        label: "Reducing starchy carbs by 1 slot",
        detail: t("You're {{difference}}% above your goal — we'll cut starchy carbs to help you lean out.", { difference: diff.toFixed(1) }),
        color: "amber",
        newStarch: Math.max(0, baseStarch - 25),
      };
    } else if (diff >= -3 && diff < 5) {
      return {
        direction: "neutral" as const,
        slots: 0,
        label: "Standard starchy carb allocation",
        detail: t("You're within range of your goal — your starchy carbs stay at the standard level."),
        color: "green",
        newStarch: baseStarch,
      };
    } else {
      const isPerformance = goal === "gain";
      return {
        direction: "increase" as const,
        slots: isPerformance ? 1 : 0,
        label: isPerformance
          ? "Adding 1 bonus starch slot for performance"
          : "Standard starchy carb allocation",
        detail: isPerformance
          ? t("You're {{difference}}% below your goal — extra carbs to fuel your performance.", { difference: Math.abs(diff).toFixed(1) })
          : t("You're below your goal body fat — starchy carbs stay standard for your current goal."),
        color: isPerformance ? "blue" : "green",
        newStarch: isPerformance ? baseStarch + 25 : baseStarch,
      };
    }
  };

  const impact = getStarchImpact();

  return (
    <motion.div
      key="guided-body-composition"
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -20 }}
      className="space-y-4"
    >
      <Card className="bg-zinc-900/80 border border-white/30 text-white">
        <CardContent className="p-5 space-y-4">
          <div className="flex items-center gap-2">
            <Scale className="h-5 w-5 text-blue-400" />
            <h3 className="text-lg font-semibold text-white">{t("Body Composition")}</h3>
            <span className="text-xs bg-zinc-700 text-zinc-300 px-2 py-0.5 rounded-full">{t("Optional")}</span>
          </div>

          <p className="text-white/80 text-sm leading-relaxed">{t("If you've had your body fat professionally measured — like a DEXA scan, BodPod, calipers, or smart scale — you can add that here. It helps fine-tune your starchy carb allocation in the Performance Nutrition and Performance builders.")}</p>

          <div className="p-3 bg-blue-900/20 border border-blue-500/30 rounded-lg">
            <div className="flex items-start gap-2">
              <Info className="h-4 w-4 text-blue-400 mt-0.5 flex-shrink-0" />
              <p className="text-xs text-blue-200/90">{t("Most people don't have this number — and that's perfectly fine. Your macros work great without it. This is only for people who actively track their body composition.")}</p>
            </div>
          </div>

          <BodyCompositionSection onApplyAdjustments={onApplyAdjustments} />

          {impact && bodyCompData && (
            <motion.div
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              className={`p-4 rounded-xl border ${
                impact.color === "amber"
                  ? "bg-amber-900/20 border-amber-500/30"
                  : impact.color === "blue"
                  ? "bg-blue-900/20 border-blue-500/30"
                  : "bg-emerald-900/20 border-emerald-500/30"
              }`}
            >
              <div className="flex items-center gap-2 mb-2">
                <Sparkles className={`h-4 w-4 ${
                  impact.color === "amber"
                    ? "text-amber-400"
                    : impact.color === "blue"
                    ? "text-blue-400"
                    : "text-emerald-400"
                }`} />
                <span className={`text-sm font-semibold ${
                  impact.color === "amber"
                    ? "text-amber-200"
                    : impact.color === "blue"
                    ? "text-blue-200"
                    : "text-emerald-200"
                }`}>{t("Starch Impact Preview")}</span>
              </div>
              <p className={`text-xs mb-3 ${
                impact.color === "amber"
                  ? "text-amber-200/80"
                  : impact.color === "blue"
                  ? "text-blue-200/80"
                  : "text-emerald-200/80"
              }`}>
                {impact.detail}
              </p>
              <div className="flex items-center gap-3">
                <div className="text-center flex-1 p-2 bg-black/30 rounded-lg">
                  <div className="text-xs text-white/50 mb-1">{t("Current BF%")}</div>
                  <div className="text-lg font-bold text-white">{bodyCompData.currentBF}%</div>
                </div>
                <div className="text-white/30">→</div>
                <div className="text-center flex-1 p-2 bg-black/30 rounded-lg">
                  <div className="text-xs text-white/50 mb-1">{t("Goal BF%")}</div>
                  <div className="text-lg font-bold text-white">{bodyCompData.goalBF}%</div>
                </div>
                <div className="text-white/30">→</div>
                <div className="text-center flex-1 p-2 bg-black/30 rounded-lg">
                  <div className="text-xs text-white/50 mb-1">{t("Starchy Carbs")}</div>
                  <div className={`text-lg font-bold ${
                    impact.direction === "reduce"
                      ? "text-amber-400"
                      : impact.direction === "increase"
                      ? "text-blue-400"
                      : "text-emerald-400"
                  }`}>
                    {impact.newStarch}{t("g")}{impact.direction === "reduce" && (
                      <span className="text-xs ml-1">↓</span>
                    )}
                    {impact.direction === "increase" && (
                      <span className="text-xs ml-1">↑</span>
                    )}
                  </div>
                </div>
              </div>
              <p className={`text-xs mt-2 font-medium ${
                impact.color === "amber"
                  ? "text-amber-300"
                  : impact.color === "blue"
                  ? "text-blue-300"
                  : "text-emerald-300"
              }`}>
                {t(impact.label)}
              </p>
            </motion.div>
          )}

          <div className="flex gap-3 pt-2">
            <Button
              onClick={onSkip}
              variant="outline"
              className="flex-1 py-4 bg-white/5 border-white/20 text-white text-base font-semibold rounded-xl"
            >{t("Skip")}</Button>
            <Button
              onClick={onContinue}
              className="flex-1 py-4 bg-blue-600 text-white text-base font-semibold rounded-xl"
            >{t("Continue")}</Button>
          </div>
        </CardContent>
      </Card>
    </motion.div>
  );
}

// Gender-based starchy carb logic
const getStarchyCarbs = (sex: Sex, goal: Goal) => {
  if (sex === "female") {
    if (goal === "loss") return 25;
    if (goal === "maint") return 50;
    if (goal === "gain") return 75;
  }
  if (sex === "male") {
    if (goal === "loss") return 50;
    if (goal === "maint") return 75;
    if (goal === "gain") return 100;
  }
  return 25;
};

function getFibrousBaseline(weightKg: number): number {
  if (weightKg < 70) return 25;
  if (weightKg < 100) return 30;
  if (weightKg < 130) return 35;
  return 40;
}

function splitStarchyFibrous(totalCarbs: number, starchyBase: number, fibrousMin: number): { starchy: number; fibrous: number } {
  const floor = Math.max(25, Math.round(fibrousMin));
  const safeBase = Math.max(0, Math.round(starchyBase));
  const carbs = Math.max(0, Math.round(totalCarbs));
  const starchy = carbs < floor + safeBase ? Math.max(0, carbs - floor) : safeBase;
  const fibrous = carbs - starchy; // strict reconciliation: no clamping that creates overflow
  return { starchy, fibrous };
}

// ── Clinical Category Reasoning List ─────────────────────────────────────────
// Shown on the save step under the Clinical Precision status card.
// Maps self-reported screening categories to the actual modifiers applied.

const CLINICAL_CATEGORY_MODIFIERS: Record<string, { name: string; bullets: string[] }> = {
  testosterone_therapy: {
    name: "Testosterone / TRT",
    bullets: [
      "Protein floor raised to ≥1.8g/kg",
      "Soy protein blocked from meal generation",
      "Zinc, magnesium & healthy fats prioritized",
      "Anti-inflammatory, hormone-supportive meals",
    ],
  },
  glp1_medication: {
    name: "GLP-1 Medication",
    bullets: [
      "Portions capped — nausea management protocol active",
      "High-fat ingredients limited per meal",
      "Protein floor raised to ≥1.6g/kg",
      "Nutrient-dense, compact meals prioritized",
    ],
  },
  systemic_corticosteroid: {
    name: "Corticosteroids",
    bullets: [
      "High-sodium foods blocked (fluid retention risk)",
      "Calcium & vitamin D prioritized (bone protection)",
      "Blood sugar-stabilizing meal structure enforced",
      "Protein ≥1.6g/kg for muscle preservation",
    ],
  },
  thyroid_medication: {
    name: "Thyroid Medication",
    bullets: [
      "Breakfast modified — low-calcium to avoid absorption interference",
      "Iodine sensitivity awareness applied",
      "Anti-inflammatory base throughout the day",
    ],
  },
  estrogen_or_progesterone: {
    name: "Estrogen / Progesterone",
    bullets: [
      "High-fiber meals for estrogen clearance support",
      "Calcium-rich foods for bone protection",
      "Omega-3 fats and phytoestrogen balance applied",
    ],
  },
  insulin_or_diabetes_medication: {
    name: "Insulin / Diabetes Medication",
    bullets: [
      "Blood sugar-stabilizing meal structure",
      "Carbohydrates paired with protein and fat",
      "Refined sugars blocked as primary meal anchors",
    ],
  },
  cardiac_or_blood_pressure_medication: {
    name: "Cardiac / Blood Pressure",
    bullets: [
      "Sodium-aware meal construction",
      "Heart-healthy fats prioritized (olive oil, avocado, salmon)",
      "Potassium-rich foods emphasized",
    ],
  },
  diuretic: {
    name: "Diuretics",
    bullets: [
      "Potassium & magnesium prioritized (electrolyte loss risk)",
      "Hydration-supportive meal structure",
      "Sodium-limited meal preparations",
    ],
  },
  peptide_or_growth_hormone_related: {
    name: "Peptides / Growth Hormone",
    bullets: [
      "Protein floor raised to ≥2.0g/kg",
      "Collagen-supportive nutrients prioritized",
      "Anti-inflammatory base at every meal",
    ],
  },
  other: {
    name: "Other Medications",
    bullets: [
      "Screening response saved — add full medication profile for precise adjustments",
    ],
  },
};

function ClinicalCategoryReasoningList({ categories }: { categories: string[] }) {
  const { t } = useTranslation();
  const matched = categories
    .map((slug) => CLINICAL_CATEGORY_MODIFIERS[slug])
    .filter(Boolean);

  if (matched.length === 0) return null;

  return (
    <div className="space-y-2 pt-1">
      <p className="text-xs text-white/40 uppercase tracking-wide">{t("Adjustments applied")}</p>
      {matched.map((entry) => (
        <div key={entry.name} className="space-y-1">
          <p className="text-xs font-semibold text-white/70">{t(entry.name)}</p>
          <ul className="space-y-0.5 pl-2">
            {entry.bullets.map((b) => (
              <li key={b} className="text-xs text-white/50 flex gap-1.5">
                <span className="text-orange-500 mt-0.5 shrink-0">·</span>
                {t(b)}
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}

export default function MacroCounter() {
  const { user } = useAuth();
  return <AccountMacroCounter key={user?.id ?? "awaiting-account"} />;
}

function AccountMacroCounter() {
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const { t } = useTranslation("macroCalc");
  const { user, refreshUser } = useAuth();
  const nutritionTimezone = resolveNutritionTimezone(user?.timezone);
  const accountMeasurementSystem = useMeasurementSystem();
  const { activeProfileId: guidedHouseholdProfileId } = useHousehold();
  const [isSaving, setIsSaving] = useState(false);
  const [isApplyingOverlay, setIsApplyingOverlay] = useState(false);
  const [overlayApplied, setOverlayApplied] = useState(false);
  const [isDirty, setIsDirty] = useState(false);
  const isDirtyFirstRenderRef = useRef(true);
  const [isProSession] = useState(() => localStorage.getItem("pro-session") === "true");
  // This focused introduction is Development-only and personal-account-only.
  // Professional, household, sandbox and Production tours keep their behavior.
  const setupGuideEnabled = IS_DEVELOPMENT && !!user
    && user.role === "client" && !user.professionalRole
    && !user.id.startsWith("guest-") && !user.isSandbox
    && !user.studioMembership && !user.hasStudioMembership && !isProSession
    && (!guidedHouseholdProfileId || guidedHouseholdProfileId === user.id);
  const savedMacroSetup = useSavedMacroSetup(setupGuideEnabled ? user!.id : null);
  const calculatorDraftAccountId = user?.id ?? null;
  const calculatorStorageKeys = macroCalculatorStorageKeys(calculatorDraftAccountId);
  useEffect(() => {
    if (savedMacroSetup.error) toast({
      title: t("Setup status unavailable"),
      description: t(savedMacroSetup.error),
      variant: "destructive",
    });
  }, [savedMacroSetup.error, toast]);

  const isFromOnboarding = window.location.search.includes("from=onboarding");

  // usePageWalkthrough('macro-calculator'); // Disabled - conflicts with Copilot intro

  // Load calculator settings from localStorage
  const loadCalculatorSettings = () => {
    try {
      const saved = localStorage.getItem(calculatorStorageKeys.settings);
      if (saved) {
        const parsed = JSON.parse(saved);
        console.log("📥 Loaded macro settings:", parsed);
        return restoreBodyMeasurementDraft(parsed);
      }
    } catch (error) {
      console.error("Failed to load macro settings:", error);
    }
    return null;
  };

  const [initialSetupSettings] = useState(() => setupGuideEnabled ? loadCalculatorSettings() : null);
  const savedSettings = setupGuideEnabled ? initialSetupSettings : loadCalculatorSettings();

  const [goal, setGoal] = useState<Goal>(savedSettings?.goal ?? "maint");
  const [bodyType, setBodyType] = useState<BodyType>(
    savedSettings?.bodyType ?? "meso",
  );
  const [userType, setUserType] = useState<UserType>(
    (savedSettings?.userType as UserType) ?? "flexible",
  );
  const [units, setUnits] = useState<Units>(
    accountMeasurementSystem
  );
  const [sex, setSex] = useState<Sex>(savedSettings?.sex ?? "female");
  const [age, setAge] = useState<number>(savedSettings?.age ?? 30);
  const [heightFt, setHeightFt] = useState<number>(
    savedSettings?.heightFt ?? 5,
  );
  const [heightIn, setHeightIn] = useState<number>(
    savedSettings?.heightIn ?? 7,
  );
  const [weightLbs, setWeightLbs] = useState<number>(
    savedSettings?.weightLbs ?? 160,
  );
  const [heightCm, setHeightCm] = useState<number>(
    savedSettings?.heightCm ?? 170,
  );
  const [weightKg, setWeightKg] = useState<number>(
    savedSettings?.weightKg ?? 72.5,
  );
  const [waistIn, setWaistIn] = useState<number>(
    savedSettings?.waistIn ?? 0,
  );
  const [waistCm, setWaistCm] = useState<number>(
    savedSettings?.waistCm ?? 0,
  );
  const changeInputUnits = (nextUnits: Units) => {
    if (nextUnits === units) return;
    const draft = restoreBodyMeasurementDraft({
      units, weightLbs, weightKg, heightFt, heightIn, heightCm, waistIn, waistCm,
    });
    setWeightLbs(draft.weightLbs);
    setWeightKg(draft.weightKg);
    setHeightFt(draft.heightFt);
    setHeightIn(draft.heightIn);
    setHeightCm(draft.heightCm);
    setWaistIn(draft.waistIn);
    setWaistCm(draft.waistCm);
    setUnits(nextUnits);
  };
  useEffect(() => {
    changeInputUnits(accountMeasurementSystem);
  // The account preference, not local draft edits, triggers this synchronization.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accountMeasurementSystem]);
  const [savingMeasurementPreference, setSavingMeasurementPreference] = useState(false);
  const measurementSaveInFlight = useRef(false);
  const canSaveMeasurementPreference = !!user
    && !user.id.startsWith("guest-")
    && !isGuestMode()
    && !isProSession
    && (!guidedHouseholdProfileId || guidedHouseholdProfileId === user.id);

  const selectedMeasurementPreference = canSaveMeasurementPreference
    ? measurementPreference(user?.measurementSystem)
    : units;

  const selectMeasurementPreference = async (next: MeasurementPreference): Promise<boolean> => {
    if (measurementSaveInFlight.current) return false;

    if (!canSaveMeasurementPreference || !user) {
      changeInputUnits(resolveMeasurementSystem(next, user?.countryCode));
      return true;
    }

    const accountId = user.id;
    measurementSaveInFlight.current = true;
    setSavingMeasurementPreference(true);

    try {
      const account = await saveMeasurementPreferences({
        accountId,
        measurementSystem: next,
      }, {
        request: payload => fetch(apiUrl("/api/user/preferences"), {
          method: "PATCH",
          credentials: "include",
          headers: { "Content-Type": "application/json", ...getAuthHeaders() },
          body: JSON.stringify(payload),
        }),
        refresh: () => refreshUser({ fresh: true }),
        isCurrentAccount: () => getCurrentUser()?.id === accountId,
        message: key => t(`measurementPreferences:${key}`),
      });

      changeInputUnits(resolveMeasurementSystem(account.measurementSystem, account.countryCode));
      return true;
    } catch (error) {
      if (getCurrentUser()?.id === accountId) {
        toast({
          title: t("measurementPreferences:saveFailed"),
          description: error instanceof Error ? error.message : t("measurementPreferences:saveFailed"),
          variant: "destructive",
        });
      }
      return false;
    } finally {
      measurementSaveInFlight.current = false;
      setSavingMeasurementPreference(false);
    }
  };

  const measurementOptions: MeasurementPreference[] = canSaveMeasurementPreference
    ? ["auto", "imperial", "metric"]
    : ["imperial", "metric"];

  const [activity, setActivity] = useState<ActivityLevel | "">(
    savedSettings?.activity ?? "sedentary",
  );
  const [proteinPerKg, setProteinPerKg] = useState<number>(
    savedSettings?.proteinPerKg ?? 1.8,
  );
  const [fatPct, setFatPct] = useState<number>(savedSettings?.fatPct ?? 0.3);
  const [sugarCapMode, setSugarCapMode] = useState<"AHA" | "DGA">(
    savedSettings?.sugarCapMode ?? "AHA",
  );
  const [advisorySources, setAdvisorySources] = useState<AdvisorySources>({
    metabolic: null,
    bodyComposition: null,
    waistRisk: null,
  });

  // Clinical flags feed directly into the macro pipeline (applyInputAdjustments)
  const [clinicalFlags, setClinicalFlags] = useState<ClinicalAdvisoryState>(
    () => loadUserAdvisory() || {}
  );

  // Starch Meal Strategy: "one" = 1 starch meal/day, "flex" = split across 2 meals
  // Start with undefined so user must make an active choice (UX improvement)
  const existingTargets = getMacroTargets(user?.id);
  const hasExistingMacroTargets = !!existingTargets && [
    existingTargets.calories,
    existingTargets.protein_g,
    existingTargets.carbs_g,
    existingTargets.fat_g,
  ].some((value) => Number.isFinite(value) && value > 0);
  const [recalculationConfirmation, setRecalculationConfirmation] = useState<
    "first" | "second" | null
  >(null);
  const recalculationApprovedRef = useRef(false);
  const [starchStrategy, setStarchStrategy] = useState<
    StarchStrategy | undefined
  >(existingTargets?.starchStrategy ?? undefined);

  // DailyNutritionPrescription — persistent starch preferences (saved to DB via PATCH)
  // defaultStarchMealsPerDay: integer (1-4), replaces "one"/"flex" string
  // starchDistributionStrategy: how starch is spread across meals
  // Hydrate from DB-backed user profile if available; fall back to old macro_targets format
  const derivedInitialMeals =
    user?.defaultStarchMealsPerDay ??
    (legacyStarchMealCount(existingTargets?.starchStrategy) ?? 1);
  const [defaultStarchMealsPerDay, setDefaultStarchMealsPerDay] = useState<number>(
    derivedInitialMeals
  );
  const [starchDistributionStrategy, setStarchDistributionStrategy] = useState<
    "even" | "workout" | "morning" | "evening" | "ai"
  >((user?.starchDistributionStrategy as "even" | "workout" | "morning" | "evening" | "ai") ?? "even");

  // Clinical Context Screening — hydrate from local calculator draft first, then DB user profile
  const [clinicalContextResponse, setClinicalContextResponse] = useState<
    "yes" | "no" | "unsure" | undefined
  >(
    (savedSettings?.clinicalContextResponse as "yes" | "no" | "unsure" | undefined) ??
    (user?.clinicalContextResponse as "yes" | "no" | "unsure" | undefined)
  );
  const [clinicalContextCategories, setClinicalContextCategories] = useState<string[]>(
    Array.isArray(savedSettings?.clinicalContextCategories)
      ? (savedSettings.clinicalContextCategories as string[])
      : Array.isArray(user?.clinicalContextCategories)
        ? (user.clinicalContextCategories as string[])
        : []
  );

  // Clinical Precision Status — fetched from /api/prescription/clinical-status on the save step.
  // null = not yet fetched; "standard_personalization" = no clinical tier or no data.
  const [clinicalPrecisionStatus, setClinicalPrecisionStatus] = useState<
    | "standard_personalization"
    | "clinical_information_needed"
    | "clinical_precision_available"
    | "clinical_precision_active"
    | null
  >(null);

  // Strategy layer state
  const [cutIntensity, setCutIntensity] = useState<CutIntensity>(
    (existingTargets?.cutIntensity === "standard" ? "none" : existingTargets?.cutIntensity) ?? "none"
  );
  const [cutStyle, setCutStyle] = useState<CutStyle>(
    existingTargets?.cutStyle ?? "balanced"
  );
  const [starchyCarbCap_g, setStarchyCarbCap_g] = useState<number | null>(
    existingTargets?.starchyCarbCap_g ?? null
  );
  const [allowZeroStarchyOnLowDay] = useState<boolean>(true);
  const fibrousCarbSafetyCap_g = 200;
  const [strictMode, setStrictMode] = useState<boolean>(
    existingTargets?.strictMode ?? false
  );
  const [mealsPerDay, setMealsPerDay] = useState<number>(
    existingTargets?.mealsPerDay ?? 4
  );

  // Guided Mode State
  const hasExistingSettings = shouldTreatMacroSetupAsExisting({
    hasSavedLocalSettings: savedSettings !== null,
    isFromOnboarding,
    setupGuideEnabled,
    savedMacroSetupComplete: savedMacroSetup.complete,
    user,
  });
  const hasSavedMacroConfiguration = setupGuideEnabled
    ? savedMacroSetup.complete === true || (savedMacroSetup.complete === null && hasExistingMacroTargets)
    : hasExistingSettings || hasExistingMacroTargets;

  const resolveInitialStep = (): GuidedStep => {
    if (setupGuideEnabled) return readMacroCalculatorResumeStep(
      sessionStorage, calculatorDraftAccountId, savedSettings !== null, savedMacroSetup.complete,
    );
    if (hasExistingSettings) return "done";
    try {
      const persisted = sessionStorage.getItem(calculatorStorageKeys.step);
      if (persisted) {
        const stepOrder: GuidedStep[] = ["entry","goal","commitmentLevel","bodyType","units","sex","age","height","weight","waist","activity","syncWeight","metabolic","results","nutritionStrategy","starch","clinicalContext","bodyComposition","save","done"];
        if (stepOrder.includes(persisted as GuidedStep)) return persisted as GuidedStep;
      }
    } catch {}
    return "entry";
  };

  const [guidedStep, setGuidedStepRaw] = useState<GuidedStep>(resolveInitialStep);
  const setGuidedStep = (step: GuidedStep) => {
    setGuidedStepRaw(step);
    try { sessionStorage.setItem(calculatorStorageKeys.step, step); } catch {}
  };
  useEffect(() => {
    // Restore the saved calculator view once the server confirms saved targets,
    // unless the user explicitly approved a recalculation or moved into new steps.
    if (setupGuideEnabled && savedMacroSetup.complete === true && guidedStep === "entry"
      && !recalculationApprovedRef.current
      && readMacroCalculatorResumeStep(sessionStorage, calculatorDraftAccountId,
        savedSettings !== null, true) === "done") {
      setGuidedStepRaw("done");
      setShowResults(true);
    }
  }, [setupGuideEnabled, savedMacroSetup.complete, calculatorDraftAccountId, savedSettings, guidedStep]);
  const [showResults, setShowResults] = useState(hasExistingSettings || resolveInitialStep() !== "entry");
  const [isPlaying, setIsPlaying] = useState(false);
  const [hasSpokenEntry, setHasSpokenEntry] = useState(resolveInitialStep() !== "entry");
  const [syncingWeight, setSyncingWeight] = useState(false);
  // Narration is paused without changing the account's saved preferences.
  const coachMuted = true;
  const entrySpokenRef = useRef(resolveInitialStep() !== "entry");

  // Chef Voice for guided walkthrough
  const { speak, stop } = useChefVoice(setIsPlaying);

  // Map of step to voice script - memoized to avoid recreation
  const stepScripts = useMemo<Record<GuidedStep, string>>(
    () => ({
      entry: MACRO_CALC_ENTRY,
      goal: MACRO_CALC_GOAL,
      commitmentLevel: MACRO_CALC_COMMITMENT_LEVEL,
      bodyType: MACRO_CALC_BODY_TYPE,
      units: MACRO_CALC_UNITS,
      sex: MACRO_CALC_SEX,
      age: MACRO_CALC_AGE,
      height: MACRO_CALC_HEIGHT,
      weight: MACRO_CALC_WEIGHT,
      waist: MACRO_CALC_WAIST,
      activity: MACRO_CALC_ACTIVITY,
      syncWeight: MACRO_CALC_SYNC_WEIGHT,
      metabolic: MACRO_CALC_METABOLIC,
      results: MACRO_CALC_RESULTS,
      nutritionStrategy: "",
      starch: MACRO_CALC_STARCH_COUNT,
      clinicalContext: MACRO_CALC_CLINICAL_CONTEXT,
      bodyComposition: MACRO_CALC_BODY_COMPOSITION,
      save: goal === "contest_prep" ? MACRO_CALC_SAVE_CONTEST_PREP : MACRO_CALC_SAVE,
      done: MACRO_CALC_DONE,
    }),
    [goal],
  );

  // Helper to advance to next step with voice
  const advanceGuided = useCallback(
    (nextStep: GuidedStep) => {
      stop(); // Stop any currently playing voice first
      setGuidedStep(nextStep);
      // Speak the script for this step (skip entry since it's handled by mount effect)
      if (nextStep !== "entry") {
        const script = stepScripts[nextStep];
        if (script && !coachMuted) {
          speak(script);
        }
      }
      // Smooth scroll to top when advancing
      setTimeout(() => {
        window.scrollTo({ top: 0, behavior: "smooth" });
      }, 100);
    },
    [speak, stop, stepScripts, coachMuted],
  );

  // Speak entry script when component mounts in guided mode
  useEffect(() => {
    if (guidedStep === "entry" && !hasExistingSettings && !entrySpokenRef.current) {
      entrySpokenRef.current = true;
      const timer = setTimeout(() => {
        if (!coachMuted) speak(MACRO_CALC_ENTRY);
        setHasSpokenEntry(true);
      }, 500);
      return () => {
        clearTimeout(timer);
        entrySpokenRef.current = false;
      };
    }
  }, [guidedStep, hasExistingSettings, speak]);

  // Cleanup: stop voice when navigating away
  useEffect(() => {
    return () => {
      stop();
    };
  }, [stop]);

  // Prefill from server profile when no saved settings exist (e.g. after reinstall)
  useEffect(() => {
    if (!user) return;
    const hasSaved = !!localStorage.getItem(calculatorStorageKeys.settings);
    if (hasSaved) return;

    if (user.age) setAge(user.age);

    if (user.activityLevel) {
      const validActivity = [
        "sedentary", "lightly_active", "moderately_active", "very_active", "extremely_active"
      ];
      if (validActivity.includes(user.activityLevel)) {
        setActivity(user.activityLevel as typeof activity);
      }
    }

    if (user.fitnessGoal) {
      const goalMap: Record<string, Goal> = {
        weight_loss: "loss",
        muscle_gain: "gain",
        maintenance: "maint",
        endurance: "maint",
        lean_gain: "lean_gain",
      };
      const mapped = goalMap[user.fitnessGoal];
      if (mapped) setGoal(mapped);
    }

    // height is stored in cm; weight is stored in kg (schema canonical — write path in
    // POST /api/biometrics/weight always converts lb→kg before storing).
    if (user.height && user.height > 0) {
      setHeightCm(user.height);
      const totalIn = Math.round(user.height / 2.54);
      setHeightFt(Math.floor(totalIn / 12));
      setHeightIn(totalIn % 12);
    }

    if (user.weight && user.weight > 0) {
      // users.weight is KG. Derive the lbs display value from it so the
      // syncWeight step (which always posts lbs) round-trips cleanly:
      //   stored kg → read as kg → weightLbs = kg × 2.20462
      //   sync: POST /api/biometrics/weight { value: weightLbs, unit: "lb" }
      //   server: Math.round(weightLbs / 2.20462) → same kg → no decay
      const storedKg = user.weight;
      setWeightKg(Math.round(storedKg * 10) / 10);
      setWeightLbs(Math.round(storedKg * 2.20462));
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);

  // Global click handler: stop voice on any click when playing
  useEffect(() => {
    const handleGlobalClick = () => {
      if (isPlaying) {
        stop();
      }
    };
    // Use capture phase to catch clicks before they bubble
    document.addEventListener("click", handleGlobalClick, true);
    return () => {
      document.removeEventListener("click", handleGlobalClick, true);
    };
  }, [isPlaying, stop]);

  // Reset guided flow to start over
  const resetGuidedFlow = useCallback(() => {
    setHasSpokenEntry(false);
    entrySpokenRef.current = false;
    setGuidedStep("entry");
    setShowResults(false);
  }, []);

  const requestMacroRecalculation = useCallback(() => {
    if (hasSavedMacroConfiguration) {
      setRecalculationConfirmation("first");
      return;
    }
    resetGuidedFlow();
  }, [hasSavedMacroConfiguration, resetGuidedFlow]);

  const confirmMacroRecalculation = useCallback(() => {
    setRecalculationConfirmation(null);
    recalculationApprovedRef.current = true;
    resetGuidedFlow();
  }, [resetGuidedFlow]);

  // Check if we're past a certain step (for showing completed items)
  const isPastStep = (step: GuidedStep): boolean => {
    const stepOrder: GuidedStep[] = [
      "entry",
      "goal",
      "bodyType",
      "units",
      "sex",
      "age",
      "height",
      "weight",
      "waist",
      "activity",
      "syncWeight",
      "metabolic",
      "results",
      "nutritionStrategy",
      "starch",
      "clinicalContext",
      "bodyComposition",
      "save",
      "done",
    ];
    const currentIndex = stepOrder.indexOf(guidedStep);
    const checkIndex = stepOrder.indexOf(step);
    return currentIndex > checkIndex;
  };

  const macroCalculatorTourSteps: TourStep[] = [
    {
      title: "Choose Your Goal",
      description:
        "Lose Fat = calorie deficit to reduce body fat. Maintain Weight = stay where you are. Build Muscle = slight surplus to support muscle growth. Contest Prep = competition protocol with hard cut and low-carb split.",
    },
    {
      title: "Structure Level",
      description:
        "Flexible = practical targets with room for real life. Consistent = more structure and specific daily targets for people who commit to a plan. Performance = targets built for high-level training load, recovery, and competition. This shapes your numbers — not how hard the plan is to follow.",
    },
    {
      title: "Select Body Type",
      description:
        "Naturally Lean = tends to struggle gaining weight or muscle. Naturally Athletic = builds muscle and loses fat more easily. Naturally Fuller Build = gains weight more readily. Combination = shares traits from more than one. Most people are a mix.",
    },
    {
      title: "Enter Your Stats",
      description:
        "Age, height, weight, and activity level are used to calculate your baseline calorie needs using the Mifflin formula.",
    },
    {
      icon: "🥔",
      title: "Starch Meal Strategy",
      description:
        "Choose how to manage starchy carbs. One Starch Meal (default) puts all starch in one meal for appetite control. Flex Split divides starch across two meals. Fibrous carbs are unlimited!",
    },
    {
      title: "Optional: Metabolic & Hormone Factors",
      description:
        "If applicable, you can preview how factors like menopause, insulin resistance, or high stress may influence your macro targets. These adjustments are advisory only — you stay in control.",
    },
    {
      title: "Preview & Apply Changes",
      description:
        "Preview shows how these factors would adjust protein, carbs, or fats. Nothing is changed unless you tap Apply.",
    },
    {
      title: "Save Your Macros",
      description:
        "Tap 'Set Macro Targets' to lock them in. Your targets stay persistent on Biometrics until you recalculate or update them.",
    },
    {
      icon: "💡",
      title: "Pro Tip: Time Your Carbs",
      description:
        "Try to eat your starchy carbs earlier in the day. It's harder to get quality REM sleep when your body is busy metabolizing sugars. Front-load your carbs and sleep better.",
    },
    {
      icon: "📐",
      title: "Body Composition (Optional)",
      description:
        "This step is completely optional — most people skip it. If you've had your body fat professionally measured (DEXA, BodPod, calipers, or smart scale), you can enter it here to fine-tune your starchy carb allocation. If you haven't, just skip it — your macros will still work great without it.",
    },
  ];

  const setupCalculatorTourSteps: TourStep[] = [
    {
      title: "Enter Your Details",
      description: "Choose your goal and enter your age, height, weight, and activity level. Follow the calculator's questions at your own pace.",
    },
    {
      title: "Review Your Targets",
      description: "Review your daily calories, protein, carbohydrates, and fat. The calculator also explains its nutrition options and optional measurements.",
    },
    {
      title: "Save When You're Ready",
      description: "Your setup is complete only after your nutrition targets are successfully saved. You can return to this calculator whenever your weight or goals change.",
    },
  ];
  const quickTour = useQuickTour(
    setupGuideEnabled ? `development-macro-setup-v1::${encodeURIComponent(user!.id)}` : "macro-calculator",
    undefined,
    setupGuideEnabled ? { autoOpenDelayMs: 0, setupComplete: savedMacroSetup.complete } : {},
  );
  const { isOpen: copilotOpen, close: closeCopilot } = useCopilot();
  useEffect(() => {
    // Give the written setup explanation the screen without changing Copilot settings.
    if (copilotOpen) closeCopilot();
  }, [copilotOpen, closeCopilot]);

  // Walkthrough disabled - conflicts with Copilot intro TTS
  // useEffect(() => {
  //   const timer = setTimeout(() => {
  //     startSimpleWalkthrough("macro-calculator", [
  //       {
  //         selector: "#goal-card",
  //         text: "Pick your fitness goal - weight loss, maintenance, or muscle gain",
  //         showArrow: true,
  //       },
  //       {
  //         selector: "#bodytype-card",
  //         text: "Pick your body type - ectomorph burns fast, mesomorph is balanced, endomorph holds weight",
  //         showArrow: true,
  //       },
  //       {
  //         selector: "#details-card",
  //         text: "Enter your stats - age, height, weight, and activity level",
  //         showArrow: true,
  //       },
  //       {
  //         selector: "#set-targets-button",
  //         text: "Tap here to save your personalized macros",
  //         showArrow: true,
  //       },
  //     ]);
  //   }, 3000);
  //   return () => clearTimeout(timer);
  // }, []);

  // Track which account owns the currently loaded draft so switching personas
  // or mounting before auth hydration can never leak one account's draft into
  // another account's localStorage key.
  const draftOwnerAccountIdRef = useRef<string | null>(calculatorDraftAccountId);

  // Save calculator settings to account-scoped localStorage whenever they change
  useEffect(() => {
    // If the active account changed while mounted, do NOT overwrite the new
    // account's draft with the previous account's in-memory React state.
    if (draftOwnerAccountIdRef.current !== calculatorDraftAccountId) {
      return;
    }
    try {
      const settings = {
        goal,
        bodyType,
        userType,
        units,
        sex,
        age,
        heightFt,
        heightIn,
        weightLbs,
        heightCm,
        weightKg,
        waistIn,
        waistCm,
        activity,
        proteinPerKg,
        fatPct,
        sugarCapMode,
        clinicalContextResponse,
        clinicalContextCategories,
      };
      localStorage.setItem(
        calculatorStorageKeys.settings,
        JSON.stringify(settings),
      );
      console.log("💾 Saved macro settings:", settings);
    } catch (error) {
      console.error("Failed to save macro settings:", error);
    }
  }, [
    calculatorDraftAccountId,
    calculatorStorageKeys.settings,
    goal,
    bodyType,
    userType,
    units,
    sex,
    age,
    heightFt,
    heightIn,
    weightLbs,
    heightCm,
    weightKg,
    waistIn,
    waistCm,
    activity,
    proteinPerKg,
    fatPct,
    sugarCapMode,
    clinicalContextResponse,
    clinicalContextCategories,
  ]);

  useEffect(() => {
    if (!user?.id || user.id.startsWith("guest-")) return;
    if (savedSettings?.waistIn || savedSettings?.waistCm) return;
    const ctrl = new AbortController();
    fetch(apiUrl("/api/biometrics/latest"), {
      credentials: "include",
      headers: getAuthHeaders(),
      signal: ctrl.signal,
    })
      .then((r) => r.json())
      .then((data) => {
        if (data?.waist_circumference && data.waist_circumference > 0) {
          const wcCm = data.waist_circumference;
          setWaistCm(Math.round(wcCm * 10) / 10);
          setWaistIn(Math.round(wcCm / 2.54 * 10) / 10);
        }
      })
      .catch(() => {});
    return () => ctrl.abort();
  }, [user?.id]);

  useEffect(() => {
    if (isDirtyFirstRenderRef.current) {
      isDirtyFirstRenderRef.current = false;
      return;
    }
    setIsDirty(true);
  }, [goal, bodyType, userType, age, heightFt, heightIn, weightLbs, heightCm, weightKg, waistIn, waistCm, activity, starchStrategy, strictMode, mealsPerDay]);

  const kg = units === "imperial" ? kgFromLbs(weightLbs) : weightKg;
  const cm =
    units === "imperial" ? cmFromFeetInches(heightFt, heightIn) : heightCm;
  const waistVal = units === "imperial" ? waistIn : waistCm;

  const isCalcInputValid =
    age > 0 &&
    cm > 0 &&
    kg > 0 &&
    !!activity;

  const saveWaistToBiometrics = async (): Promise<"saved" | "skipped_no_data"> => {
    if (!user?.id || user.id.startsWith("guest-")) return "skipped_no_data";
    const wUnit = units === "imperial" ? "in" : "cm";
    const wVal = units === "imperial" ? waistIn : waistCm;
    // No waist entered yet — skip silently; caller does not treat this as a failure.
    if (!wVal || wVal <= 0) return "skipped_no_data";
    const res = await fetch(apiUrl("/api/biometrics/ingest"), {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json", ...getAuthHeaders() },
      body: JSON.stringify({
        samples: [{ type: "waist_circumference", value: wVal, unit: wUnit }],
      }),
    });
    if (!res.ok) throw new Error(`Waist save returned ${res.status}`);
    return "saved";
  };

  const saveBiometricsToProfile = async () => {
    if (!user?.id || user.id.startsWith("guest-")) return;
    const heightVal = Math.round(cm);
    // users.weight is stored in kg. Always send kg with explicit weightUnit so
    // the profile endpoint never silently stores a lbs value in the kg column.
    const weightVal = Math.round(kg);
    const profileRes = await fetch(apiUrl("/api/users/profile"), {
      method: "PUT",
      headers: { "Content-Type": "application/json", ...getAuthHeaders() },
      body: JSON.stringify({
        age,
        height: heightVal,
        weight: weightVal,
        weightUnit: "kg",
        activityLevel: activity,
        fitnessGoal: goal,
      }),
    });
    if (!profileRes.ok) throw new Error(`Profile save returned ${profileRes.status}`);

    // Also write a biometric_sample row so weight history on the Biometrics page
    // stays in sync with every Macro Calculator save. The endpoint deduplicates
    // by user + local date (not UTC) to handle midnight-timezone edge cases.
    if (weightVal > 0) {
      // Use the saved account timezone, independently of device location.
      const localDate = getTodayISOSafe(nutritionTimezone);
      const weightRes = await fetch(apiUrl("/api/biometrics/weight"), {
        method: "POST",
        headers: { "Content-Type": "application/json", ...getAuthHeaders() },
        credentials: "include",
        body: JSON.stringify({ value: weightVal, unit: "kg", localDate }),
      });
      if (!weightRes.ok) throw new Error(`Weight history save returned ${weightRes.status}`);
    }
  };

  // [P3.2] Results are now computed server-side via POST /api/macro-calculator/compute.
  const [results, setResults] = useState<MacroComputeResult | null>(null);
  const [resultsLoading, setResultsLoading] = useState(false);
  const computeDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!isCalcInputValid) {
      setResults(null);
      return;
    }

    // Waist risk is derived from shared utils (not proprietary) — computed client-side
    const waistCmForPipeline = units === "imperial" ? waistIn * 2.54 : waistCm;
    let highWaistRisk = false;
    if (waistCmForPipeline > 0 && cm > 0) {
      const ratio = calculateWaistHeightRatio(waistCmForPipeline, cm);
      const risk = classifyWaistRisk(ratio);
      highWaistRisk = risk.level === "red";
    }

    if (computeDebounceRef.current) clearTimeout(computeDebounceRef.current);
    setResultsLoading(true);

    computeDebounceRef.current = setTimeout(async () => {
      try {
        const response = await fetch(apiUrl("/api/macro-calculator/compute"), {
          method: "POST",
          headers: { "Content-Type": "application/json", ...getAuthHeaders() },
          credentials: "include",
          body: JSON.stringify({
            sex, kg, cm, age,
            activity: activity || "moderate",
            goal: goal === "contest_prep" ? "loss" : goal,
            performanceOverlay: goal === "contest_prep" ? "competition_prep" : "standard",
            userType, bodyType,
            highWaistRisk,
            menopause: !!(clinicalFlags.menopause?.enabled),
            insulinResistance: !!(clinicalFlags.insulinResistance?.enabled),
            highStress: !!(clinicalFlags.highStress?.enabled),
            mealsPerDay, fibrousCarbSafetyCap_g,
            cutIntensity, cutStyle, starchyCarbCap_g,
            allowZeroStarchyOnLowDay, strictMode,
          }),
        });
        if (response.ok) {
          const data = await response.json();
          setResults(data);
        }
      } catch (err) {
        console.error("[MacroCalculator] compute failed:", err);
      } finally {
        setResultsLoading(false);
      }
    }, 300);

    return () => {
      if (computeDebounceRef.current) clearTimeout(computeDebounceRef.current);
    };
  }, [isCalcInputValid, sex, kg, cm, age, activity, goal, bodyType, userType,
      mealsPerDay, cutIntensity, cutStyle,
      starchyCarbCap_g, allowZeroStarchyOnLowDay, fibrousCarbSafetyCap_g, strictMode,
      waistIn, waistCm, units, clinicalFlags]);

  const estimatedBodyFat = useMemo(() => {
    const waistCmVal = units === "imperial" ? waistIn * 2.54 : waistCm;
    if (!kg || !cm || !waistCmVal || !age || !sex) return null;
    return estimateBodyFatHybrid({ weightKg: kg, heightCm: cm, waistCm: waistCmVal, age, sex });
  }, [kg, cm, waistIn, waistCm, age, sex, units]);

  const saveEstimatedBodyFat = async (): Promise<"saved" | "skipped_no_data" | "skipped_clinical"> => {
    // No estimate computable (waist not entered) — skip silently.
    if (!user?.id || user.id.startsWith("guest-") || !estimatedBodyFat) return "skipped_no_data";
    let existingGoalBF: number | null = null;
    try {
      const latest = await apiRequest(`/api/users/${user.id}/body-composition/latest`);
      // A professional measurement is on file — don't overwrite with an AI estimate.
      if (latest?.source === "trainer" || latest?.source === "physician") return "skipped_clinical";
      if (latest?.entry?.goalBodyFatPct) {
        existingGoalBF = parseFloat(latest.entry.goalBodyFatPct);
      }
    } catch {
      // Network failure fetching existing goal — proceed with null
    }
    await apiRequest(`/api/users/${user.id}/body-composition`, {
      method: "POST",
      body: JSON.stringify({
        currentBodyFatPct: estimatedBodyFat,
        goalBodyFatPct: existingGoalBF,
        scanMethod: "Other",
        source: "client",
        recordedAt: new Date().toISOString(),
      }),
    });
    return "saved";
  };

  // ── Shared helpers ───────────────────────────────────────────────────────────

  /** Build a macro-targets object from the current computed results + advisory deltas. */
  const buildMacroTargetsFromResults = () => {
    const adjustedProtein = Math.max(0, results!.macros.protein.g + advisoryDeltas.protein);
    const adjustedCarbs   = Math.max(0, results!.macros.carbs.g   + advisoryDeltas.carbs);
    const adjustedFat     = Math.max(0, results!.macros.fat.g     + advisoryDeltas.fat);
    const fibrousCarbs_g  = results!.macros.carbs.fibrous;
    const starchyCarbs_g  = Math.max(0, adjustedCarbs - fibrousCarbs_g);
    const vegetableCupsPerMeal = (results!.macros as any).vegetableCupsPerMeal ?? 3;
    const vegetableCupsPerDay  = (results!.macros as any).vegetableCupsPerDay  ?? (mealsPerDay * 3);
    // Cast needed: local CutIntensity/CutStyle declarations shadow the imported ones,
    // creating a nominal mismatch even though the shapes are identical at runtime.
    return {
      calories: results!.target,
      protein_g: adjustedProtein,
      carbs_g: adjustedCarbs,
      fat_g: adjustedFat,
      starchyCarbs_g,
      fibrousCarbs_g,
      starchStrategy,
      cutIntensity,
      cutStyle,
      starchyCarbCap_g,
      allowZeroStarchyOnLowDay,
      fibrousCarbSafetyCap_g,
      strictMode,
      mealsPerDay,
      vegetableCupsPerMeal,
      vegetableCupsPerDay,
    } as Parameters<typeof setMacroTargets>[0];
  };

  /**
   * Single shared save operation for every "save/update" button on this page.
   *
   * Contract:
   *   1. Macro targets are saved first — throws on failure, shows error toast, stops.
   *   2. Biometric writes (weight, waist, body fat) run in parallel via Promise.allSettled
   *      so one failure never blocks the others.
   *   3. Navigation (if any) happens only after all writes complete.
   *   4. The user sees a success toast when everything saved, or a partial-failure
   *      toast naming what was missed — never a silent half-save.
   */
  const performMacroAndBiometricsSave = async (
    targets: Parameters<typeof setMacroTargets>[0],
    options?: { successTitle?: string; onComplete?: () => void },
  ): Promise<void> => {
    // Step 1: Macro prescription — fatal; stop if this fails.
    const guidedSave = beginWorkflowSave(user?.id, "nutrition_targets",
      personalWorkflowSaveEnabled(IS_DEVELOPMENT, user, guidedHouseholdProfileId, isProSession),
      { calories: targets.calories, protein_g: targets.protein_g, carbs_g: targets.carbs_g, fat_g: targets.fat_g });
    try {
      await setMacroTargets(targets, user?.id);
      savedMacroSetup.markSaved();
      guidedSave.saved();
    } catch (error) {
      guidedSave.failed();
      throw error;
    }

    // Step 2: Starch preferences — non-blocking ancillary write.
    if (user?.id && !user.id.startsWith("guest-")) {
      apiRequest("/api/prescription/starch-preferences", {
        method: "PATCH",
        body: JSON.stringify({ defaultStarchMealsPerDay, starchDistributionStrategy }),
        headers: { "Content-Type": "application/json", ...getAuthHeaders() },
      }).catch((err) =>
        console.error("[MacroCalculator] Failed to save starch preferences:", err),
      );
    }

    // Step 3: All biometric writes in parallel — collect results, don't short-circuit.
    const [weightResult, waistResult, bodyFatResult] = await Promise.allSettled([
      saveBiometricsToProfile(),
      saveWaistToBiometrics(),
      saveEstimatedBodyFat(),
    ]);

    // Step 4: Dispatch event, refresh auth user (fresh from DB), mark clean.
    window.dispatchEvent(new CustomEvent("mpm:targetsUpdated"));
    await refreshUser({ fresh: true });
    setIsDirty(false);

    // Step 5: Navigate / complete callback only after all writes finish.
    options?.onComplete?.();

    // Step 6: Report — distinguish real HTTP failures from intentional skips.
    //   "rejected"         → network/server error   → named in failure toast
    //   "skipped_no_data"  → user hasn't entered waist/body-fat yet → silent (correct UX)
    //   "skipped_clinical" → professional measurement on file → informational note
    const failures: string[] = [];
    if (weightResult.status === "rejected") failures.push("weight");
    if (waistResult.status  === "rejected") failures.push("waist");
    if (bodyFatResult.status === "rejected") failures.push("body fat");

    const bodyFatClinicalSkip =
      bodyFatResult.status === "fulfilled" && bodyFatResult.value === "skipped_clinical";

    if (failures.length > 0) {
      console.warn("[MacroCalculator] Partial save — biometric failures:", failures);
      toast({
        title: t("{{value1}} — some stats didn't update", { value1: t(options?.successTitle ?? "Macros saved") }),
        description: t("Macros saved. Could not update: {{value1}}. Try saving again or visit the Biometrics page.", { value1: failures.map(field => t(field)).join(", ") }),
        duration: 8000,
      });
    } else if (bodyFatClinicalSkip) {
      toast({
        title: t(options?.successTitle ?? "Macros & Stats Saved"),
        description: t("Macro targets and body measurements updated. Body-fat estimate was not applied — a professional measurement is already on file."),
        duration: 6000,
      });
    } else {
      toast({
        title: t(options?.successTitle ?? "Macros & Stats Saved"),
        description: t("Your macro targets and body stats have been updated."),
      });
    }
  };

  // ── Button handlers ──────────────────────────────────────────────────────────

  const handleQuickSave = async () => {
    if (!results || !isCalcInputValid || isSaving) return;
    setIsSaving(true);
    try {
      await performMacroAndBiometricsSave(buildMacroTargetsFromResults(), {
        successTitle: "Macros & Stats Updated",
      });
    } catch (error) {
      console.error("Failed to update macro targets:", error);
      toast({
        title: t("Update Failed"),
        description: t("Failed to save your macro targets. Please try again."),
        variant: "destructive",
      });
    } finally {
      setIsSaving(false);
    }
  };

  const advisoryDeltas = useMemo(() => {
    const raw = sumAdvisorySources(advisorySources);
    if (!results) return raw;
    return capCombinedDeltas(
      {
        protein: results.macros.protein.g,
        carbs: results.macros.carbs.g,
        fat: results.macros.fat.g,
      },
      raw,
    );
  }, [advisorySources, results]);

  // Dispatch "completed" event when results are calculated (500ms debounce)
  useEffect(() => {
    if (!results) return;

    const timeout = setTimeout(() => {
      const event = new CustomEvent("walkthrough:event", {
        detail: { testId: "macro-calculator-completed", event: "completed" },
      });
      window.dispatchEvent(event);
    }, 500);

    return () => clearTimeout(timeout);
  }, [results]);

  // Fetch clinical precision status when the user reaches the final save step.
  // This runs AFTER the clinicalContext PATCH has already persisted, so the resolver
  // will see the updated screening data. Works for both new users and returning users.
  useEffect(() => {
    if (guidedStep !== "save" || !user?.id || user.id.startsWith("guest-")) return;
    apiRequest(apiUrl("/api/prescription/clinical-status"), {
      headers: { ...getAuthHeaders() },
    })
      .then((data: any) => {
        if (data?.clinicalPrecisionStatus) {
          setClinicalPrecisionStatus(data.clinicalPrecisionStatus);
        }
      })
      .catch(() => {}); // non-fatal — status card simply doesn't render
  }, [guidedStep, user?.id]);

  return (
    <>
      <motion.div
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.6 }}
        className="min-h-screen bg-gradient-to-br from-black/60 via-orange-600 to-black/80 text-white pb-32"
      >
        {/* Universal Safe-Area Header */}
        <MobileHeaderGuard>
        <div
          className="fixed top-0 left-0 right-0 z-50 bg-black/30 backdrop-blur-lg border-b border-white/10"
          style={{ paddingTop: "env(safe-area-inset-top, 0px)" }}
        >
          <div className="px-8 h-14 flex items-center gap-3">
            {isProSession && (
              <button
                onClick={() => {
                  const returnRoute = localStorage.getItem("pro-return-route") || "/pro/clients";
                  localStorage.removeItem("pro-session");
                  localStorage.removeItem("pro-client-id");
                  localStorage.removeItem("pro-return-route");
                  setLocation(returnRoute);
                }}
                className="flex items-center gap-1 text-purple-400 hover:bg-purple-500/10 px-2 py-1 rounded-lg text-sm font-medium -ml-2"
              >
                <ArrowLeft className="h-4 w-4" />
                <BackNavigationLabel label={t("Return to Pro Portal")} />
              </button>
            )}
            <h1 className="text-lg font-bold text-white flex items-center gap-2">
              <span>{t("title")}</span>
            </h1>

            <div className="flex-grow" />

            <QuickTourButton onClick={quickTour.openTour} label={t("Guide")} ariaLabel={t("How to use this page")} />
          </div>
        </div>
        </MobileHeaderGuard>

        {/* Main Content */}
        <div
          className="max-w-5xl mx-auto space-y-6 px-4"
          style={{ paddingTop: "calc(env(safe-area-inset-top, 0px) + 6rem)" }}
        >
          <div className="flex justify-end">
            <HowThisWorksLink featureKey="macroCalculator" labelKey="tutorialControl.howItWorks" />
          </div>
          {(!setupGuideEnabled || savedMacroSetup.complete === true) &&
            <GuidedWorkflowNextStep busy={isSaving} professionalSession={isProSession} translate={text => t(text)}
              summaryVisible={guidedStep === "done" && !!results} />}
          {/* Scientific Sources - Apple App Store Compliance (must be visible immediately) */}
          {(guidedStep === "entry" || guidedStep === "goal") && (
            <div className="bg-gradient-to-r from-blue-900/40 to-indigo-900/40 border border-blue-400/30 rounded-xl p-4">
              <p className="text-sm text-white/90 leading-relaxed">
                <span className="font-semibold text-blue-300">{t("Scientific Sources:")}</span>{" "}{t("Calculations based on")}{" "}
                <a
                  href="https://pubmed.ncbi.nlm.nih.gov/2305711/"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-blue-400 underline font-medium"
                >{t("Mifflin-St Jeor (NCBI/NIH)")}</a>{" "}{t("and")}{" "}
                <a
                  href="https://ods.od.nih.gov/HealthInformation/Dietary_Reference_Intakes.aspx"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-blue-400 underline font-medium"
                >{t("NIH Dietary Reference Intakes")}</a>{t(". Nutrient data from")}{" "}
                <a
                  href="https://fdc.nal.usda.gov/"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-blue-400 underline font-medium"
                >{t("USDA FoodData Central")}</a>
                .
              </p>
            </div>
          )}

          {/* GUIDED MODE - Entry Point */}
          <AnimatePresence mode="wait">
            {guidedStep === "entry" && (
              <motion.div
                key="guided-entry"
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -20 }}
                className="space-y-4"
              >
                <Card className="bg-zinc-900/80 border border-white/30 text-white">
                  <CardContent className="p-5 space-y-5">
                    <div className="flex items-center gap-3">
                      <Sparkles className="h-6 w-6 text-orange-500" />
                      <h2 className="text-xl font-bold text-white">{t("Before We Begin")}</h2>
                    </div>

                    <p className="text-white/80 text-sm leading-relaxed">{t("This calculator builds your personalized daily nutrition plan — calories, protein, carbs, and healthy fats — based on your body and goals.")}</p>

                    <div className="flex items-center gap-3 flex-wrap">
                      {[
                        { icon: "📋", label: "10 Questions" },
                        { icon: "⏱", label: "~3–5 minutes" },
                        { icon: "🎯", label: "Personalized results" },
                      ].map((b) => (
                        <span key={b.label} className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-orange-600/20 border border-orange-500/30 text-sm text-orange-200">
                          {b.icon} {t(b.label)}
                        </span>
                      ))}
                    </div>

                    <div className="rounded-xl bg-white/5 border border-white/10 p-4 space-y-2">
                      <p className="text-sm font-semibold text-white/80">{t("Before you start, grab:")}</p>
                      <ul className="space-y-1.5 text-sm text-white/70">
                        <li className="flex items-start gap-2"><span>📏</span><span>{t("A flexible tape measure")}{" "}<span className="text-white/45">{t("(for your waist — the most important measurement)")}</span></span></li>
                        <li className="flex items-start gap-2"><span>⚖️</span><span>{t("Your current weight")}</span></li>
                        <li className="flex items-start gap-2"><span>📐</span><span>{t("Your approximate height")}</span></li>
                      </ul>
                    </div>

                    <Button
                      onClick={() => {
                        // A saved baseline remains protected even when this device
                        // has no account-scoped draft to restore a results screen.
                        if (setupGuideEnabled && hasSavedMacroConfiguration
                          && !recalculationApprovedRef.current) {
                          requestMacroRecalculation();
                          return;
                        }
                        advanceGuided("goal");
                      }}
                      className="
                        w-full py-4
                        bg-orange-600 hover:bg-orange-500
                        text-white font-semibold text-lg
                        rounded-xl
                      "
                      data-testid="guided-talk-to-chef"
                    >{t("Let's Get Started →")}</Button>
                  </CardContent>
                </Card>
              </motion.div>
            )}

            {/* GUIDED STEP 1 of 10: Goal */}
            {guidedStep === "goal" && (
              <motion.div
                key="guided-goal"
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -20 }}
                className="space-y-4"
              >
                <Card className="bg-zinc-900/80 border border-white/30 text-white">
                  <CardContent className="p-5 space-y-4">
                    <div className="flex items-center gap-2">
                      <ChefHat className="h-5 w-5 text-orange-500" />
                      <h3 className="text-lg font-semibold text-white">{t("Step 1 of 10")}</h3>
                    </div>
                    <p className="text-white text-base">{t("What are we trying to do with our nutrition? What's your ultimate goal?")}</p>
                    <div className="grid grid-cols-2 gap-3">
                      {[
                        { v: "loss", label: "Lose Fat", sub: null },
                        { v: "maint", label: "Maintain Weight", sub: null },
                        { v: "gain", label: "Build Muscle", sub: null },
                        { v: "contest_prep", label: "Contest Prep", sub: "Competition protocol" },
                      ].map((g) => (
                        <div
                          key={g.v}
                          onClick={() => {
                            setGoal(g.v as Goal);
                            if (g.v === "contest_prep") {
                              setCutIntensity("hard");
                              setCutStyle("lowCarb");
                              setStarchyCarbCap_g(30);
                              stop();
                              if (!coachMuted) speak(MACRO_CALC_CONTEST_PREP);
                              // Don't advance yet — show the overlay callout + Continue button
                            } else {
                              advanceGuided("commitmentLevel");
                            }
                          }}
                          className={`relative px-3 py-2 border rounded-lg cursor-pointer text-center ${goal === g.v ? "bg-white/15 border-white" : "border-white/40 hover:border-white/70"}`}
                        >
                          <div>{t(g.label)}</div>
                          {g.sub && (
                            <div className="text-xs text-white/50 mt-0.5">{t(g.sub)}</div>
                          )}
                        </div>
                      ))}
                    </div>

                    {/* Contest Prep overlay explanation — shown after selection, before advancing */}
                    {goal === "contest_prep" && guidedStep === "goal" && (
                      <div className="rounded-xl bg-orange-950/50 border border-orange-500/40 p-4 space-y-3">
                        <p className="text-sm font-semibold text-orange-300">{t("Competition Prep mode activated")}</p>
                        <div className="text-sm text-white/75 leading-relaxed space-y-1">
                          <p>{t("Your calculator is now set to:")}</p>
                          <ul className="list-none space-y-1 mt-1">
                            <li className="flex items-start gap-2"><span className="text-orange-400 mt-0.5">›</span><span>{t("Hard cut — aggressive fat-loss calorie target")}</span></li>
                            <li className="flex items-start gap-2"><span className="text-orange-400 mt-0.5">›</span><span>{t("Low-carb split — minimal starchy carbs")}</span></li>
                            <li className="flex items-start gap-2"><span className="text-orange-400 mt-0.5">›</span><span>{t("30g starchy carb cap per day")}</span></li>
                          </ul>
                        </div>
                        <p className="text-xs text-white/55 leading-relaxed">{t("This is a metabolic overlay — not just a calculator preset. It carries into every meal generator in the app, telling them to use lean proteins, fibrous carbs, and competition-clean preparations. You can apply it to your full app profile at the save step.")}</p>
                        <button
                          onClick={() => advanceGuided("commitmentLevel")}
                          className="w-full py-2.5 bg-orange-600 text-white font-semibold rounded-lg text-sm"
                        >{t("Got it, continue")}</button>
                      </div>
                    )}
                  </CardContent>
                </Card>
              </motion.div>
            )}

            {/* GUIDED STEP 2: Commitment Level */}
            {guidedStep === "commitmentLevel" && (
              <motion.div
                key="guided-commitment"
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -20 }}
                className="space-y-4"
              >
                {/* Completed: Goal */}
                <div className="rounded-xl border border-white/20 bg-black/40 p-3">
                  <p className="text-sm text-white/60 flex items-center gap-2">
                    <Check className="h-4 w-4 text-lime-500 flex-shrink-0" />{t("Goal:")}{" "}{t(goalLabel(goal))}
                  </p>
                </div>

                <Card className="bg-zinc-900/80 border border-white/30 text-white">
                  <CardContent className="p-6 space-y-4">
                    <div className="flex items-center gap-2">
                      <ChefHat className="h-5 w-5 text-orange-500" />
                      <h3 className="text-lg font-semibold text-white">{t("Step 2 of 10")}</h3>
                    </div>
                    <p className="text-white text-base">{t("What level of structure fits you best?")}</p>
                    <p className="text-sm text-white/60">{t("This helps us match your nutrition targets to how consistently you are likely to follow a plan. It does not make the plan harder or easier — it helps us make it realistic for you.")}</p>
                    <div className="grid grid-cols-1 gap-3">
                      {([
                        {
                          v: "flexible",
                          label: "Flexible",
                          sub: "You want better nutrition, but your routine may change from day to day. You do best with practical targets, flexibility, and room for real life.",
                        },
                        {
                          v: "consistent",
                          label: "Consistent",
                          sub: "You are usually able to follow a plan when you decide to commit. You are comfortable with more structure and more specific daily nutrition targets.",
                        },
                        {
                          v: "performance",
                          label: "Performance",
                          sub: "You train or compete at a high level and need nutrition targets designed to support demanding physical performance, recovery, and training load.",
                        },
                      ] as { v: UserType; label: string; sub: string }[]).map((u) => (
                        <div
                          key={u.v}
                          onClick={() => {
                            setUserType(u.v);
                            advanceGuided("bodyType");
                          }}
                          className={`flex flex-col gap-1 px-4 py-3 border rounded-xl cursor-pointer transition-colors ${userType === u.v ? "bg-orange-500/20 border-orange-400 text-orange-200" : "border-white/30 text-white/80 hover:border-white/60"}`}
                        >
                          <span className="font-semibold text-base">{t(u.label)}</span>
                          <span className="text-xs opacity-70 leading-snug">{t(u.sub)}</span>
                        </div>
                      ))}
                    </div>
                  </CardContent>
                </Card>
              </motion.div>
            )}

            {/* GUIDED STEP 3: Body Type */}
            {guidedStep === "bodyType" && (
              <motion.div
                key="guided-bodytype"
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -20 }}
                className="space-y-4"
              >
                {/* Completed: Goal + Commitment Level */}
                <div className="flex flex-col gap-2">
                  <div className="rounded-xl border border-white/20 bg-black/40 p-3">
                    <p className="text-sm text-white/90 font-medium flex items-center gap-2">
                      <Check className="h-4 w-4 text-lime-500 flex-shrink-0" />{t("Goal:")}{" "}{t(goalLabel(goal))}
                    </p>
                  </div>
                  <div className="rounded-xl border border-orange-400/30 bg-orange-500/10 p-3">
                    <p className="text-sm text-orange-200 font-medium flex items-center gap-2">
                      <Check className="h-4 w-4 text-orange-400 flex-shrink-0" />{t("Structure:")}{" "}
                      {userType === "flexible"
                        ? t("Flexible")
                        : userType === "consistent"
                          ? t("Consistent")
                          : t("Performance")}
                    </p>
                  </div>
                </div>

                <Card className="bg-zinc-900/80 border border-white/30 text-white">
                  <CardContent className="p-6 space-y-4">
                    <div className="flex items-center gap-2">
                      <ChefHat className="h-5 w-5 text-orange-500" />
                      <h3 className="text-lg font-semibold text-white">{t("Step 3 of 10")}</h3>
                    </div>
                    <p className="text-white text-base">{t("Which description best matches your natural tendency?")}</p>
                    <p className="text-sm text-white/55 -mt-2">{t("Most people are a combination. Choose the one that fits you best right now.")}</p>
                    <BodyTypeGuide />
                    <div className="grid grid-cols-2 gap-3">
                      {([
                        { v: "ecto", label: "Naturally Lean",         sub: "Ectomorphic tendency",  desc: "Struggle to gain weight or muscle" },
                        { v: "meso", label: "Naturally Athletic",     sub: "Mesomorphic tendency",  desc: "Build muscle and lose fat more easily" },
                        { v: "endo", label: "Naturally Fuller Build", sub: "Endomorphic tendency",  desc: "Gain body weight more readily" },
                        { v: "mix",  label: "Combination Build",      sub: "Mixed tendency",        desc: "Shares traits from more than one" },
                      ] as { v: BodyType; label: string; sub: string; desc: string }[]).map((b) => (
                        <div
                          key={b.v}
                          onClick={() => {
                            setBodyType(b.v);
                            advanceGuided("units");
                          }}
                          className={`flex flex-col items-center gap-2 px-3 py-4 border rounded-xl cursor-pointer text-center transition-colors ${bodyType === b.v ? "bg-white/15 border-white" : "border-white/30 hover:border-white/60"}`}
                        >
                          <BodyTypeSilhouette type={b.v} />
                          <div>
                            <div className="font-semibold text-sm text-white">{t(b.label)}</div>
                            <div className="text-[11px] text-white/50 mt-0.5">{t(b.sub)}</div>
                            <div className="text-[11px] text-white/40 mt-1 leading-tight">{t(b.desc)}</div>
                          </div>
                        </div>
                      ))}
                    </div>
                  </CardContent>
                </Card>
              </motion.div>
            )}

            {/* GUIDED STEP 3: Units */}
            {guidedStep === "units" && (
              <motion.div
                key="guided-units"
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -20 }}
                className="space-y-4"
              >
                {/* Completed steps */}
                <div className="space-y-2">
                  <div className="rounded-xl border border-white/20 bg-black/40 p-3">
                    <p className="text-sm text-white/90 font-medium flex items-center gap-2">
                      <Check className="h-4 w-4 text-lime-500" />{t("Goal:")}{" "}{t(goalLabel(goal))}
                    </p>
                  </div>
                  <div className="rounded-xl border border-white/20 bg-black/40 p-3">
                    <p className="text-sm text-white/90 font-medium flex items-center gap-2">
                      <Check className="h-4 w-4 text-lime-500" />{t("Body Tendency:")}{" "}{t(bodyTendencyLabel(bodyType))}
                    </p>
                  </div>
                </div>

                <Card className="bg-zinc-900/80 border border-white/30 text-white">
                  <CardContent className="p-6 space-y-4">
                    <div className="flex items-center gap-2">
                      <ChefHat className="h-5 w-5 text-orange-500" />
                      <h3 className="text-lg font-semibold text-white">{t("Step 4")}</h3>
                    </div>
                    <p className="text-white text-base">{t("What units are you measuring in?")}</p>
                    <div className="flex flex-wrap gap-3">
                      {measurementOptions.map(mode => (
                        <button
                          key={mode}
                          type="button"
                          disabled={savingMeasurementPreference}
                          aria-pressed={selectedMeasurementPreference === mode}
                          onClick={async () => {
                            if (await selectMeasurementPreference(mode)) advanceGuided("sex");
                          }}
                          className={`flex-1 px-3 py-2 border rounded-lg text-center text-white disabled:opacity-50 ${selectedMeasurementPreference === mode ? "bg-white/15 border-white" : "border-white/40 hover:border-white/70"}`}
                        >
                          {t(`measurementPreferences:${mode}`)}
                        </button>
                      ))}
                    </div>
                  </CardContent>
                </Card>
              </motion.div>
            )}

            {/* GUIDED STEP 5: Sex */}
            {guidedStep === "sex" && (
              <motion.div
                key="guided-sex"
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -20 }}
                className="space-y-4"
              >
                <Card className="bg-zinc-900/80 border border-white/30 text-white">
                  <CardContent className="p-6 space-y-4">
                    <div className="flex items-center gap-2">
                      <ChefHat className="h-5 w-5 text-orange-500" />
                      <h3 className="text-lg font-semibold text-white">{t("Step 5 of 10")}</h3>
                    </div>
                    <p className="text-white text-base">{t("What is your biological sex?")}</p>
                    <p className="text-xs text-white/45 -mt-2">{t("Used only for the metabolic formula — it affects how we calculate your calorie burn and protein targets.")}</p>
                    <div className="grid grid-cols-2 gap-3">
                      <div
                        onClick={() => {
                          setSex("female");
                          advanceGuided("age");
                        }}
                        className={`px-3 py-2 border rounded-lg cursor-pointer text-center ${sex === "female" ? "bg-white/15 border-white" : "border-white/40 hover:border-white/70"}`}
                      >{t("Female")}</div>
                      <div
                        onClick={() => {
                          setSex("male");
                          advanceGuided("age");
                        }}
                        className={`px-3 py-2 border rounded-lg cursor-pointer text-center ${sex === "male" ? "bg-white/15 border-white" : "border-white/40 hover:border-white/70"}`}
                      >{t("Male")}</div>
                    </div>
                  </CardContent>
                </Card>
              </motion.div>
            )}

            {/* GUIDED STEP 5: Age */}
            {guidedStep === "age" && (
              <motion.div
                key="guided-age"
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -20 }}
                className="space-y-4"
              >
                <Card className="bg-zinc-900/80 border border-white/30 text-white">
                  <CardContent className="p-6 space-y-4">
                    <div className="flex items-center gap-2">
                      <ChefHat className="h-5 w-5 text-orange-500" />
                      <h3 className="text-lg font-semibold text-white">{t("Step 6 of 10")}</h3>
                    </div>
                    <p className="text-white text-base">{t("How old are you?")}</p>
                    <Input
                      type="number"
                      placeholder={t("Enter your age...")}
                      className="w-full bg-black/60 border-white/30 text-white h-12 text-lg"
                      value={age || ""}
                      onChange={(e) =>
                        setAge(
                          e.target.value === "" ? 0 : toNum(e.target.value),
                        )
                      }
                    />
                    <Button
                      onClick={() => advanceGuided("height")}
                      disabled={!age || age <= 0}
                      className="
                        w-full py-4
                        bg-black/30 
                        text-white font-semibold text-lg
                        rounded-xl
                        border border-white/60
                        disabled:opacity-40 disabled:cursor-not-allowed
                      "
                    >{t("Continue")}</Button>
                  </CardContent>
                </Card>
              </motion.div>
            )}

            {/* GUIDED STEP 6: Height */}
            {guidedStep === "height" && (
              <motion.div
                key="guided-height"
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -20 }}
                className="space-y-4"
              >
                <Card className="bg-zinc-900/80 border border-white/30 text-white">
                  <CardContent className="p-6 space-y-4">
                    <div className="flex items-center gap-2">
                      <ChefHat className="h-5 w-5 text-orange-500" />
                      <h3 className="text-lg font-semibold text-white">{t("Step 7 of 10")}</h3>
                    </div>
                    <p className="text-white text-base">{t("What's your height?")}{units === "metric" ? " (cm)" : ""}</p>
                    {units === "imperial" ? (
                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <label className="text-sm text-white/70 mb-1 block">{t("Feet")}</label>
                          <Input
                            type="number"
                            placeholder={t("ft")}
                            className="w-full bg-black/60 border-white/30 text-white h-12 text-lg"
                            value={heightFt || ""}
                            onChange={(e) =>
                              setHeightFt(
                                e.target.value === ""
                                  ? 0
                                  : toNum(e.target.value),
                              )
                            }
                          />
                        </div>
                        <div>
                          <label className="text-sm text-white/70 mb-1 block">{t("Inches")}</label>
                          <MeasurementInput
                            type="number"
                            placeholder={t("in")}
                            className="w-full bg-black/60 border-white/30 text-white h-12 text-lg"
                            value={heightIn}
                            onChange={(e) =>
                              setHeightIn(
                                e.target.value === ""
                                  ? 0
                                  : toNum(e.target.value),
                              )
                            }
                          />
                        </div>
                      </div>
                    ) : (
                      <MeasurementInput
                        type="number"
                        placeholder={t("Enter height in cm...")}
                        className="w-full bg-black/60 border-white/30 text-white h-12 text-lg"
                        value={heightCm}
                        onChange={(e) =>
                          setHeightCm(
                            e.target.value === "" ? 0 : toNum(e.target.value),
                          )
                        }
                      />
                    )}
                    <Button
                      onClick={() => advanceGuided("weight")}
                      disabled={
                        units === "imperial"
                          ? !heightFt && !heightIn
                          : !heightCm
                      }
                      className="
                        w-full py-4
                        bg-black/30
                        text-white font-semibold text-lg
                        rounded-xl
                        border border-white/60
                        disabled:opacity-40 disabled:cursor-not-allowed
                      "
                    >{t("Continue")}</Button>
                  </CardContent>
                </Card>
              </motion.div>
            )}

            {/* GUIDED STEP 7: Weight */}
            {guidedStep === "weight" && (
              <motion.div
                key="guided-weight"
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -20 }}
                className="space-y-4"
              >
                <Card className="bg-zinc-900/80 border border-white/30 text-white">
                  <CardContent className="p-6 space-y-4">
                    <div className="flex items-center gap-2">
                      <ChefHat className="h-5 w-5 text-orange-500" />
                      <h3 className="text-lg font-semibold text-white">{t("Step 8 of 10")}</h3>
                    </div>
                    <p className="text-white text-base">{t("What's your current weight?")} ({units === "imperial" ? "lbs" : "kg"})</p>
                    <MeasurementInput
                      type="number"
                      placeholder={
                        units === "imperial"
                          ? t("Enter weight in lbs...")
                          : t("Enter weight in kg...")
                      }
                      className="w-full bg-black/60 border-white/30 text-white h-12 text-lg"
                      value={
                        units === "imperial" ? weightLbs : weightKg
                      }
                      onChange={(e) => {
                        const val =
                          e.target.value === "" ? 0 : toNum(e.target.value);
                        if (units === "imperial") {
                          setWeightLbs(val);
                        } else {
                          setWeightKg(val);
                        }
                      }}
                    />
                    <Button
                      onClick={() => advanceGuided("waist")}
                      disabled={units === "imperial" ? !weightLbs : !weightKg}
                      className="
                        w-full py-4
                        bg-black/30
                        text-white font-semibold text-lg
                        rounded-xl
                        border border-white/60
                        disabled:opacity-40 disabled:cursor-not-allowed
                      "
                    >{t("Continue")}</Button>
                  </CardContent>
                </Card>
              </motion.div>
            )}

            {guidedStep === "waist" && (
              <motion.div
                key="guided-waist"
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -20 }}
                className="space-y-4"
              >
                <Card className="bg-zinc-900/80 border border-white/30 text-white">
                  <CardContent className="p-6 space-y-4">
                    <div className="flex items-center gap-2">
                      <ChefHat className="h-5 w-5 text-orange-500" />
                      <h3 className="text-lg font-semibold text-white">{t("Step 9 of 10")}</h3>
                    </div>
                    <p className="text-white text-base">{t("What's your waist circumference?")} ({units === "imperial" ? "in" : "cm"})</p>
                    <p className="text-xs text-white/45 -mt-2">{t("Your waist measurement helps us understand body composition and where you tend to carry weight — information the scale alone cannot provide.")}</p>
                    <MeasurementInput
                      type="number"
                      placeholder={
                        units === "imperial"
                          ? t("Enter waist in inches...")
                          : t("Enter waist in cm...")
                      }
                      className="w-full bg-black/60 border-white/30 text-white h-12 text-lg"
                      value={
                        units === "imperial" ? waistIn : waistCm
                      }
                      onChange={(e) => {
                        const val =
                          e.target.value === "" ? 0 : toNum(e.target.value);
                        if (units === "imperial") {
                          setWaistIn(val);
                          setWaistCm(Math.round(val * 2.54 * 10) / 10);
                        } else {
                          setWaistCm(val);
                          setWaistIn(Math.round((val / 2.54) * 10) / 10);
                        }
                      }}
                    />
                    <WaistEducationBlock waistCm={waistCm} heightCm={cm} />
                    <Button
                      onClick={() => advanceGuided("activity")}
                      disabled={!waistVal}
                      className="
                        w-full py-4
                        bg-black/30
                        text-white font-semibold text-lg
                        rounded-xl
                        border border-white/60
                        disabled:opacity-40 disabled:cursor-not-allowed
                      "
                    >{t("Continue")}</Button>
                  </CardContent>
                </Card>
              </motion.div>
            )}

            {/* GUIDED STEP 8: Activity Level */}
            {guidedStep === "activity" && (
              <motion.div
                key="guided-activity"
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -20 }}
                className="space-y-4"
              >
                <Card className="bg-zinc-900/80 border border-white/30 text-white">
                  <CardContent className="p-6 space-y-4">
                    <div className="flex items-center gap-2">
                      <ChefHat className="h-5 w-5 text-orange-500" />
                      <h3 className="text-lg font-semibold text-white">{t("Step 10 of 10")}</h3>
                    </div>
                    <p className="text-white text-base">{t("What is your activity level?")}</p>
                    <p className="text-xs text-white/45 -mt-2">{t("This determines how many calories your body burns daily — the biggest variable in your plan.")}</p>
                    <div className="space-y-2">
                      {[
                        {
                          v: "sedentary",
                          label: "Sedentary",
                          desc: "Little or no exercise",
                        },
                        { v: "light", label: "Light", desc: "1-3 days/week" },
                        {
                          v: "moderate",
                          label: "Moderate",
                          desc: "3-5 days/week",
                        },
                        {
                          v: "very",
                          label: "Very Active",
                          desc: "6-7 days/week",
                        },
                        { v: "extra", label: "Extra Active", desc: "2x/day" },
                      ].map((a) => (
                        <div
                          key={a.v}
                          onClick={() => {
                            setActivity(a.v as ActivityLevel);
                            advanceGuided("syncWeight");
                          }}
                          className={`w-full px-3 py-2 border rounded-lg cursor-pointer flex justify-between items-center ${activity === a.v ? "bg-white/15 border-white" : "border-white/40 hover:border-white/70"}`}
                        >
                          <span>{t(a.label)}</span>
                          <span className="text-sm opacity-80">{t(a.desc)}</span>
                        </div>
                      ))}
                    </div>
                  </CardContent>
                </Card>
              </motion.div>
            )}

            {/* GUIDED STEP 9: Sync Weight */}
            {guidedStep === "syncWeight" && (
              <motion.div
                key="guided-sync"
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -20 }}
                className="space-y-4"
              >
                <Card className="bg-zinc-900/80 border border-white/30 text-white">
                  <CardContent className="p-6 space-y-4">
                    <div className="flex items-center gap-2">
                      <ChefHat className="h-5 w-5 text-orange-500" />
                      <h3 className="text-lg font-semibold text-white">{t("Optional: Save Your Weight")}</h3>
                    </div>
                    <p className="text-white text-base">{t("Would you like to save your weight to biometrics?")}</p>
                    <p className="text-white/60 text-sm">{t("This helps track your progress and adjust your plan over time.")}</p>
                    <Button
                      disabled={syncingWeight}
                      onClick={async () => {
                        const weightValue = units === "imperial" ? weightLbs : weightKg;
                        if (!weightValue || weightValue <= 0) {
                          toast({ title: t("Enter weight first"), description: t("Please enter a valid weight before saving."), variant: "destructive" });
                          return;
                        }
                        setSyncingWeight(true);
                        try {
                          const today = getTodayISOSafe(nutritionTimezone);
                          const res = await fetch(apiUrl("/api/biometrics/weight"), {
                            method: "POST",
                            credentials: "include",
                            headers: { "Content-Type": "application/json", ...getAuthHeaders() },
                            body: JSON.stringify({ value: weightValue, unit: units === "imperial" ? "lb" : "kg", localDate: today }),
                          });
                          if (!res.ok) throw new Error("Save failed");
                          toast({ title: t("Weight saved to biometrics"), description: t("Your progress is being tracked.") });
                          advanceGuided("metabolic");
                        } catch {
                          toast({ title: t("Couldn't save weight"), description: t("Please try again."), variant: "destructive" });
                        } finally {
                          setSyncingWeight(false);
                        }
                      }}
                      className="w-full py-3 bg-lime-600 border border-lime-300 text-white font-semibold rounded-xl disabled:opacity-60"
                    >
                      <Scale className="h-4 w-4 mr-2" />
                      {syncingWeight ? t("Saving…") : t("Save Weight to Biometrics")}
                    </Button>
                    <Button
                      variant="ghost"
                      onClick={() => advanceGuided("metabolic")}
                      className="w-full text-white/60 hover:text-white"
                    >{t("Skip for Now")}</Button>
                  </CardContent>
                </Card>
              </motion.div>
            )}

            {/* GUIDED STEP 10: Metabolic Considerations */}
            {guidedStep === "metabolic" && (
              <motion.div
                key="guided-metabolic"
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -20 }}
                className="space-y-4"
              >
                <Card className="bg-zinc-900/80 border border-white/30 text-white">
                  <CardContent className="p-6 space-y-4">
                    <div className="flex items-center gap-2">
                      <ChefHat className="h-5 w-5 text-orange-500" />
                      <h3 className="text-lg font-semibold text-white">{t("Almost Done")}</h3>
                    </div>
                    <p className="text-white text-base">{t("Any metabolic or hormonal considerations? These help fine-tune your targets.")}</p>
                    <p className="text-sm text-white/60">{t("You can adjust these now or skip and do it later.")}</p>
                    {results && (
                      <WaistRiskSection
                        waistCm={waistCm}
                        heightCm={cm}
                        baseTargets={{
                          protein: results.macros.protein.g,
                          carbs: results.macros.carbs.g,
                          fat: results.macros.fat.g,
                        }}
                        onApplyAdjustments={(deltas) => {
                          setAdvisorySources((prev) => ({
                            ...prev,
                            waistRisk: deltas,
                          }));
                          toast({
                            title: t("Adjustments Applied"),
                            description:
                              t("Waist risk adjustments have been applied."),
                          });
                        }}
                        onClearAdjustments={() => {
                          setAdvisorySources((prev) => ({
                            ...prev,
                            waistRisk: null,
                          }));
                        }}
                      />
                    )}
                    {results && (
                      <MetabolicConsiderations
                        baseTargets={{
                          protein: results.macros.protein.g,
                          carbs: results.macros.carbs.g,
                          fat: results.macros.fat.g,
                        }}
                        onFlagsChange={(flags) => setClinicalFlags(flags)}
                        onApplyAdjustments={(deltas) => {
                          setAdvisorySources((prev) => ({
                            ...prev,
                            metabolic: deltas,
                          }));
                          toast({
                            title: t("Adjustments Applied"),
                            description:
                              t("Your macro targets have been fine-tuned."),
                          });
                        }}
                      />
                    )}
                    <Button
                      onClick={() => {
                        setShowResults(true);
                        advanceGuided("results");
                      }}
                      className="w-full py-4 bg-black/30  border border-white/60 text-white font-semibold text-lg rounded-xl"
                    >{t("Let's See What We Got!")}</Button>
                  </CardContent>
                </Card>
              </motion.div>
            )}

            {/* GUIDED STEP 11: Results Reveal */}
            {guidedStep === "results" && results && (
              <motion.div
                key="guided-results"
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -20 }}
                className="space-y-4"
              >
                <Card className="bg-zinc-900/80 border border-white/30 text-white">
                  <CardContent className="p-5">
                    <h3 className="text-lg font-semibold flex items-center mb-4">
                      <Target className="h-5 w-5 mr-2 text-emerald-300" />{t("Your Daily Macro Targets")}</h3>
                    <div className="space-y-3">
                      <div className="flex justify-between items-center rounded-xl border-2 border-emerald-500/40 bg-emerald-500/10 p-4 mb-2">
                        <div className="text-base font-bold text-white">{t("Total Calories")}</div>
                        <div className="text-2xl font-bold text-emerald-300">
                          {results.target}{" "}{t("kcal")}</div>
                      </div>
                      <MacroRow
                        label={t("Protein")}
                        grams={Math.max(
                          0,
                          results.macros.protein.g + advisoryDeltas.protein,
                        )}
                      />
                      {(() => {
                        const starchy = results.macros.carbs.starchy;
                        const fibrous = results.macros.carbs.fibrous;
                        const cupsPerMeal = (results.macros as any).vegetableCupsPerMeal ?? 3;
                        const cupsPerDay = (results.macros as any).vegetableCupsPerDay ?? (mealsPerDay * 3);
                        return (
                          <>
                            <MacroRow label={t("Carbs - Starchy")} grams={starchy} isKey />
                            <MacroRow label={t("Carbs - Fibrous (Vegetables)")} grams={fibrous} />
                            <div className="flex flex-col sm:flex-row sm:flex-wrap sm:justify-between gap-1 text-sm text-green-400 px-1 -mt-1">
                              <span>🥦 {units === "metric"
                                  ? t("{{meal}} per meal · {{day}} per day", {
                                      meal: convertServingDisplay(cupsPerMeal, "cup", "metric"),
                                      day: convertServingDisplay(cupsPerDay, "cup", "metric"),
                                    })
                                  : <>{cupsPerMeal}{" "}{t("cups/meal ·")}{" "}{cupsPerDay}{" "}{t("cups/day")}</>}
                              </span>
                              <span>{units === "metric"
                                  ? t("240 ml ≈ 5g fibrous carbs")
                                  : t("1 cup ≈ 5g fibrous carbs")}</span>
                            </div>
                          </>
                        );
                      })()}
                      <MacroRow
                        label={t("Fats")}
                        grams={Math.max(
                          0,
                          results.macros.fat.g + advisoryDeltas.fat,
                        )}
                      />
                    </div>
                  </CardContent>
                </Card>
                <Button
                  onClick={() => advanceGuided("starch")}
                  className="
                    w-full py-4
                    bg-lime-600
                    text-white font-semibold text-lg
                    rounded-xl
                    border border-white/60
                  "
                >{t("Continue")}</Button>
              </motion.div>
            )}

            {/* GUIDED STEP 12: Nutrition Strategy (hidden — managed via ProCare settings) */}
            {guidedStep === "nutritionStrategy" && (
              <motion.div
                key="guided-nutrition-strategy"
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -20 }}
                className="space-y-4"
              >
                <Card data-wt="mc-nutrition-strategy" className="bg-zinc-900/80 border border-white/30 text-white">
                  <CardContent className="p-6 space-y-4">
                    <div className="flex items-center gap-2">
                      <span className="text-blue-400 text-xl">⚡</span>
                      <h3 className="text-lg font-semibold text-white">{t("Nutrition Strategy")}</h3>
                    </div>

                    {/* Meals Per Day */}
                    <div className="space-y-2">
                      <p className="text-sm font-medium text-white/80">{t("Meals Per Day")}</p>
                      <p className="text-xs text-white/50">{t("Drives your daily vegetable prescription — more meals = more vegetable volume")}</p>
                      <div className="space-y-3">
                        {([3, 4, 5] as const).map((n) => (
                          <div key={n} className={`p-4 rounded-xl border transition-all ${mealsPerDay === n ? "bg-black/60 border-white/20" : "bg-white/5 border-white/10"}`}>
                            <div className="flex items-center justify-between">
                              <div>
                                <span className="text-sm font-medium text-white">{n}{" "}{t("Meals")}</span>
                                <p className="text-xs text-white/60 mt-0.5">
                                  {n === 3 ? t("3 meals, no snacks — simple structure") : n === 4 ? t("3 meals + 1 snack — most common") : t("5 smaller meals — frequent fueling")}
                                </p>
                              </div>
                              <PillButton onClick={() => setMealsPerDay(n)} active={mealsPerDay === n}>
                                {mealsPerDay === n ? t("On") : t("Off")}
                              </PillButton>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* Cut Intensity */}
                    <div className="space-y-2">
                      <p className="text-sm font-medium text-white/80">{t("Cut Intensity")}</p>
                      <div className="space-y-3">
                        <div className={`p-4 rounded-xl border transition-all ${cutIntensity === "none" ? "bg-black/60 border-white/20" : "bg-white/5 border-white/10"}`}>
                          <div className="flex items-center justify-between">
                            <div>
                              <span className="text-sm font-medium text-white">{t("Standard")}</span>
                              <p className="text-xs text-white/60 mt-0.5">{t("Balanced deficit — recommended for most goals")}</p>
                            </div>
                            <PillButton onClick={() => setCutIntensity("none")} active={cutIntensity === "none"}>
                              {cutIntensity === "none" ? t("On") : t("Off")}
                            </PillButton>
                          </div>
                        </div>
                        <div className={`p-4 rounded-xl border transition-all ${cutIntensity === "hard" ? "bg-black/60 border-white/20" : "bg-white/5 border-white/10"}`}>
                          <div className="flex items-center justify-between">
                            <div>
                              <span className="text-sm font-medium text-white">{t("Hard Cut")}</span>
                              <p className="text-xs text-white/60 mt-0.5">{t("Aggressive deficit with protein boost")}</p>
                            </div>
                            <PillButton onClick={() => setCutIntensity("hard")} active={cutIntensity === "hard"}>
                              {cutIntensity === "hard" ? t("On") : t("Off")}
                            </PillButton>
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* Cut Style — only when hard cut selected */}
                    {cutIntensity === "hard" && (
                      <div className="space-y-2">
                        <p className="text-sm font-medium text-white/80">{t("Cut Style")}</p>
                        <div className="space-y-3">
                          <div className={`p-4 rounded-xl border transition-all ${cutStyle === "balanced" ? "bg-black/60 border-white/20" : "bg-white/5 border-white/10"}`}>
                            <div className="flex items-center justify-between">
                              <div>
                                <span className="text-sm font-medium text-white">{t("Balanced")}</span>
                                <p className="text-xs text-white/60 mt-0.5">{t("Moderate carb reduction, fat held steady")}</p>
                              </div>
                              <PillButton onClick={() => setCutStyle("balanced")} active={cutStyle === "balanced"}>
                                {cutStyle === "balanced" ? t("On") : t("Off")}
                              </PillButton>
                            </div>
                          </div>
                          <div className={`p-4 rounded-xl border transition-all ${cutStyle === "lowCarb" ? "bg-black/60 border-white/20" : "bg-white/5 border-white/10"}`}>
                            <div className="flex items-center justify-between">
                              <div>
                                <span className="text-sm font-medium text-white">{t("Low Carb")}</span>
                                <p className="text-xs text-white/60 mt-0.5">{t("Deep carb cut, fat raised to compensate")}</p>
                              </div>
                              <PillButton onClick={() => setCutStyle("lowCarb")} active={cutStyle === "lowCarb"}>
                                {cutStyle === "lowCarb" ? t("On") : t("Off")}
                              </PillButton>
                            </div>
                          </div>
                        </div>
                      </div>
                    )}

                    {/* Starchy Carb Cap (optional) */}
                    <div className="space-y-2">
                      <p className="text-sm font-medium text-white/80">{t("Starchy Carb Cap")}{" "}<span className="text-white/40 font-normal">{t("(optional)")}</span></p>
                      <div className="flex items-center gap-3">
                        <Input
                          type="number"
                          min={0}
                          max={400}
                          placeholder={t("No cap")}
                          value={starchyCarbCap_g ?? ""}
                          onChange={(e) => {
                            const v = e.target.value;
                            setStarchyCarbCap_g(v === "" ? null : Math.max(0, parseInt(v) || 0));
                          }}
                          className="w-28 bg-white/10 border-white/20 text-white placeholder:text-white/30"
                        />
                        <span className="text-sm text-white/50">{t("g / day")}</span>
                        {starchyCarbCap_g !== null && (
                          <button
                            onClick={() => setStarchyCarbCap_g(null)}
                            className="text-xs text-white/40 hover:text-white/70 underline"
                          >{t("Clear")}</button>
                        )}
                      </div>
                    </div>

                    {/* Strict Mode toggle */}
                    <div className={`p-4 rounded-xl border transition-all ${strictMode ? "bg-black/60 border-white/20" : "bg-white/5 border-white/10"}`}>
                      <div className="flex items-center justify-between">
                        <div>
                          <span className="text-sm font-medium text-white">{t("Strict Mode")}</span>
                          <p className="text-xs text-white/60 mt-0.5">{t("No auto-corrections — raw macros only (competition / ProCare)")}</p>
                        </div>
                        <PillButton onClick={() => setStrictMode(!strictMode)} active={strictMode} variant="amber">
                          {strictMode ? t("On") : t("Off")}
                        </PillButton>
                      </div>
                    </div>
                  </CardContent>
                </Card>

                <Button
                  onClick={() => advanceGuided("starch")}
                  className="
                    w-full py-4
                    bg-lime-600
                    text-white font-semibold text-lg
                    rounded-xl
                    border border-white/60
                  "
                >{t("Continue")}</Button>
              </motion.div>
            )}

            {/* GUIDED STEP 13: Starch Strategy */}
            {guidedStep === "starch" && (
              <motion.div
                key="guided-starch"
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -20 }}
                className="space-y-4"
              >
                <Card data-wt="mc-starch-game-plan" className="bg-zinc-900/80 border border-white/30 text-white">
                  <CardContent className="p-6 space-y-6">

                    {/* Header */}
                    <div className="flex items-center gap-2">
                      <span className="text-amber-400 text-xl">🍠</span>
                      <h3 className="text-lg font-semibold text-white">{t("Your Starch Game Plan")}</h3>
                    </div>

                    {/* Why we're asking */}
                    <p className="text-sm text-white/70">{t("My Perfect Meals separates starchy and fibrous carbohydrates because they affect the body differently. Your starch distribution helps the AI determine where to place energy-rich carbohydrates throughout your day while keeping your meals aligned with your nutrition goals.")}</p>

                    {/* Daily starch target — shows the computed value */}
                    {(() => {
                      const starchyTarget = results?.macros?.carbs?.starchy ?? 0;
                      if (starchyTarget <= 0) return null;
                      return (
                        <div className="bg-white/5 rounded-xl p-4 border border-white/10 space-y-1">
                          <p className="text-xs text-white/50 uppercase tracking-wide font-medium">{t("Your daily starch target")}</p>
                          <div className="flex items-baseline gap-2">
                            <span className="text-3xl font-bold text-amber-400">{starchyTarget}{t("g")}</span>
                            <span className="text-sm text-white/60">{t("of starchy carbohydrates per day")}</span>
                          </div>
                          <p className="text-xs text-white/40 pt-1">{t("Starchy carbs = rice, pasta, bread, potatoes, oats. Fibrous vegetables are unlimited.")}</p>
                        </div>
                      );
                    })()}

                    {/* How many starch meals? */}
                    <div className="space-y-3">
                      <p className="text-white text-sm font-medium">{t("How many meals a day will include starchy carbs?")}</p>
                      <div className="flex gap-2 flex-wrap">
                        {STARCH_MEAL_COUNTS.map((n) => (
                          <PillButton
                            key={n}
                            onClick={() => {
                              setDefaultStarchMealsPerDay(n);
                              setStarchStrategy(n === 1 ? "one" : "flex");
                              setIsDirty(true);
                            }}
                            active={defaultStarchMealsPerDay === n}
                          >
                            {n} {n === 1 ? t("meal") : t("meals")}
                          </PillButton>
                        ))}
                      </div>
                    </div>

                    {/* Timing preference */}
                    <div className="space-y-3">
                      <p className="text-white text-sm font-medium">{t("When do you prefer to eat your starchy carbs?")}</p>
                      <div className="flex gap-2 flex-wrap">
                        {STARCH_TIMING_OPTIONS.filter(option => option.value !== "workout"
                          || (user?.performanceModeEnabled && user?.weeklyTrainingSchedule)).map(({ value, label }) => (
                          <PillButton
                            key={value}
                            onClick={() => { setStarchDistributionStrategy(value as typeof starchDistributionStrategy); setIsDirty(true); }}
                            active={starchDistributionStrategy === value}
                          >
                            {t(label)}
                          </PillButton>
                        ))}
                      </div>
                      <p className="text-white/50 text-xs min-h-[1.25rem]">
                        {starchDistributionStrategy === "even"
                          ? t("Starch is distributed evenly across your selected meal slots.")
                          : starchDistributionStrategy === "morning"
                          ? t("Starch is assigned to your earliest meal slots — may support glucose control and daily targets.")
                          : starchDistributionStrategy === "workout"
                          ? t("Starch is timed around your training sessions for fuel and recovery.")
                          : starchDistributionStrategy === "evening"
                          ? t("Starch is assigned to your latest meal slots.")
                          : t("The AI selects which meal slots receive starch based on your meal plan context.")}
                      </p>
                    </div>

                    {/* Today's Starch Prescription — live preview */}
                    {(() => {
                      const starchyTarget = results?.macros?.carbs?.starchy ?? 0;
                      if (starchyTarget <= 0) return null;
                      const n = defaultStarchMealsPerDay;
                      const mealGrams = starchPreviewGrams(starchyTarget, n);
                      const timingLabel =
                        starchDistributionStrategy === "even"    ? "Spread Evenly" :
                        starchDistributionStrategy === "morning"  ? "Earlier in the Day" :
                        starchDistributionStrategy === "workout"  ? "Around Workouts" :
                        starchDistributionStrategy === "evening"  ? "Evening" :
                        "AI Decides";

                      return (
                        <div className="bg-black/40 rounded-xl p-4 border border-amber-500/20 space-y-3">
                          <p className="text-xs text-amber-400/80 uppercase tracking-wide font-medium">{t("Today's Starch Prescription")}</p>

                          {/* Math flow */}
                          <div className="space-y-1 text-sm">
                            <div className="flex items-center gap-2 text-white/70">
                              <span>{starchyTarget}{t("g daily starch")}</span>
                            </div>
                            <div className="text-white/30 text-xs pl-1">÷ {n} {n === 1 ? t("starch meal") : t("starch meals")}</div>
                          </div>

                          {/* Meal rows */}
                          <div className="space-y-1 border-t border-white/10 pt-3">
                            {mealGrams.map((g, i) => (
                              <div key={i} className="flex items-center justify-between text-sm">
                                <span className="text-white/70">{t("Meal")}{" "}{i + 1}</span>
                                <span className="text-amber-400 font-semibold">≈ {g}{t("g")}</span>
                              </div>
                            ))}
                          </div>

                          {/* Timing */}
                          <div className="flex items-center justify-between text-sm border-t border-white/10 pt-3">
                            <span className="text-white/50">{t("Timing")}</span>
                            <span className="text-white/80 font-medium">{t(timingLabel)}</span>
                          </div>

                          <p className="text-xs text-white/40 pt-1">{t("My Perfect Meals will use this prescription when generating meals. You don't have to calculate anything yourself.")}</p>
                        </div>
                      );
                    })()}

                    {/* Educational collapsible */}
                    <Collapsible>
                      <CollapsibleTrigger className="flex items-center justify-between w-full text-left py-1">
                        <span className="text-sm text-white/60 font-medium">{t("Why Does Starch Timing Matter?")}</span>
                        <ChevronDown className="h-4 w-4 text-white/30 flex-shrink-0" />
                      </CollapsibleTrigger>
                      <CollapsibleContent className="mt-3 space-y-3">
                        <p className="text-sm text-white/70">{t("Your body doesn't just care")}{" "}<em>{t("how many")}</em>{" "}{t("starchy carbohydrates you eat — it also responds to")}{" "}<em>{t("when")}</em>{" "}{t("you eat them.")}</p>
                        <p className="text-sm text-white/70">{t("For many people, especially those working on blood sugar management, insulin sensitivity, or weight loss, eating larger amounts of starchy carbohydrates earlier in the day may help support better glucose control and make it easier to stay within daily nutrition targets.")}</p>
                        <p className="text-sm text-white/70">{t("If your goal is athletic performance, muscle gain, or fueling workouts, your starch distribution may be different. That's why Performance Nutrition uses its own timing strategies based on your training schedule.")}</p>
                        <div className="bg-white/5 rounded-lg p-3 border border-white/10">
                          <p className="text-xs text-white/40 font-medium mb-1">{t("Educational Note")}</p>
                          <p className="text-xs text-white/50">{t("Carbohydrate timing is one part of a healthy nutrition plan. Individual responses vary depending on activity level, medical conditions, medications, and overall meal composition. If you have diabetes or another medical condition, always follow the guidance provided by your healthcare team.")}</p>
                        </div>
                      </CollapsibleContent>
                    </Collapsible>

                    <button
                      onClick={() => advanceGuided("clinicalContext")}
                      className="w-full py-3 rounded-xl bg-orange-600 text-white font-semibold text-sm"
                    >{t("Continue")}</button>
                  </CardContent>
                </Card>
              </motion.div>
            )}

            {/* GUIDED STEP 13b: Medication & Clinical Context */}
            {guidedStep === "clinicalContext" && (
              <motion.div
                key="guided-clinical-context"
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -20 }}
                className="space-y-4"
              >
                <Card className="bg-zinc-900/80 border border-white/30 text-white">
                  <CardContent className="p-6 space-y-6">
                    <div className="flex items-center gap-2">
                      <span className="text-blue-400 text-xl">⚕️</span>
                      <h3 className="text-lg font-semibold text-white">{t("Medications, Hormones & Your Nutrition Plan")}</h3>
                    </div>

                    {/* Education card */}
                    <div className="bg-white/5 rounded-xl p-4 space-y-4 border border-white/10">
                      <p className="text-sm text-white">{t("Medications, hormones, and lab values can affect how your nutrition plan should be interpreted.")}</p>
                      <p className="text-sm text-white/90">{t("Some treatments may influence appetite, glucose response, fluid balance, blood pressure, body composition, and weight trends. Lab values help the system understand how your body is responding and allow more informed personalization.")}</p>

                      {/* Two-level distinction */}
                      <div className="space-y-2 border-t border-white/10 pt-3">
                        <p className="text-sm font-semibold text-white">{t("This screen is for screening only")}</p>
                        <div className="space-y-2 text-sm text-white/90">
                          <p>
                            <span className="font-medium text-orange-400">{t("Here (Macro Calculator):")}</span>{" "}{t("Identify that a relevant medication, hormone, or treatment exists.")}</p>
                          <p>
                            <span className="font-medium text-orange-400">{t("Biometrics / Clinical Profile:")}</span>{" "}{t("Record the complete information the system needs — medication name, treatment type, dose, frequency, relevant lab values, dates, and trends. Selecting a category here does not replace that record.")}</p>
                        </div>
                      </div>

                      {/* Why sources matter — connected to feature */}
                      <Collapsible>
                        <CollapsibleTrigger className="flex items-center gap-1 text-xs text-white/80 font-medium">
                          <span>{t("Why this matters — clinical evidence")}</span>
                          <ChevronDown className="h-3 w-3" />
                        </CollapsibleTrigger>
                        <CollapsibleContent className="mt-2 space-y-3">
                          <p className="text-xs text-white/90">{t("Corticosteroids such as prednisone may affect appetite, fluid retention, glucose tolerance, protein catabolism, and weight trends. Hormone therapies such as testosterone require laboratory monitoring to evaluate treatment response and guide clinical decisions. That is why My Perfect Meals asks about both medication use and relevant lab values.")}</p>
                          <div className="space-y-1">
                            <p className="text-xs font-semibold text-white">{t("Sources consulted:")}</p>
                            <ul className="space-y-1 ml-2 text-xs text-white/80">
                              <li>{t("• FDA/DailyMed — Prednisone prescribing information (fluid retention, altered glucose tolerance, appetite, weight gain, sodium retention, potassium loss, protein catabolism)")}</li>
                              <li>{t("• Endocrine Society — Testosterone Therapy for Hypogonadism clinical practice guideline (laboratory assessment and ongoing monitoring requirements)")}</li>
                            </ul>
                          </div>
                        </CollapsibleContent>
                      </Collapsible>
                    </div>

                    {/* Response gate */}
                    <div className="space-y-3">
                      <p className="text-white text-sm font-medium">{t("Are you taking medications, hormones, peptides, or receiving treatments that may affect your nutrition?")}</p>
                      <div className="flex gap-2 flex-wrap">
                        {(["yes", "no", "unsure"] as const).map((r) => (
                          <PillButton
                            key={r}
                            onClick={() => {
                              setClinicalContextResponse(r);
                              if (r !== "yes") setClinicalContextCategories([]);
                            }}
                            active={clinicalContextResponse === r}
                          >
                            {r === "yes" ? t("Yes") : r === "no" ? t("No") : t("Not sure")}
                          </PillButton>
                        ))}
                      </div>
                    </div>

                    {/* Category picker — only when "yes" */}
                    {clinicalContextResponse === "yes" && (
                      <div className="space-y-4">
                        <p className="text-white text-sm font-medium">{t("Select all that apply:")}</p>
                        <div className="flex gap-2 flex-wrap">
                          {(
                            [
                              { value: "systemic_corticosteroid", label: "Corticosteroids (prednisone)" },
                              { value: "testosterone_therapy", label: "Testosterone / TRT" },
                              { value: "estrogen_or_progesterone", label: "Estrogen / Progesterone" },
                              { value: "thyroid_medication", label: "Thyroid medication" },
                              { value: "glp1_medication", label: "GLP-1 (Ozempic, Wegovy)" },
                              { value: "insulin_or_diabetes_medication", label: "Insulin / Diabetes meds" },
                              { value: "cardiac_or_blood_pressure_medication", label: "Cardiac / Blood pressure" },
                              { value: "diuretic", label: "Diuretics" },
                              { value: "peptide_or_growth_hormone_related", label: "Peptides / Growth hormone" },
                              { value: "other", label: "Other" },
                            ] as const
                          ).map(({ value, label }) => (
                            <PillButton
                              key={value}
                              onClick={() => {
                                setClinicalContextCategories((prev) =>
                                  prev.includes(value)
                                    ? prev.filter((v) => v !== value)
                                    : [...prev, value],
                                );
                              }}
                              active={clinicalContextCategories.includes(value)}
                            >
                              {t(label)}
                            </PillButton>
                          ))}
                        </div>

                        {/* Screening-only notice — appears on any selection */}
                        {clinicalContextCategories.length > 0 && (
                          <p className="text-sm text-white/90">{t("Your selections tell the system that a relevant medication or treatment exists. The Macro Calculator uses this to flag important considerations — it does not replace a complete medication record with names, doses, frequency, and lab values.")}</p>
                        )}

                        {/* Detailed record callout — shown when any lab-measurable medication is selected */}
                        {clinicalContextCategories.some((c) =>
                          ["testosterone_therapy", "thyroid_medication", "glp1_medication", "insulin_or_diabetes_medication", "estrogen_or_progesterone"].includes(c)
                        ) && (
                          <div className="rounded-xl bg-orange-950/50 border border-orange-500/40 p-4 space-y-3">
                            <p className="text-sm font-semibold text-white">{t("Additional clinical information may improve personalization")}</p>
                            <p className="text-sm text-white/90">
                              {[
                                clinicalContextCategories.includes("testosterone_therapy") && "testosterone therapy (total testosterone, free testosterone)",
                                clinicalContextCategories.includes("thyroid_medication") && "thyroid medication (TSH, T3, T4)",
                                clinicalContextCategories.includes("glp1_medication") && "GLP-1 medication (A1c, fasting glucose)",
                                clinicalContextCategories.includes("insulin_or_diabetes_medication") && "insulin or diabetes medication (A1c, blood glucose trends)",
                                clinicalContextCategories.includes("estrogen_or_progesterone") && "estrogen or progesterone therapy (hormone panel)",
                              ].filter(Boolean).length > 0 && (
                                <>{t("You selected")}{" "}
                                  {[
                                    clinicalContextCategories.includes("testosterone_therapy") && "testosterone therapy",
                                    clinicalContextCategories.includes("thyroid_medication") && "thyroid medication",
                                    clinicalContextCategories.includes("glp1_medication") && "GLP-1 medication",
                                    clinicalContextCategories.includes("insulin_or_diabetes_medication") && "insulin or diabetes medication",
                                    clinicalContextCategories.includes("estrogen_or_progesterone") && "estrogen or progesterone therapy",
                                  ].filter(Boolean).join(", ")}.{" "}
                                </>
                              )}{t("Add your treatment details and relevant lab values in Biometrics so My Perfect Meals can evaluate this context more completely and provide more informed, clinically aware personalization.")}</p>
                            <button
                              type="button"
                              onClick={async () => {
                                if (clinicalContextResponse && user?.id && !user.id.startsWith("guest-")) {
                                  try {
                                    await apiRequest(apiUrl("/api/prescription/clinical-context"), {
                                      method: "PATCH",
                                      body: JSON.stringify({
                                        clinicalContextResponse,
                                        selectedClinicalCategories:
                                          clinicalContextResponse === "yes" ? clinicalContextCategories : [],
                                      }),
                                      headers: { "Content-Type": "application/json", ...getAuthHeaders() },
                                    });
                                  } catch {
                                    // non-blocking save before navigating to Biometrics
                                  }
                                }
                                setLocation("/my-biometrics?section=labs&from=macro-calculator");
                              }}
                              className="flex items-center justify-center gap-2 w-full py-2.5 rounded-xl bg-orange-600 text-white text-sm font-semibold active:scale-[0.99]"
                            >{t("Add Medication & Lab Details")}</button>
                          </div>
                        )}
                      </div>
                    )}

                    <button
                      onClick={async () => {
                        if (clinicalContextResponse && user?.id && !user.id.startsWith("guest-")) {
                          try {
                            await apiRequest(apiUrl("/api/prescription/clinical-context"), {
                              method: "PATCH",
                              body: JSON.stringify({
                                clinicalContextResponse,
                                selectedClinicalCategories:
                                  clinicalContextResponse === "yes" ? clinicalContextCategories : [],
                              }),
                              headers: { "Content-Type": "application/json", ...getAuthHeaders() },
                            });
                          } catch (err) {
                            console.error("[MacroCalculator] Failed to save clinical context (non-fatal):", err);
                          }
                        }
                        advanceGuided("bodyComposition");
                      }}
                      className="w-full py-3 rounded-xl bg-orange-600 text-white font-semibold text-sm"
                    >
                      {clinicalContextResponse ? t("Continue") : t("Skip for now")}
                    </button>
                  </CardContent>
                </Card>
              </motion.div>
            )}

            {/* GUIDED STEP 14: Body Composition (Optional) */}
            {guidedStep === "bodyComposition" && (
              <BodyCompositionGuidedStep
                sex={sex}
                goal={goal}
                getStarchyCarbs={getStarchyCarbs}
                onSkip={() => advanceGuided("save")}
                onContinue={() => advanceGuided("save")}
                onApplyAdjustments={(deltas) => {
                  setAdvisorySources((prev) => ({
                    ...prev,
                    bodyComposition: deltas,
                  }));
                  toast({
                    title: t("Adjustments Applied"),
                    description:
                      t("Body composition adjustments have been applied to your macros."),
                  });
                }}
              />
            )}

            {/* GUIDED STEP 14: Final Save */}
            {guidedStep === "save" && results && (
              <motion.div
                key="guided-save"
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -20 }}
                className="space-y-4"
              >
                <Card className="bg-zinc-900/80 border border-white/30 text-white">
                  <CardContent className="p-5 space-y-4">
                    <div className="flex items-center gap-2">
                      <Check className="h-5 w-5 text-lime-500" />
                      <h3 className="text-lg font-semibold text-white">{t("All Set!")}</h3>
                    </div>
                    <p className="text-white text-base">{t("Your personalized macro targets are ready. Save them and head to your meal builder!")}</p>

                    {/* Summary */}
                    <div className="bg-black/40 rounded-xl p-4 space-y-2">
                      <div className="flex justify-between text-sm">
                        <span className="text-white/70">{t("Calories:")}</span>
                        <span className="text-white font-semibold">
                          {results.target}{" "}{t("kcal")}</span>
                      </div>
                      <div className="flex justify-between text-sm">
                        <span className="text-white/70">{t("Protein:")}</span>
                        <span className="text-white font-semibold">
                          {Math.max(
                            0,
                            results.macros.protein.g + advisoryDeltas.protein,
                          )}{t("g")}</span>
                      </div>
                      <div className="flex justify-between text-sm">
                        <span className="text-white/70">{t("Starchy Carbs:")}</span>
                        <span className="text-white font-semibold">
                          {Math.max(0, results.macros.carbs.starchy + (advisoryDeltas.carbs > 0 ? Math.round(advisoryDeltas.carbs * 0.4) : Math.round(advisoryDeltas.carbs * 0.4)))}{t("g")}</span>
                      </div>
                      <div className="flex justify-between text-sm">
                        <span className="text-white/70">{t("Fibrous Carbs:")}</span>
                        <span className="text-white font-semibold">
                          {Math.max(0, results.macros.carbs.fibrous + (advisoryDeltas.carbs > 0 ? Math.round(advisoryDeltas.carbs * 0.6) : Math.round(advisoryDeltas.carbs * 0.6)))}{t("g")}</span>
                      </div>
                      <div className="flex justify-between text-sm border-t border-white/10 pt-2">
                        <span className="text-white/50 text-xs">{t("Total Carbs:")}</span>
                        <span className="text-white/50 text-xs font-medium">
                          {Math.max(
                            0,
                            results.macros.carbs.g + advisoryDeltas.carbs,
                          )}{t("g")}</span>
                      </div>
                      <div className="flex justify-between text-sm">
                        <span className="text-white/70">{t("Fats:")}</span>
                        <span className="text-white font-semibold">
                          {Math.max(
                            0,
                            results.macros.fat.g + advisoryDeltas.fat,
                          )}{t("g")}</span>
                      </div>
                    </div>

                    {/* Performance Overlay — Apply to Profile */}
                    {goal === "contest_prep" && (
                      <div className="bg-orange-950/40 border border-orange-500/30 rounded-xl p-4 space-y-3">
                        <p className="text-sm font-semibold text-orange-300">{t("Use Competition Prep Across My App")}</p>
                        <p className="text-xs text-white/60">{t("Apply this metabolic mode so all of your meal generators match your prep goals.")}</p>
                        <div className="bg-black/30 rounded-lg p-3 space-y-1.5">
                          <p className="text-[11px] font-semibold text-orange-400 uppercase tracking-wide">{t("What this does")}</p>
                          <ul className="space-y-1">
                            {[
                              "Every meal builder switches to competition standards",
                              "30g starchy carb cap enforced app-wide",
                              "Hard cut macros and lean ingredient selection everywhere",
                              "Your medical and allergy protections stay fully active",
                            ].map((item) => (
                              <li key={item} className="flex items-start gap-2 text-[11px] text-white/60">
                                <span className="text-orange-500 mt-0.5 flex-shrink-0">•</span>
                                <span>{t(item)}</span>
                              </li>
                            ))}
                          </ul>
                        </div>
                        <button
                          disabled={isApplyingOverlay || overlayApplied}
                          onClick={async () => {
                            setIsApplyingOverlay(true);
                            try {
                              const res = await fetch(apiUrl("/api/users/profile"), {
                                method: "PUT",
                                headers: { "Content-Type": "application/json", ...getAuthHeaders() },
                                credentials: "include",
                                body: JSON.stringify({ performanceOverlay: "competition_prep" }),
                              });
                              if (res.ok) {
                                setOverlayApplied(true);
                                toast({ title: t("Metabolic mode applied"), description: t("Competition Prep is now active across your app.") });
                              } else {
                                toast({ title: t("Could not apply"), description: t("Please try again."), variant: "destructive" });
                              }
                            } catch {
                              toast({ title: t("Could not apply"), description: t("Please try again."), variant: "destructive" });
                            } finally {
                              setIsApplyingOverlay(false);
                            }
                          }}
                          className="w-full py-2 bg-orange-600 disabled:opacity-50 text-white text-sm font-semibold rounded-lg"
                        >
                          {overlayApplied ? t("✓ Applied") : isApplyingOverlay ? t("Applying…") : t("Apply")}
                        </button>
                      </div>
                    )}

                    {/* ── Clinical Precision Status Card ── */}
                    {clinicalPrecisionStatus &&
                      clinicalPrecisionStatus !== "standard_personalization" && (
                        <div
                          className={`rounded-xl p-4 space-y-3 border ${
                            clinicalPrecisionStatus === "clinical_precision_active"
                              ? "bg-blue-950/40 border-blue-500/30"
                              : clinicalPrecisionStatus === "clinical_precision_available"
                              ? "bg-teal-950/40 border-teal-500/30"
                              : "bg-white/5 border-white/10"
                          }`}
                        >
                          {clinicalPrecisionStatus === "clinical_precision_active" && (
                            <>
                              <div className="flex items-center gap-2">
                                <span className="text-blue-400 text-base">⚕️</span>
                                <p className="text-sm font-semibold text-blue-300">{t("Clinical Precision — Active")}</p>
                              </div>
                              <p className="text-xs text-white/60">{t("Your lab results and verified medication profile are connected. The nutrition engine is applying structured clinical context to your targets.")}</p>
                              <ClinicalCategoryReasoningList categories={clinicalContextCategories} />
                            </>
                          )}
                          {clinicalPrecisionStatus === "clinical_precision_available" && (
                            <>
                              <div className="flex items-center gap-2">
                                <span className="text-teal-400 text-base">⚕️</span>
                                <p className="text-sm font-semibold text-teal-300">{t("Clinical Precision — Available")}</p>
                              </div>
                              <p className="text-xs text-white/60">{t("Your screening response has been saved. Adding lab results and a detailed medication profile in your clinical profile unlocks the full Clinical Precision engine.")}</p>
                              <ClinicalCategoryReasoningList categories={clinicalContextCategories} />
                              <button
                                onClick={() => (window.location.href = "/biometrics")}
                                className="text-xs text-teal-400 underline underline-offset-2 bg-transparent border-0 p-0 cursor-pointer"
                              >{t("Add lab results →")}</button>
                            </>
                          )}
                          {clinicalPrecisionStatus === "clinical_information_needed" && (
                            <>
                              <div className="flex items-center gap-2">
                                <span className="text-white/40 text-base">⚕️</span>
                                <p className="text-sm font-semibold text-white/60">{t("Clinical Precision — Information Needed")}</p>
                              </div>
                              <p className="text-xs text-white/50">{t("Your plan includes Clinical Precision. Connect your lab results and medication profile to activate the clinical nutrition engine.")}</p>
                              <button
                                onClick={() => (window.location.href = "/biometrics")}
                                className="text-xs text-orange-400 underline underline-offset-2 bg-transparent border-0 p-0 cursor-pointer"
                              >{t("Add clinical data →")}</button>
                            </>
                          )}
                        </div>
                      )}

                    <Button
                      disabled={!isCalcInputValid || isSaving}
                      onClick={async () => {
                        setIsSaving(true);
                        try {
                          if (isGuestMode()) markMacrosCompleted();
                          const assignedBuilder = getAssignedBuilderFromStorage();
                          await performMacroAndBiometricsSave(buildMacroTargetsFromResults(), {
                            successTitle: "Macros & Stats Saved",
                            onComplete: () => {
                              advanceGuided("done");
                              try { sessionStorage.removeItem(calculatorStorageKeys.step); } catch {}
                              if (hasActivePaidSubscription(user)) {
                                setLocation(assignedBuilder.path);
                              } else {
                                setLocation("/dashboard");
                              }
                            },
                          });
                        } catch (error) {
                          console.error("Failed to save macro targets:", error);
                          toast({
                            title: t("Save Failed"),
                            description: t("Failed to save your macro targets. Please try again."),
                            variant: "destructive",
                          });
                        } finally {
                          setIsSaving(false);
                        }
                      }}
                      className="w-full py-4 bg-lime-600  border border-lime-300 text-white font-semibold text-lg rounded-xl"
                    >
                      <ChefHat className="h-5 w-5 mr-2" />
                      {isSaving ? t("Saving...") : t("Save Macros & Stats")}
                    </Button>
                  </CardContent>
                </Card>
              </motion.div>
            )}
          </AnimatePresence>

          {/* FULL CALCULATOR VIEW - Only shown after guided flow is complete OR if user has existing settings */}
          {guidedStep === "done" && (
            <>
              {/* Quick Edit fixed summary bar — always visible, never scrolls */}
              {results && (
                <div
                  className="!mt-0 fixed left-0 md:left-60 right-0 z-40 bg-black/85 backdrop-blur-md border-b border-white/10 px-4 py-3"
                  style={{ top: "calc(env(safe-area-inset-top, 0px) + 56px)" }}
                >
                  <div className="flex items-center justify-between mb-2">
                    <div className="flex items-center gap-2">
                      <Target className="h-4 w-4 text-lime-400" />
                      <span className="text-xs font-semibold text-white/80 uppercase tracking-wide">{t("Your Macros")}</span>
                      <span className="text-[10px] text-lime-400/80 bg-lime-400/10 px-1.5 py-0.5 rounded-full">{t("Live update")}</span>
                    </div>
                    <Button
                      size="sm"
                      disabled={!isDirty || !isCalcInputValid || isSaving}
                      onClick={handleQuickSave}
                      data-walkthrough-target="macro-maintenance-update"
                      className={`text-white font-semibold text-xs rounded-lg px-3 py-1.5 h-auto disabled:opacity-40 disabled:cursor-not-allowed transition-all duration-300 ${isDirty && isCalcInputValid ? "bg-lime-600 hover:bg-lime-500 ring-2 ring-orange-400 shadow-[0_0_14px_rgba(251,146,60,0.55)] animate-pulse" : "bg-lime-600 hover:bg-lime-500"}`}
                    >
                      <Save className="h-3 w-3 mr-1" />
                      {isSaving ? t("Saving...") : isDirty ? t("Update Macros") : t("Saved")}
                    </Button>
                  </div>
                  <div className="grid grid-cols-4 gap-2">
                    {[
                      { label: "Calories", value: `${results.target}`, unit: "kcal" },
                      { label: "Protein", value: `${Math.max(0, results.macros.protein.g + advisoryDeltas.protein)}`, unit: "g" },
                      { label: "Carbs", value: `${Math.max(0, results.macros.carbs.g + advisoryDeltas.carbs)}`, unit: "g" },
                      { label: "Fat", value: `${Math.max(0, results.macros.fat.g + advisoryDeltas.fat)}`, unit: "g" },
                    ].map((m) => (
                      <div key={m.label} className="bg-white/5 rounded-lg px-2 py-1.5 text-center">
                        <div className="text-white font-bold text-sm leading-tight">{m.value}<span className="text-[10px] text-white/50 ml-0.5">{t(m.unit)}</span></div>
                        <div className="text-[10px] text-white/50 mt-0.5">{t(m.label)}</div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
              {/* Spacer matching the fixed bar height so content isn't hidden underneath */}
              {results && <div className="h-28" />}

              <WalkthroughPageButton />

              {/* Recalculate with Chef Button */}
              <Card className="bg-black/30 backdrop-blur-lg border border-lime-500/30 shadow-lg">
                <CardContent className="p-4 flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <ChefHat className="h-6 w-6 text-lime-500" />
                    <div>
                      <p className="text-white font-medium">{t("Need to recalculate?")}</p>
                      <p className="text-white/60 text-sm">{t("Walk through the setup again with Chef")}</p>
                    </div>
                  </div>
                  <Button
                    onClick={requestMacroRecalculation}
                    variant="outline"
                    className="bg-black/60 text-white  border border-white/60 hover:bg-black/80 hover:text-white"
                    data-testid="recalculate-with-chef"
                    data-walkthrough-target="macro-maintenance-recalculate"
                  >
                    <ChefHat className="h-4 w-4 mr-2 text-white" />
                    {t("recalculate")}
                  </Button>
                </CardContent>
              </Card>

              {/* Apple 1.4.1 Compliance: Prominent citation banner - MUST be visible */}
              <div className="bg-gradient-to-r from-blue-900/40 to-indigo-900/40 border border-blue-400/30 rounded-xl p-4">
                <p className="text-sm text-white/90 leading-relaxed">
                  <span className="font-semibold text-blue-300">{t("Scientific Sources:")}</span>{" "}{t("Calculations based on")}{" "}
                  <a
                    href="https://pubmed.ncbi.nlm.nih.gov/2305711/"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-blue-400 underline font-medium"
                  >{t("Mifflin-St Jeor (NCBI/NIH)")}</a>{" "}{t("and")}{" "}
                  <a
                    href="https://ods.od.nih.gov/HealthInformation/Dietary_Reference_Intakes.aspx"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-blue-400 underline font-medium"
                  >{t("NIH Dietary Reference Intakes")}</a>{t(". Nutrient data from")}{" "}
                  <a
                    href="https://fdc.nal.usda.gov/"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-blue-400 underline font-medium"
                  >{t("USDA FoodData Central")}</a>
                  .
                </p>
              </div>

              {/* ⚠️ RENDER GUARD: Goal & Body Type cards MUST ALWAYS render */}
              <div className="grid md:grid-cols-2 gap-4">
                <Card
                  id="goal-card"
                  className="bg-zinc-900/80 border border-white/30 text-white"
                >
                  <CardContent className="p-5">
                    <h3 className="text-lg font-semibold flex items-center">
                      <Activity className="h-5 w-5 mr-2 text-emerald-300" />{t("Choose Your Goal")}</h3>
                    <RadioGroup
                      data-testid="macro-goal"
                      value={goal}
                      onValueChange={(v: Goal) => {
                        setGoal(v);
                        if (v === "contest_prep") {
                          setCutIntensity("hard");
                          setCutStyle("lowCarb");
                          setStarchyCarbCap_g(30);
                        }
                        advance("goal");
                      }}
                      className="mt-3 grid grid-cols-2 gap-3"
                    >
                      {[
                        { v: "loss", label: "Lose Fat", sub: null },
                        { v: "maint", label: "Maintain Weight", sub: null },
                        { v: "gain", label: "Build Muscle", sub: null },
                        { v: "contest_prep", label: "Contest Prep", sub: "Competition protocol" },
                      ].map((g) => (
                        <Label
                          key={g.v}
                          htmlFor={g.v}
                          onClick={() => {
                            setGoal(g.v as Goal);
                            if (g.v === "contest_prep") {
                              setCutIntensity("hard");
                              setCutStyle("lowCarb");
                              setStarchyCarbCap_g(30);
                            }
                            advance("goal");
                            setTimeout(() => {
                              const bodyCard =
                                document.getElementById("bodytype-card");
                              if (bodyCard) {
                                bodyCard.scrollIntoView({
                                  behavior: "smooth",
                                  block: "center",
                                });
                              }
                            }, 200);
                          }}
                          className={`relative px-3 py-2 border rounded-lg cursor-pointer text-center ${goal === g.v ? "bg-white/15 border-white" : "border-white/40 hover:border-white/70"}`}
                        >
                          <RadioGroupItem
                            id={g.v}
                            value={g.v}
                            className="sr-only"
                          />
                          <div>{t(g.label)}</div>
                          {g.sub && (
                            <div className="text-xs text-white/50 mt-0.5">{t(g.sub)}</div>
                          )}
                        </Label>
                      ))}
                    </RadioGroup>
                    {goal === "contest_prep" && (
                      <div className="mt-3 rounded-lg bg-orange-900/30 border border-orange-500/40 px-3 py-2 text-xs text-orange-200 leading-relaxed">
                        <span className="font-semibold text-orange-300">{t("Contest Prep preset active.")}</span>{" "}{t("Hard cut · low-carb split · starchy carb cap 30g. All values can still be adjusted below.")}</div>
                    )}
                  </CardContent>
                </Card>

                <Card
                  id="bodytype-card"
                  className="bg-zinc-900/80 border border-white/30 text-white"
                >
                  <CardContent className="p-5 space-y-4">
                    <h3 className="text-lg font-semibold flex items-center">
                      <User2 className="h-5 w-5 mr-2 text-pink-300" />{t("Structure Level")}</h3>
                    <div className="grid grid-cols-3 gap-2">
                      {([
                        { v: "flexible",    label: "Flexible",    sub: "Day-to-day flexibility" },
                        { v: "consistent",  label: "Consistent",  sub: "Plan-ready structure" },
                        { v: "performance", label: "Performance", sub: "High training load" },
                      ] as { v: UserType; label: string; sub: string }[]).map((u) => (
                        <div
                          key={u.v}
                          onClick={() => setUserType(u.v)}
                          className={`px-2 py-3 border rounded-lg cursor-pointer text-center ${userType === u.v ? "bg-orange-500/20 border-orange-400 text-orange-300" : "border-white/30 text-white/70 hover:border-white/60"}`}
                        >
                          <div className="text-sm font-semibold">{t(u.label)}</div>
                          <div className="text-[11px] opacity-70 mt-0.5">{t(u.sub)}</div>
                        </div>
                      ))}
                    </div>

                    <h3 className="text-lg font-semibold flex items-center pt-1">
                      <User2 className="h-5 w-5 mr-2 text-pink-300" />{t("What's Your Body Type")}</h3>
                    <BodyTypeGuide />
                    <div
                      data-testid="macro-body-type-selector"
                      className="mt-3 grid grid-cols-2 gap-3"
                    >
                      {([
                        { v: "ecto", label: "Naturally Lean",         sub: "Ectomorphic tendency" },
                        { v: "meso", label: "Naturally Athletic",     sub: "Mesomorphic tendency" },
                        { v: "endo", label: "Naturally Fuller Build", sub: "Endomorphic tendency" },
                        { v: "mix",  label: "Combination Build",      sub: "Mixed tendency" },
                      ] as { v: BodyType; label: string; sub: string }[]).map((b) => (
                        <div
                          key={b.v}
                          onClick={() => {
                            setBodyType(b.v);
                            advance("body-type");
                            setTimeout(() => {
                              const detailsCard = document.getElementById("details-card");
                              if (detailsCard) {
                                detailsCard.scrollIntoView({ behavior: "smooth", block: "center" });
                              }
                            }, 200);
                          }}
                          className={`flex flex-col items-center gap-1.5 px-3 py-3 border rounded-xl cursor-pointer text-center transition-colors ${bodyType === b.v ? "bg-white/15 border-white" : "border-white/40"}`}
                        >
                          <BodyTypeSilhouette type={b.v} />
                          <div className="text-sm font-semibold text-white">{t(b.label)}</div>
                          <div className="text-[11px] text-white/50">{t(b.sub)}</div>
                        </div>
                      ))}
                    </div>
                  </CardContent>
                </Card>
              </div>

              {/* ⚠️ RENDER GUARD: This card MUST ALWAYS render - DO NOT wrap in conditionals */}
              {/* Inputs - Always show */}
              <Card
                id="details-card"
                data-testid="macro-details-card"
                data-walkthrough-target="macro-maintenance-details"
                className="bg-zinc-900/80 rounded-2xl border border-white/30 text-white mt-5"
              >
                <CardContent className="p-5">
                  <h3 className="text-lg font-semibold flex items-center">
                    <Ruler className="h-5 w-5 mr-2" />{" "}{t("Your Details")}</h3>
                  <div className="grid md:grid-cols-2 gap-4 mt-4">
                    <div className="space-y-3">
                      <div className="text-xs text-white font-semibold">{t("Units")}</div>
                      <RadioGroup
                        data-wt="mc-units-toggle"
                        value={selectedMeasurementPreference}
                        onValueChange={(v: MeasurementPreference) => void selectMeasurementPreference(v)}
                        disabled={savingMeasurementPreference}
                        className="flex flex-wrap gap-2"
                      >
                        {measurementOptions.map((u) => (
                          <Label
                            key={u}
                            htmlFor={`u-${u}`}
                            className={`relative px-3 py-2 border rounded-lg text-sm cursor-pointer text-white ${
                              selectedMeasurementPreference === u
                                ? "border-white bg-white/15"
                                : "border-white/40 hover:border-white/70"
                            }`}
                          >
                            <RadioGroupItem
                              id={`u-${u}`}
                              value={u}
                              className="sr-only"
                            />
                            {t(`measurementPreferences:${u}`)}
                          </Label>
                        ))}
                      </RadioGroup>

                      <div className="text-xs text-white font-semibold">{t("Sex")}</div>
                      <RadioGroup
                        data-wt="mc-sex-selector"
                        value={sex}
                        onValueChange={(v: Sex) => setSex(v)}
                        className="grid grid-cols-2 gap-2"
                      >
                        {(["female", "male"] as const).map((s) => (
                          <Label
                            key={s}
                            htmlFor={`sex-${s}`}
                            className={`relative px-3 py-2 border rounded-lg text-sm cursor-pointer text-white ${
                              sex === s
                                ? "border-white bg-white/15"
                                : "border-white/40 hover:border-white/70"
                            }`}
                          >
                            <RadioGroupItem
                              id={`sex-${s}`}
                              value={s}
                              className="sr-only"
                            />
                            {s === "male" ? t("Male") : t("Female")}
                          </Label>
                        ))}
                      </RadioGroup>

                      <div className="grid grid-cols-3 gap-2">
                        <div className="col-span-3">
                          <div className="text-xs text-white font-semibold">{t("Age")}</div>
                          <Input
                            data-testid="macro-age"
                            type="number"
                            className="bg-black/60 border-white/50 text-white placeholder-white"
                            value={age || ""}
                            onChange={(e) =>
                              setAge(
                                e.target.value === ""
                                  ? 0
                                  : toNum(e.target.value),
                              )
                            }
                          />
                        </div>

                        {units === "imperial" ? (
                          <>
                            <div>
                              <div className="text-xs text-white font-semibold">{t("Height (ft)")}</div>
                              <Input
                                data-testid="macro-height"
                                type="number"
                                className="bg-black/60 border-white/50 text-white placeholder-white"
                                value={heightFt || ""}
                                onChange={(e) =>
                                  setHeightFt(
                                    e.target.value === ""
                                      ? 0
                                      : toNum(e.target.value),
                                  )
                                }
                              />
                            </div>
                            <div>
                              <div className="text-xs text-white font-semibold">{t("Height (in)")}</div>
                              <MeasurementInput
                                data-testid="macro-height"
                                type="number"
                                className="bg-black/60 border-white/50 text-white placeholder-white"
                                value={heightIn}
                                onChange={(e) =>
                                  setHeightIn(
                                    e.target.value === ""
                                      ? 0
                                      : toNum(e.target.value),
                                  )
                                }
                              />
                            </div>
                            <div>
                              <div className="text-xs text-white font-semibold">{t("Weight (lbs)")}</div>
                              <MeasurementInput
                                data-testid="macro-weight"
                                type="number"
                                className="bg-black/60 border-white/50 text-white placeholder-white"
                                value={weightLbs}
                                onChange={(e) =>
                                  setWeightLbs(
                                    e.target.value === ""
                                      ? 0
                                      : toNum(e.target.value),
                                  )
                                }
                              />
                            </div>
                          </>
                        ) : (
                          <>
                            <div className="col-span-2">
                              <div className="text-xs text-white font-semibold">{t("Height (cm)")}</div>
                              <MeasurementInput
                                type="number"
                                className="bg-black/60 border-white/50 text-white placeholder-white"
                                value={heightCm}
                                onChange={(e) =>
                                  setHeightCm(
                                    e.target.value === ""
                                      ? 0
                                      : toNum(e.target.value),
                                  )
                                }
                              />
                            </div>
                            <div>
                              <div className="text-xs text-white font-semibold">{t("Weight (kg)")}</div>
                              <MeasurementInput
                                type="number"
                                className="bg-black/60 border-white/50 text-white placeholder-white"
                                value={weightKg}
                                onChange={(e) =>
                                  setWeightKg(
                                    e.target.value === ""
                                      ? 0
                                      : toNum(e.target.value),
                                  )
                                }
                              />
                            </div>
                          </>
                        )}

                        <div className="col-span-3">
                          <div className="text-xs text-white font-semibold">{t("Waist (")}{units === "imperial" ? t("in") : t("cm")})
                          </div>
                          <MeasurementInput
                            data-testid="macro-waist"
                            type="number"
                            placeholder={units === "imperial" ? t("e.g. 32") : t("e.g. 81")}
                            className="bg-black/60 border-white/50 text-white placeholder-white/50"
                            value={
                              units === "imperial"
                                ? waistIn
                                : waistCm
                            }
                            onChange={(e) => {
                              const v =
                                e.target.value === ""
                                  ? 0
                                  : toNum(e.target.value);
                              if (units === "imperial") {
                                setWaistIn(v);
                                setWaistCm(
                                  Math.round(v * 2.54 * 10) / 10,
                                );
                              } else {
                                setWaistCm(v);
                                setWaistIn(
                                  Math.round((v / 2.54) * 10) / 10,
                                );
                              }
                            }}
                          />
                          {!waistVal && (
                            <p className="text-xs text-white/50 mt-1">{t("Optional — add for deeper metabolic insights")}</p>
                          )}
                        </div>
                      </div>
                      <div className="col-span-6 mt-1">
                        <WaistEducationBlock waistCm={waistCm} heightCm={cm} />
                      </div>
                    </div>

                    <div className="space-y-3">
                      <div className="text-xs text-white font-semibold">{t("Activity")}</div>
                      <RadioGroup
                        data-testid="macro-activity-selector"
                        value={activity}
                        onValueChange={(v: ActivityLevel) => {
                          setActivity(v);
                          advance("details");
                          // Auto-scroll to Sync Weight button after activity is selected
                          setTimeout(() => {
                            const button =
                              document.getElementById("sync-weight-button");
                            if (button) {
                              button.scrollIntoView({
                                behavior: "smooth",
                                block: "center",
                              });
                            }
                          }, 300);
                        }}
                        className="grid grid-cols-2 md:grid-cols-3 gap-2"
                      >
                        {(
                          [
                            ["sedentary", "Sedentary"],
                            ["light", "Light"],
                            ["moderate", "Moderate"],
                            ["very", "Very Active"],
                            ["extra", "Extra"],
                          ] as const
                        ).map(([k, label]) => (
                          <Label
                            key={k}
                            htmlFor={`act-${k}`}
                            onClick={() => {
                              setActivity(k);
                              advance("details");
                              // Auto-scroll to Sync Weight button on every click
                              setTimeout(() => {
                                const button =
                                  document.getElementById("sync-weight-button");
                                if (button) {
                                  button.scrollIntoView({
                                    behavior: "smooth",
                                    block: "center",
                                  });
                                }
                              }, 300);
                            }}
                            className={`relative px-3 py-2 border rounded-lg text-sm cursor-pointer text-white ${
                              activity === k
                                ? "border-white bg-white/15"
                                : "border-white/40 hover:border-white/70"
                            }`}
                          >
                            <RadioGroupItem
                              id={`act-${k}`}
                              value={k}
                              className="sr-only"
                            />
                            {t(label)}
                          </Label>
                        ))}
                      </RadioGroup>

                      {/* Sync Weight Button - appears after activity is selected */}
                      {activity && (
                        <Button
                          data-testid="macro-sync-weight-button"
                          id="sync-weight-button"
                          disabled={syncingWeight}
                          onClick={async () => {
                            const weight =
                              units === "imperial" ? weightLbs : weightKg;
                            if (!weight || weight <= 0) {
                              toast({
                                title: t("Enter weight first"),
                                description:
                                  t("Please enter a valid weight before saving."),
                                variant: "destructive",
                              });
                              return;
                            }
                            setSyncingWeight(true);
                            try {
                              const localDate = getTodayISOSafe(nutritionTimezone);
                              const res = await fetch(apiUrl("/api/biometrics/weight"), {
                                method: "POST",
                                credentials: "include",
                                headers: { "Content-Type": "application/json", ...getAuthHeaders() },
                                body: JSON.stringify({
                                  value: weight,
                                  unit: units === "imperial" ? "lb" : "kg",
                                  localDate,
                                }),
                              });
                              if (!res.ok) throw new Error(`Save failed: ${res.status}`);
                              toast({
                                title: t("Weight saved to biometrics"),
                                description: t("Your progress is being tracked."),
                              });
                              advance("sync-weight");
                            } catch {
                              toast({
                                title: t("Couldn't save weight"),
                                description: t("Please try again."),
                                variant: "destructive",
                              });
                            } finally {
                              setSyncingWeight(false);
                            }
                          }}
                          className="w-full bg-lime-700 border-2 border-lime-300 text-white hover:bg-lime-800 hover:border-lime-300 font-semibold mt-4"
                        >
                          <Scale className="h-4 w-4 mr-2" />
                          {syncingWeight ? t("Saving…") : t("Save Weight To Biometrics")}
                        </Button>
                      )}
                    </div>
                  </div>
                </CardContent>
              </Card>

              <WaistRiskSection
                waistCm={waistCm}
                heightCm={cm}
                baseTargets={{
                  protein: results?.macros.protein.g ?? 0,
                  carbs: results?.macros.carbs.g ?? 0,
                  fat: results?.macros.fat.g ?? 0,
                }}
                onApplyAdjustments={(deltas) => {
                  setAdvisorySources((prev) => ({
                    ...prev,
                    waistRisk: deltas,
                  }));
                  toast({
                    title: t("Adjustments Applied"),
                    description:
                      t("Waist risk adjustments have been applied to your macros."),
                  });
                }}
                onClearAdjustments={() => {
                  setAdvisorySources((prev) => ({
                    ...prev,
                    waistRisk: null,
                  }));
                  toast({
                    title: t("Adjustment Cleared"),
                    description:
                      t("Waist risk adjustments have been removed."),
                  });
                }}
              />

              {/* Metabolic & Hormonal Considerations - V1 Clinical Advisory */}
              <MetabolicConsiderations
                baseTargets={{
                  protein: results?.macros.protein.g ?? 0,
                  carbs: results?.macros.carbs.g ?? 0,
                  fat: results?.macros.fat.g ?? 0,
                }}
                onFlagsChange={(flags) => setClinicalFlags(flags)}
                onApplyAdjustments={(deltas) => {
                  setAdvisorySources((prev) => ({
                    ...prev,
                    metabolic: deltas,
                  }));
                  toast({
                    title: t("Adjustments Applied"),
                    description:
                      t("Your macro targets have been fine-tuned based on your metabolic considerations."),
                  });
                }}
              />

              {/* Body Composition - affects starchy carb allocation */}
              <BodyCompositionSection
                onApplyAdjustments={(deltas) => {
                  setAdvisorySources((prev) => ({
                    ...prev,
                    bodyComposition: deltas,
                  }));
                  toast({
                    title: t("Adjustments Applied"),
                    description:
                      t("Your macro targets have been adjusted based on your body composition."),
                  });
                }}
              />

              {/* Daily Macro Targets */}
              {results ? (
                <Card
                  data-testid="macro-results"
                  data-walkthrough-target="macro-maintenance-targets"
                  className="bg-zinc-900/80 border border-white/30 text-white"
                >
                    <CardContent className="p-5">
                      <h3 className="text-lg font-semibold flex items-center mb-2">
                        <Target className="h-5 w-5 mr-2 text-emerald-300" />{" "}{t("Your Daily Macro Targets")}</h3>
                      {/* Apple 1.4.1 Compliance: Inline citation BEFORE results for maximum visibility */}
                      <p className="text-xs text-white/70 mb-4 leading-relaxed">{t("Calculated using the")}{" "}
                        <a
                          href="https://pubmed.ncbi.nlm.nih.gov/2305711/"
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-lime-400 underline"
                        >{t("Mifflin–St Jeor equation")}</a>{" "}{t("and")}{" "}
                        <a
                          href="https://ods.od.nih.gov/HealthInformation/Dietary_Reference_Intakes.aspx"
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-lime-400 underline"
                        >{t("NIH Dietary Reference Intakes")}</a>
                        .
                      </p>
                      <div className="space-y-3">
                        <div className="flex justify-between items-center rounded-xl border-2 border-emerald-500/40 bg-emerald-500/10 p-4 mb-2">
                          <div className="text-base font-bold text-white">{t("Total Calories")}</div>
                          <div className="text-2xl font-bold text-emerald-300">
                            {results.target}{" "}{t("kcal")}</div>
                        </div>
                        <MacroRow
                          label={t("Protein")}
                          grams={Math.max(
                            0,
                            results.macros.protein.g + advisoryDeltas.protein,
                          )}
                        />
                        {(() => {
                          const starchy = results.macros.carbs.starchy;
                          const fibrous = results.macros.carbs.fibrous;
                          const cupsPerMeal = (results.macros as any).vegetableCupsPerMeal ?? 3;
                          const cupsPerDay = (results.macros as any).vegetableCupsPerDay ?? (mealsPerDay * 3);
                          return (
                            <>
                              <MacroRow label={t("Carbs - Starchy")} grams={starchy} isKey />
                              <MacroRow label={t("Carbs - Fibrous (Vegetables)")} grams={fibrous} />
                              <div className="flex flex-col sm:flex-row sm:flex-wrap sm:justify-between gap-1 text-sm text-green-400 px-1 -mt-1">
                                <span>🥦 {units === "metric"
                                  ? t("{{meal}} per meal · {{day}} per day", {
                                      meal: convertServingDisplay(cupsPerMeal, "cup", "metric"),
                                      day: convertServingDisplay(cupsPerDay, "cup", "metric"),
                                    })
                                  : <>{cupsPerMeal}{" "}{t("cups/meal ·")}{" "}{cupsPerDay}{" "}{t("cups/day")}</>}
                              </span>
                                <span>{units === "metric"
                                  ? t("240 ml ≈ 5g fibrous carbs")
                                  : t("1 cup ≈ 5g fibrous carbs")}</span>
                              </div>
                            </>
                          );
                        })()}
                        <MacroRow
                          label={t("Fats")}
                          grams={Math.max(
                            0,
                            results.macros.fat.g + advisoryDeltas.fat,
                          )}
                        />
                      </div>

                      {/* Secondary methodology link - Primary citation is ABOVE results */}
                      <div className="mt-4 pt-3 border-t border-white/10">
                        <p className="text-xs text-white/50 leading-relaxed mb-2">{t("Detailed methodology and clinical references available below.")}</p>
                        <MedicalSourcesInfo
                          trigger={
                            <button className="text-xs text-lime-400/80 hover:text-lime-400 underline flex items-center gap-1">
                              <Info className="w-3 h-3" />{" "}{t("View all sources & methodology")}</button>
                          }
                        />
                      </div>

                      <Button
                        disabled={!isDirty || !isCalcInputValid || isSaving}
                        onClick={handleQuickSave}
                        className={`w-full mt-4 text-white font-semibold text-base rounded-xl disabled:opacity-40 transition-all duration-300 ${isDirty && isCalcInputValid ? "bg-lime-600 ring-2 ring-orange-400 shadow-[0_0_18px_rgba(251,146,60,0.55)] animate-pulse" : "bg-lime-600"}`}
                        data-testid="macro-update-button"
                      >
                        <Target className="h-4 w-4 mr-2" />
                        {isSaving ? t("Updating...") : isDirty ? t("Update Macros") : t("Saved")}
                      </Button>
                    </CardContent>
                </Card>
              ) : (
                <Card data-testid="macro-results" className="bg-zinc-900/80 border border-white/30 text-white">
                  <CardContent className="p-5">
                    <h3 className="text-lg font-semibold flex items-center mb-2">
                      <Target className="h-5 w-5 mr-2 text-emerald-300" />{" "}{t("Your Daily Macro Targets")}</h3>
                    <div className="py-8 text-center text-white/40 text-sm">
                      {resultsLoading ? t("Calculating your targets…") : t("Fill in your details above to see your macro targets.")}
                    </div>
                  </CardContent>
                </Card>
              )}

              {/* Starch Meal Strategy - Your Starch Game Plan */}
              <Card className="bg-zinc-900/80 border border-amber-500/30 text-white">
                    <CardContent className="p-5">
                      <h3 className="text-lg font-semibold flex items-center mb-3">
                        <span className="text-amber-400 mr-2">🌾</span>{" "}{t("Your Starch Game Plan")}</h3>
                      <p className="text-sm text-white/70 mb-4">{t("Choose how many meals include starchy carbs and when you prefer to eat them.")}</p>

                      {/* Meal count */}
                      <div className="space-y-2 mb-5">
                        <p className="text-xs text-white/60 font-medium uppercase tracking-wide">{t("Starch meals per day")}</p>
                        <div className="flex gap-2 flex-wrap">
                          {([1, 2, 3, 4, 5, 6] as const).map((n) => (
                            <PillButton
                              key={n}
                              onClick={() => {
                                setDefaultStarchMealsPerDay(n);
                                setStarchStrategy(n === 1 ? "one" : "flex");
                                setIsDirty(true);
                              }}
                              active={defaultStarchMealsPerDay === n}
                            >
                              {n} {n === 1 ? t("meal") : t("meals")}
                            </PillButton>
                          ))}
                        </div>
                        <p className="text-xs text-white/40 min-h-[1.25rem]">
                          {defaultStarchMealsPerDay === 1
                            ? t("All starches in one meal — best for appetite control and fat loss.")
                            : defaultStarchMealsPerDay === 2
                            ? t("Split starches across two meals — good for training days.")
                            : defaultStarchMealsPerDay === 3
                            ? t("Three starch meals — suitable for athletes with higher carb needs.")
                            : defaultStarchMealsPerDay === 4
                            ? t("Four starch meals — high-volume training protocol.")
                            : defaultStarchMealsPerDay === 5
                            ? t("Five starch meals — competitive athlete fueling schedule.")
                            : t("Six starch meals — maximum carbohydrate distribution for elite performance.")}
                        </p>
                      </div>

                      {/* Distribution strategy */}
                      <div className="space-y-2">
                        <p className="text-xs text-white/60 font-medium uppercase tracking-wide">{t("Timing preference")}</p>
                        <div className="flex gap-2 flex-wrap">
                          {(
                            [
                              { value: "even", label: "Spread evenly" },
                              { value: "morning", label: "Earlier in day" },
                              { value: "workout", label: "Around workouts" },
                              { value: "evening", label: "Evening" },
                              { value: "ai", label: "AI decides" },
                            ] as const
                          ).map(({ value, label }) => (
                            <PillButton
                              key={value}
                              onClick={() => { setStarchDistributionStrategy(value); setIsDirty(true); }}
                              active={starchDistributionStrategy === value}
                            >
                              {t(label)}
                            </PillButton>
                          ))}
                        </div>
                        <p className="text-xs text-white/40 min-h-[1.25rem]">
                          {starchDistributionStrategy === "even"
                            ? t("Starch split equally across starch meals.")
                            : starchDistributionStrategy === "morning"
                            ? t("Front-load carbs — easier sleep, less late-day glucose spike.")
                            : starchDistributionStrategy === "workout"
                            ? t("Timed around training for fuel and recovery.")
                            : starchDistributionStrategy === "evening"
                            ? t("Saves starch for your evening meal.")
                            : t("AI places starch intelligently based on your meal plan context.")}
                        </p>
                      </div>
                  </CardContent>
              </Card>

              {estimatedBodyFat && (
                <Card className="bg-zinc-900/80 border border-orange-500/30 text-white">
                  <CardContent className="p-4">
                    <div className="flex items-center justify-between">
                      <div>
                        <div className="text-xs text-white/60">{t("Estimated Body Fat")}</div>
                        <div className="text-xl font-bold text-orange-400">{estimatedBodyFat}%</div>
                      </div>
                      <div className="text-right">
                        <div className="text-xs text-white/40">{t("Deurenberg + Waist hybrid")}</div>
                        <div className="text-xs text-white/30">{t("Saved when you confirm macros")}</div>
                      </div>
                    </div>
                  </CardContent>
                </Card>
              )}

              {results && (
              <>{/* Save Targets - Two Options */}
                  <div className="flex flex-col gap-3">
                    {/* Secondary: Save & Go to Biometrics (restores original flow for weight sync) */}
                    <Button
                      data-testid="macro-save-biometrics-button"
                      disabled={!isCalcInputValid || isSaving}
                      onClick={async () => {
                        if (!setupGuideEnabled) advance("calc");
                        setIsSaving(true);
                        try {
                          if (isGuestMode()) markMacrosCompleted();
                          await performMacroAndBiometricsSave(buildMacroTargetsFromResults(), {
                            successTitle: "Macros & Stats Saved",
                            onComplete: setupGuideEnabled ? () => advance("calc") : undefined,
                          });
                        } catch (error) {
                          console.error("Failed to save macro targets:", error);
                          toast({
                            title: t("Save Failed"),
                            description: t("Failed to save your macro targets. Please try again."),
                            variant: "destructive",
                          });
                        } finally {
                          setIsSaving(false);
                        }
                      }}
                      id="save-biometrics-button"
                      className="w-full bg-lime-600 border-2 border-lime-400 text-white text-lg font-semibold mt-4"
                    >
                      <Target className="h-4 w-4 mr-2" />
                      {isSaving ? t("Saving...") : t("Save Macros & Body Stats")}
                    </Button>

                    {/* Primary CTA: Use These Macros → Build Meals */}
                    <Button
                      data-testid="macro-build-meals-button"
                      disabled={!isCalcInputValid || isSaving}
                      onClick={async () => {
                        window.dispatchEvent(new CustomEvent("walkthrough:event", {
                          detail: { testId: "macro-calculator-interacted", event: "interacted" },
                        }));
                        if (!setupGuideEnabled) advance("calc");
                        setIsSaving(true);
                        try {
                          if (isGuestMode()) markMacrosCompleted();
                          const assignedBuilder = getAssignedBuilderFromStorage();
                          await performMacroAndBiometricsSave(buildMacroTargetsFromResults(), {
                            successTitle: "Macros & Stats Saved",
                            onComplete: () => {
                              if (setupGuideEnabled) advance("calc");
                              if (hasActivePaidSubscription(user)) {
                                setLocation(assignedBuilder.path);
                              } else {
                                setLocation("/dashboard");
                              }
                            },
                          });
                        } catch (error) {
                          console.error("Failed to save macro targets:", error);
                          toast({
                            title: t("Save Failed"),
                            description: t("Failed to save your macro targets. Please try again."),
                            variant: "destructive",
                          });
                        } finally {
                          setIsSaving(false);
                        }
                      }}
                      id="build-meals-button"
                      className="w-full bg-black/90 border-2 border-white/90 text-white text-white font-semi-bold px-8 text-lg py-4 rounded-2xl shadow-2xl hover:shadow-orange-500/30 transition-all duration-200 disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      <ChefHat className="h-5 w-5 mr-2" />
                      {isSaving ? t("Saving...") : t("2nd Step → Your Meal Builder")}
                    </Button>
                  </div>
                </>
              )}
            </>
          )}
        </div>
      </motion.div>

      <AlertDialog
        open={recalculationConfirmation === "first"}
        onOpenChange={(open) => {
          if (!open) setRecalculationConfirmation(null);
        }}
      >
        <AlertDialogContent className="bg-black/95 border border-white/20 text-white">
          <AlertDialogHeader>
            <AlertDialogTitle>{t("Recalculate Your Macros?")}</AlertDialogTitle>
            <AlertDialogDescription className="text-white/70">{t("You already have macro targets saved. Recalculating will create new targets based on your current information.")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="bg-white/10 text-white border-white/20 hover:bg-white/20">{t("No, Keep My Settings")}</AlertDialogCancel>
            <AlertDialogAction
              onClick={(event) => {
                event.preventDefault();
                setRecalculationConfirmation("second");
              }}
              className="bg-lime-600 text-white hover:bg-lime-500"
            >{t("Yes, Continue")}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog
        open={recalculationConfirmation === "second"}
        onOpenChange={(open) => {
          if (!open) setRecalculationConfirmation(null);
        }}
      >
        <AlertDialogContent className="bg-black/95 border border-white/20 text-white">
          <AlertDialogHeader>
            <AlertDialogTitle>{t("Replace Your Current Macro Targets?")}</AlertDialogTitle>
            <AlertDialogDescription className="text-white/70">{t("Your current targets will remain in place until you complete the new calculation. When you save the new calculation, it will replace your current macro targets.")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="bg-white/10 text-white border-white/20 hover:bg-white/20">{t("No, Keep My Settings")}</AlertDialogCancel>
            <AlertDialogAction
              onClick={confirmMacroRecalculation}
              className="bg-orange-600 text-white hover:bg-orange-500"
            >{t("Yes, Recalculate")}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <QuickTourModal
        isOpen={quickTour.shouldShow}
        onClose={quickTour.closeTour}
        steps={(setupGuideEnabled ? setupCalculatorTourSteps : macroCalculatorTourSteps).map(step => ({
          ...step, title: t(step.title), description: t(step.description),
        }))}
        title={setupGuideEnabled ? t("Set Your Nutrition Targets") : t("How to Use the Macro Calculator")}
        welcome={setupGuideEnabled}
        completionDriven={setupGuideEnabled}
        introduction={setupGuideEnabled
          ? t("Use your goals and body measurements to calculate your daily calorie, protein, carbohydrate, and fat targets.")
          : undefined}
        primaryLabel={setupGuideEnabled ? t("Start Calculator") : undefined}
        onDisableAllTours={() => quickTour.setGlobalDisabled(true)}
      />
    </>
  );
}

function MacroRow({ label, grams, isKey = false }: { label: string; grams: number; isKey?: boolean }) {
  const { t } = useTranslation();
  return (
    <div className={`flex justify-between items-center rounded-xl border p-4 ${
      isKey ? "border-amber-500/40 bg-amber-950/30" : "border-white/20 bg-black/40"
    }`}>
      <div className="flex flex-col gap-0.5">
        <div className={`text-sm font-semibold ${isKey ? "text-amber-300" : "text-white/90"}`}>
          {isKey && <span className="mr-1.5">★</span>}{t(label)}
        </div>
        {isKey && (
          <div className="text-[10px] text-amber-500/70 font-medium">{t("Your main daily limit — stay at or under this")}</div>
        )}
      </div>
      <div className={`text-lg font-bold ${isKey ? "text-amber-300" : "text-white"}`}>
        {Math.round(grams)}{" "}{t("grams")}</div>
    </div>
  );
}
