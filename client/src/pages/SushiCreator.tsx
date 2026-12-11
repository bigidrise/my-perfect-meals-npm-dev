import { MealSafetyHeading } from "@/components/MealSafetyHeading";
import { useConsumerCopy as useHeadingCopy } from "@/i18n/useConsumerCopy";
import { useConsumerCopy as usePageTitleCopy } from "@/i18n/useConsumerCopy";
import { BackNavigationLabel, useBackNavigationLabel } from "@/components/navigation/BackNavigationLabel";
// 🍣 SUSHI CREATOR — Cloned from CravingCreator (locked source)
// DO NOT MODIFY the API pipeline, response handling, image generation, or loading states.
// Allowed changes: labels, page title, default input values, cache key, feature flag.

import { useState, useEffect, useRef } from "react";
import { IngredientDisplay } from "@/components/IngredientDisplay";
import { motion } from "framer-motion";
import { useLocation } from "wouter";
import { writeChefPrepareHandoff } from "@/lib/safeChefHandoff";
import { usePageTitle } from "@/contexts/PageTitleContext";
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Brain,
  Target,
  Sparkles,
  Home,
  Users,
  ArrowLeft,
  ChefHat,
} from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import {
  isAllergyRelatedError,
  formatAllergyAlertDescription,
} from "@/utils/allergyAlert";
import { useQuickTour } from "@/hooks/useQuickTour";
import { QuickTourModal, TourStep } from "@/components/guided/QuickTourModal";
import HealthBadgesPopover from "@/components/badges/HealthBadgesPopover";
import {
  generateMedicalBadges,
  getUserMedicalProfile,
} from "@/utils/medicalPersonalization";
import { post } from "@/lib/api";
import AddToMealPlanButton from "@/components/AddToMealPlanButton";
import ShareRecipeButton from "@/components/ShareRecipeButton";
import TranslateToggle from "@/components/TranslateToggle";
import MealCardActions, { MealCardAction } from "@/components/MealCardActions";
import { ProDietaryDirectives } from "@/components/ProDietaryDirectives";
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
  instructions: string;
  cookingInstructions?: string[];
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
}
import ShoppingAggregateBar from "@/components/ShoppingAggregateBar";
import { setQuickView } from "@/lib/macrosQuickView";
import { creatorMealNutrition as getMealNutrition } from "@/lib/mealMacroSnapshot";
import TrashButton from "@/components/ui/TrashButton";
import { useCopilot } from "@/components/copilot/CopilotContext";
import FavoriteButton from "@/components/FavoriteButton";
import MobileHeaderGuard from "@/components/layout/MobileHeaderGuard";
import { useIsDesktop } from "@/hooks/useIsDesktop";
import { HowThisWorksLink } from "@/components/ui/HowThisWorksLink";
import { DietCuisineControlRow } from "@/components/ui/DietCuisineControlRow";
import ServingInstructionsBlock from "@/components/ServingInstructionsBlock";
import { normalizeInstructions } from "@/utils/normalizeInstructions";
import { deriveSplitCarbs } from "@/utils/ingredientClassifier";
import { safeLocalStorageSet } from "@/lib/safeLocalStorage";
import { GenerationFailureBanner, HIDDEN_FAILURE, type GenerationFailureState } from "@/components/GenerationFailureBanner";
import { VoiceInputButton } from "@/components/voice/VoiceInputButton";

// ---- Persist the generated meal so it never "disappears" ----
const CACHE_KEY = "sushiCreator.cache.v1";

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

