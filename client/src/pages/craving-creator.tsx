import { isIncompleteNutrition } from "@shared/knownNutrition";
import { announceChefStudioCompletion } from "@/lib/chefStudioTrip";
import { caloriesText, gramsText } from "@/lib/macroDisplay";
import { MealSafetyHeading } from "@/components/MealSafetyHeading";
import { useConsumerCopy as useHeadingCopy } from "@/i18n/useConsumerCopy";
import { BackNavigationLabel, useBackNavigationLabel } from "@/components/navigation/BackNavigationLabel";
// 🔒🔒🔒 CRAVING CREATOR FINAL LOCKDOWN (JANUARY 3, 2025) - DO NOT MODIFY
// Complete system lockdown per user command: API endpoints, JSX structure, macro logging, medical badges, image generation
// Zero-tolerance policy for modifications - system working perfectly for production deployment
// STABLE VERSION - Craving Creator (January 8, 2025)
// This is the working version with:
// - Enhanced craving matching logic (prevents incorrect partial matches)
// - GPT-4 fallback for complex requests (chicken burrito, chocolate chip cookies)
// - Disabled shopping list integration (Under Construction)
// - Removed food log functionality from Accept button
// - Accurate meal generation for any craving
// DO NOT MODIFY WITHOUT USER APPROVAL

import { useState, useEffect, useRef } from "react";
import { IngredientDisplay } from "@/components/IngredientDisplay";
import { writeChefHandoffMeal } from "@/lib/safeChefHandoff";
import { motion } from "framer-motion";
import { useLocation } from "wouter";
import { apiUrl } from "@/lib/resolveApiBase";
import { isFeatureEnabled } from "@/lib/productionGates";
import { useMealImages, lookupHydratedImageUrl } from "@/hooks/useMealImages";
import { MealImageSlot } from "@/components/ui/MealImageSlot";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  CardFooter,
} from "@/components/ui/card";
import { GlassButton } from "@/components/glass";
import { PillButton } from "@/components/ui/pill-button";
import { IconPillOption } from "@/components/ui/icon-pill-option";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Progress } from "@/components/ui/progress";
import {
  Brain,
  Target,
  Sparkles,
  Home,
  Users,
  ArrowLeft,
  ChefHat,
  Wand2,
  RotateCcw,
} from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import {
  isAllergyRelatedError,
  formatAllergyAlertDescription,
} from "@/utils/allergyAlert";
import { useQuickTour } from "@/hooks/useQuickTour";
import { QuickTourModal, TourStep } from "@/components/guided/QuickTourModal";
import { useTranslation } from "react-i18next";
import HealthBadgesPopover from "@/components/badges/HealthBadgesPopover";
import AlphaGalBadge from "@/components/AlphaGalBadge";
import MealRefinementSheet from "@/components/MealRefinementSheet";
import {
  generateMedicalBadges,
  getUserMedicalProfile,
} from "@/utils/medicalPersonalization";
import { post } from "@/lib/api";
import ProtocolStatusBadge from "@/components/ProtocolStatusBadge";
import AddToMealPlanButton from "@/components/AddToMealPlanButton";
import ShareRecipeButton from "@/components/ShareRecipeButton";
import TranslateToggle from "@/components/TranslateToggle";
import MealCardActions, { MealCardAction } from "@/components/MealCardActions";
import { ProDietaryDirectives } from "@/components/ProDietaryDirectives";
import PhaseGate from "@/components/PhaseGate";
import { useAuth } from "@/contexts/AuthContext";
import { normalizeDiet, mealMatchesDiet } from "@/utils/dietaryFilter";
import DietStyleBadge from "@/components/DietStyleBadge";
import MealClassificationPill from "@/components/MealClassificationPill";
import KosherProTip from "@/components/KosherProTip";
import MealGenerationProgress from "@/components/MealGenerationProgress";
import { SafetyGuardToggle } from "@/components/SafetyGuardToggle";
import { GlucoseGuardToggle } from "@/components/GlucoseGuardToggle";
import { FlavorToggle } from "@/components/FlavorToggle";
import { KeepItSimpleToggle } from "@/components/KeepItSimpleToggle";
import { SafetyGuardBanner } from "@/components/SafetyGuardBanner";
import { useSafetyGuardPrecheck } from "@/hooks/useSafetyGuardPrecheck";
import { useStarchGuardPrecheck } from "@/hooks/useStarchGuardPrecheck";
import {
  StarchGuardIntercept,
  StarchSubstitutionNotice,
} from "@/components/StarchGuardIntercept";
import {
  DietGuardIntercept,
  DietAdaptedNotice,
} from "@/components/DietGuardIntercept";
import { useDietGuardPrecheck } from "@/hooks/useDietGuardPrecheck";

interface StructuredIngredient {
  name: string;
  quantity?: string | number;
  unit?: string;
  category?: string;
}

interface MealData {
  servings?: number;
  id: string;
  name: string;
  description: string;
  ingredients: StructuredIngredient[];
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
  nutrition?: {
    calories?: number;
    protein?: number;
    carbs?: number;
    fat?: number;
    protein_g?: number;
    carbs_g?: number;
    fat_g?: number;
  };
  instructions: string[] | string;
  cookingInstructions?: string[];
  cookingTime?: string;
  reasoning: string;
  servingSize: string;
  medicalBadges: Array<{
    condition: string;
    compatible: boolean;
    reason: string;
    color: string;
  }>;
  imageUrl?: string;
  dietaryComplianceVerified?: boolean;
  dietClassification?: import("@/components/MealClassificationPill").DietClassification | null;
  diabeticMemory?: DiabeticMemoryContext;
}
import ShoppingAggregateBar from "@/components/ShoppingAggregateBar";
import { setQuickView } from "@/lib/macrosQuickView";
import { creatorMealNutrition as getMealNutrition } from "@/lib/mealMacroSnapshot";
import TrashButton from "@/components/ui/TrashButton";
import { useCopilot } from "@/components/copilot/CopilotContext";
import FavoriteButton from "@/components/FavoriteButton";
import DiabetesProtocolIndicator from "@/components/DiabetesProtocolIndicator";
import MobileHeaderGuard from "@/components/layout/MobileHeaderGuard";
import { useIsDesktop } from "@/hooks/useIsDesktop";
import { HowThisWorksLink } from "@/components/ui/HowThisWorksLink";
import ServingInstructionsBlock from "@/components/ServingInstructionsBlock";
import { normalizeInstructions } from "@/utils/normalizeInstructions";
import { deriveSplitCarbs } from "@/utils/ingredientClassifier";
import { CarbSplitSubtext } from "@/components/shared/CarbSplitSubtext";
import { DietCuisineControlRow } from "@/components/ui/DietCuisineControlRow";
import { CREATOR_DIET_OPTIONS } from "@/utils/getEffectiveDietPreference";
import { CRAVING_CATEGORIES, CRAVING_EXTRA_DIET_OPTIONS } from "@shared/cravingCategories";
import { safeLocalStorageSet, safeLocalStorageGetArray } from "@/lib/safeLocalStorage";
import { VoiceInputButton } from "@/components/voice/VoiceInputButton";
import { captureAuthoritativeTextValue, commitTextInputValue } from "@/lib/authoritativeTextInput";
import OneTouchCreateModal from "@/components/one-touch/OneTouchCreateModal";
import { CreatorConceptCards } from "@/components/one-touch/CreatorConceptCards";
import { CreatorMenuRestorationProgress } from "@/components/one-touch/CreatorMenuRestorationProgress";
import { useCreatorConceptMenu } from "@/hooks/useCreatorConceptMenu";
import {
  ONE_TOUCH_CREATE_ENABLED,
  cachedOneTouchNamesForMeal,
  clearOneTouchBatch,
  isCachedOneTouchBatch,
  requestCravingMenuMeals,
  restoreOneTouchBatch,
  saveOneTouchBatch,
  type OneTouchCuisine,
  type OneTouchEatingStyle,
  type OneTouchCravingType,
  type OneTouchCravingFeel,
} from "@/lib/oneTouchCreate";
import {
  getCreateDishAlternatives,
  normalizeCreateDishOptions,
  selectCreateDishById,
} from "@/lib/createDishIdentity";
import type { DiabeticMemoryContext } from "@/lib/diabeticMemory";

// ---- Persist the generated meal so it never "disappears" ----
const CACHE_KEY = "cravingCreator.cache.v1";

type CachedCravingState = {
  generatedMeal: MealData | null;
  craving: string;
  servings: number;
  mealType: string;
  generatedAtISO: string;
};

function saveCravingCache(state: CachedCravingState) {
  safeLocalStorageSet(CACHE_KEY, state);
}

function loadCravingCache(): CachedCravingState | null {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    // Minimal sanity checks
    if (!parsed?.generatedMeal?.id) return null;
    return parsed as CachedCravingState;
  } catch {
    return null;
  }
}

function clearCravingCache() {
  try {
    localStorage.removeItem(CACHE_KEY);
  } catch {}
}

// ---- Persist the three options so they survive navigation and selection ----
const OPTIONS_CACHE_KEY = "cravingCreator.options.v1";

function saveCravingOptionsCache(options: any[]) {
  safeLocalStorageSet(OPTIONS_CACHE_KEY, options);
}

function loadCravingOptionsCache(): any[] {
  return safeLocalStorageGetArray(OPTIONS_CACHE_KEY);
}

function clearCravingOptionsCache() {
  try {
    localStorage.removeItem(OPTIONS_CACHE_KEY);
  } catch {}
}

// Utility to normalize macros shape from either meal.nutrition or top-level fields

const CRAVING_TOUR_STEPS: TourStep[] = [
  {
    title: "Describe Your Craving",
    description: "Tell us what you’re craving by flavor, texture, or style.",
  },
  {
    title: "Set Preferences",
    description:
      "Add dietary preferences or restrictions like dairy-free or gluten-free.",
  },
  {
    title: "Create Your Meal",
    description:
      "Choose your servings and press Create to generate a healthier version of your craving.",
  },
];

