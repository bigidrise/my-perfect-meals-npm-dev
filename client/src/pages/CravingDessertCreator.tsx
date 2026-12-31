import { caloriesText, gramsText } from "@/lib/macroDisplay";
import { MealSafetyHeading } from "@/components/MealSafetyHeading";
import { useConsumerCopy as useHeadingCopy } from "@/i18n/useConsumerCopy";
import { BackNavigationLabel, useBackNavigationLabel } from "@/components/navigation/BackNavigationLabel";
// 🔒 DESSERT CREATOR - RESTRUCTURED (December 9, 2025)
// New 5-field structure: Category, Flavor Family, Specific Dessert, Serving Size, Dietary
import { useState, useEffect, useRef } from "react";
import { IngredientDisplay } from "@/components/IngredientDisplay";
import { writeChefHandoffMeal } from "@/lib/safeChefHandoff";
import { MealImageSlot } from "@/components/ui/MealImageSlot";
import { normalizeInstructions } from "@/utils/normalizeInstructions";
import ThinkingDots from "@/components/ThinkingDots";
import MealGenerationProgress from "@/components/MealGenerationProgress";
import { motion } from "framer-motion";
import { useLocation } from "wouter";
import { apiUrl } from "@/lib/resolveApiBase";
import { getAuthHeaders } from "@/lib/auth";
import { isFeatureEnabled } from "@/lib/productionGates";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { HowThisWorksLink } from "@/components/ui/HowThisWorksLink";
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
import { Sparkles, ArrowLeft, Users, Brain, ChefHat } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import {
  isAllergyRelatedError,
  formatAllergyAlertDescription,
} from "@/utils/allergyAlert";
import ShoppingAggregateBar from "@/components/ShoppingAggregateBar";
import PhaseGate from "@/components/PhaseGate";
import { useCopilotPageExplanation } from "@/components/copilot/useCopilotPageExplanation";
import HealthBadgesPopover from "@/components/badges/HealthBadgesPopover";
import AlphaGalBadge from "@/components/AlphaGalBadge";
import TrashButton from "@/components/ui/TrashButton";
import AddToMealPlanButton from "@/components/AddToMealPlanButton";
import ShareRecipeButton from "@/components/ShareRecipeButton";
import TranslateToggle from "@/components/TranslateToggle";
import MealCardActions, { MealCardAction } from "@/components/MealCardActions";
import { useQuickTour } from "@/hooks/useQuickTour";
import { QuickTourModal, TourStep } from "@/components/guided/QuickTourModal";
import { useAuth } from "@/contexts/AuthContext";
import { normalizeDiet, mealMatchesDiet } from "@/utils/dietaryFilter";
import DietStyleBadge from "@/components/DietStyleBadge";
import MealClassificationPill from "@/components/MealClassificationPill";
import KosherProTip from "@/components/KosherProTip";
import {
  DietGuardIntercept,
  DietAdaptedNotice,
} from "@/components/DietGuardIntercept";
import { useDietGuardPrecheck } from "@/hooks/useDietGuardPrecheck";
import { SafetyGuardToggle } from "@/components/SafetyGuardToggle";
import { GlucoseGuardToggle } from "@/components/GlucoseGuardToggle";
import { FlavorToggle } from "@/components/FlavorToggle";
import { KeepItSimpleToggle } from "@/components/KeepItSimpleToggle";
import { SafetyGuardBanner } from "@/components/SafetyGuardBanner";
import { useSafetyGuardPrecheck } from "@/hooks/useSafetyGuardPrecheck";
import FavoriteButton from "@/components/FavoriteButton";
import { creatorMealNutrition } from "@/lib/mealMacroSnapshot";
import { setQuickView } from "@/lib/macrosQuickView";
import MobileHeaderGuard from "@/components/layout/MobileHeaderGuard";
import { useIsDesktop } from "@/hooks/useIsDesktop";
import ServingInstructionsBlock from "@/components/ServingInstructionsBlock";
import { DietCuisineControlRow } from "@/components/ui/DietCuisineControlRow";
import { GenerationFailureBanner, HIDDEN_FAILURE, type GenerationFailureState } from "@/components/GenerationFailureBanner";
import { VoiceInputButton } from "@/components/voice/VoiceInputButton";
import { captureAuthoritativeTextValue, commitTextInputValue } from "@/lib/authoritativeTextInput";
import { dessertRecipeServings, dessertFavoritePayload, dessertFailureCopy, dessertChoiceFailureMessage } from "@/lib/dessertResult";
import { INGREDIENT_MEASUREMENT_ERROR_COPY, isIngredientMeasurementError } from "@/lib/ingredientMeasurementError";
import { dessertYieldOptions, LEGACY_DESSERT_YIELDS } from "@shared/dessertYields";
import RecipeChoiceCards, { useRecipeChoices, readRecipeChoiceResponse } from "@/components/beverage/BeverageChoiceCards";
import { useConsumerCopy } from "@/i18n/useConsumerCopy";
import { DESSERT_CHOICE_MESSAGES, type DessertChoiceMessage } from "@shared/dessertChoiceMessages";

const DESSERT_CATEGORIES = [
  { value: "surprise", label: "Surprise Me!" },
  { value: "pie", label: "Pie" },
  { value: "cake", label: "Cake" },
  { value: "cookies", label: "Cookies" },
  { value: "brownies", label: "Brownies" },
  { value: "cheesecake", label: "Cheesecake" },
  { value: "smoothie", label: "Smoothie" },
  { value: "frozen", label: "Frozen Dessert" },
  { value: "pudding", label: "Pudding / Custard" },
  { value: "nobake", label: "No-Bake Dessert" },
  { value: "bars", label: "Bars" },
  { value: "muffins", label: "Muffins" },
  { value: "cupcakes", label: "Cupcakes" },
];

const WEDDING_SERVING_SIZES = Object.values(LEGACY_DESSERT_YIELDS)
  .filter((option) => option.tiers)
  .map(({ value, label }) => ({ value, label }));

const FLAVOR_FAMILIES = [
  { value: "no-preference", label: "No Preference" },
  { value: "apple", label: "Apple" },
  { value: "strawberry", label: "Strawberry" },
  { value: "blueberry", label: "Blueberry" },
  { value: "lemon-lime", label: "Lemon / Lime" },
  { value: "peach", label: "Peach" },
  { value: "cherry", label: "Cherry" },
  { value: "mango", label: "Mango" },
  { value: "chocolate", label: "Chocolate" },
  { value: "vanilla", label: "Vanilla" },
  { value: "peanut-butter", label: "Peanut Butter" },
  { value: "cinnamon-spice", label: "Cinnamon / Spice" },
  { value: "coffee", label: "Coffee" },
  { value: "caramel", label: "Caramel" },
];

