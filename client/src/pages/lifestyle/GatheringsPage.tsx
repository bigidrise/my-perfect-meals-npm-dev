import { useState, useEffect, useRef } from "react";
import { IngredientDisplay } from "@/components/IngredientDisplay";
import { useConsumerCopy as useTranslation } from "@/i18n/useConsumerCopy";
import { useCreatorOptionLabels } from "@/i18n/useCreatorOptionLabels";
import { motion } from "framer-motion";
import { formatAmount } from "@/utils/formatAmount";
import { useMealImages } from "@/hooks/useMealImages";
import { MealImageSlot } from "@/components/ui/MealImageSlot";
import ThinkingDots from "@/components/ThinkingDots";
import MealGenerationProgress from "@/components/MealGenerationProgress";
import { useLocation } from "wouter";
import { writeChefHandoffMeal } from "@/lib/safeChefHandoff";
import { useCopilotPageExplanation } from "@/components/copilot/useCopilotPageExplanation";
import { apiUrl } from "@/lib/resolveApiBase";
import { getAuthHeaders } from "@/lib/auth";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { GlassButton } from "@/components/glass";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Progress } from "@/components/ui/progress";
import { Brain, Sparkles, ArrowLeft, ChefHat, Users, Star, Minus, Plus, Check, X, Mic, MicOff, ChevronDown, ChevronUp } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import {
  isAllergyRelatedError,
  formatAllergyAlertDescription,
} from "@/utils/allergyAlert";
import HealthBadgesPopover from "@/components/badges/HealthBadgesPopover";
import {
  generateMedicalBadges,
  getUserMedicalProfile,
} from "@/utils/medicalPersonalization";
import AddToMealPlanButton from "@/components/AddToMealPlanButton";
import ShareRecipeButton from "@/components/ShareRecipeButton";
import TranslateToggle from "@/components/TranslateToggle";
import { useAuth } from "@/contexts/AuthContext";
import { normalizeDiet, mealMatchesDiet } from "@/utils/dietaryFilter";
import { GlucoseGuardToggle } from "@/components/GlucoseGuardToggle";
import { FlavorToggle } from "@/components/FlavorToggle";
import { KeepItSimpleToggle } from "@/components/KeepItSimpleToggle";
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
import { useSafetyGuardPrecheck } from "@/hooks/useSafetyGuardPrecheck";
import { SafetyGuardBanner } from "@/components/SafetyGuardBanner";
import ShoppingAggregateBar from "@/components/ShoppingAggregateBar";
import { setQuickView } from "@/lib/macrosQuickView";
import { creatorMealNutrition as getMealNutrition } from "@/lib/mealMacroSnapshot";
import TrashButton from "@/components/ui/TrashButton";
import FavoriteButton from "@/components/FavoriteButton";
import { isPreparationGuide, savedRecipePackage, type PreparationGuide } from "@shared/recipePackage";
import { recipePackagesEnabled } from "@/lib/recipePackageGate";
import MobileHeaderGuard from "@/components/layout/MobileHeaderGuard";
import { useIsDesktop } from "@/hooks/useIsDesktop";
import { PillButton } from "@/components/ui/pill-button";
import { IconPillOption } from "@/components/ui/icon-pill-option";
import ServingInstructionsBlock from "@/components/ServingInstructionsBlock";
import PhaseGate from "@/components/PhaseGate";
import { normalizeInstructions } from "@/utils/normalizeInstructions";
import DietStyleBadge from "@/components/DietStyleBadge";
import MealClassificationPill from "@/components/MealClassificationPill";
import KosherProTip from "@/components/KosherProTip";
import {
  type DishCategory,
  type TraditionalDish,
  getHolidayDishes,
  getPopularDishes,
  getAllDishes,
} from "@/data/holidayTraditionalDishes";
import { HowThisWorksLink } from "@/components/ui/HowThisWorksLink";
import MealCardActions, { MealCardAction } from "@/components/MealCardActions";
// Types
// ─────────────────────────────────────────────
interface StructuredIngredient {
  name: string;
  quantity?: string | number;
  unit?: string;
  category?: string;
}

interface CourseMeal {
  id: string;
  name: string;
  imageUrl?: string;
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
  dietaryComplianceVerified?: boolean;
  dietClassification?: import("@/components/MealClassificationPill").DietClassification | null;
  courseType: "appetizer" | "main" | "side" | "dessert";
  courseLabel: string;
  assignedDish: string | null;
  isFamilySpecialty: boolean;
  servings: number;
  _fallback?: boolean;
}

type Situation = "holiday" | "camping" | "tailgating" | "outdoor";

// ─────────────────────────────────────────────
// Constants
// ─────────────────────────────────────────────
const SITUATIONS: Array<{ id: Situation; label: string; emoji: string }> = [
  { id: "holiday", label: "Holiday", emoji: "🎉" },
  { id: "camping", label: "Camping", emoji: "🏕️" },
  { id: "tailgating", label: "Tailgating", emoji: "🏈" },
  { id: "outdoor", label: "Great Outdoors", emoji: "🪵" },
];

const OUTDOOR_INGREDIENTS: Array<{ emoji: string; label: string }> = [
  { emoji: "🐟", label: "Trout" },
  { emoji: "🦌", label: "Venison" },
  { emoji: "🍄", label: "Wild Mushrooms" },
  { emoji: "🫐", label: "Blackberries" },
  { emoji: "🫎", label: "Elk" },
  { emoji: "🐠", label: "Salmon" },
  { emoji: "🦆", label: "Duck" },
  { emoji: "🐇", label: "Rabbit" },
  { emoji: "🥒", label: "Zucchini" },
  { emoji: "🥚", label: "Eggs" },
  { emoji: "🦃", label: "Wild Turkey" },
];

type OutdoorExperienceType = "simple" | "complete" | "gathering";

const OUTDOOR_EXPERIENCE_TYPES: Array<{
  id: OutdoorExperienceType;
  emoji: string;
  label: string;
  sublabel: string;
}> = [
  { id: "simple",    emoji: "🪓",  label: "Simple Preparation",   sublabel: "Just prep & cook it" },
  { id: "complete",  emoji: "🍽️", label: "Complete Meal",         sublabel: "One full outdoor meal" },
  { id: "gathering", emoji: "🎉",  label: "Gathering Experience",  sublabel: "Full multi-course" },
];

const OUTDOOR_METHODS: Array<{ emoji: string; label: string }> = [
  { emoji: "💨", label: "Smoker" },
  { emoji: "🍲", label: "Dutch Oven" },
  { emoji: "🍳", label: "Cast Iron" },
  { emoji: "🔥", label: "Campfire" },
  { emoji: "🌡️", label: "Open Flame" },
  { emoji: "♨️", label: "Grill" },
];

const HOLIDAY_EVENTS = [
  { id: "thanksgiving", label: "Thanksgiving", emoji: "🦃" },
  { id: "christmas", label: "Christmas", emoji: "🎄" },
  { id: "kwanzaa", label: "Kwanzaa", emoji: "🕯" },
  { id: "hanukkah", label: "Hanukkah", emoji: "🕎" },
  { id: "eid", label: "Eid", emoji: "🌙" },
  { id: "passover", label: "Passover", emoji: "✡️" },
  { id: "new-years", label: "New Year's", emoji: "🎆" },
  { id: "fourth-of-july", label: "Fourth of July", emoji: "🎇" },
];

const COURSE_COUNTS = [3, 4, 5] as const;

const COURSE_EMOJI: Record<string, string> = {
  appetizer: "🥗",
  main: "🍽",
  side: "🌿",
  dessert: "🍰",
};

// ─────────────────────────────────────────────
// Cache
// ─────────────────────────────────────────────
const CACHE_KEY = "ultimateExperience.cache.v1";

export type CachedExperienceState = {
  courses: CourseMeal[];
  servings: number;
  situation: Situation;
  eventType: string | null;
  generatedAtISO: string;
  harvestGuide?: PreparationGuide | null;
  harvestGuideCollapsed?: boolean;
  proteinSource?: string;
  cookingMethod?: string;
  outdoorExperienceType?: OutdoorExperienceType;
};

export function saveExperienceCache(state: CachedExperienceState) {
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify(state));
    return true;
  } catch { return false; }
}

export function loadExperienceCache(): CachedExperienceState | null {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed?.courses)) return null;
    if (!parsed.courses.length && !(recipePackagesEnabled && isPreparationGuide(parsed.harvestGuide))) return null;
    return parsed as CachedExperienceState;
  } catch {
    return null;
  }
}