export default function SushiCreator() {
  const { t: translateHeading } = useHeadingCopy();
  const navigationLabel = useBackNavigationLabel();
  const [, setLocation] = useLocation();
  const isDesktop = useIsDesktop();
  const { t: translatePageTitle } = usePageTitleCopy();
  usePageTitle(translatePageTitle("Sushi Creator", { defaultValue: "Sushi Creator" }));
  const { toast } = useToast();
  const { startWalkthrough } = useCopilot();
  const quickTour = useQuickTour("sushi-creator");
  const [useOnboarding, setUseOnboarding] = useState(true); // ENFORCED: Always use onboarding for medical safety
  const [cravingInput, setCravingInput] = useState("");
  const [dietaryRestrictions, setDietaryRestrictions] = useState("");
  const [savedMeals, setSavedMeals] = useState(new Set<string>());
  const [generatedMeals, setGeneratedMeals] = useState<MealData[]>([]);
  const [mealOptions, setMealOptions] = useState<any[]>([]);
  const [isPlatingMeal, setIsPlatingMeal] = useState(false);
  const { loadingImages, hydrateImages } = useMealImages(setGeneratedMeals, { mealType: "meal", concurrency: 1 });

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
  const [selectedDiet, setSelectedDiet] = useState<string>("");
  const [dietOverrideEnabled, setDietOverrideEnabled] = useState(false);
  const [dietOverrideValue, setDietOverrideValue] = useState("");
  const [cuisineOverrideEnabled, setCuisineOverrideEnabled] = useState(false);
  const [cuisineOverrideValue, setCuisineOverrideValue] = useState("");
  const [servings, setServings] = useState<number>(1); // NEW: Serving size support (1-10)
  const [isDeclinedMeal, setIsDeclinedMeal] = useState(false);
  const [declinedMealDate, setDeclinedMealDate] = useState("");
  const [declinedMealName, setDeclinedMealName] = useState("");
  const [replacingMeal, setReplacingMeal] = useState<any>(null);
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
  // Get actual user ID from auth context for medical safety
  const { user } = useAuth();
  const sweetenerPreferences = user?.sweetenerPreferences || [];
  const userId = user?.id || "";

  // 🎯 Auto-start walkthrough on first visit
  useEffect(() => {
    const hasSeenWalkthrough = localStorage.getItem(
      "walkthrough-seen-sushi-creator",
    );
    if (!hasSeenWalkthrough) {
      // Small delay to ensure page is fully rendered
      const timer = setTimeout(() => {
        startWalkthrough("sushi-creator");
        localStorage.setItem("walkthrough-seen-sushi-creator", "true");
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

  // Restore cached meal on mount (so generated meal comes back)
  useEffect(() => {
    const cached = loadCravingCache();
    if (cached?.generatedMeal?.id) {
      const restoredMeal = cached.generatedMeal.imageUrl
        ? cached.generatedMeal
        : { ...cached.generatedMeal, imageUrl: lookupHydratedImageUrl(cached.generatedMeal.id) ?? undefined };
      setGeneratedMeals([restoredMeal]);
      setCravingInput(cached.craving || "");
      setServings(cached.servings || 1); // Restore servings
      toast({
        title: "🔄 Meal Restored",
        description:
          "Your generated meal will remain saved on this page until you create a new one.",
      });
      // If image wasn't saved to cache, re-fetch it now — DB cache returns instantly
      if (!restoredMeal.imageUrl) {
        hydrateImages([restoredMeal]);
      }
    }

    // Emit ready event after page loads
    setTimeout(() => {
      const event = new CustomEvent("walkthrough:event", {
        detail: { testId: "cravingcreator-ready", event: "ready" },
      });
      window.dispatchEvent(event);
    }, 500);
  }, []); // Only run once on mount

  // Auto-save whenever relevant state changes (so it's always fresh)
  useEffect(() => {
    if (generatedMeals.length > 0 && generatedMeals[0]?.id) {
      saveCravingCache({
        generatedMeal: generatedMeals[0],
        craving: cravingInput,
        servings: servings,
        mealType: "snacks", // Default meal type
        generatedAtISO: new Date().toISOString(),
      });
    }
  }, [generatedMeals, cravingInput, servings]);

  const handleSelectMeal = (meal: any) => {
    setMealOptions([]);
    addRecentMeal(meal.name);
    // Show card immediately — preserve permanent /public-objects/ cached images;
    // only strip non-permanent local placeholders or data URLs so AI hydration runs.
    const isNonPermanentImage = (url?: string) =>
      !!url && ((url.startsWith('/') && !url.startsWith('/public-objects/')) || url.startsWith('data:'));
    const mealForDisplay = isNonPermanentImage(meal.imageUrl)
      ? { ...meal, imageUrl: undefined }
      : meal;
    setGeneratedMeals([{ ...mealForDisplay, servings: mealForDisplay.servings ?? servings }]);
    setIsPlatingMeal(false);
    saveCravingCache({
      generatedMeal: mealForDisplay,
      craving: cravingInput,
      servings: servings,
      mealType: "snacks",
      generatedAtISO: new Date().toISOString(),
    });
    hydrateImages([mealForDisplay], { initialGeneration: true });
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
  const [generationFailure, setGenerationFailure] = useState<GenerationFailureState>(HIDDEN_FAILURE);

  // Safety override integration - always starts ON, auto-resets after generation
  const [safetyEnabled, setSafetyEnabled] = useState(true);

  // Flavor preference toggle - Personal = use user's palate, Neutral = for others
  const [flavorPersonal, setFlavorPersonal] = useState(true);
  const [keepItSimple, setKeepItSimple] = useState(false);
  const [cookMethod, setCookMethod] = useState("");
  // Generation mode: 'meal' = macro-first (default), 'recipe' = culinary-ratio-first
  const [generationMode, setGenerationMode] = useState<'meal' | 'recipe'>('meal');
  const [sushiStyle, setSushiStyle] = useState("");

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
    governanceOverrideToken,
    clearGovernanceOverrideToken,
    acknowledgeAdvisory,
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
    if (pendingGeneration && (overrideToken || governanceOverrideToken) && !isGenerating) {
      setPendingGeneration(false);
      handleGenerateMeal(true); // true = skip preflight (already have override)
    }
  }, [pendingGeneration, overrideToken, governanceOverrideToken, isGenerating]);

  // 🥔 Real-time Starch Guard check - triggers immediately as user types starchy ingredients
  useEffect(() => {
    if (cravingInput.trim().length >= 3 && starchDecision === "pending") {
      checkStarch(cravingInput);
    }
  }, [cravingInput, starchDecision, checkStarch]);

  const handleGenerateMeal = async (skipPreflight = false, dietAdaptOverride = false) => {
    console.log("🔥 handleGenerateMeal called - craving:", cravingInput);
    setDietAdaptedNotice(null);

    if (!cravingInput.trim() && !sushiStyle) {
      console.log("❌ No input - showing toast");
      toast({
        title: "Missing Information",
        description: "Tap a starter, pick a style, or describe what you want!",
        variant: "destructive",
      });
      return;
    }

    // 🔐 Preflight safety check - BEFORE starting progress bar
    if (!skipPreflight && !hasActiveOverride) {
      const isSafe = await checkSafety(
        sushiStyle ? `${sushiStyle}: ${cravingInput}` : cravingInput,
        "sushi_creator",
      );
      if (!isSafe) {
        // Banner will show automatically via safetyAlert state
        return;
      }
    }

    // 🥔 Starch Guard preflight check - blocks if starchy + budget exhausted
    if (!skipPreflight && starchDecision !== "let_chef_pick") {
      const starchOk = checkStarch(cravingInput);
      if (!starchOk) {
        // Intercept will show - user must choose before proceeding
        return;
      }
    }

    // 🥗 Diet Guard preflight check — advisory, fires at generate time (not on keystroke)
    if (!skipPreflight && activeDiet && !dietAdaptOverride) {
      const dietOk = checkDiet(cravingInput);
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
      cravingInput,
      servings,
      selectedDiet,
      safetyEnabled,
      hasOverrideToken: !!overrideToken,
    });
    setIsGenerating(true);

    try {
      setGenerationFailure(HIDDEN_FAILURE);
      const actionGovernanceToken = governanceOverrideToken;
      if (actionGovernanceToken) {
        clearGovernanceOverrideToken();
      }
      const url = apiUrl("/api/meals/craving-creator");
      console.log("📡 Fetching:", url);
      const response = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          targetMealType: "snacks",
          cravingInput: sushiStyle
            ? `${sushiStyle}: ${cravingInput}`
            : cravingInput,
          dietaryRestrictions: dietOverrideEnabled && dietOverrideValue
            ? dietOverrideValue
            : (selectedDiet || dietaryRestrictions),
          dietOverride: dietOverrideEnabled && dietOverrideValue ? dietOverrideValue : undefined,
          servings: servings,
          sweetenerPreferences,
          safetyMode: hasActiveOverride ? "CUSTOM_AUTHENTICATED" : "STRICT",
          overrideToken: hasActiveOverride ? overrideToken : undefined,
          // This surface shares the craving/CreateDish backend. Send both names
          // while its backend migration remains owned by that shared route.
          advisoryOverrideToken: actionGovernanceToken,
          governanceOverrideToken: actionGovernanceToken,
          actionRequest: sushiStyle ? `${sushiStyle}: ${cravingInput}` : cravingInput,
          authorizationAction: "sushi_creator",
          skipPalate: !flavorPersonal,
          excludeMeals: getRecentMeals(),
          strictMode: keepItSimple,
          generationMode,
          dietAdaptOverride,
          cookMethod: cookMethod || undefined,
          ...(cuisineOverrideEnabled && cuisineOverrideValue ? { cultureOverride: cuisineOverrideValue } : {}),
          humanFoodCreator: "sushi_creator",
        }),
      });

      const data = await response.json();
      console.log("🔥 SUSHI RESPONSE:", data);

      // Check for safety blocks/ambiguous - show banner instead of error
      if (data.safetyBlocked || data.safetyAmbiguous) {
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

      if (!response.ok) {
        if (data.error === "ALLERGY_SAFETY_BLOCK") {
          throw new Error(`🚨 Safety Alert: ${data.message}`);
        }
        if (data.reasonCode === "constraint_conflict") {
          setIsGenerating(false);
          toast({
            title: "No options fit your current plan",
            description: data.message || "Your health protocol eliminated all generated options. Try a lower-carb dish, or adjust your glucose settings.",
            duration: 8000,
          });
          return;
        }
        throw new Error(data.message || "Failed to generate meal");
      }
      // 🎲 Multi-option response from variety engine — show selection panel
      if (data.meals && Array.isArray(data.meals) && data.meals.length > 0) {
        setIsGenerating(false);
        const userDiet = normalizeDiet(user?.dietaryRestrictions);
        if (data.dietAdapted) {
          setDietAdaptedNotice(data.dietNotice || `Adapted for your ${userDiet} diet.`);
          clearDietAlert();
        }
        setMealOptions(data.meals);
        return;
      }

      const meal = data.meal || data.meals?.[0];

      if (!meal || !meal.name) {
        console.error("❌ Invalid SushiCreator meal response:", data);
        setIsGenerating(false);
        return;
      }

      // 🥗 Scenario A: server already flagged diet adaptation — accept the meal, show soft notice
      const userDiet = normalizeDiet(user?.dietaryRestrictions);
      if (data.dietAdapted) {
        setDietAdaptedNotice(data.dietNotice || `Adapted for your ${userDiet} diet.`);
        clearDietAlert();
      } else if (!skipPreflight && activeDiet && !mealMatchesDiet(userDiet, meal)) {
        // 🥗 Scenario B fallback — only fires on initial generate, not on "let chef adapt" retry
        setIsGenerating(false);
        triggerDietAlert([], `This meal may not fully match your ${userDiet} diet.`);
        return;
      }

      // Strip non-permanent static/local fallback paths or data URLs before hydration
      // so the AI image system runs, while preserving permanent /public-objects/ cached images.
      const isNonPermanentImage = (url?: string) =>
        !!url && ((url.startsWith('/') && !url.startsWith('/public-objects/')) || url.startsWith('data:'));
      const mealForDisplay = isNonPermanentImage(meal.imageUrl)
        ? { ...meal, imageUrl: undefined }
        : meal;
      setGeneratedMeals([{ ...mealForDisplay, servings: mealForDisplay.servings ?? servings }]);

      if (!meal?.name) {
        console.error("❌ Missing meal.name before sushi image hydration:", meal);
        setIsGenerating(false);
        return;
      }
      hydrateImages([mealForDisplay], { initialGeneration: true });

      // Immediately cache the new meal so it survives navigation/refresh
      saveCravingCache({
        generatedMeal: meal,
        craving: cravingInput,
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
      const errorMsg = error.message || "";
      if (isAllergyRelatedError(errorMsg)) {
        toast({
          title: "⚠️ ALLERGY ALERT",
          description: formatAllergyAlertDescription(errorMsg),
          variant: "warning",
        });
      } else {
        // Generic technical errors must NOT be labeled as allergy alerts.
        setGenerationFailure({
          show: true,
          message: "Something went wrong creating your sushi. Please try again.",
          suggestedActions: [
            "Try Again — we'll generate a fresh version",
            "Describe the roll or style differently",
          ],
        });
      }
    } finally {
      setIsGenerating(false);
    }
  };

  // helper to clear diet selection
  const clearDiet = () => {
    setSelectedDiet("");
    toast({
      title: "Preference cleared",
      description: "No dietary preference selected.",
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
    <motion.div
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.6 }}
        className="min-h-screen pb-safe-nav"
        style={{
          backgroundImage: "linear-gradient(rgba(0,0,0,0.44), rgba(0,0,0,0.40)), url('/images/sushi-creator-bg.jpg')",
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
              {translateHeading("Sushi Creator")}
            </h1>

            <div className="flex-grow" />
          </div>
        </div>
        </MobileHeaderGuard>

        {/* Main Content */}
        <div
          className={`max-w-2xl mx-auto px-4 ${generatedMeals.length > 0 ? "pb-32" : "pb-8"}`}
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
          <div className="flex items-center justify-between mb-6">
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
                    Create Your Sushi
                    <div className="flex-grow" />
                    <HowThisWorksLink
                      featureKey="sushiCreator"
                      label="How It Works"
                    />
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-4">

                  {/* Coach Micro-Hints */}
                  <p className="text-xs text-white/55 leading-relaxed">
                    👋 New to sushi? Start with a roll &nbsp;·&nbsp; 🐟 Want something light? Choose sashimi &nbsp;·&nbsp; 🥑 No fish? Try vegan rolls
                  </p>

                  {/* Starter Tiles — Primary Entry Point */}
                  <div>
                    <label className="block text-sm font-medium text-white mb-2">
                      Quick Start <span className="text-white/40 font-normal">— tap to select, no typing needed</span>
                    </label>
                    <div className="grid grid-cols-2 gap-2">
                      {[
                        { label: "California Roll", emoji: "🥑", value: "California Roll" },
                        { label: "Spicy Tuna Roll", emoji: "🌶️", value: "Spicy Tuna Roll" },
                        { label: "Salmon Avocado Roll", emoji: "🍣", value: "Salmon Avocado Roll" },
                        { label: "Cucumber Roll (Vegan)", emoji: "🥒", value: "Cucumber Roll, vegan" },
                        { label: "Rainbow Roll", emoji: "🌈", value: "Rainbow Roll" },
                        { label: "Dragon Roll", emoji: "🐉", value: "Dragon Roll" },
                        { label: "Salmon Sashimi", emoji: "🐟", value: "Salmon Sashimi" },
                      ].map(({ label, emoji, value }) => (
                        <button
                          key={value}
                          type="button"
                          onClick={() => setCravingInput(cravingInput === value ? "" : value)}
                          className={`flex items-center gap-2 px-3 py-2 rounded-xl border text-sm font-medium transition-all active:scale-95 ${
                            cravingInput === value
                              ? "bg-lime-600 border-lime-400 text-white shadow-lg"
                              : "bg-black/40 border-white/20 text-white/80 hover:border-white/40 hover:bg-white/10"
                          }`}
                        >
                          <span className="text-base">{emoji}</span>
                          <span className="text-left leading-tight">{label}</span>
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Sushi Style — Secondary Guidance */}
                  <div>
                    <label className="block text-sm font-medium text-white mb-2">
                      Sushi Style <span className="text-white/40 font-normal">(refine further)</span>
                    </label>
                    <div className="flex flex-wrap gap-2">
                      {[
                        { label: "Roll", value: "roll", emoji: "🌀" },
                        { label: "Nigiri", value: "nigiri", emoji: "🍣" },
                        { label: "Sashimi", value: "sashimi", emoji: "🐟" },
                        { label: "Sushi Bowl", value: "sushi bowl", emoji: "🍚" },
                        { label: "Chef's Choice", value: "chef choice", emoji: "👨‍🍳" },
                      ].map(({ label, value, emoji }) => (
                        <div key={value} className="flex flex-col items-center gap-1">
                          <PillButton
                            active={sushiStyle === value}
                            variant="amber"
                            onClick={() => setSushiStyle(sushiStyle === value ? "" : value)}
                          >
                            {emoji}
                          </PillButton>
                          <span className="text-[10px] text-white leading-tight text-center">{label}</span>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Optional Text Input — Expert Mode */}
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="block text-sm font-medium text-white">
                        Describe your sushi <span className="text-white/40 font-normal">(optional)</span>
                      </label>
                    </div>
                    <div className="relative">
                      <textarea
                        data-testid="cravingcreator-input-box"
                        data-wt="cc-description-input"
                        value={cravingInput}
                        onChange={(e) => setCravingInput(e.target.value)}
                        placeholder="e.g., spicy tuna roll with sriracha mayo, dragon roll with mango avocado…"
                        className="w-full px-3 py-2 pr-10 bg-black text-white placeholder:text-white/50 border border-white/30 rounded-lg h-16 resize-none text-sm"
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
                      onChange={setCravingInput}
                      mode="append"
                      separator=" "
                      maxLength={300}
                      label="Add sushi description by voice"
                      className="max-w-full items-start"
                    />
                    {import.meta.env.DEV && (
                      <PillButton
                        type="button"
                        data-testid="sushi-surprise-me"
                        active={sushiStyle === "chef choice"}
                        variant="emerald"
                        aria-pressed={sushiStyle === "chef choice"}
                        onClick={() => setSushiStyle("chef choice")}
                        disabled={isGenerating || safetyChecking}
                        className="ml-auto shrink-0"
                      >
                        Surprise Me
                      </PillButton>
                    )}
                    </div>
                    <p className="text-xs text-white/70 mt-1 text-right">
                      {cravingInput.length}/300
                    </p>
                  </div>

                  {/* Diet Filters — Sushi-Relevant Only */}
                  <div>
                    <label className="block text-sm font-medium mb-1 text-white">
                      Dietary Preference <span className="text-white/40 font-normal">(optional)</span>
                    </label>
                    <div className="flex items-center gap-2">
                      <Select
                        data-wt="cc-dietary-flags"
                        value={selectedDiet || "__none__"}
                        onValueChange={(v) => setSelectedDiet(v === "__none__" ? "" : v)}
                      >
                        <SelectTrigger className="w-full text-sm bg-black text-white border-white/30">
                          <SelectValue placeholder="Select dietary preference" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="__none__">No preference</SelectItem>
                          <SelectItem value="vegan">Vegan</SelectItem>
                          <SelectItem value="vegetarian">Vegetarian</SelectItem>
                          <SelectItem value="gluten-free">Gluten-Free</SelectItem>
                          <SelectItem value="keto">Low-Carb / Keto</SelectItem>
                        </SelectContent>
                      </Select>
                      <GlassButton
                        data-wt="cc-clear-flags-button"
                        onClick={clearDiet}
                        disabled={!selectedDiet}
                        className="shrink-0 px-3 py-1 text-sm"
                        title="Clear dietary preference"
                      >
                        Clear
                      </GlassButton>
                    </div>
                    {selectedDiet === "keto" && (
                      <p className="text-xs text-white/60 mt-1.5 pl-1">
                        No rice — sashimi-style or lettuce-wrapped options
                      </p>
                    )}
                  </div>

                  {/* Number of Servings */}
                  <div>
                    <label className="block text-sm font-medium mb-1 text-white">
                      Number of Servings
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
                        <SelectItem value="1">1 serving (just me)</SelectItem>
                        <SelectItem value="2">2 servings</SelectItem>
                        <SelectItem value="3">3 servings</SelectItem>
                        <SelectItem value="4">4 servings</SelectItem>
                        <SelectItem value="5">5 servings</SelectItem>
                        <SelectItem value="6">6 servings</SelectItem>
                        <SelectItem value="7">7 servings</SelectItem>
                        <SelectItem value="8">8 servings</SelectItem>
                        <SelectItem value="9">9 servings</SelectItem>
                        <SelectItem value="10">10 servings</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>

                  {!replaceId && (
                    <p className="text-white/80 text-sm mt-2 text-center"></p>
                  )}

                  {/* SafetyGuard Preflight Banner */}
                  <SafetyGuardBanner
                    alert={safetyAlert}
                    mealRequest={sushiStyle ? `${sushiStyle}: ${cravingInput}` : cravingInput}
                    onDismiss={clearSafetyAlert}
                    onOverrideSuccess={(token) =>
                      handleSafetyOverride(false, token)
                    }
                    onContinueAnyway={async () => {
                      const actionRequest = sushiStyle ? `${sushiStyle}: ${cravingInput}` : cravingInput;
                      if (await acknowledgeAdvisory(actionRequest, "sushi_creator")) {
                        setPendingGeneration(true);
                      }
                    }}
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
                        setCravingInput("");
                      } else if (decision === "let_chef_adapt") {
                        setDietDecision("let_chef_adapt");
                        clearDietAlert();
                        handleGenerateMeal(true, true);
                      } else if (decision === "continue_anyway") {
                        clearDietAlert();
                        const actionRequest = sushiStyle ? `${sushiStyle}: ${cravingInput}` : cravingInput;
                        const reasonCode = dietAlert.diet ? `dietary_identity:${dietAlert.diet}` : undefined;
                        void acknowledgeAdvisory(actionRequest, "sushi_creator", reasonCode).then((acknowledged) => {
                          if (acknowledged) {
                            setPendingGeneration(true);
                          }
                        });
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

                  {isGenerating ? (
                    <div className="max-w-md mx-auto mb-4 flex justify-center">
                      <MealGenerationProgress
                        active={isGenerating}
                        context="sushi"
                        mode="options"
                      />
                    </div>
                  ) : (
                    <GlassButton
                      data-testid="cravingcreator-create-button"
                      data-wt="cc-generate-button"
                      onClick={() => handleGenerateMeal()}
                      disabled={isGenerating || safetyChecking || starchBlocked}
                      className="w-full bg-lime-600 overflow-hidden text-ellipsis whitespace-nowrap flex items-center justify-center gap-2"
                    >
                      {safetyChecking
                        ? "Checking Safety..."
                        : "Create My Sushi"}
                    </GlassButton>
                  )}

                  {generationFailure.show && (
                    <GenerationFailureBanner
                      message={generationFailure.message}
                      suggestedActions={generationFailure.suggestedActions}
                      onRetry={() => handleGenerateMeal()}
                      onDismiss={() => setGenerationFailure(HIDDEN_FAILURE)}
                      isRetrying={isGenerating}
                    />
                  )}
                </CardContent>
              </Card>
            </div>
          </div>

          {/* 🎲 Variety Engine: Meal Options Panel */}
          {isPlatingMeal && (
            <div className="mt-8 flex justify-center py-10">
              <MealGenerationProgress
                active={isPlatingMeal}
                context="sushi"
                mode="single"
              />
            </div>
          )}

          {!isPlatingMeal && mealOptions.length > 0 && (
            <div className="mt-8 space-y-4">
              <div className="flex items-center gap-3 mb-2">
                <Sparkles className="h-5 w-5 text-yellow-500" />
                <h3 className="text-lg font-bold text-white">{translateHeading("Pick your favorite")}</h3>
                <span className="text-sm text-white/60">{mealOptions.length} options created for you</span>
              </div>
              {mealOptions.map((option, idx) => (
                <Card key={idx} className="bg-black/30 backdrop-blur-lg border border-white/20 shadow-xl rounded-2xl">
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
                        onClick={() => handleSelectMeal(option)}
                        className="shrink-0 bg-lime-600 hover:bg-lime-500 active:scale-95 text-white text-sm font-semibold px-4 py-2 rounded-xl transition-all"
                      >
                        Pick This
                      </button>
                    </div>
                  </CardContent>
                </Card>
              ))}
              <button
                onClick={() => { setMealOptions([]); setCravingInput(""); }}
                className="w-full text-sm text-white/50 hover:text-white/80 py-2 transition-colors"
              >
                Start over with a different craving
              </button>
            </div>
          )}

          {generatedMeals.length > 0 && (
            <div className="mt-8 space-y-6">
              {generatedMeals.map((meal, index) => (
                <div key={index}>
                  <Card
                    data-testid="cravingcreator-results"
                    data-wt="cc-meal-card"
                    className="bg-black/30 backdrop-blur-lg border border-white/20 shadow-xl rounded 2xl"
                  >
                    <CardContent className="p-6">
                      <div className="mb-4">
                        <div className="flex items-center gap-2 mb-2">
                          <Sparkles className="h-5 w-5 text-yellow-600 shrink-0" />
                          <h3 className="text-xl font-bold text-white truncate leading-tight">
                            {meal.name}
                          </h3>
                        </div>
                        <div className="flex items-center justify-between">
                          <FavoriteButton
                            title={meal.name}
                            sourceType="sushi-creator"
                            mealData={{ ...meal, servings: meal.servings ?? servings }}
                          />
                          <button
                            onClick={() => {
                              setGeneratedMeals([]);
                              clearCravingCache();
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

                      {(meal.imageUrl || loadingImages[meal.id]) ? (
                        <MealImageSlot
                          imageUrl={meal.imageUrl}
                          mealName={meal.name}
                          ingredients={meal.ingredients}
                          sourceType="sushi"
                          isLoading={!!loadingImages[meal.id]}
                        />
                      ) : (
                        <div className="mb-6 p-4 rounded-xl bg-black/40 border border-orange-400/30 text-center">
                          <p className="text-white/70 text-sm mb-3">
                            This result was saved in an older session before images were stored. Generate a fresh dish to get your image.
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
                            {Math.round(getMealNutrition(meal, servings).calories)}
                          </div>
                          <div className="text-xs text-white">Calories</div>
                        </div>
                        <div className="bg-black/40 backdrop-blur-md border border-white/20 p-3 rounded-md">
                          <div className="text-lg font-bold text-white">
                            {Math.round(getMealNutrition(meal, servings).protein_g)}g
                          </div>
                          <div className="text-xs text-white">Protein</div>
                        </div>
                        <div className="bg-black/40 backdrop-blur-md border border-white/20 p-3 rounded-md">
                          <div className="text-lg font-bold text-white">
                            {Math.round(getMealNutrition(meal, servings).carbs_g)}g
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
                            if (!totalCarbs && !starchyCarbs && !fibrousCarbs) return null;
                            return (
                              <div className="text-xs text-white/80 mt-1 font-medium">
                                <span className="text-amber-300">{Math.round(starchyCarbs)}S</span>
                                {" / "}
                                <span className="text-green-300">{Math.round(fibrousCarbs)}F</span>
                              </div>
                            );
                          })()}
                        </div>
                        <div className="bg-black/40 backdrop-blur-md border border-white/20 p-3 rounded-md">
                          <div className="text-lg font-bold text-white">
                            {Math.round(getMealNutrition(meal, servings).fat_g)}g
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

                        return medicalBadges && medicalBadges.length > 0 ? (
                          <div className="mb-4">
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
                                onClick={() => setGeneratedMeals(prev => prev.filter((_, i) => i !== index))}
                              />
                            </div>
                          </div>
                        ) : null;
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

                                if (amount && unit) {
                                  return (
                                    <li key={i}>
                                      <IngredientDisplay ingredient={ingredient} legacyText={<>{amount} {unit} {name}</>} />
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
                      <MealCardActions source="SushiCreator" shoppingRecipe={meal}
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
                              setGeneratedMeals((prev) =>
                                prev.map((m) =>
                                  m.id === meal.id
                                    ? {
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
                                      }
                                    : m,
                                ),
                              );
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
                                  : `sushi-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`);
                              // Never save a base64 data URL or expired DALL·E URL — they can
                              // exceed the localStorage quota or produce broken images in Chef.
                              const safeImageUrl = (() => {
                                const url = meal.imageUrl;
                                if (!url) return undefined;
                                if (url.startsWith("data:")) return undefined;
                                if (url.includes("oaidalleapiprodscus")) return undefined;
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
                              writeChefPrepareHandoff(mealData, {
                                origin: window.location.pathname,
                              });
                              setLocation("/lifestyle/chefs-kitchen");
                              window.scrollTo({ top: 0, behavior: "instant" });
                            }}
                            className="flex-1 bg-gradient-to-r from-red-500 via-orange-500 to-yellow-400 hover:from-red-400 hover:via-orange-400 hover:to-yellow-300 text-white font-semibold text-xs flex items-center justify-center gap-1.5"
                          >
                            Guided Cooking
                          </GlassButton></MealCardAction>
                          <MealCardAction kind="share"><ShareRecipeButton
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
            </div>
          )}
        </div>

        {/* Shopping Aggregate Bar */}
        {generatedMeals.length > 0 && (
          <ShoppingAggregateBar
            recipes={generatedMeals} recipeYield={servings} shoppingServings={servings}
            ingredients={generatedMeals.flatMap((meal) =>
              meal.ingredients.map((ing: StructuredIngredient) => ({
                name: ing.name,
                qty:
                  typeof ing.quantity === "string"
                    ? parseFloat(ing.quantity) || undefined
                    : ing.quantity,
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
  );
}