const DIETARY_OPTIONS = [
  { value: "low-sugar", label: "Low sugar" },
  { value: "gluten-free", label: "Gluten-free" },
  { value: "dairy-free", label: "Dairy-free" },
  { value: "high-protein", label: "High protein" },
  { value: "vegan", label: "Vegan" },
  { value: "low-calorie", label: "Low calorie" },
];

const CAKE_STYLES = [
  { value: "classic", label: "Classic Frosted" },
  { value: "semi-naked", label: "Semi-Naked (Light Frosting)" },
  { value: "naked", label: "Naked Cake (Minimal Frosting)" },
];

const CAKE_SPECIALTIES = [
  { value: "wedding-cake", label: "Wedding Cake" },
  { value: "birthday-cake", label: "Birthday Cake" },
  { value: "celebration-cake", label: "Celebration Cake" },
];
const DESSERT_TOUR_STEPS: TourStep[] = [
  {
    title: "Choose Dessert Type",
    description:
      "Pick what you’re in the mood for — cakes (including celebration and wedding-style cakes), pies, cookies, brownies, frozen desserts, or Surprise Me.",
  },
  {
    title: "Choose a Flavor Direction",
    description:
      "Select a flavor family like chocolate, vanilla, fruit, or spice. You can add extra details later if you want something specific.",
  },
  {
    title: "Customize the Style (Optional)",
    description:
      "Want something special? Add notes like layered cake, naked cake, wedding-style, rustic, bakery-style, or simple and clean.",
  },
  {
    title: "Select Serving Size",
    description:
      "Choose how many people you’re serving — from single portions to family-style, batches, or larger celebration desserts.",
  },
  {
    title: "Add Dietary Preferences",
    description:
      "Optional. Choose things like lower sugar, gluten-free, dairy-free, high-protein, or vegan.",
  },
  {
    title: "Create Your Dessert",
    description:
      "Tap Create and I’ll design a dessert that satisfies the craving, fits the occasion, and still respects your nutrition goals.",
  },
];