export default function CravingCreator() {
  const { t: translateHeading } = useHeadingCopy();
  const navigationLabel = useBackNavigationLabel();
  const [, setLocation] = useLocation();
  const isDesktop = useIsDesktop();
  const { toast } = useToast();
  const { t } = useTranslation("cravingCreator");
  const { startWalkthrough } = useCopilot();
  const quickTour = useQuickTour("craving-creator");
  const [useOnboarding, setUseOnboarding] = useState(true); // ENFORCED: Always use onboarding for medical safety
  const [cravingInput, setCravingInput] = useState("");
  const cravingInputRef = useRef<HTMLTextAreaElement>(null);
  const [dishFailureAlert, setDishFailureAlert] = useState<{ show: boolean; message: string; title?: string; suggestedActions?: string[] }>({ show: false, message: "" });
  const [dietaryRestrictions, setDietaryRestrictions] = useState("");
  const [savedMeals, setSavedMeals] = useState(new Set<string>());
  const [generatedMeals, setGeneratedMeals] = useState<MealData[]>([]);
  const [refineIndex, setRefineIndex] = useState<number | null>(null);
  const [preRefinedMealsByIndex, setPreRefinedMealsByIndex] = useState<Record<number, MealData>>({});
  const [mealOptions, setMealOptions] = useState<MealData[]>([]);
  const [selectedMealId, setSelectedMealId] = useState<string | null>(null);
  const [isPlatingMeal, setIsPlatingMeal] = useState(false);
  const { loadingImages, hydrateImages } = useMealImages(setGeneratedMeals, { mealType: "meal", concurrency: 1 });
  const { loadingImages: loadingOptionImages, hydrateImages: hydrateOptionImages } = useMealImages(setMealOptions, { mealType: "meal", concurrency: 1 });
  const mealOptionsRef = useRef<HTMLDivElement | null>(null);
  const mealCardRef = useRef<HTMLDivElement | null>(null);
  const [mealCardScrollTick, setMealCardScrollTick] = useState(0);
  const selectedMeal = selectCreateDishById(mealOptions, selectedMealId);
  const visibleMeals = selectedMeal ? [selectedMeal] : generatedMeals;
  const alternativeMeals = getCreateDishAlternatives(mealOptions, selectedMealId);
  const updateVisibleMeal = (
    mealId: string,
    update: (meal: MealData) => MealData,
  ) => {
    if (selectedMealId) {
      setMealOptions((options) =>
        options.map((meal) => (meal.id === mealId ? update(meal) : meal)),
      );
      return;
    }
    setGeneratedMeals((meals) =>
      meals.map((meal) => (meal.id === mealId ? update(meal) : meal)),
    );
  };

  const getRecentMeals = (): string[] => {
    try { return JSON.parse(sessionStorage.getItem('cc_recent_meals') || '[]'); } catch { return []; }
  };
  const addRecentMeal = (mealName: string): void => {
    try {
      const recent = getRecentMeals();
      const updated = [mealName, ...recent.filter((m: string) => m !== mealName)].slice(0, 3);
      sessionStorage.setItem('cc_recent_meals', JSON.stringify(updated));
    } catch {}
  };
  const [cravingCategory, setCravingCategory] = useState("");
  const [servings, setServings] = useState<number>(1); // NEW: Serving size support (1-10)
  const [isDeclinedMeal, setIsDeclinedMeal] = useState(false);
  const [declinedMealDate, setDeclinedMealDate] = useState("");
  const [declinedMealName, setDeclinedMealName] = useState("");
  const [replacingMeal, setReplacingMeal] = useState<any>(null);
  // 🔋 Progress bar state (real-time ticker like Restaurant Guide)
  const [progress, setProgress] = useState(0);
  const tickerRef = useRef<number | null>(null);
  const continueAnywayRef = useRef(false);
  // 🥗 Diet guard — hook-based precheck (mirrors StarchGuard)
  const {
    alert: dietAlert,
    decision: dietDecision,
    checkDiet,
    clearAlert: clearDietAlert,
    setDecision: setDietDecision,
    triggerAlert: triggerDietAlert,
    activeDiet,
  } = useDietGuardPrecheck();
  const [dietAdaptedNotice, setDietAdaptedNotice] = useState<string | null>(null);
  const [dietOverrideEnabled, setDietOverrideEnabled] = useState(false);
  const [dietOverrideValue, setDietOverrideValue] = useState("");
  const [cuisineOverrideEnabled, setCuisineOverrideEnabled] = useState(false);
  const [cuisineOverrideValue, setCuisineOverrideValue] = useState("");
  // Get actual user ID from auth context for medical safety
  const { user } = useAuth();
  const sweetenerPreferences = user?.sweetenerPreferences || [];
  const userId = user?.id || "";

  // 🎯 Auto-start walkthrough on first visit
  useEffect(() => {
    const hasSeenWalkthrough = localStorage.getItem(
      "walkthrough-seen-craving-creator",
    );
    if (!hasSeenWalkthrough) {
      // Small delay to ensure page is fully rendered
      const timer = setTimeout(() => {
        startWalkthrough("craving-creator");
        localStorage.setItem("walkthrough-seen-craving-creator", "true");
      }, 800);
      return () => clearTimeout(timer);
    }
  }, [startWalkthrough]);

  const urlParams = new URLSearchParams(window.location.search);
  const replaceId = urlParams.get("replace");
  const replaceName = urlParams.get("name");

  // Import replacement context functions
  const [replaceCtx, setReplaceCtx] = useState<any>(null);
  const [stepsExpanded, setStepsExpanded] = useState<Record<string, boolean>>({});
  const [activeSteps, setActiveSteps] = useState<Record<string, number | null>>({});

  // Check for replacement context on mount
  useEffect(() => {
    import("@/lib/replacementContext").then(({ getReplaceCtx }) => {
      const ctx = getReplaceCtx();
      if (ctx) {
        setReplaceCtx(ctx);
      }
    });
  }, []);

  // Smooth scroll to the selected meal card whenever the user picks a choice
  useEffect(() => {
    if (mealCardScrollTick === 0 || visibleMeals.length === 0) return;
    const timer = window.setTimeout(() => {
      mealCardRef.current?.scrollIntoView({
        behavior: "smooth",
        block: "start",
      });
    }, 80);
    return () => window.clearTimeout(timer);
  }, [mealCardScrollTick, visibleMeals.length]);

  // Smooth scroll to the three ready-to-pick options when they appear
  useEffect(() => {
    if (mealOptions.length > 0 && selectedMealId === null && generatedMeals.length === 0 && mealOptionsRef.current) {
      const timer = window.setTimeout(() => {
        mealOptionsRef.current?.scrollIntoView({
          behavior: "smooth",
          block: "start",
        });
      }, 80);
      return () => window.clearTimeout(timer);
    }
  }, [mealOptions.length, selectedMealId, generatedMeals.length]);

  // Restore cached meal on mount (so generated meal comes back)
  useEffect(() => {
    // Restore the three pending options so they survive navigation and selection.
    const savedOptions = normalizeCreateDishOptions(
      loadCravingOptionsCache() as MealData[],
      "restored",
    ).map((option) =>
      option.imageUrl
        ? option
        : { ...option, imageUrl: lookupHydratedImageUrl(option.id) ?? undefined },
    );
    if (savedOptions.length > 0) {
      setMealOptions(savedOptions);
    }

    const cached = loadCravingCache();
    if (cached?.generatedMeal?.id) {
      // Enrich with mini-cache imageUrl before setting state — survives the race
      // where user navigated away before hydrateImages finished
      const mealWithImage = cached.generatedMeal.imageUrl
        ? cached.generatedMeal
        : { ...cached.generatedMeal, imageUrl: lookupHydratedImageUrl(cached.generatedMeal.id) ?? undefined };
      const restoredOption = savedOptions.find((option) => option.id === mealWithImage.id);
      if (restoredOption) {
        setSelectedMealId(restoredOption.id);
        if (!restoredOption.imageUrl) {
          hydrateOptionImages([restoredOption]);
        }
      } else {
        setGeneratedMeals([mealWithImage]);
        if (!mealWithImage.imageUrl) {
          hydrateImages([mealWithImage]);
        }
      }
      setCravingInput(cached.craving || "");
      setServings(cached.servings || 1); // Restore servings
      toast({
        title: "🔄 Meal Restored",
        description:
          "Your generated meal will remain saved on this page until you create a new one.",
      });
    }

    // Emit ready event after page loads
    setTimeout(() => {
      const event = new CustomEvent("walkthrough:event", {
        detail: { testId: "cravingcreator-ready", event: "ready" },
      });
      window.dispatchEvent(event);
    }, 500);
  }, []); // Only run once on mount

  // Persist the options list whenever it changes (non-empty → save; empty → clear).
  useEffect(() => {
    if (mealOptions.length > 0) {
      saveCravingOptionsCache(mealOptions);
    } else {
      clearCravingOptionsCache();
    }
  }, [mealOptions]);

  // Auto-save whenever relevant state changes (so it's always fresh)
  useEffect(() => {
    if (visibleMeals.length > 0 && visibleMeals[0]?.id) {
      saveCravingCache({
        generatedMeal: visibleMeals[0],
        craving: cravingInput,
        servings: servings,
        mealType: "snacks", // Default meal type
        generatedAtISO: new Date().toISOString(),
      });
    }
  }, [selectedMealId, mealOptions, generatedMeals, cravingInput, servings]);

  const handleSelectMeal = (mealId: string) => {
    announceChefStudioCompletion();
    const meal = selectCreateDishById(mealOptions, mealId);
    if (!meal) return;
    // Do NOT clear mealOptions here — the other choices stay visible
    // until the user explicitly taps "Start over" or "Create New".
    addRecentMeal(meal.name);
    setPreRefinedMealsByIndex({});
    // Show card immediately — pre-generated image pops up right away, or hydrates in parallel
    setSelectedMealId(meal.id);
    setIsPlatingMeal(false);
    setMealCardScrollTick((tick) => tick + 1);
    saveCravingCache({
      generatedMeal: meal,
      craving: cravingInput,
      servings: servings,
      mealType: "snacks",
      generatedAtISO: new Date().toISOString(),
    });
    hydrateOptionImages([meal], { initialGeneration: true });
  };

  useEffect(() => {
    const declined = localStorage.getItem("declinedMeal");
    if (declined) {
      const data = JSON.parse(declined);
      setIsDeclinedMeal(true);
      setDeclinedMealDate(data.date);
      setDeclinedMealName(data.name);
    }

    const replacing = localStorage.getItem("replacingMeal");
    if (replacing) {
      setReplacingMeal(JSON.parse(replacing));
    }
  }, []);

  // 🔋 Progress ticker functions (same as Restaurant Guide)
  const startProgressTicker = () => {
    if (tickerRef.current) return;
    setProgress(0); // Reset progress
    tickerRef.current = window.setInterval(() => {
      setProgress((p) => {
        if (p < 90) {
          const next = p + Math.max(1, Math.floor((90 - p) * 0.07));
          return Math.min(next, 90);
        }
        return p;
      });
    }, 150);
  };

  const stopProgressTicker = () => {
    if (tickerRef.current) {
      clearInterval(tickerRef.current);
      tickerRef.current = null;
    }
    setProgress(100); // Complete progress
  };

  // Handle meal saving
  const handleSaveMeal = async (
    mealId: string,
    mealName: string,
    ingredients: StructuredIngredient[],
  ) => {
    try {
      const response = await fetch(apiUrl("/api/meals"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: mealId,
          name: mealName,
          ingredients: ingredients.map((ing) => ({
            item: ing.name,
            amount: ing.quantity || 1,
            unit: ing.unit || "unit",
          })),
          userId: userId,
        }),
      });

      if (response.ok) {
        setSavedMeals((prev) => new Set([...prev, mealId]));
        toast({
          title: "✅ Meal Saved!",
          description: `${mealName} has been saved to your meals.`,
        });
      } else {
        throw new Error("Failed to save meal");
      }
    } catch (error) {
      toast({
        title: "❌ Error",
        description: "Failed to save meal. Please try again.",
        variant: "destructive",
      });
    }
  };

  // 🔥 SIMPLIFIED: Use same pattern as Fridge Rescue (working system)
  const [isGenerating, setIsGenerating] = useState(false);
  const [oneTouchOpen, setOneTouchOpen] = useState(false);
  const [oneTouchBusy, setOneTouchBusy] = useState(false);
  const conceptMenu = useCreatorConceptMenu("craving_creator", user?.id);
  const [oneTouchLastRequest, setOneTouchLastRequest] = useState<{
    servings: number;
    cuisine: OneTouchCuisine;
    eatingStyle: OneTouchEatingStyle;
    cravingType?: OneTouchCravingType;
    cravingFeel?: OneTouchCravingFeel;
  } | null>(null);
  const [oneTouchDisplayedOptions, setOneTouchDisplayedOptions] = useState<MealData[] | null>(null);
  const [selectedConceptId, setSelectedConceptId] = useState<string | null>(null);
  const [verifiedSingleBatch, setVerifiedSingleBatch] = useState<string | null>(null);
  const optionNames = mealOptions.map((option) => String(option.name));
  const isCachedBatch = isCachedOneTouchBatch("craving_creator", optionNames);
  const selectedBatchNames = isCachedBatch ? null :
    cachedOneTouchNamesForMeal("craving_creator", visibleMeals[0]?.name);
  const cachedOneTouchNames = isCachedBatch ? optionNames : selectedBatchNames ?? [];
  const unverifiedOneTouchOptions = (!ONE_TOUCH_CREATE_ENABLED && (isCachedBatch || selectedBatchNames !== null)) ||
    (isCachedBatch && oneTouchDisplayedOptions !== mealOptions) ||
    (selectedBatchNames !== null && verifiedSingleBatch !== `${user?.id}:${JSON.stringify(selectedBatchNames)}`);
  useEffect(() => {
    if (!unverifiedOneTouchOptions) return;
    const controller = new AbortController();
    const discard = () => {
      clearOneTouchBatch("craving_creator");
      if (isCachedBatch) clearCravingOptionsCache();
      if (selectedBatchNames !== null) clearCravingCache();
      setOneTouchLastRequest(null);
      setOneTouchDisplayedOptions(null);
      setVerifiedSingleBatch(null);
      if (isCachedBatch) {
        setMealOptions([]);
        setSelectedMealId(null);
      }
      if (selectedBatchNames !== null) {
        setGeneratedMeals([]);
        setSelectedMealId(null);
      }
    };
    if (!ONE_TOUCH_CREATE_ENABLED) {
      discard();
      return;
    }
    if (!user?.id) return;
    restoreOneTouchBatch("craving_creator", user.id, cachedOneTouchNames, controller.signal)
      .then((restored) => {
        if (controller.signal.aborted) return;
        if (!restored) discard();
        else {
          setOneTouchLastRequest(restored);
          if (isCachedBatch) setOneTouchDisplayedOptions(mealOptions);
          else setVerifiedSingleBatch(`${user.id}:${JSON.stringify(cachedOneTouchNames)}`);
        }
      })
      .catch(() => { if (!controller.signal.aborted) discard(); });
    return () => controller.abort();
  }, [user?.id, mealOptions, visibleMeals[0]?.name, unverifiedOneTouchOptions]);

  // Safety override integration - always starts ON, auto-resets after generation
  const [safetyEnabled, setSafetyEnabled] = useState(true);

  // Flavor preference toggle - Personal = use user's palate, Neutral = for others
  const [flavorPersonal, setFlavorPersonal] = useState(true);
  const [keepItSimple, setKeepItSimple] = useState(false);
  const [cookMethod, setCookMethod] = useState("");

  const handleOneTouchCreate = async (request: {
    servings: number;
    cuisine: OneTouchCuisine;
    eatingStyle: OneTouchEatingStyle;
    cravingType?: OneTouchCravingType;
    cravingFeel?: OneTouchCravingFeel;
  }) => {
    setOneTouchOpen(false);
    setOneTouchBusy(true);
    setIsGenerating(true);
    try {
      const result = await requestCravingMenuMeals<MealData>({
        creator: "craving_creator",
        ...request,
      });
      const options = normalizeCreateDishOptions(
        result.meals.map((meal) => ({ ...meal, servings: meal.servings ?? request.servings })),
        String(Date.now()),
      );
      conceptMenu.clear();
      setServings(request.servings);
      setMealOptions(options);
      setSelectedMealId(null);
      setGeneratedMeals([]);
      setPreRefinedMealsByIndex({});
      setSelectedConceptId(null);
      setVerifiedSingleBatch(null);
      setOneTouchLastRequest(request);
      setOneTouchDisplayedOptions(options);
      if (options.length === 3) {
        saveOneTouchBatch(
          "craving_creator",
          user?.id,
          request,
          options.map((option) => String(option.name)),
          result.contextFingerprint,
        );
      } else {
        clearOneTouchBatch("craving_creator");
      }
      setOneTouchOpen(false);
    } catch (error: any) {
      toast({
        title: "Couldn't create your ideas",
        description: error?.message || "Please try again.",
        variant: "destructive",
      });
    } finally {
      setOneTouchBusy(false);
      setIsGenerating(false);
    }
  };

  const handleOneTouchChoose = async (conceptId: string) => {
    setIsPlatingMeal(true);
    try {
      const meal = await conceptMenu.choose<MealData>(conceptId);
      const completedMeal = { ...meal, servings: meal.servings ?? servings };
      setMealOptions([]);
      setSelectedMealId(null);
      setGeneratedMeals([completedMeal]);
      setSelectedConceptId(conceptId);
      announceChefStudioCompletion();
      setMealCardScrollTick((tick) => tick + 1);
      addRecentMeal(meal.name);
      saveCravingCache({
        generatedMeal: meal, craving: cravingInput, servings,
        mealType: "snacks", generatedAtISO: new Date().toISOString(),
      });
      // Show validated card immediately — hydrate image asynchronously in parallel
      hydrateImages([completedMeal], { initialGeneration: true });
    } catch (error: any) {
      toast({ title: "Couldn't complete this idea", description: error?.message || "Please try again.", variant: "destructive" });
    } finally {
      setIsPlatingMeal(false);
    }
  };
  // Generation mode is now auto-routed server-side based on the dish name.
  // Culinary-ratio-sensitive dishes (bread, cake, cheesecake, pasta, etc.) automatically
  // use the recipe engine; everything else uses the nutrition-first meal engine.
  // The user-facing toggle has been removed — MPM picks the right engine silently.

  // 🔐 SafetyGuard preflight system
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

  // 🥔 StarchGuard preflight system (Phase 3 Nutrition Budget Engine)
  const {
    alert: starchAlert,
    decision: starchDecision,
    checkStarch,
    clearAlert: clearStarchAlert,
    setDecision: setStarchDecision,
    isBlocked: starchBlocked,
  } = useStarchGuardPrecheck();

  // Track substituted terms for post-generation notice
  const [substitutedStarchTerms, setSubstitutedStarchTerms] = useState<
    string[]
  >([]);

  // 🔐 Pending request for SafetyGuard continuation bridge
  const [pendingGeneration, setPendingGeneration] = useState(false);

  // Handle safety override continuation - auto-generate when override token received
  const handleSafetyOverride = (enabled: boolean, token?: string) => {
    setSafetyEnabled(enabled);
    if (token) {
      setOverrideToken(token);
      clearSafetyAlert(); // Clear banner on successful override
      // Set pending flag - generation will auto-trigger
      setPendingGeneration(true);
    }
  };

  // Effect: Auto-generate when override token is set and generation is pending
  useEffect(() => {
    if (pendingGeneration && overrideToken && !isGenerating) {
      setPendingGeneration(false);
      handleGenerateMeal(true); // true = skip preflight (already have override)
    }
  }, [pendingGeneration, overrideToken, isGenerating]);

  // 🥔 Real-time Starch Guard check - triggers immediately as user types starchy ingredients
  useEffect(() => {
    if (cravingInput.trim().length >= 3 && starchDecision === "pending") {
      checkStarch(cravingInput);
    }
  }, [cravingInput, starchDecision, checkStarch]);

  const handleGenerateMeal = async (skipPreflight = false, dietAdaptOverride = false) => {
    const visibleCravingInput = await captureAuthoritativeTextValue(cravingInputRef.current, cravingInput, 300);
    if (visibleCravingInput !== cravingInput) setCravingInput(visibleCravingInput);
    const submittedCravingInput = visibleCravingInput.trim() || (cravingCategory ? "something delicious" : "");
    const userDietOverride = continueAnywayRef.current;
    continueAnywayRef.current = false;
    console.log("🔥 handleGenerateMeal called - craving:", submittedCravingInput);
    setDietAdaptedNotice(null);
    setDishFailureAlert({ show: false, message: "" });

    if (!submittedCravingInput.trim()) {
      console.log("❌ Empty craving input - showing toast");
      toast({
        title: "Missing Information",
        description: "Please describe your craving or choose a category first!",
        variant: "destructive",
      });
      return;
    }

    // 🔐 Preflight safety check - BEFORE starting progress bar
    if (!skipPreflight && !hasActiveOverride) {
      const isSafe = await checkSafety(submittedCravingInput, "craving-creator");
      if (!isSafe) {
        // Banner will show automatically via safetyAlert state
        return;
      }
    }

    // 🥔 Starch Guard preflight check - blocks if starchy + budget exhausted
    if (!skipPreflight && starchDecision !== "let_chef_pick") {
      const starchOk = checkStarch(submittedCravingInput);
      if (!starchOk) {
        // Intercept will show - user must choose before proceeding
        return;
      }
    }

    // 🥗 Diet Guard preflight check — advisory, fires at generate time (not on keystroke)
    if (!skipPreflight && activeDiet && !dietAdaptOverride) {
      const dietOk = checkDiet(submittedCravingInput);
      if (!dietOk) {
        // DietGuardIntercept will show inline — user chooses path
        return;
      }
    }

    // Track if Chef is substituting starches (for post-generation notice)
    const chefSubstituting =
      starchDecision === "let_chef_pick" && starchAlert.matchedTerms.length > 0;
    if (chefSubstituting) {
      setSubstitutedStarchTerms(starchAlert.matchedTerms);
    } else {
      setSubstitutedStarchTerms([]);
    }

    console.log("✅ Starting generation with:", {
      cravingInput: submittedCravingInput,
      servings,
      cravingCategory,
      safetyEnabled,
      hasOverrideToken: !!overrideToken,
    });
    setIsGenerating(true);
    startProgressTicker();

    try {
      const url = apiUrl("/api/meals/craving-creator");
      console.log("📡 Fetching:", url);
      const response = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          cravingInput: submittedCravingInput,
          cravingCategory: cravingCategory || undefined,
          dietaryRestrictions: dietOverrideEnabled && dietOverrideValue
            ? dietOverrideValue
            : dietaryRestrictions,
          // Explicit signal: this is a REPLACEMENT of the profile diet, not a merge.
          // The server uses this to prevent the profile's vegan/keto from conflicting
          // with the user's temporary builder selection.
          dietOverride: dietOverrideEnabled && dietOverrideValue ? dietOverrideValue : undefined,
          servings: servings,
          sweetenerPreferences,
          safetyMode: hasActiveOverride ? "CUSTOM_AUTHENTICATED" : "STRICT",
          overrideToken: hasActiveOverride ? overrideToken : undefined,
          skipPalate: !flavorPersonal,
          excludeMeals: getRecentMeals(),
          strictMode: keepItSimple,
          // generationMode intentionally omitted — server auto-detects based on dish name
          dietAdaptOverride,
          userDietOverride,
          cookMethod: cookMethod || undefined,
          ...(cuisineOverrideEnabled && cuisineOverrideValue ? { cultureOverride: cuisineOverrideValue } : {}),
          humanFoodCreator: "craving_creator",
        }),
      });

      const data = await response.json();

      // Check for safety blocks/ambiguous - show banner instead of error
      if (data.safetyBlocked || data.safetyAmbiguous) {
        stopProgressTicker();
        setIsGenerating(false);
        setSafetyAlert({
          show: true,
          result: data.safetyBlocked ? "BLOCKED" : "AMBIGUOUS",
          blockedTerms: data.blockedTerms || [],
          blockedCategories: [],
          ambiguousTerms: data.ambiguousTerms || [],
          message: data.error || "Safety alert detected",
          suggestion: data.suggestion,
        });
        return;
      }

      // Auto-reset safety state after generation attempt
      setSafetyEnabled(true);
      clearSafetyAlert();

      // ── Typed "unable to generate" response ───────────────────────────────
      // Server returns HTTP 422 + { status: "unable_to_generate", reasonCode,
      // message, suggestedActions } when the variety engine could not satisfy
      // the request. Show an actionable alert instead of a blank card or toast.
      if (data.status === "unable_to_generate") {
        stopProgressTicker();
        setIsGenerating(false);
        setDishFailureAlert({
          show: true,
          message: data.message || "We couldn't generate options for this request. Please try adjusting your description.",
          suggestedActions: Array.isArray(data.suggestedActions) ? data.suggestedActions : [],
        });
        return;
      }

      if (!response.ok) {
        stopProgressTicker();
        setIsGenerating(false);
        if (data.error === "ALLERGY_SAFETY_BLOCK") {
          throw new Error(`🚨 Safety Alert: ${data.message}`);
        }
        // 🩸 Clinical BGL block — server tried a low-carb reformulation and it
        // still exceeded the glucose-state carb ceiling. Show the plain-language
        // clinical explanation, not a generic error.
        if (data.clinicalBlock || data.error === "BGL_CLINICAL_BLOCK" || data.reasonCode === "bgl_carb_ceiling") {
          setDishFailureAlert({
            show: true,
            title: data.title || "Your blood glucose needs a different version",
            message: data.message || "Your current glucose setting requires a lower-carb meal, and we couldn't create a compliant version of this dish. You can try another craving, or update your glucose information if your reading has changed.",
            suggestedActions: Array.isArray(data.suggestedActions) ? data.suggestedActions : [],
          });
          return;
        }
        if (data.dishIdentityFailure) {
          setDishFailureAlert({
            show: true,
            message: data.message || "This dish can't be made compliant with your current settings. Try adjusting your request or safety settings.",
          });
          return;
        }
        if (data.error === "AVOIDANCE_VIOLATION_ALL_OPTIONS") {
          toast({
            title: "No compliant options found",
            description: data.message || "All generated options conflicted with your dietary protocol. Please try a different dish or adjust your craving description.",
            variant: "destructive",
            duration: 10000,
          });
          return;
        }
        if (data.reasonCode === "constraint_conflict") {
          toast({
            title: "No options fit your current plan",
            description: data.message || "Your health protocol eliminated all generated options. Try a lower-carb dish, or adjust your glucose settings.",
            duration: 8000,
          });
          return;
        }
        throw new Error(data.message || "Failed to generate meal");
      }

      // Guard: if meals array is empty despite a 200 response, treat as generation failure
      if (data.meals && Array.isArray(data.meals) && data.meals.length === 0) {
        stopProgressTicker();
        setIsGenerating(false);
        setDishFailureAlert({
          show: true,
          message: "No options were returned for this request. Try rephrasing your craving or adjusting your dietary settings.",
          suggestedActions: ["Try a different description", "Simplify your request", "Check your dietary restrictions"],
        });
        return;
      }
      // 🎲 Multi-option response from variety engine — show selection panel
      if (data.meals && Array.isArray(data.meals) && data.meals.length > 0) {
        stopProgressTicker();
        setIsGenerating(false);
        const userDiet = normalizeDiet(user?.dietaryRestrictions);
        if (data.dietAdapted) {
          setDietAdaptedNotice(data.dietNotice || `Adapted for your ${userDiet} diet.`);
          clearDietAlert();
        }
        const options = normalizeCreateDishOptions(
          (data.meals as MealData[]).map((meal) => ({ ...meal, servings: meal.servings ?? servings })),
          String(Date.now()),
        );
        conceptMenu.clear();
        clearOneTouchBatch("craving_creator");
        setOneTouchLastRequest(null);
        setOneTouchDisplayedOptions(null);
        setVerifiedSingleBatch(null);
        setSelectedConceptId(null);
        setMealOptions(options);
        setSelectedMealId(null);
        setGeneratedMeals([]);
        setPreRefinedMealsByIndex({});
        return;
      }

      const meal = data.meal || data; // Handle single-meal fallback

      // 🥗 Scenario A: server already flagged diet adaptation — accept the meal, show soft notice
      const userDiet = normalizeDiet(user?.dietaryRestrictions);
      if (data.dietAdapted) {
        setDietAdaptedNotice(data.dietNotice || `Adapted for your ${userDiet} diet.`);
        clearDietAlert();
      } else if (!skipPreflight && activeDiet && !mealMatchesDiet(userDiet, meal)) {
        // 🥗 Scenario B fallback — only fires on initial generate, not on "let chef adapt" retry
        stopProgressTicker();
        setIsGenerating(false);
        triggerDietAlert([], `This meal may not fully match your ${userDiet} diet.`);
        return;
      }

      stopProgressTicker();
      setGeneratedMeals([{ ...meal, servings: meal.servings ?? servings }]);
      announceChefStudioCompletion();
      hydrateImages([meal], { initialGeneration: true });

      // Immediately cache the new meal so it survives navigation/refresh
      saveCravingCache({
        generatedMeal: meal,
        craving: submittedCravingInput,
        servings: servings, // Use actual serving size from state
        mealType: "snacks",
        generatedAtISO: new Date().toISOString(),
      });

      toast({
        title: "✨ Meal Created!",
        description: `${meal.name} is ready for you.`,
      });

      // Emit generated event after successful meal creation
      setTimeout(() => {
        const event = new CustomEvent("walkthrough:event", {
          detail: { testId: "cravingcreator-generated", event: "done" },
        });
        window.dispatchEvent(event);
      }, 500);
    } catch (error: any) {
      stopProgressTicker();
      const errorMsg = error.message || "";
      if (isAllergyRelatedError(errorMsg)) {
        toast({
          title: "⚠️ ALLERGY ALERT",
          description: formatAllergyAlertDescription(errorMsg),
          variant: "warning",
          duration: 10000,
        });
      } else {
        toast({
          title: "Couldn't generate meal",
          description: errorMsg || "Something went wrong. Please try again.",
          variant: "destructive",
        });
      }
    } finally {
      setIsGenerating(false);
    }
  };

  const clearCategory = () => {
    setCravingCategory("");
    toast({
      title: "Category cleared",
      description: "No craving category selected.",
    });
  };

  // Timezone-safe date helper
  function todayLocalISO() {
    const d = new Date();
    d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
    return d.toISOString().slice(0, 10); // YYYY-MM-DD
  }

  // Add meal to plan using replacement context
  async function addMealToPlan(meal: any) {
    if (!replaceCtx) return;

    const { useWeeklyPlan } = await import("@/hooks/useWeeklyPlan");
    const { clearReplaceCtx } = await import("@/lib/replacementContext");
    const { replaceOne } = useWeeklyPlan(userId, replaceCtx.weekKey);

    // Create meal object compatible with Weekly Plan
    const planMeal = {
      id: replaceCtx.mealId, // Use the original meal ID to replace it
      name: meal.name,
      mealType: replaceCtx.mealType,
      dayIndex: replaceCtx.dayIndex,
      weekKey: replaceCtx.weekKey,
      calories: meal.calories || 0,
      protein: meal.protein || 0,
      carbs: meal.carbs || 0,
      fat: meal.fat || 0,
      badges: meal.medicalBadges?.map((b: any) => b.condition) || [],
      ingredients: meal.ingredients || [],
      instructions:
        typeof meal.instructions === "string"
          ? [meal.instructions]
          : meal.instructions || [],
      source: "craving",
    };

    // Replace the meal
    replaceOne(replaceCtx.mealId, planMeal);

    // Clear replacement context
    clearReplaceCtx();

    toast({
      title: "✅ Meal Added to Plan!",
      description: `${meal.name} has been added to your weekly meal plan.`,
    });

    // Emit added event after successful add to plan
    setTimeout(() => {
      const event = new CustomEvent("walkthrough:event", {
        detail: { testId: "cravingcreator-added", event: "done" },
      });
      window.dispatchEvent(event);
    }, 300);

    // Navigate back to Weekly Meal Board
    setLocation("/weekly-meal-board");
  }

  return (
    <PhaseGate phase="PHASE_1_CORE" feature="craving-creator">
      <motion.div
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.6 }}
        className="min-h-screen pb-safe-nav"
        style={{
          backgroundImage: "linear-gradient(rgba(0,0,0,0.44), rgba(0,0,0,0.40)), url('/images/craving-creator-bg.jpg')",
          backgroundSize: "cover",
          backgroundPosition: "center 30%",
        }}
      >
        {/* Universal Safe-Area Header */}
        <MobileHeaderGuard>
        <div
          className="fixed top-0 left-0 right-0 z-50 bg-black/30 backdrop-blur-lg border-b border-white/10"
          style={{ paddingTop: "env(safe-area-inset-top, 0px)" }}
        >
          <div className="px-4 py-3 flex items-center gap-2 flex-nowrap overflow-hidden">
            {/* Title */}
            <h1 className="text-lg font-bold text-white truncate min-w-0">
              {t("heading")}
            </h1>

            <div className="flex-grow" />
          </div>
        </div>
        </MobileHeaderGuard>

        {/* Main Content */}
        <div
          className={`max-w-2xl mx-auto px-4 ${visibleMeals.length > 0 ? "pb-32" : "pb-8"}`}
          style={{ paddingTop: "calc(env(safe-area-inset-top, 0px) + 6rem)" }}
        >
          {isDesktop && (
            <button
              onClick={() => setLocation("/craving-creator-landing")}
              aria-label={navigationLabel("Back to Craving Creator Hub")}
              className="flex items-center gap-2 text-orange-400 hover:text-orange-300 mb-6 transition-colors"
            >
              <ArrowLeft className="h-4 w-4" />
              <span className="text-sm font-medium"><BackNavigationLabel label="Craving Creator Hub" /></span>
            </button>
          )}
          {!isDesktop && (
            <button
              onClick={() => setLocation("/craving-creator-landing")}
              aria-label={navigationLabel("Back to Craving Creator Hub")}
              className="flex items-center gap-1.5 text-orange-400 hover:text-orange-300 mb-4 transition-colors"
            >
              <ArrowLeft className="h-4 w-4" />
              <span className="text-sm font-medium"><BackNavigationLabel /></span>
            </button>
          )}
          <div className="flex items-center justify-between mb-4">
            {/* Spacer for layout */}

            {replaceId && (
              <GlassButton
                onClick={() => {
                  setLocation("/emotion-ai");
                  localStorage.removeItem("replacingMeal");
                }}
                className="bg-black/10 backdrop-blur-none text-gray-700 border-white/30 hover:bg-white"
              >
                <BackNavigationLabel label="Return to Meal Hub Now" />
              </GlassButton>
            )}
          </div>

          {/* Server-resolved protocol indicator — shows when GLP-1 or Performance overlay is active */}
          <ProtocolStatusBadge className="mb-4" />

          {/* Create with Chef Entry Point — Studio hidden */}
          <div className="relative mb-6 hidden">
            <div
              className="pointer-events-none absolute -inset-1 rounded-xl blur-md opacity-50"
              style={{
                background:
                  "radial-gradient(120% 120% at 50% 0%, rgba(251,146,60,0.5), rgba(239,68,68,0.25), rgba(0,0,0,0))",
              }}
            />
            <Card
              className="relative cursor-pointer transition-all duration-300 hover:scale-[1.02] active:scale-95 bg-gradient-to-r from-black via-orange-950/40 to-black backdrop-blur-lg border border-orange-400/30 rounded-xl shadow-md overflow-hidden hover:shadow-[0_0_30px_rgba(251,146,60,0.4)] hover:border-orange-500/50"
              data-testid="cravingcreator-chef-studio"
              onClick={() => setLocation("/craving-studio")}
            >
              <div className="absolute top-1.5 right-1.5 inline-flex items-center gap-1.5 px-2 py-1 bg-gradient-to-r from-black via-orange-600 to-black rounded-full border border-orange-400/30 shadow-lg z-10">
                <div className="w-1.5 h-1.5 bg-orange-400 rounded-full animate-pulse" />
                <span className="text-white font-semibold text-[8px] tracking-wide">
                  Powered by Emotion AI™
                </span>
              </div>
              <CardContent className="p-3">
                <div className="flex flex-col gap-1">
                  <div className="flex items-center gap-2">
                    <Brain className="h-4 w-4 flex-shrink-0 text-orange-500" />
                    <h3 className="text-sm font-semibold text-white">
                      {translateHeading("Chef's Craving Studio")}
                    </h3>
                  </div>
                  <p className="text-xs text-white/80 ml-6">
                    Step-by-step guided craving creation with Chef assistance
                  </p>
                </div>
              </CardContent>
            </Card>
          </div>

          {isDeclinedMeal && (
            <Card className="mb-6 w-full max-w-xl mx-auto bg-black/20 backdrop-blur-lg border border-white/20 shadow-lg">
              <CardContent className="p-4">
                <div className="flex items-center gap-3">
                  <div className="flex-shrink-0 w-10 h-10 bg-white/20 rounded-full flex items-center justify-center">
                    <Target className="w-5 h-5 text-yellow-700" />
                  </div>
                  <div>
                    <h3 className="font-semibold text-yellow-800">
                      {translateHeading("Replacing Declined Meal")}
                    </h3>
                    <p className="text-sm text-yellow-700">
                      You declined "<strong>{declinedMealName}</strong>" on{" "}
                      {declinedMealDate}.
                      <br />
                      Your new creation will be automatically logged in your
                      food log.
                    </p>
                  </div>
                </div>
              </CardContent>
            </Card>
          )}

          {/* Create Craving Form */}
          <div className="w-full max-w-4xl mx-auto">
            <div>
              <Card className="shadow-2xl bg-black/10 backdrop-blur-lg border border-white/20 w-full max-w-xl mx-auto">
                <CardHeader className="pb-3">
                  <CardTitle className="flex items-center gap-2 text-xl text-white">
                    {t("quickCreate")}
                    <div className="flex-grow" />
                    <HowThisWorksLink
                      featureKey="cravingCreator"
                      label="How It Works"
                    />
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-3">
                  {ONE_TOUCH_CREATE_ENABLED && (
                    <div>
                      {oneTouchBusy ? (
                        <MealGenerationProgress active context="snack" mode="options" />
                      ) : (
                        <GlassButton
                          type="button"
                          data-testid="cravingcreator-one-touch-button"
                          onClick={() => setOneTouchOpen(true)}
                          disabled={isGenerating}
                          className="w-full border border-orange-300/30 bg-orange-600/20 text-orange-100"
                        >
                          ✨ Craving Menu
                        </GlassButton>
                      )}
                    </div>
                  )}
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="block text-md font-medium text-white">
                        {t("cravingLabel")}
                      </label>
                    </div>
                    <div className="relative">
                      <textarea
                        ref={cravingInputRef}
                        data-testid="cravingcreator-input-box"
                        data-wt="cc-description-input"
                        value={cravingInput}
                        onChange={(e) => { commitTextInputValue(e, setCravingInput, 300); if (dishFailureAlert.show) setDishFailureAlert({ show: false, message: "" }); }}
                        onInput={(e) => { commitTextInputValue(e, setCravingInput, 300); if (dishFailureAlert.show) setDishFailureAlert({ show: false, message: "" }); }}
                        onCompositionEnd={(e) => { commitTextInputValue(e, setCravingInput, 300); if (dishFailureAlert.show) setDishFailureAlert({ show: false, message: "" }); }}
                        placeholder="e.g., I want something creamy chocolate with peanut butter swirl and crunchy topping - BE SPECIFIC and describe what you crave!"
                        className="w-full px-3 py-2 pr-10 bg-black text-white placeholder:text-white/50 border border-white/30 rounded-lg h-20 resize-none text-sm"
                        maxLength={300}
                      />
                      {cravingInput && (
                        <TrashButton
                          onClick={() => setCravingInput("")}
                          size="sm"
                          ariaLabel="Clear craving input"
                          title="Clear craving input"
                          className="absolute top-2 right-2"
                          data-testid="button-clear-craving"
                        />
                      )}
                    </div>
                    <div className="mt-2 flex flex-wrap items-start justify-between gap-x-4 gap-y-2" data-testid="creator-input-actions">
                    <VoiceInputButton
                      value={cravingInput}
                      onChange={(value) => {
                        setCravingInput(value);
                        if (dishFailureAlert.show) {
                          setDishFailureAlert({ show: false, message: "" });
                        }
                      }}
                      mode="append"
                      separator=" "
                      maxLength={300}
                      label="Add craving description by voice"
                      className="max-w-full items-start"
                    />
                    {import.meta.env.DEV && (
                      <PillButton
                        type="button"
                        data-testid="craving-surprise-me"
                        active={cravingCategory === "surprise"}
                        variant="emerald"
                        aria-pressed={cravingCategory === "surprise"}
                        onClick={() => setCravingCategory("surprise")}
                        disabled={isGenerating || safetyChecking}
                        className="ml-auto shrink-0"
                      >
                        Surprise Me
                      </PillButton>
                    )}
                    </div>
                    <p className="text-md text-white mt-1 text-center">
                      Use keyboard or voice texting for input.
                    </p>
                    <p className="text-xs text-white/70 mt-1 text-right">
                      {cravingInput.length}/300
                    </p>
                  </div>

                  <DietCuisineControlRow
                    savedCuisine={user?.cuisinePreference}
                    dietOverrideEnabled={dietOverrideEnabled}
                    dietOverrideValue={dietOverrideValue}
                    onDietToggle={setDietOverrideEnabled}
                    onDietChange={setDietOverrideValue}
                    dietOptions={[
                      ...CREATOR_DIET_OPTIONS,
                      ...CRAVING_EXTRA_DIET_OPTIONS.filter(extra => !CREATOR_DIET_OPTIONS.some(option => option.value === extra.value)),
                    ]}
                    cuisineOverrideEnabled={cuisineOverrideEnabled}
                    cuisineOverrideValue={cuisineOverrideValue}
                    onCuisineToggle={setCuisineOverrideEnabled}
                    onCuisineChange={setCuisineOverrideValue}
                  />

                  <div>
                    <label className="block text-sm font-medium text-white mb-2">
                      Cooking method <span className="text-white/40 font-normal">(optional)</span>
                    </label>
                    <div className="flex flex-wrap items-end gap-x-3 gap-y-3">
                      {[
                        { label: "Stovetop", emoji: "🍳" },
                        { label: "Oven", emoji: "🔥" },
                        { label: "Air Fryer", emoji: "💨" },
                        { label: "Grill", emoji: "🥩" },
                        { label: "Slow Cooker", emoji: "🫕" },
                        { label: "No-Cook", emoji: "🥗" },
                      ].map(({ label, emoji }) => (
                        <IconPillOption
                          key={label}
                          icon={emoji}
                          label={label}
                          active={cookMethod === label}
                          onClick={() => setCookMethod(cookMethod === label ? "" : label)}
                        />
                      ))}
                    </div>
                  </div>

                  {/* Optional food family; dietary choices remain in the top control. */}
                  <div>
                    <label id="craving-category-label" className="block text-md mb-1 text-white">
                      Craving Category (Optional)
                    </label>

                    <div className="flex items-center gap-2">
                      <Select
                        data-wt="cc-craving-category"
                        value={cravingCategory || "__none__"}
                        onValueChange={(v) =>
                          setCravingCategory(v === "__none__" ? "" : v)
                        }
                      >
                        <SelectTrigger data-testid="craving-category-selector" aria-labelledby="craving-category-label" className="w-full text-sm bg-black text-white border-white/30">
                          <SelectValue placeholder="No category selected" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="__none__">
                            No category selected
                          </SelectItem>
                          {CRAVING_CATEGORIES.map(category => (
                            <SelectItem key={category.value} value={category.value}>{category.label}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>

                      <GlassButton
                        data-wt="cc-clear-category-button"
                        onClick={clearCategory}
                        disabled={!cravingCategory}
                        className="shrink-0 px-3 py-1 text-sm"
                        title="Clear craving category"
                      >
                        Clear
                      </GlassButton>
                    </div>
                  </div>

                  {/* NEW: Serving Size Dropdown */}
                  <div>
                    <label className="block text-md font-medium mb-1 text-white">
                      {t("servingsLabel")}
                    </label>
                    <Select
                      data-wt="cc-servings-selector"
                      value={servings.toString()}
                      onValueChange={(v) => setServings(parseInt(v))}
                    >
                      <SelectTrigger className="w-full text-sm bg-black text-white border-white/30">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="1">{t("serving1")}</SelectItem>
                        <SelectItem value="2">{t("servingN", { count: 2 })}</SelectItem>
                        <SelectItem value="3">{t("servingN", { count: 3 })}</SelectItem>
                        <SelectItem value="4">{t("servingN", { count: 4 })}</SelectItem>
                        <SelectItem value="5">{t("servingN", { count: 5 })}</SelectItem>
                        <SelectItem value="6">{t("servingN", { count: 6 })}</SelectItem>
                        <SelectItem value="7">{t("servingN", { count: 7 })}</SelectItem>
                        <SelectItem value="8">{t("servingN", { count: 8 })}</SelectItem>
                        <SelectItem value="9">{t("servingN", { count: 9 })}</SelectItem>
                        <SelectItem value="10">{t("servingN", { count: 10 })}</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>

                  {!(dietOverrideEnabled && dietOverrideValue) && (
                    <div>
                      <label className="block text-md font-medium mb-1 text-white">
                        Custom Dietary Restrictions
                      </label>
                      <textarea
                        data-wt="cc-custom-restrictions"
                        value={dietaryRestrictions}
                        onChange={(e) => setDietaryRestrictions(e.target.value)}
                        placeholder="e.g., no nuts, low sodium, diabetic-friendly..."
                        className="w-full px-3 py-2 bg-black text-white placeholder:text-white/50 border border-white/30 rounded-lg h-16 resize-none text-md"
                        maxLength={250}
                      />
                      <p className="text-xs text-white/70 mt-1 text-right">
                        {dietaryRestrictions.length}/250
                      </p>
                    </div>
                  )}

                  {!replaceId && (
                    <p className="text-white/80 text-sm mt-2 text-center"></p>
                  )}

                  {/* SafetyGuard Preflight Banner */}
                  <SafetyGuardBanner
                    alert={safetyAlert}
                    mealRequest={cravingInput}
                    onDismiss={clearSafetyAlert}
                    onOverrideSuccess={(token) =>
                      handleSafetyOverride(false, token)
                    }
                  />

                  {/* StarchGuard Intercept (Phase 3 Nutrition Budget Engine) */}
                  <StarchGuardIntercept
                    alert={starchAlert}
                    onDecision={(decision) => {
                      if (decision === "order_something_else") {
                        clearStarchAlert();
                        setCravingInput("");
                        toast({
                          title: "Try a different ingredient",
                          description:
                            "Choose something without starches like meat, fish, or veggies.",
                          duration: 4000,
                        });
                      } else if (decision === "let_chef_pick") {
                        setStarchDecision(decision);
                        handleGenerateMeal(true);
                      }
                    }}
                    className="mt-3"
                  />

                  {/* DietGuard Intercept — advisory panel, fires at generate time */}
                  <DietGuardIntercept
                    alert={dietAlert}
                    onDecision={(decision) => {
                      if (decision === "pick_something_else") {
                        clearDietAlert();
                        setGeneratedMeals([]);
                        setMealOptions([]);
                        clearCravingOptionsCache();
                        setCravingInput("");
                      } else if (decision === "let_chef_adapt") {
                        setDietDecision("let_chef_adapt");
                        clearDietAlert();
                        handleGenerateMeal(true, true);
                      } else if (decision === "continue_anyway") {
                        continueAnywayRef.current = true;
                        clearDietAlert();
                        handleGenerateMeal(true);
                      }
                    }}
                    className="mt-3"
                  />

                  {/* Meal Safety Section */}
                  <div className="mt-4 py-2 px-3 bg-black/30 rounded-lg border border-white/10 space-y-2">
                    <MealSafetyHeading />
                    <SafetyGuardToggle
                      safetyEnabled={safetyEnabled}
                      onSafetyChange={handleSafetyOverride}
                      disabled={isGenerating || safetyChecking}
                    />
                    <GlucoseGuardToggle
                      disabled={isGenerating || safetyChecking}
                    />
                  </div>

                  {/* Flavor Preference Section */}
                  <div className="mt-2 py-2 px-3 bg-black/30 rounded-lg border border-white/10">
                    <span className="text-xs text-white/60 block mb-2">
                      Flavor Preference
                    </span>
                    <FlavorToggle
                      flavorPersonal={flavorPersonal}
                      onFlavorChange={setFlavorPersonal}
                      disabled={isGenerating}
                    />
                    <p className="text-xs text-white/40 mt-1">
                      {flavorPersonal
                        ? "Using your palate preferences"
                        : "Neutral seasoning for others"}
                    </p>
                  </div>

                  {/* Keep It Simple Section */}
                  <div className="mt-2 py-2 px-3 bg-black/30 rounded-lg border border-white/10">
                    <span className="text-xs text-white/60 block mb-2">
                      Ingredient Control
                    </span>
                    <KeepItSimpleToggle
                      keepItSimple={keepItSimple}
                      onToggle={setKeepItSimple}
                      disabled={isGenerating}
                    />
                    <p className="text-xs text-white/40 mt-1">
                      {keepItSimple
                        ? "AI will use only what you listed — nothing added"
                        : "AI may add complementary ingredients"}
                    </p>
                  </div>

                  {isGenerating ? (oneTouchBusy ? null : (
                    <div className="max-w-md mx-auto mb-4 flex justify-center">
                      <MealGenerationProgress
                        active={isGenerating}
                        context="general"
                        mode="options"
                      />
                    </div>
                  )) : (
                    <>
                      <GlassButton
                        data-testid="cravingcreator-create-button"
                        data-wt="cc-generate-button"
                        onClick={() => handleGenerateMeal()}
                        disabled={isGenerating || safetyChecking || starchBlocked}
                        className="w-full bg-lime-600 overflow-hidden text-ellipsis whitespace-nowrap flex items-center justify-center gap-2"
                      >
                        {safetyChecking
                          ? t("checkingSafety")
                          : t("createBtn")}
                      </GlassButton>
                    </>
                  )}

                  {/* Dish Identity Failure — persistent inline alert */}
                  {dishFailureAlert.show && (
                    <div className="mt-3 rounded-lg border border-orange-500/40 bg-orange-950/50 px-4 py-3 flex flex-col gap-2">
                      <div className="flex items-start gap-2">
                        <span className="text-orange-400 mt-0.5 shrink-0">⚠️</span>
                        <div className="flex flex-col gap-1">
                          {dishFailureAlert.title && (
                            <p className="text-sm font-semibold text-orange-100 leading-snug">
                              {dishFailureAlert.title}
                            </p>
                          )}
                          <p className="text-sm text-orange-200 leading-snug">
                            {dishFailureAlert.message}
                          </p>
                        </div>
                      </div>
                      {dishFailureAlert.suggestedActions && dishFailureAlert.suggestedActions.length > 0 && (
                        <ul className="pl-1 space-y-1">
                          {dishFailureAlert.suggestedActions.map((action, i) => (
                            <li key={i} className="flex items-start gap-1.5 text-xs text-orange-100/80">
                              <span className="shrink-0 mt-px text-orange-400">→</span>
                              {action}
                            </li>
                          ))}
                        </ul>
                      )}
                      <div className="flex gap-2">
                        <button
                          onClick={() => handleGenerateMeal()}
                          disabled={isGenerating}
                          className="flex-1 py-1.5 rounded-md bg-orange-600 hover:bg-orange-500 text-white text-xs font-semibold transition-colors flex items-center justify-center gap-1.5"
                        >
                          <RotateCcw className="h-3 w-3" />
                          Try Again
                        </button>
                        <button
                          onClick={() => setDishFailureAlert({ show: false, message: "" })}
                          className="px-3 py-1.5 rounded-md bg-white/10 hover:bg-white/20 text-white/70 text-xs transition-colors"
                        >
                          Dismiss
                        </button>
                      </div>
                    </div>
                  )}
                </CardContent>
              </Card>
            </div>
          </div>

          {/* 🎲 Variety Engine: Meal Options Panel */}
          {conceptMenu.restoring && !oneTouchBusy && !isPlatingMeal && selectedMealId === null && generatedMeals.length === 0 && (
            <CreatorMenuRestorationProgress />
          )}
          {oneTouchBusy && (
            <div className="mt-8 flex justify-center py-10" role="status" aria-label="Creating your Craving Menu">
              <MealGenerationProgress active context="snack" mode="options" />
            </div>
          )}
          {isPlatingMeal && (
            <div className="mt-8 flex justify-center py-10">
              <MealGenerationProgress
                active={isPlatingMeal}
                context="general"
                mode="single"
              />
            </div>
          )}
          {/* Initial picker — only shown before a meal has been selected */}
          {!conceptMenu.restoring && !unverifiedOneTouchOptions && !oneTouchBusy && !isPlatingMeal && conceptMenu.concepts.length === 0 && mealOptions.length > 0 && selectedMealId === null && generatedMeals.length === 0 && (
            <div className="mt-8 space-y-4" ref={mealOptionsRef}>
              <div className="flex items-center gap-3 mb-2">
                <Sparkles className="h-5 w-5 text-orange-400" />
                <h3 className="text-lg font-bold text-white">{translateHeading("Pick your favorite")}</h3>
                <span className="text-sm text-white/60">{mealOptions.length} options created for you</span>
              </div>
              {mealOptions.map((option) => (
                <Card key={option.id} className="bg-black/40 backdrop-blur-lg border border-orange-400/20 shadow-xl rounded-2xl">
                  <CardContent className="p-5">
                    <div className="flex items-start justify-between gap-4">
                      <div className="flex-1 min-w-0">
                        <h4 className="text-white font-bold text-base mb-1 truncate">{option.name}</h4>
                        <p className="text-white/70 text-sm mb-2 line-clamp-2">{option.description}</p>
                        <div className="flex flex-wrap items-center gap-1.5 mb-2">
                          <MealClassificationPill dietClassification={option.dietClassification ?? null} />
                          <KosherProTip dietClassification={option.dietClassification ?? null} isAdapted={false} />
                        </div>
                        <div className="flex gap-4 text-xs text-white/60 flex-wrap">
                          <span>{option.nutrition?.calories ?? option.calories ?? "—"} cal</span>
                          <span>{option.nutrition?.protein ?? option.protein ?? "—"}g protein</span>
                          <span>{option.nutrition?.fat ?? option.fat ?? "—"}g fat</span>
                          {option.cookingTime && <span>{option.cookingTime}</span>}
                        </div>
                      </div>
                      <button
                        onClick={() => handleSelectMeal(option.id)}
                        className="shrink-0 bg-lime-600 active:scale-95 text-white text-sm font-semibold px-4 py-2 rounded-xl transition-all"
                      >
                        Pick This
                      </button>
                    </div>
                  </CardContent>
                </Card>
              ))}
              {ONE_TOUCH_CREATE_ENABLED && oneTouchLastRequest && oneTouchDisplayedOptions === mealOptions && (
                <button
                  type="button"
                  disabled={oneTouchBusy}
                  onClick={() => void handleOneTouchCreate(oneTouchLastRequest)}
                  className="w-full min-h-11 rounded-xl border border-orange-400/40 bg-orange-400/10 px-4 text-sm font-bold text-orange-100 disabled:opacity-50"
                >
                  {oneTouchBusy ? "Creating more ideas…" : "Try 3 More"}
                </button>
              )}
              <button
                onClick={() => {
                  setMealOptions([]);
                  setSelectedMealId(null);
                  clearCravingOptionsCache();
                  clearOneTouchBatch("craving_creator");
                  setOneTouchLastRequest(null);
                  setOneTouchDisplayedOptions(null);
                  setCravingInput("");
                }}
                className="w-full text-sm text-white/50 hover:text-white/80 py-2 transition-colors"
              >
                Start over with a different craving
              </button>
            </div>
          )}

          {!unverifiedOneTouchOptions && visibleMeals.length > 0 && (
            <div
              ref={mealCardRef}
              style={{ scrollMarginTop: "calc(env(safe-area-inset-top, 0px) + 4.5rem)" }}
              className="mt-8 space-y-6"
            >
              {visibleMeals.map((meal, index) => (
                <div key={meal.id || index}>
                  <Card
                    data-testid="cravingcreator-results"
                    data-wt="cc-meal-card"
                    className="bg-black/40 backdrop-blur-lg border border-orange-400/20 shadow-xl rounded-2xl"
                  >
                    <CardContent className="p-6">
                      <DiabetesProtocolIndicator memory={meal.diabeticMemory} />
                      <div className="mb-4">
                        <div className="flex items-center gap-2 mb-2">
                          <Sparkles className="h-5 w-5 text-orange-400 shrink-0" />
                          <h3 className="text-xl font-bold text-white truncate leading-tight">
                            {meal.name}
                          </h3>
                        </div>
                        <div className="flex items-center justify-between">
                          <FavoriteButton
                            title={meal.name}
                            sourceType="craving-creator"
                            mealData={{ ...meal, servings: meal.servings ?? servings }}
                          />
                          <button
                            onClick={() => {
                              setGeneratedMeals([]);
                              setSelectedMealId(null);
                              clearCravingCache();
                              setMealOptions([]);
                              clearCravingOptionsCache();
                              clearOneTouchBatch("craving_creator");
                              setOneTouchLastRequest(null);
                              setOneTouchDisplayedOptions(null);
                              setCravingInput("");
                              setSubstitutedStarchTerms([]);
                              clearStarchAlert();
                            }}
                            className="text-sm text-white/70 bg-white/10 px-3 py-1 rounded-lg transition-colors active:scale-[0.98]"
                            data-testid="button-create-new"
                          >
                            Create New
                          </button>
                        </div>
                        {/* Refine Meal button */}
                        <button
                          onClick={() => setRefineIndex(index)}
                          className="mt-2 w-full flex items-center justify-center gap-2 rounded-xl border border-violet-500/40 bg-violet-950/30 py-2.5 text-sm font-semibold text-violet-300 active:bg-violet-900/40 transition-colors"
                        >
                          <Wand2 className="h-4 w-4" />
                          Refine Meal
                        </button>
                        {/* Undo refinement banner */}
                        {preRefinedMealsByIndex[index] && (
                          <div className="mt-2 flex items-center justify-between gap-2 rounded-lg bg-violet-950/40 border border-violet-500/30 px-3 py-2 text-xs">
                            <span className="flex items-center gap-1.5 text-violet-300">
                              <Wand2 className="h-3 w-3 shrink-0" />
                              Showing refined version
                            </span>
                            <button
                              className="flex items-center gap-1 text-violet-400 font-medium active:opacity-70"
                              onClick={() => {
                                const orig = preRefinedMealsByIndex[index];
                                updateVisibleMeal(meal.id, () => orig);
                                setPreRefinedMealsByIndex((prev) => {
                                  const next = { ...prev };
                                  delete next[index];
                                  return next;
                                });
                              }}
                            >
                              <RotateCcw className="h-3 w-3" />
                              Restore original
                            </button>
                          </div>
                        )}
                      </div>

                      {/* Starch Substitution Notice (when Chef picked alternatives) */}
                      {substitutedStarchTerms.length > 0 && (
                        <StarchSubstitutionNotice
                          originalTerms={substitutedStarchTerms}
                          className="mb-4"
                        />
                      )}

                      <div className="flex flex-wrap items-center gap-2 mb-3">
                        <DietStyleBadge />
                        <MealClassificationPill dietClassification={meal.dietClassification} />
                        {dietAdaptedNotice && (
                          <DietAdaptedNotice
                            diet={normalizeDiet(user?.dietaryRestrictions)}
                          />
                        )}
                        <KosherProTip
                          dietClassification={meal.dietClassification}
                          isAdapted={!!dietAdaptedNotice}
                        />
                      </div>

                      <p className="text-white/90 mb-4">{meal.description}</p>

                      {(meal.imageUrl || loadingImages[meal.id] || loadingOptionImages[meal.id]) ? (
                        <MealImageSlot
                          imageUrl={meal.imageUrl}
                          mealName={meal.name}
                          ingredients={meal.ingredients}
                          sourceType="meal"
                          isLoading={!!(loadingImages[meal.id] || loadingOptionImages[meal.id])}
                        />
                      ) : (
                        <div className="mb-6 p-4 rounded-xl bg-black/40 border border-orange-400/30 text-center">
                          <p className="text-white/70 text-sm mb-3">
                            This result was saved in an older session before images were stored. Generate a fresh meal to get your image.
                          </p>
                          <button
                            onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
                            className="px-4 py-2 rounded-full bg-orange-600 text-white text-sm font-medium"
                          >
                            Scroll up to regenerate
                          </button>
                        </div>
                      )}

                      {/* Serving Size Display - ALWAYS SHOW */}
                      <div className="mb-4 p-3 bg-black/40 backdrop-blur-md border border-white/20 rounded-lg">
                        <div className="flex items-center gap-2 text-sm text-white">
                          <Users className="h-4 w-4" />
                          <span className="font-medium">
                            Serving Size:
                          </span>{" "}
                          {meal.servingSize || "1 serving"}
                        </div>
                      </div>

                      <ServingInstructionsBlock
                        servings={servings}
                        mealName={meal.name}
                        description={meal.description}
                      />

                      {/* Per-Serving Info for Multiple Servings */}
                      {servings > 1 && (
                        <div className="mb-3 p-2 bg-black/40 backdrop-blur-md rounded-lg border border-white/20">
                          <div className="text-xs text-white text-center">
                            <strong>
                              Recipe makes {meal.servings ?? servings} servings. Nutrition below is for one serving.
                            </strong>
                            <br />
                            Per serving:{" "}
                            {Math.round(
                              (meal.nutrition?.calories || meal.calories || 0) /
                                servings,
                            )}{" "}
                            cal |{" "}
                            {Math.round(
                              (meal.nutrition?.protein || meal.protein || 0) /
                                servings,
                            )}
                            g protein |{" "}
                            {Math.round(
                              (meal.nutrition?.carbs || meal.carbs || 0) /
                                servings,
                            )}
                            g carbs |{" "}
                            {Math.round(
                              (meal.nutrition?.fat || meal.fat || 0) / servings,
                            )}
                            g fat
                          </div>
                        </div>
                      )}

                      <p className="text-xs text-white/60 text-center mb-2">Nutrition per serving</p>
                      <div className="grid grid-cols-4 gap-4 mb-4 text-center">
                        <div className="bg-black/40 backdrop-blur-md border border-white/20 p-3 rounded-md">
                          <div className="text-lg font-bold text-white">
                            {caloriesText(meal, getMealNutrition(meal, servings).calories)}
                          </div>
                          <div className="text-xs text-white">Calories</div>
                        </div>
                        <div className="bg-black/40 backdrop-blur-md border border-white/20 p-3 rounded-md">
                          <div className="text-lg font-bold text-white">
                            {gramsText(meal, getMealNutrition(meal, servings).protein_g)}
                          </div>
                          <div className="text-xs text-white">Protein</div>
                        </div>
                        <div className="bg-black/40 backdrop-blur-md border border-white/20 p-3 rounded-md">
                          <div className="text-lg font-bold text-white">
                            {gramsText(meal, getMealNutrition(meal, servings).carbs_g)}
                          </div>
                          <div className="text-xs text-white">Carbs</div>
                          {(() => {
                            const oneServing = getMealNutrition(meal, servings);
                            const totalCarbs = oneServing.carbs_g;
                            const storedS = oneServing.starchyCarbs;
                            const storedF = oneServing.fibrousCarbs;
                            const { starchyCarbs, fibrousCarbs } = (typeof storedS === "number" && typeof storedF === "number")
                              ? { starchyCarbs: storedS, fibrousCarbs: storedF }
                              : deriveSplitCarbs(meal.ingredients ?? [], totalCarbs);
                            if (isIncompleteNutrition(meal) || (!totalCarbs && !starchyCarbs && !fibrousCarbs)) return null;
                            return <CarbSplitSubtext starchy={starchyCarbs} fibrous={fibrousCarbs} />;
                          })()}
                        </div>
                        <div className="bg-black/40 backdrop-blur-md border border-white/20 p-3 rounded-md">
                          <div className="text-lg font-bold text-white">
                            {gramsText(meal, getMealNutrition(meal, servings).fat_g)}
                          </div>
                          <div className="text-xs text-white">Fat</div>
                        </div>
                      </div>

                      {/* Medical Badges */}
                      {(() => {
                        const profile = getUserMedicalProfile(1);
                        const mealForBadges = {
                          name: meal.name,
                          calories:
                            meal.nutrition?.calories ?? meal.calories ?? 0,
                          protein: meal.nutrition?.protein ?? meal.protein ?? 0,
                          carbs: meal.nutrition?.carbs ?? meal.carbs ?? 0,
                          fat: meal.nutrition?.fat ?? meal.fat ?? 0,
                          ingredients: (meal.ingredients ?? []).map(
                            (ing: any) => ({
                              name: ing.name ?? ing.item,
                              amount:
                                typeof ing.quantity === "number"
                                  ? ing.quantity
                                  : typeof ing.amount === "number"
                                    ? ing.amount
                                    : parseFloat(
                                        String(
                                          ing.quantity ?? ing.amount ?? "1",
                                        ),
                                      ) || 1,
                              unit: (ing.unit ?? "serving")
                                .toString()
                                .toLowerCase(),
                            }),
                          ),
                        };

                        const medicalBadges =
                          (meal as any).medicalBadges &&
                          (meal as any).medicalBadges.length
                            ? (meal as any).medicalBadges
                            : generateMedicalBadges(
                                mealForBadges as any,
                                profile,
                              );

                        return (
                          <div className="mb-4 space-y-2">
                            {medicalBadges && medicalBadges.length > 0 && (
                              <div className="flex items-center justify-between gap-3">
                                <div className="flex items-center gap-3">
                                  <HealthBadgesPopover
                                    badges={medicalBadges.map((b: any) =>
                                      typeof b === "string"
                                        ? b
                                        : b.badge || b.id || b.condition || b.label,
                                    )}
                                  />
                                  <h3 className="font-semibold text-white">
                                    {translateHeading("Medical Safety")}
                                  </h3>
                                </div>
                                <TrashButton
                                  size="sm"
                                  appearance="meal-card"
                                  ariaLabel="Remove meal"
                                  title="Remove meal"
                                  confirm={true}
                                  confirmMessage="Remove this meal?"
                                  onClick={() => {
                                    if (selectedMealId === meal.id) {
                                      setSelectedMealId(null);
                                      clearCravingCache();
                                    } else {
                                      setGeneratedMeals(prev => prev.filter((_, i) => i !== index));
                                    }
                                  }}
                                />
                              </div>
                            )}
                            {(meal as any).alphaGalBadge && (
                              <AlphaGalBadge badge={(meal as any).alphaGalBadge} />
                            )}
                          </div>
                        );
                      })()}

                      {meal.ingredients && meal.ingredients.length > 0 && (
                        <div className="mb-4">
                          <h4 className="font-semibold mb-2 text-white">
                            {translateHeading("Ingredients:")}
                          </h4>
                          <ul className="text-sm text-white/80 space-y-1">
                            {meal.ingredients.map(
                              (ingredient: any, i: number) => {
                                const name = ingredient.item || ingredient.name;
                                const amount =
                                  ingredient.amount || ingredient.quantity;
                                const unit = ingredient.unit;

                                if (ingredient.displayText) {
                                  return (
                                    <li key={i}><IngredientDisplay ingredient={ingredient} legacyText={ingredient.displayText} /></li>
                                  );
                                }

                                if (amount) {
                                  return (
                                    <li key={i}>
                                      <IngredientDisplay ingredient={ingredient} legacyText={<>{amount}{unit ? ` ${unit}` : ""} {name}</>} />
                                    </li>
                                  );
                                }

                                return <li key={i}><IngredientDisplay ingredient={ingredient} legacyText={name} /></li>;
                              },
                            )}
                          </ul>
                        </div>
                      )}

                      {(() => {
                        const steps = normalizeInstructions(meal.instructions);
                        if (steps.length === 0) return null;
                        const expanded = !!stepsExpanded[meal.id];
                        const visibleSteps = expanded ? steps : steps.slice(0, 3);
                        return (
                          <div className="mb-4">
                            <h4 className="font-semibold mb-2 text-white">{translateHeading("Instructions:")}</h4>
                            <div className="space-y-2">
                              {visibleSteps.map((step, index) => (
                                <div key={index}
                                  className={`flex items-start gap-3 p-2 rounded-lg cursor-pointer transition-colors select-none ${activeSteps[meal.id] === index ? "bg-orange-500/20 border border-orange-500/40" : "hover:bg-white/5"}`}
                                  onClick={() => setActiveSteps((prev) => ({ ...prev, [meal.id]: prev[meal.id] === index ? null : index }))}>
                                  <div className="min-w-[26px] h-[26px] w-[26px] rounded-full bg-orange-500 text-white flex items-center justify-center text-xs font-bold flex-shrink-0 mt-0.5">{index + 1}</div>
                                  <p className="text-sm leading-relaxed text-white/85">{step}</p>
                                </div>
                              ))}
                            </div>
                            {steps.length > 3 && (
                              <button className="mt-2 text-xs text-orange-400 font-medium cursor-pointer active:text-orange-300 select-none"
                                onClick={() => { setStepsExpanded((prev) => ({ ...prev, [meal.id]: !expanded })); if (expanded) setActiveSteps((prev) => ({ ...prev, [meal.id]: null })); }}>
                                {expanded ? "Show less" : `Show all ${steps.length} steps`}
                              </button>
                            )}
                          </div>
                        );
                      })()}

                      {meal.reasoning && (
                        <div className="mb-4">
                          <h4 className="font-semibold mb-2 flex items-center gap-2 text-white">
                            <Brain className="h-4 w-4" />
                            Why This Works For You:
                          </h4>
                          <p className="text-sm text-white/80">
                            {meal.reasoning}
                          </p>
                        </div>
                      )}

                      {/* Standardized 3-Row Button Layout */}
                      <MealCardActions source="craving-creator" shoppingRecipe={meal}
                        shoppingOptions={{ recipeYield: servings, shoppingServings: servings }}>
                        {/* Row 1: Add to Macros (full width) */}
                        <MealCardAction kind="macros"><GlassButton
                          onClick={() => {
                            const macros = getMealNutrition(meal, servings);
                            setQuickView({
                              protein: Math.round(macros.protein_g),
                              carbs: Math.round(macros.carbs_g),
                              starchyCarbs: macros.starchyCarbs == null ? undefined : Math.round(macros.starchyCarbs),
                              fibrousCarbs: macros.fibrousCarbs == null ? undefined : Math.round(macros.fibrousCarbs),
                              fat: Math.round(macros.fat_g),
                              calories: Math.round(macros.calories),
                              dateISO: new Date().toISOString().slice(0, 10),
                              mealSlot: "snacks",
                            });
                            setLocation(
                              "/biometrics?from=craving-creator&view=macros",
                            );
                          }}
                          className="w-full bg-gradient-to-r from-zinc-900 via-zinc-800 to-black hover:from-zinc-800 hover:via-zinc-700 hover:to-zinc-900 text-white flex items-center justify-center border border-white/30"
                          data-testid="button-add-your-macros"
                        >
                          {translateHeading("Log Macros")}
                        </GlassButton></MealCardAction>

                        {/* Row 2: Add to Plan + Translate (50/50) */}
                        <div className="grid grid-cols-2 gap-2">
                          <MealCardAction kind="plan"><AddToMealPlanButton meal={meal} /></MealCardAction>
                          <TranslateToggle
                            content={{
                              name: meal.name,
                              description: meal.description,
                              instructions: meal.instructions,
                              ingredients: meal.ingredients,
                            }}
                            onTranslate={(translated) => {
                              updateVisibleMeal(meal.id, (m) => ({
                                ...m,
                                name: translated.name,
                                description:
                                  translated.description ||
                                  m.description,
                                instructions:
                                  typeof translated.instructions ===
                                  "string"
                                    ? translated.instructions
                                    : m.instructions,
                                ingredients:
                                  (translated.ingredients as StructuredIngredient[]) ||
                                  m.ingredients,
                              }));
                            }}
                          />
                        </div>

                        {/* Row 3: Prepare with Chef + Share (50/50) */}
                        <div className="grid grid-cols-2 gap-2">
                          <MealCardAction kind="prepare"><GlassButton
                            type="button"
                            onClick={() => {
                              const safeId = meal.id ||
                                (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
                                  ? crypto.randomUUID()
                                  : `craving-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`);
                              const safeImageUrl = (() => {
                                const url = meal.imageUrl;
                                if (!url) return null;
                                if (url.startsWith("data:")) return null;
                                if (url.includes("oaidalleapiprodscus")) return null;
                                return url;
                              })();
                              const mealData = {
                                id: safeId,
                                name: meal.name,
                                description: meal.description,
                                ingredients: meal.ingredients || [],
                                instructions: meal.instructions,
                                imageUrl: safeImageUrl,
                                cookMethod: cookMethod || undefined,
                              };
                              writeChefHandoffMeal(mealData);
                              localStorage.setItem(
                                "mpm_chefs_kitchen_external_prepare",
                                "true",
                              );
                              localStorage.setItem("mpm_chefs_kitchen_origin", window.location.pathname);
                              setLocation("/lifestyle/chefs-kitchen");
                              window.scrollTo({ top: 0, behavior: "instant" });
                            }}
                            className="flex-1 bg-gradient-to-r from-red-500 via-orange-500 to-yellow-400 hover:from-red-400 hover:via-orange-400 hover:to-yellow-300 text-white font-semibold text-xs flex items-center justify-center gap-1.5"
                          >
                            Guided Cooking
                          </GlassButton></MealCardAction>
                          <MealCardAction kind="share"><ShareRecipeButton
                            source={meal}
                            recipe={{
                              name: meal.name,
                              description: meal.description,
                              nutrition: meal.nutrition,
                              instructions: meal.instructions,
                              ingredients: (meal.ingredients ?? []).map(
                                (ing: any) => ({
                                  name: ing.item || ing.name,
                                  amount: String(ing.amount ?? ing.quantity ?? ""),
                                  unit: ing.unit,
                                }),
                              ),
                            }}
                            className="flex-1"
                          /></MealCardAction>
                        </div>
                      </MealCardActions>
                    </CardContent>
                  </Card>

                  {/* Voice ingredient capture feature removed per user request */}
                </div>
              ))}

              {/* Generated Alternatives — remaining unchosen options, shown below the selected meal */}
              {!isPlatingMeal && selectedMealId !== null && alternativeMeals.length > 0 && (
                <div className="mt-2 space-y-3">
                  <div className="flex items-center gap-2 pt-4 border-t border-white/10">
                    <Sparkles className="h-4 w-4 text-orange-400/60" />
                    <h3 className="text-sm font-semibold text-white/60 uppercase tracking-wide">
                      {translateHeading("Generated Alternatives")}
                    </h3>
                  </div>
                  {alternativeMeals
                    .map((option) => (
                      <Card
                        key={option.id}
                        className="bg-black/25 backdrop-blur-lg border border-orange-400/10 shadow-md rounded-2xl"
                      >
                        <CardContent className="p-4">
                          <div className="flex items-start justify-between gap-4">
                            <div className="flex-1 min-w-0">
                              <h4 className="text-white font-semibold text-sm mb-1 break-words">
                                {option.name}
                              </h4>
                              <p className="text-white/60 text-xs mb-2 line-clamp-2">
                                {option.description}
                              </p>
                              <div className="flex gap-3 text-xs text-white/50 flex-wrap">
                                <span>
                                  {option.nutrition?.calories ?? option.calories ?? "—"} cal
                                </span>
                                <span>
                                  {option.nutrition?.protein ?? option.protein ?? "—"}g protein
                                </span>
                                {option.cookingTime && <span>{option.cookingTime}</span>}
                              </div>
                            </div>
                            <button
                              onClick={() => handleSelectMeal(option.id)}
                              className="shrink-0 bg-lime-700 active:scale-95 text-white text-xs font-semibold px-3 py-1.5 rounded-xl transition-all"
                            >
                              Pick This
                            </button>
                          </div>
                        </CardContent>
                      </Card>
                    ))}
                  {ONE_TOUCH_CREATE_ENABLED && oneTouchLastRequest && oneTouchDisplayedOptions === mealOptions && (
                    <button
                      type="button"
                      disabled={oneTouchBusy}
                      onClick={() => void handleOneTouchCreate(oneTouchLastRequest)}
                      className="w-full min-h-11 rounded-xl border border-orange-400/40 bg-orange-400/10 px-4 text-sm font-bold text-orange-100 disabled:opacity-50"
                    >
                      {oneTouchBusy ? "Creating more ideas…" : "Try 3 More"}
                    </button>
                  )}
                  <button
                    onClick={() => {
                      setMealOptions([]);
                      setSelectedMealId(null);
                      clearCravingOptionsCache();
                      clearOneTouchBatch("craving_creator");
                      setOneTouchLastRequest(null);
                      setOneTouchDisplayedOptions(null);
                      setCravingInput("");
                    }}
                    className="w-full text-xs text-white/40 hover:text-white/70 py-2 transition-colors"
                  >
                    Start over with a different craving
                  </button>
                </div>
              )}
            </div>
          )}
          {!conceptMenu.restoring && !isPlatingMeal && !oneTouchBusy && (
            <CreatorConceptCards
              concepts={conceptMenu.concepts}
              choosingId={conceptMenu.choosingId}
              generating={conceptMenu.generating}
              selectedConceptId={visibleMeals.length > 0 && conceptMenu.concepts.some((concept) => concept.id === selectedConceptId) ? selectedConceptId : null}
              completedMealVisible={visibleMeals.length > 0}
              onChoose={(id) => void handleOneTouchChoose(id)}
              onTryMore={() => { if (conceptMenu.choices) void handleOneTouchCreate(conceptMenu.choices); }}
              onClear={() => {
                conceptMenu.clear();
                setSelectedConceptId(null);
                if (visibleMeals.length === 0) {
                  setMealOptions([]);
                  clearCravingOptionsCache();
                }
              }}
            />
          )}
        </div>

        {/* Shopping Aggregate Bar */}
        {!unverifiedOneTouchOptions && visibleMeals.length > 0 && (
          <ShoppingAggregateBar
            recipes={visibleMeals} recipeYield={servings} shoppingServings={servings}
            ingredients={visibleMeals.flatMap((meal) =>
              meal.ingredients.map((ing: StructuredIngredient) => ({
                name: ing.name,
                qty: ing.quantity ?? (ing as any).amount,
                unit: ing.unit,
              })),
            )}
            source="Craving Creator"
            hideShareButton={true}
            aboveBottomNav={true}
          />
        )}

        <QuickTourModal
          isOpen={quickTour.shouldShow}
          onClose={quickTour.closeTour}
          title="How to Use Craving Creator"
          steps={CRAVING_TOUR_STEPS}
          onDisableAllTours={() => quickTour.setGlobalDisabled(true)}
        />
      </motion.div>

      {/* Meal refinement sheet — rendered at root level so it clears the page */}
      <MealRefinementSheet
        open={refineIndex !== null}
        onOpenChange={(v) => { if (!v) setRefineIndex(null); }}
        meal={refineIndex !== null ? (visibleMeals[refineIndex] ?? null) : null}
        builderType="craving-creator"
        onRefined={(refined) => {
          if (refineIndex === null) return;
          const idx = refineIndex;
          const targetMeal = visibleMeals[idx];
          if (!targetMeal) return;
          setPreRefinedMealsByIndex((prev) => ({
            ...prev,
            // Preserve the FIRST original only — never overwrite with an intermediate version
            [idx]: prev[idx] ?? targetMeal,
          }));
          updateVisibleMeal(targetMeal.id, (m) => ({
            ...m,
            ...refined,
            name: refined.name ?? m.name,
          }));
          setRefineIndex(null);
        }}
      />
      {ONE_TOUCH_CREATE_ENABLED && (
        <OneTouchCreateModal
          open={oneTouchOpen}
          onOpenChange={setOneTouchOpen}
          creator="craving_creator"
          defaultServings={servings}
          savedCuisine={user?.cuisinePreference}
          savedDiet={user?.dietaryRestrictions}
          busy={oneTouchBusy}
          onSubmit={handleOneTouchCreate}
        />
      )}
    </PhaseGate>
  );
}