function clearExperienceCache() {
  try {
    localStorage.removeItem(CACHE_KEY);
  } catch {}
}


// ─────────────────────────────────────────────
// Component
// ─────────────────────────────────────────────
export default function UltimateExperiencesPage() {
  const { t } = useTranslation();
  const optionLabels = useCreatorOptionLabels();
  useCopilotPageExplanation();
  const [, setLocation] = useLocation();
  const isDesktop = useIsDesktop();
  const { toast } = useToast();

  // ── Experience state (new) ───────────────────
  const [situation, setSituation] = useState<Situation | null>(null);
  const [selectedEvent, setSelectedEvent] = useState<string | null>(null);
  const [selectedDishes, setSelectedDishes] = useState<TraditionalDish[]>([]);
  const [familySpecialty, setFamilySpecialty] = useState("");
  const [customDishOpen, setCustomDishOpen] = useState<Record<string, boolean>>({});
  const [customDishText, setCustomDishText] = useState<Record<string, string>>({});
  const [familyRecipes, setFamilyRecipes] = useState("");
  const [dishAccordionOpen, setDishAccordionOpen] = useState(false);
  const [dishTabFilter, setDishTabFilter] = useState<"all" | "appetizer" | "main" | "side" | "dessert">("all");
  const [isListening, setIsListening] = useState(false);
  const recognitionRef = useRef<any>(null);
  const [totalCourses, setTotalCourses] = useState<3 | 4 | 5>(4);
  const [servings, setServings] = useState<number>(6);
  const [proteinSource, setProteinSource] = useState("");
  const [cookingMethod, setCookingMethod] = useState("");
  const [harvestGuide, setHarvestGuide] = useState<PreparationGuide | null>(null);
  const [harvestGuideCollapsed, setHarvestGuideCollapsed] = useState(false);
  const experienceGeneratedAtRef = useRef("");
  const cacheWriteFailedRef = useRef(false);
  const [outdoorExperienceType, setOutdoorExperienceType] = useState<OutdoorExperienceType>("simple");

  // ── Shared state (from CreateDishPage) ───────
  const [chefNotes, setChefNotes] = useState("");
  const [generatedCourses, setGeneratedCourses] = useState<CourseMeal[]>([]);
  const [generatedInSession, setGeneratedInSession] = useState(false);
  const { loadingImages, hydrateImages } = useMealImages(setGeneratedCourses, { mealType: "dinner" });
  const [progress, setProgress] = useState(0);
  const tickerRef = useRef<number | null>(null);
  const [isGenerating, setIsGenerating] = useState(false);
  const [stepsExpanded, setStepsExpanded] = useState<Record<string, boolean>>({});
  const [activeSteps, setActiveSteps] = useState<Record<string, number | null>>({});
  const [flavorPersonal, setFlavorPersonal] = useState(true);
  const [keepItSimple, setKeepItSimple] = useState(false);
  const [dietAdaptedNotice, setDietAdaptedNotice] = useState<string | null>(null);
  const [substitutedStarchTerms, setSubstitutedStarchTerms] = useState<string[]>([]);
  const [pendingGeneration, setPendingGeneration] = useState(false);

  const { user } = useAuth();
  const sweetenerPreferences = user?.sweetenerPreferences || [];
  const userId = user?.id || "";

  // ── Guard hooks (same as CreateDishPage) ─────
  const {
    alert: dietAlert,
    decision: dietDecision,
    checkDiet,
    clearAlert: clearDietAlert,
    setDecision: setDietDecision,
    triggerAlert: triggerDietAlert,
    activeDiet,
  } = useDietGuardPrecheck();

  const {
    alert: safetyAlert,
    checkSafety,
    clearAlert: clearSafetyAlert,
    setOverrideToken,
    overrideToken,
    hasActiveOverride,
  } = useSafetyGuardPrecheck();

  const {
    alert: starchAlert,
    decision: starchDecision,
    checkStarch,
    clearAlert: clearStarchAlert,
    setDecision: setStarchDecision,
    isBlocked: starchBlocked,
  } = useStarchGuardPrecheck();

  // ── Effects ──────────────────────────────────

  useEffect(() => {
    document.title = "My Perfect Gatherings | My Perfect Meals";
    window.scrollTo({ top: 0, behavior: "instant" });
  }, []);

  useEffect(() => {
    setDishAccordionOpen(false);
    setDishTabFilter("all");
    setFamilyRecipes("");
  }, [selectedEvent]);

  // Safe cache restore — generatedInSession stays false (no ShoppingBar cold-mount)
  useEffect(() => {
    const cached = loadExperienceCache();
    if (cached && (cached.courses.length || (recipePackagesEnabled && cached.harvestGuide))) {
      experienceGeneratedAtRef.current = cached.generatedAtISO || new Date().toISOString();
      setGeneratedCourses(cached.courses);
      setServings(cached.servings || 6);
      if (cached.situation) setSituation(cached.situation);
      if (cached.eventType) setSelectedEvent(cached.eventType);
      if (recipePackagesEnabled) {
        setHarvestGuide(isPreparationGuide(cached.harvestGuide) ? cached.harvestGuide : null);
        setHarvestGuideCollapsed(cached.harvestGuideCollapsed ?? false);
        setProteinSource(cached.proteinSource ?? "");
        setCookingMethod(cached.cookingMethod ?? "");
        setOutdoorExperienceType(cached.outdoorExperienceType ?? "simple");
      } else {
        const needImages = cached.courses.filter((c: any) => !c.imageUrl);
        if (needImages.length > 0) hydrateImages(needImages);
      }
    }
  }, []);

  useEffect(() => {
    if (generatedCourses.length > 0 || (recipePackagesEnabled && harvestGuide)) {
      const cached = saveExperienceCache({
        courses: generatedCourses,
        servings,
        situation: situation || "holiday",
        eventType: selectedEvent,
        generatedAtISO: recipePackagesEnabled
          ? experienceGeneratedAtRef.current || new Date().toISOString()
          : new Date().toISOString(),
        ...(recipePackagesEnabled ? {
          harvestGuide, harvestGuideCollapsed, proteinSource, cookingMethod, outdoorExperienceType,
        } : {}),
      });
      if (!cached && !cacheWriteFailedRef.current) {
        toast({ title: t("Experience could not be cached"),
          description: t("Your browser storage is full or unavailable. Save to Favorites to keep this experience."),
          variant: "destructive" });
      }
      cacheWriteFailedRef.current = !cached;
    }
  }, [generatedCourses, servings,
    recipePackagesEnabled ? harvestGuide : null,
    recipePackagesEnabled ? harvestGuideCollapsed : null,
    recipePackagesEnabled ? proteinSource : null,
    recipePackagesEnabled ? cookingMethod : null,
    recipePackagesEnabled ? outdoorExperienceType : null,
    recipePackagesEnabled ? situation : null,
    recipePackagesEnabled ? selectedEvent : null]);

  const packageFavorite = recipePackagesEnabled && harvestGuide
    ? savedRecipePackage({
        version: 1,
        id: experienceGeneratedAtRef.current,
        source: "great-outdoors",
        preparationGuide: harvestGuide,
        meals: generatedCourses,
        servings,
      }, "create-dish")
    : null;

  // Starch guard runs on combined input
  useEffect(() => {
    const combinedInput = [
      selectedEvent,
      selectedDishes.map((d) => d.name).join(" "),
      familySpecialty,
      chefNotes,
    ]
      .filter(Boolean)
      .join(" ");
    if (combinedInput.trim().length >= 3 && starchDecision === "pending") {
      checkStarch(combinedInput);
    }
  }, [selectedDishes, familySpecialty, chefNotes, starchDecision, checkStarch]);

  // When event changes, pre-select popular dishes
  useEffect(() => {
    if (selectedEvent) {
      const popular = getPopularDishes(selectedEvent);
      setSelectedDishes(popular);
    } else {
      setSelectedDishes([]);
    }
  }, [selectedEvent]);

  // Safety override flow
  const handleSafetyOverride = (_enabled: boolean, token?: string) => {
    if (token) {
      setOverrideToken(token);
      clearSafetyAlert();
      setPendingGeneration(true);
    }
  };

  useEffect(() => {
    if (pendingGeneration && overrideToken && !isGenerating) {
      setPendingGeneration(false);
      handleGenerateExperience(true);
    }
  }, [pendingGeneration, overrideToken, isGenerating]);

  // ── Progress ticker ───────────────────────────
  const startProgressTicker = () => {
    if (tickerRef.current) return;
    setProgress(0);
    tickerRef.current = window.setInterval(() => {
      setProgress((p) => {
        if (p < 90) {
          const next = p + Math.max(1, Math.floor((90 - p) * 0.04));
          return Math.min(next, 90);
        }
        return p;
      });
    }, 200);
  };

  const stopProgressTicker = () => {
    if (tickerRef.current) {
      clearInterval(tickerRef.current);
      tickerRef.current = null;
    }
    setProgress(100);
  };

  // ── Dish picker helpers ───────────────────────
  const toggleDish = (dish: TraditionalDish) => {
    setSelectedDishes((prev) => {
      const exists = prev.some((d) => d.name === dish.name);
      if (exists) return prev.filter((d) => d.name !== dish.name);
      return [...prev, dish];
    });
  };

  const isDishSelected = (dish: TraditionalDish) =>
    selectedDishes.some((d) => d.name === dish.name);

  // ── Build preflight prompt ────────────────────
  const buildPreflightPrompt = () =>
    [
      selectedEvent ? `${selectedEvent} dinner` : situation,
      selectedDishes.map((d) => d.name).join(", "),
      familySpecialty,
      chefNotes,
    ]
      .filter(Boolean)
      .join(", ");

  // ── Main generation handler ───────────────────
  const handleGenerateExperience = async (
    skipPreflight = false,
    dietAdaptOverride = false,
  ) => {
    setDietAdaptedNotice(null);

    if (!situation) {
      toast({
        title: t("Choose a situation"),
        description: t("Pick Holiday, Camping, Tailgating, or Great Outdoors to get started."),
        variant: "destructive",
      });
      return;
    }

    if (situation === "holiday" && !selectedEvent) {
      toast({
        title: t("Choose a holiday"),
        description: t("Select the holiday you're celebrating."),
        variant: "destructive",
      });
      return;
    }

    if (situation === "outdoor" && !proteinSource.trim()) {
      toast({
        title: t("What did you find or harvest?"),
        description: t("Enter what you found, caught, or grew to get your Nature-to-Table Guide."),
        variant: "destructive",
      });
      return;
    }

    const preflightPrompt = buildPreflightPrompt();

    // DietGuard preflight
    if (!skipPreflight && activeDiet && dietDecision !== "let_chef_adapt") {
      const dietOk = checkDiet(preflightPrompt);
      if (!dietOk) return;
    }

    // SafetyGuard preflight
    if (!skipPreflight && !hasActiveOverride) {
      const isSafe = await checkSafety(preflightPrompt, "ultimate-experience");
      if (!isSafe) return;
    }

    // StarchGuard preflight
    if (!skipPreflight && starchDecision !== "let_chef_pick") {
      const starchOk = checkStarch(preflightPrompt);
      if (!starchOk) return;
    }

    const chefSubstituting =
      starchDecision === "let_chef_pick" && starchAlert.matchedTerms.length > 0;
    if (chefSubstituting) {
      setSubstitutedStarchTerms(starchAlert.matchedTerms);
    } else {
      setSubstitutedStarchTerms([]);
    }

    setIsGenerating(true);
    startProgressTicker();

    try {
      const response = await fetch(apiUrl("/api/gatherings/generate"), {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json", ...getAuthHeaders() },
        body: JSON.stringify({
          situation,
          eventType: selectedEvent || undefined,
          selectedDishes: selectedDishes.map((d) => ({
            name: d.name,
            category: d.category,
          })),
          familySpecialty: familySpecialty.trim() || undefined,
          notes: chefNotes.trim() || undefined,
          totalCourses,
          servingSize: servings,
          userId,
          dietaryRestrictions: Array.isArray(user?.dietaryRestrictions)
            ? user.dietaryRestrictions
            : [],
          sweetenerPreferences,
          dietAdaptOverride,
          flavorPersonal,
          keepItSimple,
          proteinSource: proteinSource.trim() || undefined,
          cookingMethod: cookingMethod || undefined,
          experienceType: situation === "outdoor" ? outdoorExperienceType : undefined,
        }),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.message || "Failed to generate experience");
      }

      const userDiet = normalizeDiet(user?.dietaryRestrictions);
      if (data.dietAdapted) {
        setDietAdaptedNotice(
          data.dietNotice || `Adapted for your ${userDiet} diet.`,
        );
        clearDietAlert();
      }

      stopProgressTicker();
      setIsGenerating(false);
      const courses: CourseMeal[] = data.courses || [];
      experienceGeneratedAtRef.current = new Date().toISOString();
      setGeneratedCourses(courses);
      setHarvestGuide(data.harvestGuide || null);
      setHarvestGuideCollapsed(false);
      setGeneratedInSession(true);

      saveExperienceCache({
        courses,
        servings,
        situation,
        eventType: selectedEvent,
        generatedAtISO: experienceGeneratedAtRef.current,
        ...(recipePackagesEnabled ? {
          harvestGuide: data.harvestGuide || null, harvestGuideCollapsed: false,
          proteinSource, cookingMethod, outdoorExperienceType,
        } : {}),
      });

      // Fire image generation for all courses in parallel — non-blocking
      if (courses.length > 0) {
        hydrateImages(courses, { initialGeneration: true });
      }

      toast({
        title:
          situation === "outdoor" && outdoorExperienceType === "simple"
            ? t("Your preparation guide is ready!")
            : t("Your experience is ready!"),
        description:
          situation === "outdoor" && outdoorExperienceType === "simple"
            ? t("Nature-to-Table Guide ready for {{food}}.", { food: proteinSource })
            : situation === "outdoor" && outdoorExperienceType === "complete"
              ? t("Your Great Outdoors complete meal is ready.")
              : t("{{count}}-course {{occasion}} meal crafted for {{people}} people.", { count: courses.length, occasion: optionLabels[HOLIDAY_EVENTS.find(h => h.id === selectedEvent)?.label ?? SITUATIONS.find(s => s.id === situation)?.label ?? ""] ?? selectedEvent ?? situation, people: servings }),
      });
    } catch (error: any) {
      stopProgressTicker();
      const errorMsg = error.message || "";
      if (isAllergyRelatedError(errorMsg)) {
        toast({
          title: "Allergy Alert",
          description: formatAllergyAlertDescription(errorMsg),
          variant: "warning",
          duration: 10000,
        });
      } else {
        toast({
          title: t("Something went wrong"),
          description: t("Unable to generate the experience. Please try again."),
          variant: "destructive",
        });
      }
    } finally {
      setIsGenerating(false);
    }
  };

  // ── Aggregate all ingredients across courses for shopping bar ──
  const allIngredients = generatedCourses.flatMap((course) =>
    (course.ingredients || []).map((ing: StructuredIngredient) => ({
      name: ing.name,
      qty:
        typeof ing.quantity === "string"
          ? parseFloat(ing.quantity) || undefined
          : ing.quantity,
      unit: ing.unit,
    })),
  );

  // ── JSX ───────────────────────────────────────
  return (
    <PhaseGate phase="PHASE_1_CORE" feature="create-dish">
      <motion.div
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.6 }}
        className="min-h-screen pb-safe-nav"
        style={{
          backgroundImage: "linear-gradient(rgba(2,8,4,0.80), rgba(1,5,2,0.76)), url('/images/gatherings-hero-bg.jpg')",
          backgroundSize: "cover",
          backgroundPosition: "center",
          backgroundAttachment: "fixed",
        }}
      >
        <MobileHeaderGuard>
          <div
            className="fixed top-0 left-0 right-0 z-50 bg-black/40 backdrop-blur-lg border-b border-orange-400/20"
            style={{ paddingTop: "env(safe-area-inset-top, 0px)" }}
          >
            <div className="px-4 py-3 flex items-center gap-2 flex-nowrap overflow-hidden">
              <div className="flex items-center gap-2 min-w-0">
                <Star className="h-4 w-4 text-amber-400 flex-shrink-0" />
                <h1 className="text-lg font-bold text-white truncate">
                  {t("lifestyle.gatheringsTitle")}
                </h1>
              </div>
              <div className="flex-grow" />
            </div>
          </div>
        </MobileHeaderGuard>

        <div
          className={`max-w-2xl mx-auto px-4 pt-28 ${generatedCourses.length > 0 ? "pb-32" : "pb-8"}`}
        >
          {!isDesktop && (
            <button
              onClick={() => setLocation("/lifestyle")}
              className="flex items-center gap-1.5 text-orange-400 hover:text-orange-300 mb-4 transition-colors"
            >
              <ArrowLeft className="h-4 w-4" />
              <span className="text-sm font-medium">{t("Back")}</span>
            </button>
          )}

          {/* Hub Intro — matches Pairings Hub pattern */}
          <div className="text-center mb-6">
            <h2 className="text-2xl font-bold text-white mb-2">{t("Gather & Feast")}</h2>
            <p className="text-sm text-white/70">{t("AI-planned multi-course meals for holidays, camping, tailgates, and every occasion.")}</p>
          </div>
          <div className="flex justify-end">
            <HowThisWorksLink featureKey="gatherings" labelKey="tutorialControl.howItWorks" />
          </div>

          <div className="w-full max-w-4xl mx-auto">
            <div>
              <Card className="shadow-2xl bg-black/10 backdrop-blur-lg border border-orange-400/20 w-full max-w-xl mx-auto">
                <CardHeader className="pb-3">
                  <CardTitle className="flex items-center gap-2 text-xl text-white">
                    <Star className="h-5 w-5 text-amber-400" />
                    {t("Plan Your Gathering")}
                  </CardTitle>
                  <p className="text-sm text-white/60 mt-1">
                    {t("Full multi-course meals for holidays, camping, tailgates, Great Outdoors & more")}
                  </p>
                </CardHeader>
                <CardContent className="space-y-5">

                  {/* ── LAYER 1: Situation ── */}
                  <div>
                    <label className="block text-sm font-medium mb-3 text-white">
                      {t("What's the occasion?")}
                    </label>
                    <div className="flex flex-wrap items-end gap-x-3 gap-y-3">
                      {SITUATIONS.map((s) => (
                        <IconPillOption
                          key={s.id}
                          icon={s.emoji}
                          label={optionLabels[s.label] ?? s.label}
                          active={situation === s.id}
                          onClick={() => {
                            setSituation(s.id);
                            setSelectedEvent(null);
                            setSelectedDishes([]);
                            setProteinSource("");
                            setCookingMethod("");
                            setHarvestGuide(null);
                            setOutdoorExperienceType("simple");
                          }}
                          disabled={isGenerating}
                        />
                      ))}
                    </div>
                  </div>

                  {/* ── LAYER 2: Holiday Event ── */}
                  {situation === "holiday" && (
                    <div>
                      <label className="block text-sm font-medium mb-3 text-white">
                        {t("Which holiday?")}
                      </label>
                      <div className="flex flex-wrap items-end gap-x-3 gap-y-3">
                        {HOLIDAY_EVENTS.map((h) => (
                          <IconPillOption
                            key={h.id}
                            icon={h.emoji}
                            label={optionLabels[h.label] ?? h.label}
                            active={selectedEvent === h.id}
                            onClick={() =>
                              setSelectedEvent(selectedEvent === h.id ? null : h.id)
                            }
                            disabled={isGenerating}
                          />
                        ))}
                      </div>
                    </div>
                  )}

                  {/* ── LAYER 3a: Family Recipes (NEW — above dish picker) ── */}
                  {situation === "holiday" && selectedEvent && (
                    <div>
                      <div className="flex items-center justify-between mb-2">
                        <label className="block text-sm font-medium text-white">
                          {t("Family Recipes")}
                          <span className="ml-1.5 text-white/40 font-normal text-xs">{t("(optional)")}</span>
                        </label>
                        <div className="flex flex-col items-center gap-0.5">
                          <PillButton
                            type="button"
                            active={isListening}
                            variant="rose"
                            onClick={() => {
                              if (isListening) {
                                recognitionRef.current?.stop();
                                recognitionRef.current = null;
                                setIsListening(false);
                                return;
                              }
                              const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
                              if (!SR) {
                                toast({ title: t("Voice not supported"), description: t("Try typing instead."), duration: 3000 });
                                return;
                              }
                              const rec = new SR();
                              rec.lang = "en-US";
                              rec.continuous = true;
                              rec.interimResults = false;
                              rec.onstart = () => setIsListening(true);
                              rec.onend = () => {
                                if (recognitionRef.current) {
                                  setIsListening(false);
                                  recognitionRef.current = null;
                                }
                              };
                              rec.onerror = () => {
                                setIsListening(false);
                                recognitionRef.current = null;
                              };
                              rec.onresult = (e: any) => {
                                const results = Array.from(e.results as SpeechRecognitionResultList);
                                const newText = results
                                  .slice(e.resultIndex)
                                  .map((r: any) => r[0].transcript)
                                  .join(" ");
                                if (newText.trim()) {
                                  setFamilyRecipes((prev) => (prev ? prev + " " + newText.trim() : newText.trim()));
                                }
                              };
                              recognitionRef.current = rec;
                              rec.start();
                            }}
                          >
                            {isListening ? <MicOff className="h-3 w-3" /> : <Mic className="h-3 w-3" />}
                          </PillButton>
                          <span className={`text-[9px] font-semibold uppercase tracking-wide ${isListening ? "text-rose-400" : "text-white/50"}`}>
                            {isListening ? t("Stop") : t("Voice")}
                          </span>
                        </div>
                      </div>
                      <textarea
                        value={familyRecipes}
                        onChange={(e) => setFamilyRecipes(e.target.value)}
                        placeholder={t("Paste or describe a recipe:\n\"Grandma's mac and cheese — sharp cheddar, evaporated milk, baked crust\"\n\"Aunt Carol's collard greens with smoked turkey neck\"")}
                        className="w-full px-3 py-2.5 bg-white/5 backdrop-blur-sm text-white placeholder:text-white/30 border border-orange-400/20 rounded-lg h-28 resize-none text-sm leading-relaxed focus:outline-none focus:border-orange-400/50"
                        maxLength={1000}
                        disabled={isGenerating}
                      />
                      <p className="text-xs text-white/30 mt-1 text-right">{familyRecipes.length}/1000</p>
                      {familyRecipes.trim() && (
                        <p className="text-xs text-orange-400/80 mt-0.5">
                          {t("Your family recipes will be preserved and adapted to your dietary needs")}
                        </p>
                      )}
                    </div>
                  )}

                  {/* ── LAYER 3b: Traditional Dish Picker (collapsible + tabbed) ── */}
                  {situation === "holiday" && selectedEvent && (() => {
                    const holidayData = getHolidayDishes(selectedEvent);
                    if (!holidayData) return null;

                    const allSections: Array<{ label: string; category: DishCategory; dishes: TraditionalDish[] }> = [
                      { label: "Starters", category: "appetizer", dishes: holidayData.appetizers },
                      { label: "Mains",    category: "main",      dishes: holidayData.mains },
                      { label: "Sides",    category: "side",      dishes: holidayData.sides },
                      { label: "Desserts", category: "dessert",   dishes: holidayData.desserts },
                    ];

                    const TABS: Array<{ id: "all" | DishCategory; label: string }> = [
                      { id: "all",       label: t("✨ All") },
                      { id: "appetizer", label: t("🥗 Starters") },
                      { id: "main",      label: t("🍽 Mains") },
                      { id: "side",      label: t("🌿 Sides") },
                      { id: "dessert",   label: t("🍰 Desserts") },
                    ];

                    const visibleSections = dishTabFilter === "all"
                      ? allSections
                      : allSections.filter((s) => s.category === dishTabFilter);

                    return (
                      <div>
                        {/* Accordion toggle */}
                        <button
                          onClick={() => setDishAccordionOpen((o) => !o)}
                          className="w-full flex items-center justify-between px-4 py-3 rounded-xl bg-black/40 backdrop-blur-sm border border-white/10 hover:border-orange-400/30 transition-all"
                          disabled={isGenerating}
                        >
                          <div className="flex flex-col items-start">
                            <span className="text-sm font-medium text-white">{t("Traditional Dishes")}</span>
                            <span className="text-xs text-white/50 mt-0.5">
                              {selectedDishes.length > 0
                                ? t("{{count}} selected · tap to customize", { count: selectedDishes.length })
                                : t("Tap to choose dishes (optional)")}
                            </span>
                          </div>
                          {dishAccordionOpen
                            ? <ChevronUp className="h-4 w-4 text-white/40" />
                            : <ChevronDown className="h-4 w-4 text-white/40" />}
                        </button>

                        {/* Expanded content */}
                        {dishAccordionOpen && (
                          <div className="mt-3 space-y-3">
                            {/* Category tabs */}
                            <div className="flex gap-2 overflow-x-auto pb-1 no-scrollbar">
                              {TABS.map((tab) => (
                                <PillButton
                                  key={tab.id}
                                  active={dishTabFilter === tab.id}
                                  variant="amber"
                                  onClick={() => setDishTabFilter(tab.id as any)}
                                  disabled={isGenerating}
                                  className="whitespace-nowrap shrink-0 px-4 py-1.5 text-xs"
                                >
                                  {tab.label}
                                </PillButton>
                              ))}
                            </div>

                            {/* Dish pills for active tab */}
                            {visibleSections.map((section) => {
                              const isOpen = !!customDishOpen[section.label];
                              const inputVal = customDishText[section.label] || "";
                              const confirmCustom = () => {
                                const trimmed = inputVal.trim();
                                if (!trimmed) return;
                                const customDish: TraditionalDish = { name: trimmed, category: section.category };
                                if (!isDishSelected(customDish)) setSelectedDishes((prev) => [...prev, customDish]);
                                setCustomDishText((prev) => ({ ...prev, [section.label]: "" }));
                                setCustomDishOpen((prev) => ({ ...prev, [section.label]: false }));
                              };

                              return (
                                <div key={section.label}>
                                  {dishTabFilter === "all" && (
                                    <p className="text-xs text-white/40 font-semibold uppercase tracking-wider mb-1.5">
                                      {optionLabels[section.label] ?? section.label}
                                    </p>
                                  )}
                                  <div className="flex flex-wrap gap-1.5">
                                    {section.dishes.map((dish) => {
                                      const selected = isDishSelected(dish);
                                      return (
                                        <PillButton
                                          key={dish.name}
                                          active={selected}
                                          variant="amber"
                                          onClick={() => toggleDish(dish)}
                                          disabled={isGenerating}
                                          className="text-xs px-3 py-1"
                                        >
                                          {selected && <Check className="h-3 w-3 mr-1" />}
                                          {dish.name}
                                        </PillButton>
                                      );
                                    })}

                                    {/* Custom dishes already added in this category */}
                                    {selectedDishes
                                      .filter((d) => d.category === section.category && !section.dishes.some((sd) => sd.name === d.name))
                                      .map((d) => (
                                        <PillButton
                                          key={d.name}
                                          active={true}
                                          variant="amber"
                                          onClick={() => toggleDish(d)}
                                          disabled={isGenerating}
                                          className="text-xs px-3 py-1"
                                        >
                                          <Check className="h-3 w-3 mr-1" />
                                          {d.name}
                                        </PillButton>
                                      ))}

                                    {/* + Custom */}
                                    {!isOpen && (
                                      <button
                                        onClick={() => setCustomDishOpen((prev) => ({ ...prev, [section.label]: true }))}
                                        className="px-3 py-1 rounded-full text-xs font-medium border border-dashed border-white/30 text-white/50 bg-transparent hover:border-orange-400/50 hover:text-orange-300 transition-all"
                                      >
                                        {t("+ Add yours")}
                                      </button>
                                    )}
                                  </div>

                                  {isOpen && (
                                    <div className="flex items-center gap-1.5 mt-2">
                                      <input
                                        autoFocus
                                        type="text"
                                        value={inputVal}
                                        onChange={(e) => setCustomDishText((prev) => ({ ...prev, [section.label]: e.target.value }))}
                                        onKeyDown={(e) => {
                                          if (e.key === "Enter") confirmCustom();
                                          if (e.key === "Escape") setCustomDishOpen((prev) => ({ ...prev, [section.label]: false }));
                                        }}
                                        placeholder={{ appetizer: t("Your starter…"), main: t("Your main…"), side: t("Your side…"), dessert: t("Your dessert…") }[section.category]}
                                        className="flex-1 px-3 py-1.5 bg-white/5 backdrop-blur-sm text-white placeholder:text-white/30 border border-orange-400/40 rounded-full text-xs focus:outline-none focus:border-orange-400"
                                        maxLength={100}
                                      />
                                      <button onClick={confirmCustom} disabled={!inputVal.trim()} className="w-7 h-7 rounded-full bg-orange-500 text-white flex items-center justify-center disabled:opacity-40 transition-all active:scale-95">
                                        <Check className="h-3.5 w-3.5" />
                                      </button>
                                      <button onClick={() => setCustomDishOpen((prev) => ({ ...prev, [section.label]: false }))} className="w-7 h-7 rounded-full bg-white/10 text-white/60 flex items-center justify-center transition-all active:scale-95">
                                        <X className="h-3.5 w-3.5" />
                                      </button>
                                    </div>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    );
                  })()}

                  {/* ── Great Outdoors: Experience type + Ingredient + Cooking method ── */}
                  {situation === "outdoor" && (
                    <div className="space-y-4">
                      {/* What Would You Like To Create? */}
                      <div>
                        <label className="block text-sm font-medium mb-3 text-white">
                          {t("What would you like to create?")}
                        </label>
                        <div className="flex flex-wrap items-end gap-x-3 gap-y-3">
                          {OUTDOOR_EXPERIENCE_TYPES.map((t) => (
                            <IconPillOption
                              key={t.id}
                              icon={t.emoji}
                              label={optionLabels[t.label] ?? t.label}
                              active={outdoorExperienceType === t.id}
                              onClick={() => setOutdoorExperienceType(t.id)}
                              disabled={isGenerating}
                            />
                          ))}
                        </div>
                      </div>

                      {/* Ingredient input */}
                      <div>
                        <label className="block text-sm font-medium mb-1 text-white">
                          {t("What did you find, catch, harvest, or grow?")}{" "}
                          <span className="text-orange-400 font-bold">*</span>
                        </label>
                        <input
                          type="text"
                          value={proteinSource}
                          onChange={(e) => setProteinSource(e.target.value)}
                          placeholder={t("e.g., Trout, Wild Mushrooms, Blackberries, Venison, Zucchini...")}
                          className="w-full px-3 py-2 bg-white/5 backdrop-blur-sm text-white placeholder:text-white/40 border border-orange-400/20 rounded-lg text-sm"
                          maxLength={200}
                          disabled={isGenerating}
                        />
                        <div className="flex flex-wrap items-end gap-x-3 gap-y-3 mt-2">
                          {OUTDOOR_INGREDIENTS.map((p) => (
                            <IconPillOption
                              key={p.label}
                              icon={p.emoji}
                              label={optionLabels[p.label] ?? p.label}
                              active={proteinSource === p.label}
                              onClick={() => setProteinSource(proteinSource === p.label ? "" : p.label)}
                              disabled={isGenerating}
                            />
                          ))}
                        </div>
                      </div>

                      {/* Cooking method */}
                      <div>
                        <label className="block text-sm font-medium mb-2 text-white">
                          {t("Cooking method")}{" "}
                          <span className="text-white/50 font-normal text-xs">{t("(optional)")}</span>
                        </label>
                        <div className="flex flex-wrap items-end gap-x-3 gap-y-3">
                          {OUTDOOR_METHODS.map((m) => (
                            <IconPillOption
                              key={m.label}
                              icon={m.emoji}
                              label={optionLabels[m.label] ?? m.label}
                              active={cookingMethod === m.label}
                              onClick={() => setCookingMethod(cookingMethod === m.label ? "" : m.label)}
                              disabled={isGenerating}
                            />
                          ))}
                        </div>
                      </div>
                    </div>
                  )}

                  {/* ── Notes (all non-holiday situations — prominent for Great Outdoors) ── */}
                  {situation && situation !== "holiday" && (
                    <div>
                      <label className="block text-sm font-medium mb-1 text-white">
                        {situation === "outdoor" ? t("Additional notes") : t("Any specifics?")}{" "}
                        <span className="text-white/50 font-normal text-xs">{t("(optional)")}</span>
                      </label>
                      <textarea
                        value={chefNotes}
                        onChange={(e) => setChefNotes(e.target.value)}
                        placeholder={
                          situation === "camping"
                            ? t("e.g., we have a campfire and a portable grill, no cooler, 3-day trip...")
                            : situation === "outdoor"
                              ? t("e.g., opening weekend turkey hunt, cooking for 8, want leftovers, need anti-inflammatory sides...")
                              : t("e.g., tailgate before a football game, need finger foods for 20 people...")}
                        className="w-full px-3 py-2 bg-white/5 backdrop-blur-sm text-white placeholder:text-white/40 border border-orange-400/20 rounded-lg h-16 resize-none text-sm"
                        maxLength={300}
                      />
                    </div>
                  )}

                  {/* ── LAYER 4: Course Count ── */}
                  {situation && !(situation === "outdoor" && outdoorExperienceType !== "gathering") && (
                    <div>
                      <label className="block text-sm font-medium mb-3 text-white">
                        {t("How many courses?")}
                      </label>
                      <div className="flex w-full gap-3">
                        {COURSE_COUNTS.map((n) => (
                          <div key={n} className="flex flex-col items-center gap-1.5 flex-1">
                            <PillButton
                              active={totalCourses === n}
                              variant="amber"
                              onClick={() => setTotalCourses(n)}
                              disabled={isGenerating}
                              className="w-full py-3 text-base font-semibold"
                            >
                              {n}
                            </PillButton>
                            <span className="text-xs text-white/70">{t("courses")}</span>
                          </div>
                        ))}
                      </div>
                      <p className="text-xs text-white/40 mt-1">
                        {totalCourses === 3
                          ? t("Appetizer · Main · Dessert")
                          : totalCourses === 4
                            ? t("Appetizer · Main · Side · Dessert")
                            : t("Appetizer · Main · 2 Sides · Dessert")}
                      </p>
                    </div>
                  )}

                  {/* ── Servings Stepper ── */}
                  {situation && (
                    <div>
                      <label className="block text-sm font-medium mb-3 text-white">
                        {t("Serving size")}
                      </label>
                      <div className="flex items-center justify-center gap-6">
                        <PillButton
                          onClick={() => setServings((s) => Math.max(1, s - 1))}
                          disabled={isGenerating || servings <= 1}
                          className="w-16 py-3"
                        >
                          <Minus className="h-5 w-5" />
                        </PillButton>
                        <div className="flex flex-col items-center">
                          <span className="text-white font-bold text-3xl w-14 text-center tabular-nums">
                            {servings}
                          </span>
                          <span className="text-white/50 text-xs mt-0.5">
                            {servings === 1 ? t("person") : t("people")}
                          </span>
                        </div>
                        <PillButton
                          onClick={() => setServings((s) => Math.min(50, s + 1))}
                          disabled={isGenerating || servings >= 50}
                          className="w-16 py-3"
                        >
                          <Plus className="h-5 w-5" />
                        </PillButton>
                      </div>
                    </div>
                  )}

                  {/* ── Chef Notes (Holiday + always visible) ── */}
                  {situation && situation === "holiday" && selectedEvent && (
                    <div>
                      <label className="block text-sm font-medium mb-1 text-white">
                        {t("Add anything you'd like the chef to include or adjust")}
                      </label>
                      <textarea
                        value={chefNotes}
                        onChange={(e) => setChefNotes(e.target.value)}
                        placeholder="e.g., no nuts, extra spicy, low sodium, someone is lactose intolerant..."
                        className="w-full px-3 py-2 bg-white/5 backdrop-blur-sm text-white placeholder:text-white/40 border border-orange-400/20 rounded-lg h-16 resize-none text-sm"
                        maxLength={300}
                      />
                      <p className="text-xs text-white/50 mt-1 text-right">
                        {chefNotes.length}/300
                      </p>
                    </div>
                  )}

                  {/* ── Safety Guards (same as CreateDishPage) ── */}
                  {situation && (
                    <>
                      <SafetyGuardBanner
                        alert={safetyAlert}
                        mealRequest={buildPreflightPrompt()}
                        onDismiss={clearSafetyAlert}
                        onOverrideSuccess={(token) =>
                          handleSafetyOverride(false, token)
                        }
                        className="mt-3"
                      />

                      <StarchGuardIntercept
                        alert={starchAlert}
                        onDecision={(decision) => {
                          if (decision === "order_something_else") {
                            clearStarchAlert();
                            setSelectedDishes([]);
                            setFamilySpecialty("");
                            setChefNotes("");
                            toast({
                              title: "Try different dishes",
                              description:
                                "Choose dishes without starches or let the chef substitute.",
                              duration: 4000,
                            });
                          } else if (decision === "let_chef_pick") {
                            setStarchDecision(decision);
                            handleGenerateExperience(true);
                          }
                        }}
                        className="mt-3"
                      />

                      <DietGuardIntercept
                        alert={dietAlert}
                        onDecision={(decision) => {
                          if (decision === "pick_something_else") {
                            clearDietAlert();
                            setGeneratedCourses([]);
                            setHarvestGuide(null);
                            setSelectedDishes([]);
                          } else if (decision === "let_chef_adapt") {
                            setDietDecision("let_chef_adapt");
                            handleGenerateExperience(true, true);
                          } else if (decision === "continue_anyway") {
                            setDietDecision("continue_anyway");
                            handleGenerateExperience(true);
                          }
                        }}
                        className="mt-3"
                      />

                      <div className="mt-4 py-2 px-3 bg-black/30 backdrop-blur-sm rounded-lg border border-white/10 space-y-2">
                        <span className="text-xs text-white/60 block mb-2">
                          Meal Safety
                        </span>
                        <GlucoseGuardToggle disabled={isGenerating} />
                      </div>

                      <div className="mt-2 flex w-full gap-3">
                        <div className="flex flex-col items-center gap-1.5 flex-1">
                          <PillButton
                            active={flavorPersonal}
                            variant="amber"
                            onClick={() => !isGenerating && setFlavorPersonal(!flavorPersonal)}
                            disabled={isGenerating}
                            className="w-full py-3 text-base font-semibold"
                          >
                            {flavorPersonal ? t("Personal") : t("Neutral")}
                          </PillButton>
                          <span className="text-xs text-white/70">{t("Flavor")}</span>
                        </div>
                        <div className="flex flex-col items-center gap-1.5 flex-1">
                          <PillButton
                            active={keepItSimple}
                            onClick={() => !isGenerating && setKeepItSimple(!keepItSimple)}
                            disabled={isGenerating}
                            className="w-full py-3 text-base font-semibold"
                          >
                            {keepItSimple ? t("Simple") : t("Full")}
                          </PillButton>
                          <span className="text-xs text-white/70">{t("Ingredients")}</span>
                        </div>
                      </div>
                    </>
                  )}

                  {isGenerating && (
                    <div className="flex flex-col items-center gap-3 mt-2">
                      {situation === "outdoor" && outdoorExperienceType === "simple" ? (
                        <ThinkingDots
                          label={t("Generating your preparation guide for {{food}}…", { food: proteinSource || t("your ingredient") })}
                        />
                      ) : (
                        <MealGenerationProgress
                          active={isGenerating}
                          context="gathering"
                          mode="options"
                        />
                      )}
                    </div>
                  )}

                  {!isGenerating && situation && (
                    <GlassButton
                      onClick={() => handleGenerateExperience()}
                      disabled={
                        isGenerating ||
                        starchBlocked ||
                        !situation ||
                        (situation === "holiday" && !selectedEvent)
                      }
                      className="w-full bg-lime-600 hover:bg-lime-500 overflow-hidden text-ellipsis whitespace-nowrap flex items-center justify-center gap-2"
                    >
                      <Star className="h-4 w-4" />
                      {generatedCourses.length > 0
                        ? t("Generate New Experience")
                        : t("Create My Experience")}
                    </GlassButton>
                  )}
                </CardContent>
              </Card>
            </div>
          </div>

          {/* ── Simple Preparation result header (shown above guide for Simple mode) ── */}
          {situation === "outdoor" && outdoorExperienceType === "simple" && harvestGuide && (
            <div className="mt-8 flex items-center gap-3">
              <Sparkles className="h-5 w-5 text-amber-400" />
              <h3 className="text-lg font-bold text-white">
                {t("Your Preparation Guide —")} {proteinSource}
              </h3>
            </div>
          )}

          {/* ── Nature-to-Table Guide (Great Outdoors pre-course educational block) ── */}
          {harvestGuide && (
            <div className={
              situation === "outdoor" && outdoorExperienceType === "simple"
                ? "mt-3"
                : "mt-8"
            }>
              <div className="bg-black/40 backdrop-blur-md border border-orange-400/30 rounded-xl overflow-hidden">
                <button
                  onClick={() => setHarvestGuideCollapsed((c) => !c)}
                  className="w-full flex items-center justify-between px-4 py-3 text-left active:bg-white/5"
                >
                  <div className="flex items-center gap-2">
                    <span className="text-xl">🪵</span>
                    <span className="text-white font-bold text-sm">{harvestGuide.title}</span>
                  </div>
                  <span className="text-orange-400 text-xs font-medium">
                    {harvestGuideCollapsed ? t("Show Guide") : t("Hide")}
                  </span>
                </button>
                {!harvestGuideCollapsed && (
                  <div className="px-4 pb-4 space-y-3 border-t border-orange-400/20">
                    {harvestGuide.sections.map((section, i) => (
                      <div key={i} className="pt-3">
                        <p className="text-orange-400 text-xs font-bold uppercase tracking-wider mb-1">
                          {section.heading}
                        </p>
                        <p className="text-white/80 text-sm leading-relaxed whitespace-pre-wrap">{section.text}</p>
                      </div>
                    ))}
                  </div>
                )}
                {packageFavorite && (
                  <div className="px-4 py-3 border-t border-orange-400/20">
                    <FavoriteButton {...packageFavorite} saveOnly showLabel
                      disabled={isGenerating || Object.values(loadingImages).some(Boolean)} />
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ── Results ── */}
          {generatedCourses.length > 0 && (
            <div className="mt-8 space-y-6">
              <div className="flex items-center gap-3 mb-2">
                <Sparkles className="h-5 w-5 text-amber-400" />
                <h3 className="text-lg font-bold text-white">
                  {situation === "outdoor" && outdoorExperienceType === "simple"
                    ? t("Your {{food}} Recipe", { food: proteinSource })
                    : situation === "outdoor" && outdoorExperienceType === "complete"
                    ? t("Your Great Outdoors Complete Meal")
                    : t("Your {{count}}-Course {{occasion}} Experience", { count: generatedCourses.length, occasion:
                        selectedEvent
                          ? optionLabels[HOLIDAY_EVENTS.find((h) => h.id === selectedEvent)?.label ?? ""] ?? HOLIDAY_EVENTS.find((h) => h.id === selectedEvent)?.label
                          : situation === "camping"
                            ? t("Camping")
                            : situation === "outdoor"
                              ? t("Great Outdoors")
                              : t("Tailgating")
                      })}
                </h3>
              </div>

              {substitutedStarchTerms.length > 0 && (
                <StarchSubstitutionNotice
                  originalTerms={substitutedStarchTerms}
                  className="mb-4"
                />
              )}

              {generatedCourses.map((course, index) => (
                <div key={index}>
                  {/* Course label badge */}
                  <div className="flex items-center gap-2 mb-2">
                    <span className="text-xs font-bold uppercase tracking-wider text-amber-300 border border-amber-400/40 bg-amber-400/10 px-3 py-1 rounded-full">
                      {COURSE_EMOJI[course.courseType] || "🍽"}{" "}
                      {course.courseLabel}
                      {course.assignedDish && (
                        <span className="normal-case tracking-normal font-normal ml-1 text-amber-200/70">
                          — {course.assignedDish}
                        </span>
                      )}
                      {course.isFamilySpecialty && (
                        <span className="ml-1 text-amber-400">{t("★ Family")}</span>
                      )}
                    </span>
                    {course._fallback && (
                      <span className="text-xs text-red-400 border border-red-400/30 bg-red-400/10 px-2 py-0.5 rounded-full">
                        {t("Needs retry")}
                      </span>
                    )}
                  </div>

                  <Card className="bg-black/40 backdrop-blur-lg border border-orange-400/20 shadow-xl rounded-2xl">
                    <CardContent className="p-6">
                      <div className="flex items-center justify-between mb-4">
                        <div className="flex items-center gap-3">
                          <ChefHat className="h-6 w-6 text-orange-400" />
                          <h3 className="text-xl font-bold text-white">
                            {course.name}
                          </h3>
                          <FavoriteButton
                            disabled={!!packageFavorite && (isGenerating || Object.values(loadingImages).some(Boolean))}
                            {...(packageFavorite ?? {
                              title: course.name, sourceType: "create-dish",
                              mealData: { ...course, servings: course.servings ?? servings },
                            })}
                          />
                        </div>
                        <button
                          onClick={() => {
                            setGeneratedCourses([]);
                            setHarvestGuide(null);
                            setGeneratedInSession(false);
                            clearExperienceCache();
                            setSubstitutedStarchTerms([]);
                            clearStarchAlert();
                          }}
                          className="text-sm text-white/70 bg-white/10 px-3 py-1 rounded-lg transition-colors active:scale-[0.98]"
                        >
                          {t("Start Over")}
                        </button>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 mb-3">
                        <DietStyleBadge />
                        <MealClassificationPill
                          dietClassification={course.dietClassification ?? null}
                        />
                        {dietAdaptedNotice && (
                          <DietAdaptedNotice
                            diet={normalizeDiet(user?.dietaryRestrictions)}
                          />
                        )}
                        <KosherProTip
                          dietClassification={course.dietClassification ?? null}
                          isAdapted={!!dietAdaptedNotice}
                        />
                      </div>

                      <p className="text-white/90 mb-4">{course.description}</p>

                      {(course.imageUrl || loadingImages[course.id]) ? (
                        <MealImageSlot
                          imageUrl={course.imageUrl}
                          mealName={course.name}
                          ingredients={course.ingredients}
                          isLoading={!!loadingImages[course.id]}
                        />
                      ) : (
                        <div className="mb-6 p-4 rounded-xl bg-black/40 border border-orange-400/30 text-center">
                          <p className="text-white/70 text-sm mb-3">
                            {t("This result was saved in an older session before images were stored. Generate a fresh course to get your image.")}
                          </p>
                          <button
                            onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
                            className="px-4 py-2 rounded-full bg-orange-600 text-white text-sm font-medium"
                          >
                            {t("Scroll up to regenerate")}
                          </button>
                        </div>
                      )}

                      <div className="mb-4 p-3 bg-black/40 backdrop-blur-md border border-white/20 rounded-lg">
                        <div className="flex items-center gap-2 text-sm text-white">
                          <Users className="h-4 w-4" />
                          <span className="font-medium">{t("Serving Size:")}</span>{" "}
                          {course.servingSize || t("{{count}} servings", { count: servings })}
                        </div>
                      </div>

                      <ServingInstructionsBlock
                        servings={servings}
                        mealName={course.name}
                        description={course.description}
                      />

                      {servings > 1 && (
                        <div className="mb-3 p-2 bg-black/40 backdrop-blur-md rounded-lg border border-white/20">
                          <div className="text-xs text-white text-center">
                            <strong>
                              {t("Recipe makes {{count}} servings. Nutrition below is for one serving.", { count: course.servings ?? servings })}
                            </strong>
                            <br />
                            {t("Per serving:")}{" "}
                            {Math.round(
                              (course.nutrition?.calories ||
                                course.calories ||
                                0) / servings,
                            )}{" "}
                            {t("cal |")}{" "}
                            {Math.round(
                              (course.nutrition?.protein ||
                                course.protein ||
                                0) / servings,
                            )}
                            {t("g protein |")}{" "}
                            {Math.round(
                              (course.nutrition?.carbs || course.carbs || 0) /
                                servings,
                            )}
                            {t("g carbs |")}{" "}
                            {Math.round(
                              (course.nutrition?.fat || course.fat || 0) /
                                servings,
                            )}
                            {t("g fat")}
                          </div>
                        </div>
                      )}

                      <p className="text-xs text-white/60 text-center mb-2">{t("Nutrition per serving")}</p>
                      <div className="grid grid-cols-4 gap-4 mb-4 text-center">
                        <div className="bg-black/40 backdrop-blur-md border border-white/20 p-3 rounded-md">
                          <div className="text-lg font-bold text-white">
                            {Math.round(getMealNutrition(course, servings).calories)}
                          </div>
                          <div className="text-xs text-white">{t("Calories")}</div>
                        </div>
                        <div className="bg-black/40 backdrop-blur-md border border-white/20 p-3 rounded-md">
                          <div className="text-lg font-bold text-white">
                            {Math.round(getMealNutrition(course, servings).protein_g)}g
                          </div>
                          <div className="text-xs text-white">{t("Protein")}</div>
                        </div>
                        <div className="bg-black/40 backdrop-blur-md border border-white/20 p-3 rounded-md">
                          <div className="text-lg font-bold text-white">
                            {Math.round(getMealNutrition(course, servings).carbs_g)}g
                          </div>
                          <div className="text-xs text-white">{t("Carbs")}</div>
                        </div>
                        <div className="bg-black/40 backdrop-blur-md border border-white/20 p-3 rounded-md">
                          <div className="text-lg font-bold text-white">
                            {Math.round(getMealNutrition(course, servings).fat_g)}g
                          </div>
                          <div className="text-xs text-white">{t("Fat")}</div>
                        </div>
                      </div>

                      {(() => {
                        const profile = getUserMedicalProfile(1);
                        const mealForBadges = {
                          name: course.name,
                          calories:
                            course.nutrition?.calories ?? course.calories ?? 0,
                          protein:
                            course.nutrition?.protein ?? course.protein ?? 0,
                          carbs: course.nutrition?.carbs ?? course.carbs ?? 0,
                          fat: course.nutrition?.fat ?? course.fat ?? 0,
                          ingredients: (course.ingredients ?? []).map(
                            (ing: any) => ({
                              name: ing.name ?? ing.item,
                              amount:
                                typeof ing.quantity === "number"
                                  ? ing.quantity
                                  : parseFloat(
                                      String(ing.quantity ?? ing.amount ?? "1"),
                                    ) || 1,
                              unit: (ing.unit ?? "serving")
                                .toString()
                                .toLowerCase(),
                            }),
                          ),
                        };

                        const medicalBadges =
                          (course as any).medicalBadges &&
                          (course as any).medicalBadges.length
                            ? (course as any).medicalBadges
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
                                      : b.badge ||
                                        b.id ||
                                        b.condition ||
                                        b.label,
                                  )}
                                />
                                <h3 className="font-semibold text-white">
                                  {t("mealCard.medicalSafety")}
                                </h3>
                              </div>
                              <TrashButton
                                size="sm"
                                appearance="meal-card"
                                ariaLabel={t("Remove this course")}
                                title={t("Remove this course")}
                                confirm={true}
                                confirmMessage="Remove this course?"
                                onClick={() => {
                                  setGeneratedCourses((prev) =>
                                    prev.filter((_, i) => i !== index),
                                  );
                                }}
                              />
                            </div>
                          </div>
                        ) : null;
                      })()}

                      {course.ingredients && course.ingredients.length > 0 && (
                        <div className="mb-4">
                          <h4 className="font-semibold mb-2 text-white">
                            {t("Ingredients:")}
                          </h4>
                          <ul className="text-sm text-white/80 space-y-1">
                            {course.ingredients.map(
                              (ingredient: any, i: number) => {
                                const name =
                                  ingredient.item || ingredient.name;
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
                                      <IngredientDisplay ingredient={ingredient} legacyText={<>{formatAmount(amount)} {unit} {name}</>} />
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
                        const steps = normalizeInstructions(
                          course.instructions,
                        );
                        if (steps.length === 0) return null;
                        const expanded = !!stepsExpanded[course.id];
                        const visibleSteps = expanded
                          ? steps
                          : steps.slice(0, 3);
                        return (
                          <div className="mb-4">
                            <h4 className="font-semibold mb-2 text-white">
                              {t("Instructions:")}
                            </h4>
                            <div className="space-y-2">
                              {visibleSteps.map((step, stepIdx) => (
                                <div
                                  key={stepIdx}
                                  className={`flex items-start gap-3 p-2 rounded-lg cursor-pointer transition-colors select-none ${
                                    activeSteps[course.id] === stepIdx
                                      ? "bg-orange-500/20 border border-orange-500/40"
                                      : "hover:bg-white/5"
                                  }`}
                                  onClick={() =>
                                    setActiveSteps((prev) => ({
                                      ...prev,
                                      [course.id]:
                                        prev[course.id] === stepIdx
                                          ? null
                                          : stepIdx,
                                    }))
                                  }
                                >
                                  <div className="min-w-[26px] h-[26px] w-[26px] rounded-full bg-orange-500 text-white flex items-center justify-center text-xs font-bold flex-shrink-0 mt-0.5">
                                    {stepIdx + 1}
                                  </div>
                                  <p className="text-sm leading-relaxed text-white/85">
                                    {step}
                                  </p>
                                </div>
                              ))}
                            </div>
                            {steps.length > 3 && (
                              <button
                                className="mt-2 text-xs text-orange-400 font-medium cursor-pointer active:text-orange-300 select-none"
                                onClick={() => {
                                  setStepsExpanded((prev) => ({
                                    ...prev,
                                    [course.id]: !expanded,
                                  }));
                                  if (expanded)
                                    setActiveSteps((prev) => ({
                                      ...prev,
                                      [course.id]: null,
                                    }));
                                }}
                              >
                                {expanded
                                  ? t("Show less")
                                  : t("Show all {{count}} steps", { count: steps.length })}
                              </button>
                            )}
                          </div>
                        );
                      })()}

                      {course.reasoning && (
                        <div className="mb-4">
                          <h4 className="font-semibold mb-2 flex items-center gap-2 text-white">
                            <Brain className="h-4 w-4" />
                            {t("Why This Works For You:")}
                          </h4>
                          <p className="text-sm text-white/80">
                            {course.reasoning}
                          </p>
                        </div>
                      )}

                      <MealCardActions source="GatheringsPage" shoppingRecipe={course}
                        shoppingOptions={{ recipeYield: servings, shoppingServings: servings }}>
                        <MealCardAction kind="macros"><GlassButton
                          onClick={() => {
                            const macros = getMealNutrition(course, servings);
                            setQuickView({
                              protein: Math.round(macros.protein_g),
                              carbs: Math.round(macros.carbs_g),
                              starchyCarbs: macros.starchyCarbs == null ? undefined : Math.round(macros.starchyCarbs),
                              fibrousCarbs: macros.fibrousCarbs == null ? undefined : Math.round(macros.fibrousCarbs),
                              fat: Math.round(macros.fat_g),
                              calories: Math.round(macros.calories),
                              dateISO: new Date().toISOString().slice(0, 10),
                              mealSlot: "dinner",
                            });
                            setLocation(
                              "/biometrics?from=my-perfect-gatherings&view=macros",
                            );
                          }}
                          className="w-full bg-gradient-to-r from-zinc-900 via-zinc-800 to-black hover:from-zinc-800 hover:via-zinc-700 hover:to-zinc-900 text-white flex items-center justify-center border border-white/30"
                        >
                          {t("Add to Macros")}
                        </GlassButton></MealCardAction>

                        <div className="grid grid-cols-2 gap-2">
                          <MealCardAction kind="plan"><AddToMealPlanButton meal={course} /></MealCardAction>
                          <TranslateToggle
                            content={{
                              name: course.name,
                              description: course.description,
                              instructions: course.instructions,
                              ingredients: course.ingredients,
                            }}
                            onTranslate={(translated) => {
                              setGeneratedCourses((prev) =>
                                prev.map((c, i) =>
                                  i === index
                                    ? {
                                        ...c,
                                        name: translated.name,
                                        description:
                                          translated.description ||
                                          c.description,
                                        instructions:
                                          typeof translated.instructions ===
                                          "string"
                                            ? translated.instructions
                                            : c.instructions,
                                        ingredients:
                                          (translated.ingredients as StructuredIngredient[]) ||
                                          c.ingredients,
                                      }
                                    : c,
                                ),
                              );
                            }}
                          />
                        </div>

                        <div className="grid grid-cols-2 gap-2">
                          <MealCardAction kind="prepare"><GlassButton
                            onClick={() => {
                              const safeImageUrl = (() => {
                                const url = course.imageUrl;
                                if (!url) return null;
                                if (url.startsWith("data:")) return null;
                                if (url.includes("oaidalleapiprodscus")) return null;
                                return url;
                              })();
                              const mealData = {
                                id: course.id || crypto.randomUUID(),
                                name: course.name,
                                description: course.description,
                                ingredients: course.ingredients || [],
                                instructions: course.instructions,
                                imageUrl: safeImageUrl,
                              };
                              writeChefHandoffMeal(mealData);
                              localStorage.setItem(
                                "mpm_chefs_kitchen_external_prepare",
                                "true",
                              );
                              localStorage.setItem("mpm_chefs_kitchen_origin", window.location.pathname);
                              setLocation("/lifestyle/chefs-kitchen");
                            }}
                            className="flex-1 bg-gradient-to-r from-red-500 via-orange-500 to-yellow-400 hover:from-red-400 hover:via-orange-400 hover:to-yellow-300 text-white font-semibold text-xs flex items-center justify-center gap-1.5"
                          >
                            {t("Guided Cooking")}
                          </GlassButton></MealCardAction>
                          <MealCardAction kind="share"><ShareRecipeButton
                            recipe={{
                              name: course.name,
                              description: course.description,
                              nutrition: course.nutrition,
                              instructions: course.instructions,
                              ingredients: (course.ingredients ?? []).map(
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
                </div>
              ))}
            </div>
          )}
        </div>

        {generatedCourses.length > 0 && generatedInSession && (
          <ShoppingAggregateBar
            recipes={generatedCourses} recipeYield={servings} shoppingServings={servings}
            ingredients={allIngredients}
            source="My Perfect Gatherings"
            hideShareButton={true}
            aboveBottomNav={true}
          />
        )}
      </motion.div>
    </PhaseGate>
  );
}