export default function DessertCreator() {
  const { t: translateHeading } = useHeadingCopy();
  const navigationLabel = useBackNavigationLabel();
  const [, setLocation] = useLocation();
  const isDesktop = useIsDesktop();
  const { toast } = useToast();
  const { t } = useConsumerCopy();
  const localizedChoiceFailures: Record<DessertChoiceMessage, string> = {
    [DESSERT_CHOICE_MESSAGES.identity]: t("Dessert identity could not be verified."),
    [DESSERT_CHOICE_MESSAGES.incomplete]: t("The dessert must include ingredients and complete preparation instructions."),
    [DESSERT_CHOICE_MESSAGES.finalChecks]: t("The final dessert did not pass recipe safety and identity checks."),
    [DESSERT_CHOICE_MESSAGES.budget]: t("No distinct dessert passed the recipe checks within this request's generation budget."),
  };
  const quickTour = useQuickTour("craving-desserts");
  // Get actual user ID from auth context for medical safety
  const { user } = useAuth();
  const userId = user?.id || "";

  const [cuisineOverrideEnabled, setCuisineOverrideEnabled] = useState(false);
  const [cuisineOverrideValue, setCuisineOverrideValue] = useState("");
  const [dietOverrideEnabled, setDietOverrideEnabled] = useState(false);
  const [dietOverrideValue, setDietOverrideValue] = useState("");
  const [customDessertDescription, setCustomDessertDescription] = useState("");
  const customDessertDescriptionRef = useRef<HTMLTextAreaElement>(null);
  const [dessertCategory, setDessertCategory] = useState("");
  const [flavorFamily, setFlavorFamily] = useState("");
  const [specificDessert, setSpecificDessert] = useState("");
  const specificDessertRef = useRef<HTMLInputElement>(null);
  const [servingSize, setServingSize] = useState("individual-1");
  const [dietaryPreference, setDietaryPreference] = useState("");
  const [customDietary, setCustomDietary] = useState("");
  const [cakeStyle, setCakeStyle] = useState("classic");
  const [cakeType, setCakeType] = useState("");
  const [instructionsExpanded, setInstructionsExpanded] = useState(false);
  const [showRecipeTotalNutrition, setShowRecipeTotalNutrition] = useState(false);
  const [activeStep, setActiveStep] = useState<number | null>(null);
  const [selectedDessert, setGeneratedDessert] = useState<any | null>(null);
  const {
    choices: dessertChoices, choiceNotice, selectedRecipe: generatedDessert,
    replaceChoices, clearChoices, removeChoice,
  } = useRecipeChoices("dessert", userId, selectedDessert, setGeneratedDessert,
    userId ? `mpm_dessert_creator_result:${userId}` : undefined);
  const activeAccount = useRef(userId);
  const generationEpoch = useRef(0);
  if (activeAccount.current !== userId) generationEpoch.current++;
  activeAccount.current = userId;

  const [progress, setProgress] = useState(0);
  const tickerRef = useRef<number | null>(null);
  const continueAnywayRef = useRef(false);
  const [isGenerating, setIsGenerating] = useState(false);
  const [dessertImageLoading, setDessertImageLoading] = useState(false);
  const [generationFailure, setGenerationFailure] = useState<GenerationFailureState>(HIDDEN_FAILURE);
  useEffect(() => {
    setIsGenerating(false);
    setDessertImageLoading(false);
    setGenerationFailure(HIDDEN_FAILURE);
  }, [userId]);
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

  // Safety PIN integration
  const [safetyEnabled, setSafetyEnabled] = useState(true);
  const [pendingGeneration, setPendingGeneration] = useState(false);

  // Flavor preference toggle - Personal = use user's palate, Neutral = for others
  const [flavorPersonal, setFlavorPersonal] = useState(true);
  const [keepItSimple, setKeepItSimple] = useState(false);
  const [cookMethod, setCookMethod] = useState("");

  // SafetyGuard preflight hook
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
    acknowledgeAdvisory,
  } = useSafetyGuardPrecheck();

  // Handle safety override continuation - auto-generate when override token received
  const handleSafetyOverride = (enabled: boolean, token?: string) => {
    setSafetyEnabled(enabled);
    if (token) {
      setOverrideToken(token);
      clearSafetyAlert(); // Clear banner on successful override
      setPendingGeneration(true);
    }
  };

  // Effect: Auto-generate when override token is set and generation is pending
  useEffect(() => {
    if (
      pendingGeneration &&
      (overrideToken || governanceOverrideToken) &&
      !isGenerating &&
      !safetyChecking
    ) {
      setPendingGeneration(false);
      handleGenerateDessert(false, overrideToken);
    }
  }, [pendingGeneration, overrideToken, governanceOverrideToken, isGenerating, safetyChecking]);

  useCopilotPageExplanation();

  useEffect(() => {
    document.title = "Dessert Creator | My Perfect Meals";
    window.scrollTo({ top: 0, behavior: "instant" });
  }, []);

  // Write-back: whenever generatedDessert is set (on mount-restore OR after a new generation)
  // and imageUrl is missing or still a data: URL, fetch the permanent S3 URL and write it
  // back into state. The localStorage save effect below fires again once imageUrl is an S3
  // URL, so subsequent restores always have a valid imageUrl. The S3-URL guard at the top
  // makes this safe to run on every generatedDessert change without looping.
  const initialImageRequest = useRef(false);
  const freshImageChoices = useRef(new Set<string>());
  useEffect(() => {
    if (!generatedDessert) return;
    const generationIntent = initialImageRequest.current ? "initial" : "restore";
    initialImageRequest.current = false;
    const url = generatedDessert.imageUrl;
    if (url && !url.startsWith('data:')) return; // Already has an S3 URL — nothing to do
    if (!generatedDessert.name) return;

    setDessertImageLoading(true);
    let cancelled = false;
    fetch(apiUrl("/api/meals/generate-image"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        generationIntent,
        mealId: generatedDessert.id,
        mealName: generatedDessert.name,
        mealType: "desserts",
        ingredients: generatedDessert.ingredients || [],
      }),
    })
      .then(r => r.json())
      .then(d => {
        if (!cancelled && activeAccount.current === userId && d.imageUrl) {
          setGeneratedDessert((prev: any) => prev?.id === generatedDessert.id
            ? { ...prev, imageUrl: d.imageUrl } : prev);
        }
      })
      .catch(() => {})
      .finally(() => { if (!cancelled) setDessertImageLoading(false); });
    return () => { cancelled = true; };
  }, [generatedDessert]); // eslint-disable-line react-hooks/exhaustive-deps

  // Image is now returned inline from the server — no client-side re-fetch needed.

  useEffect(() => {
    const options =
      dessertCategory === "cake" && cakeType === "wedding-cake"
        ? WEDDING_SERVING_SIZES
        : dessertYieldOptions(dessertCategory || "surprise");
    if (!options.some((option) => option.value === servingSize)) {
      setServingSize(
        dessertCategory === "cake" && cakeType === "wedding-cake"
          ? "medium-wedding"
          : options[0]?.value ?? "individual-1",
      );
    }
  }, [cakeType, dessertCategory, servingSize]);

  const startProgressTicker = () => {
    if (tickerRef.current) return;
    setProgress(0);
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
    setProgress(100);
  };

  const dessertActionRequest = (
    submittedDescription = customDessertDescription,
    submittedSpecificDessert = specificDessert,
  ) =>
    submittedDescription.trim() ||
    `${dessertCategory} ${flavorFamily} ${submittedSpecificDessert}`.trim();

  async function handleGenerateDessert(skipPreflight = false, overrideToken?: string, dietAdaptOverride = false) {
    const requestEpoch = ++generationEpoch.current;
    const isCurrentRequest = () => activeAccount.current === userId && generationEpoch.current === requestEpoch;
    const submittedDescription = await captureAuthoritativeTextValue(
      customDessertDescriptionRef.current,
      customDessertDescription,
    );
    const submittedSpecificDessert = await captureAuthoritativeTextValue(
      specificDessertRef.current,
      specificDessert,
      150,
    );
    if (!isCurrentRequest()) return;
    if (submittedDescription !== customDessertDescription) setCustomDessertDescription(submittedDescription);
    if (submittedSpecificDessert !== specificDessert) setSpecificDessert(submittedSpecificDessert);
    const userDietOverride = continueAnywayRef.current;
    continueAnywayRef.current = false;
    setDietAdaptedNotice(null);
    const hasCustomDescription = submittedDescription.trim().length > 0;

    if (!hasCustomDescription && !dessertCategory) {
      toast({
        title: "Missing Information",
        description: "Describe what you want to make, or select a dessert category.",
        variant: "destructive",
      });
      return;
    }

    if (!hasCustomDescription && !flavorFamily) {
      toast({
        title: "Missing Information",
        description: "Please select a flavor family.",
        variant: "destructive",
      });
      return;
    }

    // SafetyGuard preflight check if safety is enabled and no override
    if (safetyEnabled && !hasActiveOverride && !overrideToken) {
      const isSafe = await checkSafety(
        dessertActionRequest(submittedDescription, submittedSpecificDessert),
        "dessert_creator",
      );
      if (!isSafe) {
        return; // Banner will show automatically
      }
      if (!isCurrentRequest()) return;
    }

    // 🥗 Diet Guard precheck — advisory, fires at generate time
    if (!skipPreflight && activeDiet) {
      const requestText = `${dessertCategory} ${flavorFamily} ${submittedSpecificDessert}`.trim();
      const dietOk = checkDiet(requestText);
      if (!dietOk) {
        return; // DietGuardIntercept will show inline
      }
    }

    setIsGenerating(true);
    startProgressTicker();
    console.log("🍨 [DESSERT] Starting generation...", {
      dessertCategory,
      flavorFamily,
      specificDessert: submittedSpecificDessert,
      servingSize,
      safetyEnabled,
      hasOverrideToken: !!overrideToken,
    });

    let responseStatus: number | undefined;
    let responseData: any;
    try {
      setGenerationFailure(HIDDEN_FAILURE);
      console.log("🍨 [DESSERT] Calling API...");
      const res = await fetch(apiUrl("/api/meals/dessert-creator"), {
        method: "POST",
        headers: { "Content-Type": "application/json", ...getAuthHeaders() },
        body: JSON.stringify({
          choiceCount: 3,
          dessertCategory,
          flavorFamily,
          specificDessert: submittedSpecificDessert,
          servingSize,
          cakeStyle: dessertCategory === "cake" ? cakeStyle : undefined,
          cakeType:
            dessertCategory === "cake" && cakeType && cakeType !== "standard"
              ? cakeType
              : undefined,
          dietaryPreferences: [
            ...(dietaryPreference && dietaryPreference !== "none"
              ? [dietaryPreference]
              : []),
            ...(customDietary.trim() ? [customDietary.trim()] : []),
          ],
          safetyMode:
            !safetyEnabled && overrideToken ? "CUSTOM_AUTHENTICATED" : "STRICT",
          overrideToken: !safetyEnabled ? overrideToken : undefined,
          // Canonical acknowledgement is exact-action-bound server-side.
          // governanceOverrideToken remains for compatibility with older routes.
          advisoryOverrideToken: governanceOverrideToken,
          governanceOverrideToken,
          actionRequest: dessertActionRequest(submittedDescription, submittedSpecificDessert),
          authorizationAction: "dessert_creator",
          skipPalate: !flavorPersonal,
          strictMode: keepItSimple,
          customDessertDescription: submittedDescription.trim() || undefined,
          dietAdaptOverride,
          userDietOverride,
          cookMethod: cookMethod || undefined,
          ...(cuisineOverrideEnabled && cuisineOverrideValue ? { cultureOverride: cuisineOverrideValue } : {}),
          // dietOverride replaces the profile primary diet for this generation only.
          // Using the correct field name — old dietAdaptOverride/userDietOverride were ignored by the server.
          ...(dietOverrideEnabled && dietOverrideValue ? { dietOverride: dietOverrideValue } : {}),
        }),
      });

      console.log("🍨 [DESSERT] API response received:", res.status);

      const data = await res.json().catch(() => null);
      if (!isCurrentRequest()) return;
      responseStatus = res.status;
      responseData = data;

      if (data?.safetyBlocked || data?.safetyAmbiguous) {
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

      setSafetyEnabled(true);
      clearSafetyAlert();

      if (!res.ok) {
        console.error("🍨 Dessert Creator API Error:", res.status, data);

        if (data?.error === "ALLERGY_SAFETY_BLOCK") {
          throw new Error(`🚨 Safety Alert: ${data.message}`);
        }

        throw new Error(data?.error || "Generation failed");
      }

      console.log("🍨 [DESSERT] Parsed response data:", data);
      const choices = readRecipeChoiceResponse(data, "dessert");

      // 🥗 Scenario A: server already flagged diet adaptation — accept the dessert, show soft notice
      const userDiet = normalizeDiet(user?.dietaryRestrictions);
      if (choices.some((choice) => choice.dietAdapted)) {
        setDietAdaptedNotice(choices.find((choice) => choice.dietAdapted)?.dietNotice || `Adapted for your ${userDiet} diet.`);
        clearDietAlert();
      } else if (!skipPreflight && activeDiet && choices.some((choice) => !mealMatchesDiet(userDiet, choice))) {
        // 🥗 Scenario B fallback — only fires on initial generate, never on "let chef adapt" retry
        stopProgressTicker();
        setIsGenerating(false);
        triggerDietAlert([], `This dessert may not fully match your ${userDiet} diet.`);
        return;
      }

      stopProgressTicker();
      freshImageChoices.current = new Set(choices.map(choice => choice.id));
      initialImageRequest.current = false;
      replaceChoices(data);
      setDessertImageLoading(false); // Image is returned inline from the server

      toast({
        title: t("Dessert Choices Ready"),
        description: choices.length === 1
          ? t("Choose from {{count}} dessert recipe.", { count: choices.length })
          : t("Choose from {{count}} dessert recipes.", { count: choices.length }),
      });
    } catch (err: any) {
      if (!isCurrentRequest()) return;
      console.error("🍨 [DESSERT] Generation error:", err);
      stopProgressTicker();
      const errorMsg = err?.message || String(err) || "";
      if (isAllergyRelatedError(errorMsg)) {
        toast({
          title: "⚠️ ALLERGY ALERT",
          description: formatAllergyAlertDescription(errorMsg),
          variant: "warning",
        });
      } else {
        const failureCopy = dessertFailureCopy(responseStatus, responseData);
        const ownedMessage = dessertChoiceFailureMessage(responseStatus, responseData);
        setGenerationFailure({
          ...failureCopy,
          message: isIngredientMeasurementError(responseData) && responseStatus === 422
            ? t(INGREDIENT_MEASUREMENT_ERROR_COPY)
            : ownedMessage ? localizedChoiceFailures[ownedMessage] : failureCopy.message,
        });
      }
    } finally {
      if (isCurrentRequest()) setIsGenerating(false);
    }
  }

  function getNutrition(meal: any) {
    if (meal?.perServingNutrition) {
      return creatorMealNutrition(
        { ...meal, nutrition: meal.perServingNutrition, servings: 1 },
        1,
      );
    }
    const servings = dessertRecipeServings(meal);
    return creatorMealNutrition({ ...meal, servings }, servings);
  }

  function nutritionValue(source: any, key: "calories" | "protein" | "carbs" | "fat") {
    const aliases: Record<typeof key, string[]> = {
      calories: ["calories", "kcal"],
      protein: ["protein", "protein_g"],
      carbs: ["carbs", "carbohydrates", "carbs_g"],
      fat: ["fat", "fat_g"],
    };
    const raw = aliases[key].map((alias) => source?.[alias]).find((value) => value != null);
    const value = Number(raw ?? 0);
    return Number.isFinite(value) ? Math.round(value * 10) / 10 : 0;
  }

  function handleCategoryChange(category: string) {
    setDessertCategory(category);
    const options =
      category === "cake" && cakeType === "wedding-cake"
        ? WEDDING_SERVING_SIZES
        : dessertYieldOptions(category || "surprise");
    setServingSize(
      category === "cake" && cakeType === "wedding-cake"
        ? "medium-wedding"
        : options[0]?.value ?? "individual-1",
    );
  }

  return (
    <PhaseGate phase="PHASE_1_CORE" feature="dessert-creator">
      <motion.div
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.6 }}
        className="min-h-screen pb-safe-nav"
        style={{
          backgroundImage: "linear-gradient(rgba(0,0,0,0.44), rgba(0,0,0,0.40)), url('/images/dessert-creator-bg_2.jpg')",
          backgroundSize: "cover",
          backgroundPosition: "center 30%",
        }}
      >
        <MobileHeaderGuard>
        <div
          className="fixed top-0 left-0 right-0 z-50 bg-black/30 backdrop-blur-lg border-b border-white/10"
          style={{ paddingTop: "env(safe-area-inset-top, 0px)" }}
        >
          <div className="px-4 pb-3 flex items-center gap-2 flex-nowrap overflow-hidden">
            <h1 className="text-lg font-bold text-white truncate min-w-0">
              {translateHeading("Dessert Creator")}
            </h1>

            <div className="flex-grow" />
          </div>
        </div>
        </MobileHeaderGuard>

        <div
          className="max-w-2xl mx-auto px-4 pb-32"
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
          {/* Create with Chef Entry Point — Studio hidden */}
          <div className="relative mb-4 hidden">
            <div
              className="pointer-events-none absolute -inset-1 rounded-xl blur-md opacity-50"
              style={{
                background:
                  "radial-gradient(120% 120% at 50% 0%, rgba(251,146,60,0.5), rgba(239,68,68,0.25), rgba(0,0,0,0))",
              }}
            />
            <Card
              className="relative cursor-pointer transition-all duration-300 hover:scale-[1.02] active:scale-95 bg-gradient-to-r from-black via-orange-950/40 to-black backdrop-blur-lg border border-orange-400/30 rounded-xl shadow-md overflow-hidden hover:shadow-[0_0_30px_rgba(251,146,60,0.4)] hover:border-orange-500/50"
              data-testid="dessert-studio-entry"
              onClick={() => setLocation("/dessert-studio")}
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
                    <Sparkles className="h-4 w-4 flex-shrink-0 text-orange-500" />
                    <h3 className="text-sm font-semibold text-white">
                      {translateHeading("Chef's Dessert Studio")}
                    </h3>
                  </div>
                  <p className="text-xs text-white/80 ml-6">
                    Step-by-step guided dessert creation with Chef voice
                    assistance
                  </p>
                </div>
              </CardContent>
            </Card>
          </div>

          <Card className="shadow-2xl bg-black/10 backdrop-blur-lg border border-white/20 w-full max-w-xl mx-auto mb-6">
            <CardHeader className="pb-3">
              <CardTitle className="flex items-center gap-2 text-lg text-white">
                Quick Create
                <div className="flex-grow" />
                <HowThisWorksLink
                  featureKey="dessertCreator"
                  label="How It Works"
                />
              </CardTitle>
            </CardHeader>

            <CardContent className="space-y-4">
              {/* Prominent free-text input — when filled, dropdowns become optional */}
              <div>
                <label className="block text-md font-medium text-white mb-1">
                  What dessert do you want to make?
                  <span className="ml-2 text-xs text-orange-300 font-normal">
                    (type here to skip everything below)
                  </span>
                </label>
                <div className="relative">
                  <textarea
                    ref={customDessertDescriptionRef}
                    value={customDessertDescription}
                    onChange={(e) => commitTextInputValue(e, setCustomDessertDescription)}
                    onInput={(e) => commitTextInputValue(e, setCustomDessertDescription)}
                    onCompositionEnd={(e) => commitTextInputValue(e, setCustomDessertDescription)}
                    placeholder='e.g. "A rustic peach galette with almond frangipane" or "Dark chocolate lava cake, gluten-free"'
                    rows={3}
                    className="w-full rounded-lg bg-black/60 border border-orange-400/40 text-white placeholder-white/30 text-sm px-3 py-2 pr-8 focus:outline-none focus:ring-2 focus:ring-orange-400/60 resize-none"
                  />
                  {customDessertDescription && (
                    <TrashButton
                      onClick={() => setCustomDessertDescription("")}
                      size="sm"
                      ariaLabel="Clear dessert description"
                      title="Clear"
                      className="absolute top-2 right-2"
                    />
                  )}
                </div>
                <div className="mt-2 flex flex-wrap items-start justify-between gap-x-4 gap-y-2" data-testid="creator-input-actions">
                <VoiceInputButton
                  value={customDessertDescription}
                  onChange={setCustomDessertDescription}
                  mode="append"
                  separator=" "
                  label="Add dessert description by voice"
                  className="max-w-full items-start"
                />
                {import.meta.env.DEV && (
                  <PillButton
                    type="button"
                    data-testid="dessert-surprise-me"
                    active={dessertCategory === "surprise"}
                    variant="emerald"
                    aria-pressed={dessertCategory === "surprise"}
                    onClick={() => {
                      if (dessertCategory !== "surprise") handleCategoryChange("surprise");
                    }}
                    disabled={isGenerating || safetyChecking}
                    className="ml-auto shrink-0"
                  >
                    Surprise Me
                  </PillButton>
                )}
                </div>
                {customDessertDescription.trim().length > 0 && (
                  <p className="text-xs text-orange-300 mt-1">
                    We'll use your description — selections below are now optional.
                  </p>
                )}
              </div>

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

              <div className="flex items-center gap-2 text-white/30">
                <div className="flex-1 h-px bg-white/10" />
                <span className="text-xs">
                  {customDessertDescription.trim() ? "Options below are now optional" : "Or build step-by-step below"}
                </span>
                <div className="flex-1 h-px bg-white/10" />
              </div>

              <div>
                <label className="block text-md font-medium text-white mb-1">
                  Dessert Category {!customDessertDescription.trim() && <span className="text-orange-400">*</span>}
                </label>
                <Select
                  value={dessertCategory}
                  onValueChange={handleCategoryChange}
                >
                  <SelectTrigger className="w-full text-sm bg-black text-white border-white/30">
                    <SelectValue placeholder="Select dessert type" />
                  </SelectTrigger>
                  <SelectContent>
                    {DESSERT_CATEGORIES.map((cat) => (
                      <SelectItem key={cat.value} value={cat.value}>
                        {cat.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div>
                <label className="block text-sm font-medium text-white mb-2">
                  Cooking method <span className="text-white/40 font-normal">(optional)</span>
                </label>
                <div className="flex flex-wrap items-end gap-x-3 gap-y-3">
                  {[
                    { label: "Oven", emoji: "🔥" },
                    { label: "Stovetop", emoji: "🍳" },
                    { label: "Air Fryer", emoji: "💨" },
                    { label: "No-Bake", emoji: "❄️" },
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

              {dessertCategory === "cake" && (
                <>
                  <div>
                    <label className="block text-md font-medium text-white mb-1">
                      Cake Type (optional)
                    </label>
                    <Select value={cakeType} onValueChange={setCakeType}>
                      <SelectTrigger className="w-full text-sm bg-black text-white border-white/30">
                        <SelectValue placeholder="Standard cake" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="standard">Standard</SelectItem>
                        {CAKE_SPECIALTIES.map((c) => (
                          <SelectItem key={c.value} value={c.value}>
                            {c.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  <div>
                    <label className="block text-md font-medium text-white mb-1">
                      Cake Style
                    </label>
                    <Select value={cakeStyle} onValueChange={setCakeStyle}>
                      <SelectTrigger className="w-full text-sm bg-black text-white border-white/30">
                        <SelectValue placeholder="Select cake style" />
                      </SelectTrigger>
                      <SelectContent>
                        {CAKE_STYLES.map((style) => (
                          <SelectItem key={style.value} value={style.value}>
                            {style.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </>
              )}

              <div>
                <label className="block text-md font-medium text-white mb-1">
                  Flavor Family {!customDessertDescription.trim() && <span className="text-orange-400">*</span>}
                </label>
                <Select value={flavorFamily} onValueChange={setFlavorFamily}>
                  <SelectTrigger className="w-full text-sm bg-black text-white border-white/30">
                    <SelectValue placeholder="Select flavor" />
                  </SelectTrigger>
                  <SelectContent>
                    {FLAVOR_FAMILIES.map((flavor) => (
                      <SelectItem key={flavor.value} value={flavor.value}>
                        {flavor.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div>
                <label className="block text-md font-medium text-white mb-1">
                  Additional Flavor Notes (optional)
                </label>
                <div className="relative">
                  <input
                    ref={specificDessertRef}
                    value={specificDessert}
                    onChange={(e) => commitTextInputValue(e, setSpecificDessert, 150)}
                    onInput={(e) => commitTextInputValue(e, setSpecificDessert, 150)}
                    onCompositionEnd={(e) => commitTextInputValue(e, setSpecificDessert, 150)}
                    placeholder="e.g., with cream cheese frosting, extra cinnamon..."
                    className="w-full bg-black text-white border border-white/30 px-3 py-2 pr-8 rounded-lg text-sm placeholder:text-white/50"
                    maxLength={150}
                  />
                  {specificDessert && (
                    <TrashButton
                      onClick={() => setSpecificDessert("")}
                      size="sm"
                      ariaLabel="Clear flavor notes"
                      title="Clear"
                      className="absolute top-1/2 -translate-y-1/2 right-2"
                    />
                  )}
                </div>
                <p className="text-xs text-white/60 mt-1">
                  Add specific details or leave empty
                </p>
              </div>

              <div>
                <label className="block text-md font-medium text-white mb-1">
                  Recipe yield <span className="text-orange-400">*</span>
                </label>
                <p className="text-xs text-white/60 mb-2">
                  How much the recipe makes, not how much one person eats.
                </p>
                <Select value={servingSize} onValueChange={setServingSize}>
                  <SelectTrigger className="w-full text-sm bg-black text-white border-white/30">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {(dessertCategory === "cake" && cakeType === "wedding-cake"
                      ? WEDDING_SERVING_SIZES
                      : dessertYieldOptions(dessertCategory || "surprise")
                    ).map((size) => (
                      <SelectItem key={size.value} value={size.value}>
                        {size.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div>
                <label className="block text-md font-medium text-white mb-1">
                  Dietary Requirements (optional)
                </label>
                <Select
                  value={dietaryPreference}
                  onValueChange={setDietaryPreference}
                >
                  <SelectTrigger className="w-full text-sm bg-black text-white border-white/30">
                    <SelectValue placeholder="Select dietary requirement" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">None</SelectItem>
                    {DIETARY_OPTIONS.map((opt) => (
                      <SelectItem key={opt.value} value={opt.value}>
                        {opt.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              {/* SafetyGuard Preflight Banner */}
              <SafetyGuardBanner
                alert={safetyAlert}
                mealRequest={dessertActionRequest()}
                onDismiss={clearSafetyAlert}
                onOverrideSuccess={(token) =>
                  handleSafetyOverride(false, token)
                }
                onContinueAnyway={async () => {
                  if (await acknowledgeAdvisory(dessertActionRequest(), "dessert_creator")) {
                    setPendingGeneration(true);
                  }
                }}
              />

              {/* DietGuard Intercept — advisory panel, fires at generate time */}
              <DietGuardIntercept
                alert={dietAlert}
                onDecision={(decision) => {
                  if (decision === "pick_something_else") {
                    clearDietAlert();
                    clearChoices();
                  } else if (decision === "let_chef_adapt") {
                    setDietDecision("let_chef_adapt");
                    clearDietAlert();
                    handleGenerateDessert(true, undefined, true);
                  } else if (decision === "continue_anyway") {
                    continueAnywayRef.current = true;
                    clearDietAlert();
                    handleGenerateDessert(true);
                  }
                }}
                className="mt-3"
              />

              {/* Meal Safety Section */}
              <div className="mb-4 py-2 px-3 bg-black/30 rounded-lg border border-white/10 space-y-2">
                <MealSafetyHeading />
                <SafetyGuardToggle
                  safetyEnabled={safetyEnabled}
                  onSafetyChange={handleSafetyOverride}
                  disabled={isGenerating || safetyChecking}
                />
                <GlucoseGuardToggle disabled={isGenerating || safetyChecking} />
              </div>

              {/* Flavor Preference Section */}
              <div className="mb-4 py-2 px-3 bg-black/30 rounded-lg border border-white/10">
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

              {isGenerating || safetyChecking ? (
                <div className="max-w-md mx-auto mb-4 flex justify-center">
                  {safetyChecking ? (
                    <ThinkingDots label="Checking safety…" />
                  ) : (
                    <MealGenerationProgress
                      active={isGenerating}
                      context="dessert"
                      mode="options"
                    />
                  )}
                </div>
              ) : (
                <GlassButton
                  onClick={() => handleGenerateDessert()}
                  className="w-full bg-lime-600 flex items-center justify-center"
                >
                  Create My Dessert
                </GlassButton>
              )}

              {generationFailure.show && (
                <GenerationFailureBanner
                  message={generationFailure.message}
                  suggestedActions={generationFailure.suggestedActions}
                  onRetry={() => handleGenerateDessert()}
                  onDismiss={() => setGenerationFailure(HIDDEN_FAILURE)}
                  isRetrying={isGenerating}
                />
              )}
            </CardContent>
          </Card>

          <RecipeChoiceCards
            recipeKind="dessert"
            choices={dessertChoices}
            selectedId={generatedDessert?.id}
            notice={choiceNotice}
            disabled={isGenerating}
            onSelect={(choice) => {
              initialImageRequest.current = freshImageChoices.current.delete(choice.id);
              setGeneratedDessert(choice);
              setShowRecipeTotalNutrition(false);
              setInstructionsExpanded(false);
            }}
          />
          {dessertChoices.length > 0 && (
            <PillButton type="button" onClick={clearChoices} disabled={isGenerating}
              className="mb-6 text-sm">
              {t("Clear dessert choices")}
            </PillButton>
          )}
          {generatedDessert && (
            <div className="space-y-6">
              <Card className="bg-black/30 backdrop-blur-lg border border-white/20 shadow-xl rounded-2xl">
                <CardContent className="p-6">
                  <div className="mb-4">
                    <div className="flex items-center gap-2 mb-2">
                      <Sparkles className="h-5 w-5 text-yellow-500 shrink-0" />
                      <h3 className="text-xl font-bold text-white truncate leading-tight">
                        {generatedDessert.name}
                      </h3>
                    </div>
                    <div className="flex items-center justify-between">
                      <FavoriteButton
                        title={generatedDessert.name}
                        sourceType="dessert-creator"
                        mealData={dessertFavoritePayload(generatedDessert)}
                      />
                      <button
                        onClick={() => {
                          clearChoices();
                        }}
                        className="text-sm text-white/70 bg-white/10 px-3 py-1 rounded-lg transition-colors active:scale-[0.98]"
                      >
                        Create New
                      </button>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 mb-3">
                    <DietStyleBadge />
                    <MealClassificationPill dietClassification={generatedDessert.dietClassification} />
                    {dietAdaptedNotice && (
                      <DietAdaptedNotice
                        diet={normalizeDiet(user?.dietaryRestrictions)}
                      />
                    )}
                    <KosherProTip
                      dietClassification={generatedDessert.dietClassification}
                      isAdapted={!!dietAdaptedNotice}
                    />
                  </div>

                  <p className="text-white/90 mb-4">
                    {generatedDessert.description}
                  </p>

                  {generatedDessert.imageUrl ? (
                    <MealImageSlot
                      imageUrl={generatedDessert.imageUrl}
                      mealName={generatedDessert.name}
                      ingredients={generatedDessert.ingredients}
                      sourceType="dessert"
                      isLoading={dessertImageLoading}
                    />
                  ) : (
                    <div className="mb-4 p-4 rounded-xl bg-black/40 border border-orange-400/30 text-center">
                      <p className="text-white/70 text-sm mb-3">
                        This result was saved in an older session before images were stored. Generate a fresh dessert to get your image.
                      </p>
                      <button
                        onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
                        className="px-4 py-2 rounded-full bg-orange-600 text-white text-sm font-medium"
                      >
                        Scroll up to regenerate
                      </button>
                    </div>
                  )}

                  <div className="mb-4 p-3 bg-black/40 backdrop-blur-md border border-white/20 rounded-lg">
                    <div className="flex items-start gap-2 text-sm text-white">
                      <Users className="h-4 w-4 text-white" />
                      <div>
                        <span className="font-medium">Recipe yield:</span>{" "}
                        {generatedDessert.servingSize || `${dessertRecipeServings(generatedDessert)} servings`}
                        <span className="block text-xs text-white/65 mt-1">
                          Makes {dessertRecipeServings(generatedDessert)} servings; nutrition below is for one serving.
                        </span>
                      </div>
                    </div>
                  </div>

                  <ServingInstructionsBlock
                    servings={dessertRecipeServings(generatedDessert)}
                    mealName={generatedDessert.name}
                    description={generatedDessert.description}
                  />

                  <div className="flex items-center justify-between gap-3 mb-2">
                    <p className="text-xs text-white/70">
                      {showRecipeTotalNutrition ? "Nutrition for the whole recipe" : "Nutrition per slice, piece, or serving"}
                    </p>
                    {generatedDessert.nutrition && (
                      <button
                        type="button"
                        onClick={() => setShowRecipeTotalNutrition((current) => !current)}
                        aria-pressed={showRecipeTotalNutrition}
                        className="text-xs text-orange-300 hover:text-orange-200 underline underline-offset-2"
                      >
                        {showRecipeTotalNutrition ? "Show per serving" : "Show recipe total"}
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-4 text-center">
                    {(["calories", "protein", "carbs", "fat"] as const).map(
                      (key) => {
                        const nutritionSource = showRecipeTotalNutrition
                          ? generatedDessert.nutrition
                          : generatedDessert.perServingNutrition || getNutrition(generatedDessert);
                        const value = nutritionValue(nutritionSource, key);
                        return (
                          <div
                            key={key}
                            className="bg-black/40 backdrop-blur-md border border-white/20 p-3 rounded-md"
                          >
                            <div className="text-lg font-bold text-white">
                              {key === "calories"
                                ? caloriesText(generatedDessert, value)
                                : gramsText(generatedDessert, value)}
                            </div>
                            <div className="text-xs text-white capitalize">
                              {key}
                            </div>
                          </div>
                        );
                      },
                    )}
                  </div>

                  <div className="mb-4">
                    <div className="flex items-center justify-between gap-3 mb-2">
                      <div className="flex items-center gap-2">
                        <HealthBadgesPopover
                          badges={generatedDessert.medicalBadges || []}
                          align="start"
                        />
                        <h3 className="font-semibold text-white">
                          {translateHeading("Medical Safety")}
                        </h3>
                      </div>
                      {generatedDessert.alphaGalBadge && (
                        <AlphaGalBadge badge={generatedDessert.alphaGalBadge} />
                      )}
                      <TrashButton
                        size="sm"
                        appearance="meal-card"
                        ariaLabel="Remove dessert"
                        title="Remove dessert"
                        confirm={true}
                        confirmMessage="Remove this dessert?"
                        onClick={() => {
                          removeChoice(generatedDessert.id);
                        }}
                      />
                    </div>
                  </div>

                  {generatedDessert.ingredients?.length > 0 && (
                    <div className="mb-4">
                      <h4 className="font-semibold mb-2 text-white">
                        {translateHeading("Ingredients:")}
                      </h4>
                      <ul className="text-sm text-white/80 space-y-1">
                        {generatedDessert.ingredients.map(
                          (ing: any, i: number) => (
                            <li key={i}>
                              <IngredientDisplay ingredient={ing} legacyText={ing.displayText ||
                                `${ing.amount || ""} ${ing.unit || ""} ${ing.name || ing.item}`} />
                            </li>
                          ),
                        )}
                      </ul>
                    </div>
                  )}

                  {(() => {
                    const steps = normalizeInstructions(generatedDessert.instructions);
                    if (steps.length === 0) return null;
                    const visibleSteps = instructionsExpanded ? steps : steps.slice(0, 3);
                    return (
                      <div className="mb-4">
                        <h4 className="font-semibold mb-2 text-white">{translateHeading("Instructions:")}</h4>
                        <div className="space-y-2">
                          {visibleSteps.map((step, index) => (
                            <div key={index}
                              className={`flex items-start gap-3 p-2 rounded-lg cursor-pointer transition-colors select-none ${activeStep === index ? "bg-orange-500/20 border border-orange-500/40" : "hover:bg-white/5"}`}
                              onClick={() => setActiveStep(activeStep === index ? null : index)}>
                              <div className="min-w-[26px] h-[26px] w-[26px] rounded-full bg-orange-500 text-white flex items-center justify-center text-xs font-bold flex-shrink-0 mt-0.5">{index + 1}</div>
                              <p className="text-sm leading-relaxed text-white/85">{step}</p>
                            </div>
                          ))}
                        </div>
                        {steps.length > 3 && (
                          <button className="mt-2 text-xs text-orange-400 font-medium cursor-pointer active:text-orange-300 select-none"
                            onClick={() => { setInstructionsExpanded(!instructionsExpanded); if (instructionsExpanded) setActiveStep(null); }}>
                            {instructionsExpanded ? "Show less" : `Show all ${steps.length} steps`}
                          </button>
                        )}
                      </div>
                    );
                  })()}

                  {generatedDessert.reasoning && (
                    <div className="mb-4">
                      <h4 className="font-semibold mb-2 flex items-center gap-2 text-white">
                        <Brain className="h-4 w-4" />
                        Why This Works For You:
                      </h4>
                      <p className="text-sm text-white/80">
                        {generatedDessert.reasoning}
                      </p>
                    </div>
                  )}

                  {/* Standardized 3-Row Button Layout */}
                  <MealCardActions source="CravingDessertCreator" shoppingRecipe={generatedDessert}>
                    {/* Row 1: Add to Macros (full width) */}
                    <MealCardAction kind="macros"><GlassButton
                      onClick={() => {
                        setQuickView({
                          ...getNutrition(generatedDessert),
                          dateISO: new Date().toISOString().slice(0, 10),
                          mealSlot: "snacks",
                          source: "dessert-creator",
                          title: generatedDessert.name,
                        });
                        // Phase 4A: confirmed consumption event
                        import("@/lib/coachEvents").then(({ emitCoachEvent }) =>
                          emitCoachEvent({
                            eventType: "dessert_added_to_macros",
                            eventClass: "consumption",
                            sourceFeature: "dessert_creator",
                            entityType: "dessert",
                            metadata: { dessertName: generatedDessert?.name ?? "" },
                          })
                        );
                        setLocation(
                          "/biometrics?from=dessert-creator&view=macros",
                        );
                      }}
                      className="w-full bg-gradient-to-r from-zinc-900 via-zinc-800 to-black hover:from-zinc-800 hover:via-zinc-700 hover:to-zinc-900 text-white flex items-center justify-center text-center border border-white/30"
                    >
                      {t("Log Macros")}
                    </GlassButton></MealCardAction>

                    {/* Row 2: Add to Plan + Translate (50/50) */}
                    <div className="grid grid-cols-2 gap-2">
                      <MealCardAction kind="plan"><AddToMealPlanButton meal={generatedDessert} /></MealCardAction>
                      <TranslateToggle
                        content={{
                          name: generatedDessert.name,
                          description: generatedDessert.description,
                          instructions: generatedDessert.instructions,
                          ingredients: generatedDessert.ingredients,
                        }}
                        onTranslate={(translated) => {
                          if (activeAccount.current !== userId) return;
                          setGeneratedDessert((prev: any) =>
                            prev && prev.id === generatedDessert.id
                              ? {
                                  ...prev,
                                  name: translated.name,
                                  description:
                                    translated.description || prev.description,
                                  instructions:
                                    typeof translated.instructions === "string"
                                      ? translated.instructions
                                      : prev.instructions,
                                  ingredients:
                                    translated.ingredients || prev.ingredients,
                                }
                              : prev,
                          );
                        }}
                      />
                    </div>

                    {/* Row 3: Prepare with Chef + Share (50/50) */}
                    <div className="grid grid-cols-2 gap-2">
                      <MealCardAction kind="prepare"><GlassButton
                        onClick={() => {
                          const safeImageUrl = (() => {
                            const url = generatedDessert.imageUrl;
                            if (!url) return null;
                            if (url.startsWith("data:")) return null;
                            if (url.includes("oaidalleapiprodscus")) return null;
                            return url;
                          })();
                          const mealData = {
                            id: crypto.randomUUID(),
                            name: generatedDessert.name,
                            description: generatedDessert.description,
                            ingredients: generatedDessert.ingredients || [],
                            instructions: generatedDessert.instructions,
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
                        }}
                        className="flex-1 bg-lime-600 hover:bg-lime-500 text-white font-semibold text-xs flex items-center justify-center gap-1.5"
                      >
                        Enter Studio
                      </GlassButton></MealCardAction>
                      <MealCardAction kind="share"><ShareRecipeButton
                        source={generatedDessert}
                        recipe={{
                          name: generatedDessert.name,
                          description: generatedDessert.description,
                          nutrition: generatedDessert.nutrition,
                          instructions: generatedDessert.instructions,
                          ingredients: (generatedDessert.ingredients ?? []).map(
                            (ing: any) => ({
                              name: ing.name || ing.item,
                              amount: String(ing.amount ?? ""),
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

              <ShoppingAggregateBar
                recipes={[generatedDessert]}
                ingredients={generatedDessert.ingredients.map((ing: any) => ({
                  name: ing.name,
                  qty: ing.amount,
                  unit: ing.unit,
                }))}
                source="Dessert Creator"
                hideShareButton={true}
                aboveBottomNav={true}
              />
            </div>
          )}
        </div>

        <QuickTourModal
          isOpen={quickTour.shouldShow}
          onClose={quickTour.closeTour}
          title="How to Use Dessert Creator"
          steps={DESSERT_TOUR_STEPS}
          onDisableAllTours={() => quickTour.setGlobalDisabled(true)}
        />
      </motion.div>
    </PhaseGate>
  );
}
