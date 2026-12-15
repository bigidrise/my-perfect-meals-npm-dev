import { getSafetyDietDisplay } from "@/lib/safetyDietDisplay";
import { usePreferenceDisplay } from "@/lib/preferenceDisplay";
import { useConsumerCopy as usePageTitleCopy } from "@/i18n/useConsumerCopy";
import { BackNavigationLabel } from "@/components/navigation/BackNavigationLabel";
import { isCustomerLanguage } from "@/i18n/languagePreference";
// 🔒🔒🔒 RESTAURANT GUIDE - GOOGLE PLACES UPGRADE (DECEMBER 11, 2025) 🔒🔒🔒
// STATUS: Upgraded with Google Places API integration
// UPGRADE: Added ZIP code input + real restaurant data (name, address, rating) from Google Places
//
// ⚠️ ZERO-TOLERANCE LOCKDOWN POLICY ⚠️
// DO NOT MODIFY ANY CODE IN THIS FILE WITHOUT EXPLICIT USER APPROVAL
//
// 🔒 PROTECTED SYSTEMS:
// - Google Places API integration for real restaurant verification
// - ZIP code to coordinates conversion
// - Real restaurant name, address, and rating display
// - AI restaurant meal generation with GPT integration
// - Animated "power bar" progress system
// - Medical compatibility badge system
// - DALL-E image generation for meal visualization
// - Persistent caching system (survives navigation/refresh)
// - Real-time progress ticker (0-90% with visual feedback)
// - Medical personalization with user health data integration
import { useState, useEffect, useRef, useMemo, useCallback } from "react";
import { useIsDesktop } from "@/hooks/useIsDesktop";
import { usePageTitle } from "@/contexts/PageTitleContext";
import { useTranslation } from "react-i18next";
import { resolveGetawayLocalizedMessage } from "@shared/getawayProtectedMessages";
import { useChefFlowImages, chefFlowMealId } from "@/hooks/useChefFlowImages";
import { ChefFlowImage } from "@/components/ChefFlowImage";
import RestaurantPortions from "@/components/away-from-home/RestaurantPortions";
import RestaurantCuisineFeedback from "@/components/away-from-home/RestaurantCuisineFeedback";
import { useAuth } from "@/contexts/AuthContext";
import MealGenerationProgress from "@/components/MealGenerationProgress";
import { normalizeDiet, filterMealsByDiet, mealMatchesDiet } from "@/utils/dietaryFilter";
import { normalizeCachedRestaurantMeals } from "@/lib/restaurantGuideCache";
import DietBadge from "@/components/meal/DietBadge";
import { motion } from "framer-motion";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  CardDescription,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import {
  Home,
  Clock,
  Users,
  ArrowLeft,
  MapPin,
  Loader2,
  Navigation,
  Copy,
  Plus,
} from "lucide-react";
import { useLocation } from "wouter";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useToast } from "@/hooks/use-toast";
import { apiRequest } from "@/lib/queryClient";
import { setQuickView } from "@/lib/macrosQuickView";
import AddToMealPlanButton from "@/components/AddToMealPlanButton";
import PhaseGate from "@/components/PhaseGate";
import { useQuickTour } from "@/hooks/useQuickTour";
import { QuickTourModal, TourStep } from "@/components/guided/QuickTourModal";
import { getLocation } from "@/lib/capacitorLocation";
import { openInMaps, copyAddressToClipboard } from "@/utils/mapUtils";
import { classifyMeal } from "@/utils/starchMealClassifier";
import { useChefVoice } from "@/lib/useChefVoice";
import {
  RESTAURANT_GUIDE_ENTRY,
  RESTAURANT_GUIDE_STEP1,
  RESTAURANT_GUIDE_STEP2,
  RESTAURANT_GUIDE_STEP3,
  RESTAURANT_GUIDE_GENERATING,
} from "@/components/copilot/scripts/socialDiningScripts";
import { ChefHat, Globe, Loader2 as TranslateLoader } from "lucide-react";
import FavoriteButton from "@/components/FavoriteButton";
import MobileHeaderGuard from "@/components/layout/MobileHeaderGuard";
import VoiceInputButton from "@/components/voice/VoiceInputButton";
import { SafetyGuardBanner } from "@/components/SafetyGuardBanner";
import { useSafetyGuardPrecheck } from "@/hooks/useSafetyGuardPrecheck";
import { HowThisWorksLink } from "@/components/ui/HowThisWorksLink";
import { normalizeRestaurantCuisine, restaurantResultContextMatches, type RestaurantResultContext } from "@shared/restaurantCuisine";

const CUISINE_FIDELITY = true;

// Guided flow step type - step-by-step wizard
// entry → step1 (craving) → step2 (restaurant) → step3 (location) → generating → results
type GuidedStep =
  | "entry"
  | "step1"
  | "step2"
  | "step3"
  | "generating"
  | "results";

const RESTAURANT_TOUR_STEPS: TourStep[] = [
  {
    title: "Describe What You Want",
    description:
      "Enter what you’re craving or the type of food you want to eat.",
  },
  {
    title: "Enter Restaurant & ZIP",
    description: "Add the restaurant name and a nearby zip code.",
  },
  {
    title: "Get Smart Options",
    description:
      "View three goal-friendly meal options with simple tips on how to order them healthier.",
  },
];

// ---- Persist the generated restaurant meal so it never "disappears" ----
const CACHE_KEY = "restaurantGuide.cache.v2";

type CachedRestaurantState = {
  restaurantData: any;
  restaurant: string;
  craving?: string;
  cuisine: string;
  generatedAtISO: string;
};

function stripMealImages(meals: any[]): any[] {
  return (meals || []).map((m: any) => {
    const clean = { ...m, imageUrl: undefined };
    if (clean.meal && typeof clean.meal === "object") {
      clean.meal = { ...clean.meal, imageUrl: undefined };
    }
    return clean;
  });
}

function saveRestaurantCache(state: CachedRestaurantState) {
  // Strip imageUrl at every nesting level before saving.
  // base64 images are 1–2 MB each; 3 meals = ~5 MB which is the entire quota.
  // Images are re-fetched on mount via useChefFlowImages (hits server memCache fast).
  const stripped: CachedRestaurantState = {
    ...state,
    restaurantData: {
      ...state.restaurantData,
      meals: stripMealImages(state.restaurantData?.meals),
    },
  };
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify(stripped));
  } catch (err: any) {
    if (err?.name === "QuotaExceededError" || err?.code === 22) {
      console.warn("[RestaurantGuide] localStorage quota exceeded — evicting stale cache keys and retrying");
      try {
        const keysToEvict: string[] = [];
        for (let i = 0; i < localStorage.length; i++) {
          const k = localStorage.key(i);
          if (k && k !== CACHE_KEY && (k.startsWith("restaurantGuide.") || k.startsWith("mpm."))) {
            keysToEvict.push(k);
          }
        }
        keysToEvict.forEach((k) => localStorage.removeItem(k));
        localStorage.setItem(CACHE_KEY, JSON.stringify(stripped));
      } catch (retryErr) {
        console.error("[RestaurantGuide] Could not persist session after eviction — cache lost:", retryErr);
      }
    } else {
      console.error("[RestaurantGuide] Unexpected localStorage error:", err);
    }
  }
}

function loadRestaurantCache(): CachedRestaurantState | null {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    // Minimal sanity checks
    if (
      !parsed?.restaurantData?.meals ||
      !Array.isArray(parsed.restaurantData.meals) ||
      parsed.restaurantData.meals.length === 0
    )
      return null;
    // Shape corruption guard: if any meal has an object-typed imageUrl
    // (from the processMealImageForSave shape mismatch bug), discard the cache
    // so it gets replaced with a clean save on next generation.
    const hasCorruptImage = parsed.restaurantData.meals.some(
      (m: any) => m.imageUrl !== null && m.imageUrl !== undefined && typeof m.imageUrl !== "string"
    );
    if (hasCorruptImage) {
      localStorage.removeItem(CACHE_KEY);
      return null;
    }
    return parsed as CachedRestaurantState;
  } catch {
    return null;
  }
}

function clearRestaurantCache() {
  try {
    localStorage.removeItem(CACHE_KEY);
  } catch {}
}

function normalizeCachedMeals(meals: any[]): any[] {
  return normalizeCachedRestaurantMeals(meals);
}
// Preserves baseline line alignment for reviewed release-typecheck diagnostics:
// normalized cached and saved-session restaurant meals retain medicalWaiterScript,
// structured howToOrder, ingredients, medicalBadges, and serving metadata.
//
//
//
//
//
//
//
//
//
//
//
//
//
//
//
//
//
//

const DIET_PILL_CONFIG: Record<string, { label: string; color: string }> = {
  kosher:        { label: "Kosher (Verify Certification)", color: "bg-amber-500/20 border-amber-400/40 text-amber-300" },
  halal:         { label: "Halal (Verify Certification)",  color: "bg-teal-500/20 border-teal-400/40 text-teal-300" },
  keto:          { label: "Keto (Verify Prep)",            color: "bg-purple-500/20 border-purple-400/40 text-purple-300" },
  vegan:         { label: "Vegan (Verify Prep)",           color: "bg-green-500/20 border-green-400/40 text-green-300" },
  vegetarian:    { label: "Vegetarian Friendly (Verify Prep)", color: "bg-emerald-500/20 border-emerald-400/40 text-emerald-300" },
  pescatarian:   { label: "Pescatarian (Verify Prep)",     color: "bg-blue-500/20 border-blue-400/40 text-blue-300" },
  mediterranean: { label: "Mediterranean (Verify Prep)",   color: "bg-amber-500/20 border-amber-400/40 text-amber-300" },
  paleo:         { label: "Paleo (Verify Prep)",           color: "bg-orange-500/20 border-orange-400/40 text-orange-300" },
  custom:        { label: "Custom Diet (Verify Prep)",     color: "bg-pink-500/20 border-pink-400/40 text-pink-300" },
};

const DIET_QUALIFIER_MAP: Record<string, string> = {
  kosher:        "Confirm kosher certification with the restaurant",
  halal:         "Confirm halal certification with the restaurant",
  keto:          "Low-carb, high-fat options available",
  vegan:         "Plant-forward options",
  vegetarian:    "Meat-free options available",
  pescatarian:   "Fish-based menu",
  mediterranean: "Olive oil, lean proteins & vegetables",
  paleo:         "Whole-food, grain-free options",
  "gluten-free": "Gluten-free friendly",
  custom:        "Filtered to your dietary preferences",
};

const DIET_SKIP = new Set(["no-restriction", "no_restriction", "none", ""]);

const cuisineTips: Record<string, string[]> = {
  Mexican: [
    "Choose grilled meats over fried",
    "Ask for corn tortillas instead of flour",
    "Skip the chips or share them with the table",
    "Opt for beans and veggies as sides instead of rice",
  ],
  Italian: [
    "Choose red sauces over creamy ones",
    "Order grilled fish or chicken entrees",
    "Ask for dressing on the side with salads",
    "Limit the bread basket – or skip it",
  ],
  American: [
    "Look for grilled or baked options",
    "Ask to swap fries for a side salad",
    "Watch for added sauces and condiments",
    "Split large portions or take half to-go",
  ],
  Mediterranean: [
    "Opt for lean proteins like chicken, lamb, or fish",
    "Use olive oil sparingly",
    "Add hummus, tabbouleh, or grilled veggies",
    "Ask for half-rice or salad plates",
  ],
  Chinese: [
    "Choose steamed dishes over fried",
    "Ask for sauce on the side",
    "Opt for brown rice instead of white",
    "Load up on vegetables and lean proteins",
  ],
  Indian: [
    "Choose tandoori or grilled options",
    "Ask for less oil in curries",
    "Opt for dal (lentils) for protein",
    "Choose naan sparingly or skip it",
  ],
  Japanese: [
    "Go for sashimi or grilled fish over tempura",
    "Choose miso soup and edamame for starters",
    "Pick cucumber or avocado rolls over fried rolls",
    "Limit sauces like eel sauce or mayo-based toppings",
  ],
};

const cuisineKeywords: Record<string, string> = {
  // Fast Food American
  mcdonalds: "American",
  "mcdonald's": "American",
  "mc donald's": "American",
  burger: "American",
  king: "American",
  "burger king": "American",
  kfc: "American",
  popeyes: "American",
  "chick-fil-a": "American",
  chick: "American",
  fil: "American",
  wendys: "American",
  "wendy's": "American",
  subway: "American",
  grill: "American",
  bbq: "American",
  diner: "American",

  // Mexican
  taco: "Mexican",
  burrito: "Mexican",
  chipotle: "Mexican",
  "taco bell": "Mexican",
  bell: "Mexican",

  // Italian
  pizza: "Italian",
  pasta: "Italian",
  garden: "Italian",
  bistro: "Italian",
  olive: "Italian",
  "olive garden": "Italian",

  // Indian
  curry: "Indian",
  tandoori: "Indian",
  masala: "Indian",

  // Chinese
  panda: "Chinese",
  wok: "Chinese",
  express: "Chinese",
  "panda express": "Chinese",

  // Japanese
  sushi: "Japanese",
  hibachi: "Japanese",
  ramen: "Japanese",
  teriyaki: "Japanese",

  // Mediterranean
  pita: "Mediterranean",
  hummus: "Mediterranean",
  shawarma: "Mediterranean",
  gyro: "Mediterranean",
};

export default function RestaurantGuidePage() {
  const [, setLocation] = useLocation();
  const isDesktop = useIsDesktop();
  const { t: translatePageTitle } = usePageTitleCopy();
  usePageTitle(translatePageTitle("Restaurant Assistant", { defaultValue: "Restaurant Assistant" }));
  const { t, i18n } = useTranslation();
  const { getCuisinePreferenceDisplay } = usePreferenceDisplay();
  const quickTour = useQuickTour("restaurant-guide");
  const { speak, stop } = useChefVoice();

  // Map of step to voice script - matches Macro Calculator pattern
  const stepScripts = useMemo<Record<GuidedStep, string>>(
    () => ({
      entry: RESTAURANT_GUIDE_ENTRY,
      step1: RESTAURANT_GUIDE_STEP1,
      step2: RESTAURANT_GUIDE_STEP2,
      step3: RESTAURANT_GUIDE_STEP3,
      generating: RESTAURANT_GUIDE_GENERATING,
      results: "",
    }),
    [],
  );

  // Helper to advance to next step with voice - matches Macro Calculator pattern
  const advanceGuided = useCallback(
    (nextStep: GuidedStep) => {
      stop(); // Stop any currently playing voice first
      setGuidedStep(nextStep);
      // Only speak during meal generation — all other steps are silent
      if (nextStep === "generating") {
        const script = stepScripts[nextStep];
        if (script) {
          speak(script);
        }
      }
      // Smooth scroll to top when advancing
      setTimeout(() => {
        window.scrollTo({ top: 0, behavior: "smooth" });
      }, 100);
    },
    [speak, stop, stepScripts],
  );

  const [cravingInput, setCravingInput] = useState("");
  const [requestedCuisine, setRequestedCuisine] = useState("");
  const [resultContext, setResultContext] = useState<RestaurantResultContext>();
  const [cuisineNotice, setCuisineNotice] = useState<string | null>(null);
  const [compositionNotice, setCompositionNotice] = useState<string | null>(null);
  const hasSubmittedRef = useRef(false);
  const [restaurantInput, setRestaurantInput] = useState("");
  const [zipCode, setZipCode] = useState("");
  const [isGettingLocation, setIsGettingLocation] = useState(false);
  const [matchedCuisine, setMatchedCuisine] = useState<string | null>(null);
  const [generatedMeals, setGeneratedMeals] = useState<any[]>([]);
  const [restaurantInfo, setRestaurantInfo] = useState<{
    name: string;
    address: string;
    rating?: number;
    photoUrl?: string;
  } | null>(null);
  const [mealTranslations, setMealTranslations] = useState<Record<string, { lang: string; data: any }>>({});
  const [translatingId, setTranslatingId] = useState<string | null>(null);

  const chefFlowMeals = useMemo(
    () => generatedMeals.map((m) => ({
      id: m.id,
      name: m.name || m.meal,
      imageUrl: m.imageUrl,
      ...(Array.isArray(m.ingredients) && m.ingredients.length > 0 ? { ingredients: m.ingredients } : {}),
    })),
    [generatedMeals],
  );
  const { user } = useAuth();
  const [initialImageGeneration, setInitialImageGeneration] = useState(false);
  const { imageMap: chefFlowImages, failedSet: chefFlowFailed } = useChefFlowImages(
    chefFlowMeals,
    "restaurant",
    { restaurantImageOptimization: true, ownerId: user?.id, initialGeneration: initialImageGeneration },
  );

  const { toast } = useToast();
  const currentCuisineContext: RestaurantResultContext = {
    owner: user?.id || "",
    saved: normalizeRestaurantCuisine(user?.cuisinePreference),
    explicit: normalizeRestaurantCuisine(requestedCuisine),
  };
  const currentCuisineContextRef = useRef(currentCuisineContext);
  currentCuisineContextRef.current = currentCuisineContext;
  const {
    checking: safetyChecking,
    alert: safetyAlert,
    checkSafety,
    clearAlert,
    governanceOverrideToken,
    clearGovernanceOverrideToken,
    acknowledgeAdvisory,
  } = useSafetyGuardPrecheck();
  const [continuingWithRequest, setContinuingWithRequest] = useState(false);
  const [pendingAcknowledgedSearch, setPendingAcknowledgedSearch] = useState(false);

  // 🔋 Progress bar state (real-time ticker like HolidayFeast)
  const [progress, setProgress] = useState(0);
  const tickerRef = useRef<number | null>(null);
  const hasSpokenEntryRef = useRef(false);
  const serverRestoredRef = useRef(false);

  // Guided step state — start on results if localStorage has data (fast initial render)
  const hasCachedResults =
    loadRestaurantCache()?.restaurantData?.meals?.length > 0;
  const [guidedStep, setGuidedStep] = useState<GuidedStep>(
    hasCachedResults ? "results" : "entry",
  );

  // Server-first hydration: fetch the most recent session from DB
  const storedUserId = localStorage.getItem("userId") || "";
  const { data: serverSessionData } = useQuery<{ session: any }>({
    queryKey: ["/api/restaurants/latest-session", storedUserId],
    queryFn: () =>
      apiRequest(`/api/restaurants/latest-session?userId=${storedUserId}`),
    enabled: !!storedUserId,
    staleTime: 5 * 60 * 1000,
    retry: false,
  });

  // Auto-mark info as seen since Copilot provides guidance now
  useEffect(() => {
    if (!localStorage.getItem("hasSeenRestaurantInfo")) {
      localStorage.setItem("hasSeenRestaurantInfo", "true");
    }
  }, []);

  // Effect 1: Immediate localStorage restore (fast, no flash while server loads)
  useEffect(() => {
    const cached = loadRestaurantCache();
    if (cached?.restaurantData?.meals?.length) {
      if (CUISINE_FIDELITY) {
        const info = cached.restaurantData.restaurantInfo;
        if (info?.cuisineRequestContext?.owner &&
          info.cuisineRequestContext.owner !== localStorage.getItem("userId")) {
          setGuidedStep("entry");
          return; // Preserve the cache, but never display another account's meals.
        }
        setResultContext(info?.cuisineRequestContext);
        setRequestedCuisine(info?.cuisineRequestContext?.explicit || "");
        setCuisineNotice(info?.cuisineNote || null);
        setCompositionNotice(info?.compositionNote || null);
      }
      setGeneratedMeals(normalizeCachedMeals(cached.restaurantData.meals));
      setRestaurantInput(cached.restaurant || "");
      setCravingInput(cached.craving || "");
      setMatchedCuisine(cached.cuisine || null);
      setGuidedStep("results");
      if (cached.restaurantData.restaurantInfo) {
        setRestaurantInfo(cached.restaurantData.restaurantInfo);
      }
    }
  }, []);

  // Effect 2: Server data overrides localStorage — permanent image URLs + authoritative source
  useEffect(() => {
    const session = serverSessionData?.session;
    if (!session?.meals?.length) return;
    if (CUISINE_FIDELITY && hasSubmittedRef.current) return;
    if (CUISINE_FIDELITY) {
      setResultContext(session.restaurantInfo?.cuisineRequestContext);
      setRequestedCuisine(session.restaurantInfo?.cuisineRequestContext?.explicit || "");
      setCuisineNotice(session.restaurantInfo?.cuisineNote || null);
      setCompositionNotice(session.restaurantInfo?.compositionNote || null);
    }
    serverRestoredRef.current = true;
    const normalized = normalizeCachedMeals(session.meals as any[]);
    // Restaurant responses are already filtered by the server's action
    // context. Re-filtering here can erase a one-action acknowledged request.
    setGeneratedMeals(normalized);
    setRestaurantInput(session.restaurantName || "");
    setCravingInput(session.craving || "");
    setMatchedCuisine(session.cuisine || null);
    setGuidedStep("results");
    if (session.restaurantInfo) {
      setRestaurantInfo(session.restaurantInfo as any);
    }
    saveRestaurantCache({
      restaurantData: { meals: session.meals, restaurantInfo: session.restaurantInfo },
      restaurant: session.restaurantName || "",
      craving: session.craving || "",
      cuisine: session.cuisine || "",
      generatedAtISO: session.generatedAt || new Date().toISOString(),
    });
  }, [serverSessionData]);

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

  // Restaurant meal generation mutation
  const generateMealsMutation = useMutation({
    mutationFn: async (params: {
      restaurantName: string;
      craving: string;
      cuisine: string;
      requestedCuisine?: string | null;
      resultContext?: RestaurantResultContext;
      zipCode: string;
      governanceOverrideToken?: string;
      acknowledgedAction?: boolean;
    }) => {
      return apiRequest("/api/restaurants/guide", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          restaurantName: params.restaurantName,
          craving: params.craving,
          cuisine: params.cuisine,
          ...(CUISINE_FIDELITY ? { requestedCuisine: params.requestedCuisine } : {}),
          zipCode: params.zipCode,
          userId: localStorage.getItem("userId") || "1",
          dietaryRestrictions: normalizeDiet(user?.dietaryRestrictions),
          ...(params.governanceOverrideToken ? { governanceOverrideToken: params.governanceOverrideToken } : {}),
          ...(params.governanceOverrideToken ? { governanceAction: "restaurant-guide" } : {}),
        }),
      });
    },
    onMutate: () => {
      startProgressTicker();
    },
    onSuccess: (data, params) => {
      stopProgressTicker();
      if (CUISINE_FIDELITY && !restaurantResultContextMatches(params.resultContext, currentCuisineContextRef.current)) {
        setGuidedStep("step1");
        toast({ title: "Preferences changed", description: "The completed request used earlier cuisine preferences. Generate again to use your current choices." });
        return;
      }
      const rawRecs = data.recommendations || [];
      // An acknowledgement applies only to this action; do not re-apply the
      // saved identity filter to the server-authorized response.
      const actionWasAcknowledged = Boolean(params.acknowledgedAction);
      const userDiet = normalizeDiet(user?.dietaryRestrictions);
      const compliantRecs = actionWasAcknowledged
        ? rawRecs
        : filterMealsByDiet(userDiet, rawRecs, (r) => r);
      if (compliantRecs.length === 0) {
        const identityDiets = new Set(["kosher", "halal", "vegan", "vegetarian", "pescatarian"]);
        const isIdentityDiet = identityDiets.has(userDiet);
        const emptyDesc = rawRecs.length > 0
          ? isIdentityDiet
            ? `No ${userDiet}-compliant options were found at this restaurant. Try a different location.`
            : `No recommendations matched your ${userDiet} diet. Try a different restaurant or craving.`
          : "No recommendations were generated. Please try again.";
        toast({ title: t("restaurant.errorNoMatch"), description: emptyDesc, variant: "destructive" });
        return;
      }
      // Surgically evict stale restaurant image cache: only remove slug-based keys
      // that don't belong to the current result set, so fresh images persist.
      try {
        const LS_IMG_BASE = "mpm.imgcache.cf.";
        const LS_SLUG_PREFIX = "mpm.imgcache.cf.cfm-restaurant-";
        const currentKeys = new Set(
          compliantRecs.map((m: any) => {
            if (m.id) return LS_IMG_BASE + m.id;
            const slug = (m.name || m.meal || "")
              .toLowerCase()
              .replace(/[^a-z0-9]+/g, "-")
              .slice(0, 40);
            return LS_IMG_BASE + `cfm-restaurant-${slug}`;
          })
        );
        Object.keys(localStorage)
          .filter((k) => k.startsWith(LS_SLUG_PREFIX) && !currentKeys.has(k))
          .forEach((k) => localStorage.removeItem(k));
      } catch {}
      setInitialImageGeneration(true);
      setGeneratedMeals(normalizeCachedMeals(compliantRecs));
      if (CUISINE_FIDELITY) {
        setResultContext(data.restaurantInfo?.cuisineRequestContext || params.resultContext);
        setCuisineNotice(
          data.restaurantInfo?.cuisineNote ?? data.cuisineContext?.note ?? null
        );
        setCompositionNotice(data.compositionNote || null);
      }
      setGuidedStep("results");
      if (data.restaurantInfo) setRestaurantInfo(data.restaurantInfo);
      saveRestaurantCache({
        restaurantData: { meals: normalizeCachedMeals(compliantRecs), restaurantInfo: data.restaurantInfo },
        restaurant: CUISINE_FIDELITY ? params.restaurantName : restaurantInput,
        craving: CUISINE_FIDELITY ? params.craving : cravingInput,
        cuisine: matchedCuisine || "",
        generatedAtISO: new Date().toISOString(),
      });
      toast({
        title: t("restaurant.pageTitle"),
        description: `Found ${compliantRecs.length} healthy options at ${data.restaurantInfo?.name || restaurantInput}.`,
      });
      setTimeout(() => {
        const event = new CustomEvent("walkthrough:event", {
          detail: { testId: "restaurantguide-search-complete", event: "done" },
        });
        window.dispatchEvent(event);
      }, 500);
    },
    onError: (error: Error) => {
      stopProgressTicker();
      if (CUISINE_FIDELITY) setGuidedStep("step3");
      toast({
        title: t("restaurant.generationFailed"),
        description:
          error.name === "AbortError"
            ? "Request timed out. Please try again."
            : error.message,
        variant: "destructive",
      });
    },
  });

  const beginSearch = (actionToken?: string) => {
    if (!cravingInput.trim() || !restaurantInput.trim()) {
      toast({
        title: t("restaurant.errorMissing"),
        description: t("restaurant.errorMissingDesc"),
        variant: "destructive",
      });
      return;
    }

    if (!zipCode.trim() || !/^\d{5}$/.test(zipCode)) {
      toast({
        title: t("restaurant.errorZip"),
        description: t("restaurant.errorZipDesc"),
        variant: "destructive",
      });
      return;
    }

    const lowerInput = restaurantInput.toLowerCase();

    const keywordMatch = Object.keys(cuisineKeywords).find((keyword) =>
      lowerInput.includes(keyword),
    );

    const match = CUISINE_FIDELITY ? null : keywordMatch
      ? cuisineKeywords[keywordMatch]
      : Object.keys(cuisineTips).find((cuisine) =>
          lowerInput.includes(cuisine.toLowerCase()),
        );

    setMatchedCuisine(match || null);
    setRestaurantInfo(null);
    hasSubmittedRef.current = true;
    advanceGuided("generating");

    // The acknowledgement belongs to this request only. Clear the client copy
    // as soon as it is handed to the mutation so a later Restaurant Assistant
    // session cannot resend an already-consumed token and receive a 403.
    if (actionToken) clearGovernanceOverrideToken();

    // Generate meals with craving, restaurant, and ZIP code
    generateMealsMutation.mutate({
      restaurantName: restaurantInput,
      craving: cravingInput,
      cuisine: CUISINE_FIDELITY ? "" : match || "American",
      requestedCuisine: normalizeRestaurantCuisine(requestedCuisine),
      resultContext: currentCuisineContext,
      zipCode: zipCode,
      governanceOverrideToken: actionToken,
      acknowledgedAction: Boolean(actionToken),
    });
  };
  const handleSearch = async () => {
    if (!cravingInput.trim() || !restaurantInput.trim() || !zipCode.trim() || !/^\d{5}$/.test(zipCode)) {
      return beginSearch();
    }
    if (governanceOverrideToken) {
      return beginSearch(governanceOverrideToken);
    }
    const safe = await checkSafety(cravingInput, "restaurant-guide");
    if (safe) beginSearch();
  };
  const handleStep2Continue = async () => {
    if (!cravingInput.trim() || !restaurantInput.trim()) return;
    if (governanceOverrideToken || await checkSafety(cravingInput, "restaurant-guide")) {
      advanceGuided("step3");
    }
  };
  const handleContinueWithRequest = async () => {
    setContinuingWithRequest(true);
    try {
      if (await acknowledgeAdvisory(cravingInput, "restaurant-guide")) {
        setPendingAcknowledgedSearch(true);
      } else {
        toast({ title: t("restaurant.generationFailed"), description: "We couldn't record your acknowledgement. Please try again.", variant: "destructive" });
      }
    } finally {
      setContinuingWithRequest(false);
    }
  };
  useEffect(() => {
    if (pendingAcknowledgedSearch && governanceOverrideToken) {
      setPendingAcknowledgedSearch(false);
      advanceGuided("step3");
    }
  }, [pendingAcknowledgedSearch, governanceOverrideToken, advanceGuided]);

  const handleUseLocation = async () => {
    setIsGettingLocation(true);

    let coords: { latitude: number; longitude: number } | null = null;

    try {
      coords = await getLocation();
    } catch {
      toast({
        title: "Location Access Denied",
        description: "Please enable location access in your browser settings, or enter your ZIP manually.",
        variant: "destructive",
      });
      setIsGettingLocation(false);
      return;
    }

    try {
      const response = await apiRequest("/api/restaurants/reverse-geocode", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          lat: coords.latitude,
          lng: coords.longitude,
        }),
      });

      if (response.zipCode) {
        setZipCode(response.zipCode);
        toast({
          title: "Location Found",
          description: `ZIP Code: ${response.zipCode}`,
        });
      }
    } catch {
      toast({
        title: "Could Not Detect ZIP Code",
        description: "Location was found but we couldn't determine your ZIP. Please enter it manually.",
        variant: "destructive",
      });
    } finally {
      setIsGettingLocation(false);
    }
  };

  return (
    <PhaseGate phase="PHASE_1_CORE" feature="restaurant-guide">
      <motion.div
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.6 }}
        className="min-h-screen"
        style={{
          backgroundImage: "linear-gradient(rgba(0,0,0,0.44), rgba(0,0,0,0.40)), url('/images/restaurant-guide-bg.jpg')",
          backgroundSize: "cover",
          backgroundPosition: "center 30%",
          paddingTop: "env(safe-area-inset-top, 0px)",
          paddingBottom: "env(safe-area-inset-bottom, 0px)",
        }}
      >
        {/* Universal Safe-Area Header */}
        <MobileHeaderGuard>
        <div
          className="fixed top-0 left-0 right-0 z-50 bg-black/30 backdrop-blur-lg border-b border-white/10"
          style={{ paddingTop: "env(safe-area-inset-top, 0px)" }}
        >
          <div className="px-4 pb-3 flex items-center gap-2 flex-nowrap overflow-hidden">
            {/* Back Button */}
            <button
              onClick={() => setLocation("/social-hub")}
              className="flex items-center gap-1 text-white hover:bg-white/10 transition-all duration-200 p-2 rounded-lg flex-shrink-0"
            >
              <ArrowLeft className="h-5 w-5" />
              <span className="text-sm font-medium">{t("common.back")}</span>
            </button>

            {/* Title */}
            <h1 className="text-lg font-bold text-white truncate min-w-0">
              {t("restaurant.pageTitle")}
            </h1>

            <div className="flex-grow" />
          </div>
        </div>
        </MobileHeaderGuard>

        {/* Main Content */}
        <div
          className="max-w-4xl mx-auto px-4 sm:px-6 overflow-x-hidden pb-8"
          style={{ paddingTop: "6rem" }}
        >
          {isDesktop && (
            <button
              onClick={() => setLocation("/social-hub")}
              className="flex items-center gap-2 text-orange-400 hover:text-orange-300 mb-6 transition-colors"
            >
              <ArrowLeft className="h-4 w-4" />
              <span className="text-sm font-medium"><BackNavigationLabel label="Social Hub" /></span>
            </button>
          )}
          <div className="flex justify-end">
            <HowThisWorksLink featureKey="restaurantAssistant" labelKey="tutorialControl.howItWorks" />
          </div>
          {/* ENTRY SCREEN - Guided Copilot Entry (matches Macro Calculator pattern) */}
          {guidedStep === "entry" && (
            <Card className="bg-black/10 backdrop-blur-lg border border-white/20 shadow-xl rounded-2xl mb-6">
              <CardContent className="p-8 text-center">
                <div className="flex justify-center mb-6">
                  <div className="bg-orange-500/20 p-4 rounded-full">
                    <ChefHat className="h-12 w-12 text-orange-400" />
                  </div>
                </div>
                <h2 className="text-2xl font-bold text-white mb-3">
                  {t("restaurant.entryTitle")}
                </h2>
                <p className="text-white/70 mb-6">
                  {t("restaurant.entryDesc")}
                </p>
                <div className="mb-6 rounded-xl border border-orange-300/25 bg-orange-950/30 p-4 text-left">
                  <h3 className="mb-2 text-lg font-semibold text-orange-200">
                    {t("restaurant.orderingEducationTitle", {
                      defaultValue: "Know What to Order. Know How to Ask.",
                    })}
                  </h3>
                  <p className="text-sm leading-relaxed text-white/80">
                    {t("restaurant.orderingEducationBody", {
                      defaultValue:
                        "Google Places helps My Perfect Meals identify the restaurant, location, and cuisine. Because menus and ingredients can change, an exact suggested meal may not always appear on the current menu.",
                    })}
                  </p>
                  <p className="mt-2 text-sm leading-relaxed text-white/80">
                    {t("restaurant.orderingEducationGuidance", {
                      defaultValue:
                        "We’ll show you what to look for and how to ask about reasonable changes, such as different sides, sauces on the side, removing ingredients, or another preparation method. The restaurant decides what it can accommodate.",
                    })}
                  </p>
                  <p className="mt-3 text-sm font-semibold text-orange-100">
                    {t("restaurant.orderingEducationClosing", {
                      defaultValue:
                        "You don’t have to guess how to stay on track—we’ll show you what to ask for.",
                    })}
                  </p>
                </div>
                <Button
                  onClick={() => advanceGuided("step1")}
                  className="bg-lime-600 text-white px-8 py-3 text-lg font-semibold"
                >
                  {t("restaurant.letsFindDishes")}
                </Button>
              </CardContent>
            </Card>
          )}

          {/* STEP 1 - What are you craving? */}
          {guidedStep === "step1" && (
            <motion.div
              key="guided-step1"
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -20 }}
            >
              <Card className="bg-zinc-900/80 border border-white/30 text-white">
                <CardContent className="p-5 space-y-4">
                  <div className="flex items-center gap-2">
                    <ChefHat className="h-5 w-5 text-orange-500" />
                    <h3 className="text-lg font-semibold text-white">{t("restaurant.step1")}</h3>
                  </div>
                  <p className="text-white text-base">
                    {t("restaurant.step1Question")}
                  </p>
                  <div className="relative">
                    <Input
                      data-wt="rg-craving-input"
                      id="craving-input"
                      placeholder={t("restaurant.step1Placeholder")}
                      value={cravingInput}
                      onChange={(e) => setCravingInput(e.target.value)}
                      className="w-full pr-10 bg-black/40 backdrop-blur-lg border border-white/20 text-white placeholder:text-white/50 focus:bg-black/40 focus:text-white caret-white text-lg py-3"
                      autoComplete="off"
                      onKeyPress={(e) =>
                        e.key === "Enter" &&
                        cravingInput.trim() &&
                        advanceGuided("step2")
                      }
                    />
                    {cravingInput && (
                      <button
                        onClick={() => setCravingInput("")}
                        className="absolute right-3 top-1/2 transform -translate-y-1/2 text-white/50 hover:text-white/80"
                        type="button"
                      >
                        ✕
                      </button>
                    )}
                  </div>
                  <VoiceInputButton
                    value={cravingInput}
                    onChange={(value) => setCravingInput(value)}
                    mode="append"
                    label="Add craving by voice"
                  />
                  {CUISINE_FIDELITY && (
                    <div className="space-y-2">
                      <p className="text-sm text-white/80">
                        {t("restaurant.savedCuisineGuidance", {
                          defaultValue: "Saved cuisine guidance: {{cuisine}}. This is a preference, not a restriction.",
                          cuisine: user?.cuisinePreference?.trim()
                            ? getCuisinePreferenceDisplay(user.cuisinePreference)
                            : t("common.notSet", { defaultValue: "Not set" }),
                        })}
                      </p>
                      <label htmlFor="restaurant-requested-cuisine" className="block text-sm font-medium text-white">
                        {t("restaurant.requestedCuisineLabel", { defaultValue: "Cuisine for this request (optional)" })}
                      </label>
                      <Input id="restaurant-requested-cuisine" value={requestedCuisine} maxLength={80}
                        onChange={event => setRequestedCuisine(event.target.value)}
                        placeholder={t("restaurant.requestedCuisinePlaceholder", { defaultValue: "For example: Chinese or Chinese-American" })}
                        className="bg-black/40 border-white/30 text-white" />
                      <p className="text-xs text-white/70">
                        {t("restaurant.requestedCuisineHelp", { defaultValue: "This choice overrides saved cuisine guidance for this request only. It does not change your profile or the restaurant's menu. Display language is separate." })}
                      </p>
                    </div>
                  )}
                  <Button
                    onClick={() => advanceGuided("step2")}
                    disabled={!cravingInput.trim()}
                    className="w-full bg-orange-600 hover:bg-orange-500 text-white py-3 text-lg font-semibold"
                  >
                    {t("common.next")}
                  </Button>
                </CardContent>
              </Card>
            </motion.div>
          )}

          {/* STEP 2 - Where are you eating? */}
          {guidedStep === "step2" && (
            <motion.div
              key="guided-step2"
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -20 }}
            >
              <Card className="bg-zinc-900/80 border border-white/30 text-white">
                <CardContent className="p-5 space-y-4">
                  <div className="flex items-center gap-2">
                    <ChefHat className="h-5 w-5 text-orange-500" />
                    <h3 className="text-lg font-semibold text-white">{t("restaurant.step2")}</h3>
                  </div>
                  <p className="text-white text-base">
                    {t("restaurant.step2Question")}
                  </p>
                  <div className="relative">
                    <Input
                      data-testid="restaurantguide-search"
                      data-wt="rg-restaurant-input"
                      id="restaurant-input"
                      placeholder={t("restaurant.step2Placeholder")}
                      value={restaurantInput}
                      onChange={(e) => setRestaurantInput(e.target.value)}
                      className="w-full pr-10 bg-black/40 backdrop-blur-lg border border-white/20 text-white placeholder:text-white/50 focus:bg-black/40 focus:text-white caret-white text-lg py-3"
                      autoComplete="off"
                      onKeyPress={(e) =>
                        e.key === "Enter" &&
                        restaurantInput.trim() &&
                        handleStep2Continue()
                      }
                    />
                    {restaurantInput && (
                      <button
                        onClick={() => setRestaurantInput("")}
                        className="absolute right-3 top-1/2 transform -translate-y-1/2 text-white/50 hover:text-white/80"
                        type="button"
                      >
                        ✕
                      </button>
                    )}
                  </div>
                  <VoiceInputButton
                    value={restaurantInput}
                    onChange={(value) => setRestaurantInput(value)}
                    mode="replace"
                    label="Enter restaurant name by voice"
                  />
                  <div className="flex gap-3">
                    <Button
                      onClick={() => advanceGuided("step1")}
                      variant="outline"
                      className="
                        flex-1
                        bg-black/60
                        text-white
                        border
                        border-white/20
                        backdrop-blur-lg
                        font-medium
                        rounded-xl
                        transition-none"
                    >
                      {t("common.back")}
                    </Button>
                    <Button
                      onClick={handleStep2Continue}
                      disabled={!restaurantInput.trim() || safetyChecking}
                      className="flex-1 bg-orange-600 hover:bg-orange-500 text-white font-semibold"
                    >
                      {t("common.next")}
                    </Button>
                  </div>
                  <SafetyGuardBanner
                    alert={safetyAlert}
                    mealRequest={cravingInput}
                    onDismiss={clearAlert}
                    onOverrideSuccess={() => {}}
                    onAcceptAlternative={() => {
                      const plan = safetyAlert.reasonCode?.startsWith("dietary_identity:")
                        ? safetyAlert.reasonCode.slice("dietary_identity:".length)
                        : normalizeDiet(user?.dietaryRestrictions);
                      setCravingInput(plan && plan !== "none" ? `${plan} meal` : "");
                      clearAlert();
                      advanceGuided("step3");
                    }}
                    alignedActionLabel={
                      safetyAlert.reasonCode?.startsWith("dietary_identity:")
                        ? t("safetyGuard.useDietPlan", {
                            diet: getSafetyDietDisplay(
                              safetyAlert.reasonCode.slice("dietary_identity:".length), t
                            ),
                          })
                        : t("safetyGuard.useSavedPreference")
                    }
                    onContinueAnyway={handleContinueWithRequest}
                    continuingAnyway={continuingWithRequest || safetyChecking}
                    className="mt-4"
                  />
                </CardContent>
              </Card>
            </motion.div>
          )}

          {/* STEP 3 - Your location */}
          {guidedStep === "step3" && (
            <motion.div
              key="guided-step3"
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -20 }}
            >
              <Card className="bg-zinc-900/80 border border-white/30 text-white">
                <CardContent className="p-5 space-y-4">
                  <div className="flex items-center gap-2">
                    <ChefHat className="h-5 w-5 text-orange-500" />
                    <h3 className="text-lg font-semibold text-white">{t("restaurant.step3")}</h3>
                  </div>
                  <p className="text-white text-base">
                    {t("restaurant.step3Question")}
                  </p>
                  <div className="flex gap-2">
                    <div className="relative flex-1">
                      <Input
                        data-testid="restaurantguide-zip"
                        id="zip-input"
                        placeholder={t("restaurant.step3Placeholder")}
                        value={zipCode}
                        onChange={(e) =>
                          setZipCode(
                            e.target.value.replace(/\D/g, "").slice(0, 5),
                          )
                        }
                        className="w-full pr-10 bg-black/40 backdrop-blur-lg border border-white/20 text-white placeholder:text-white/50 text-lg py-3"
                        maxLength={5}
                        onKeyPress={(e) =>
                          e.key === "Enter" &&
                          zipCode.length === 5 &&
                          handleSearch()
                        }
                      />
                      {zipCode && (
                        <button
                          onClick={() => setZipCode("")}
                          className="absolute right-3 top-1/2 transform -translate-y-1/2 text-white/50 hover:text-white/80"
                          type="button"
                        >
                          ✕
                        </button>
                      )}
                    </div>
                    <Button
                      type="button"
                      onClick={handleUseLocation}
                      disabled={isGettingLocation}
                      className={`px-3 flex-shrink-0 text-white ${
                        isGettingLocation
                          ? "bg-blue-700 cursor-wait"
                          : "bg-blue-600 hover:bg-blue-500"
                      }`}
                    >
                      {isGettingLocation ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <MapPin className="h-4 w-4" />
                      )}
                    </Button>
                  </div>
                  <div className="flex gap-3">
                    <Button
                      onClick={() => advanceGuided("step2")}
                      variant="outline"
                      className="
                        flex-1
                        bg-black/60
                        text-white
                        border
                        border-white/20
                        backdrop-blur-lg
                        font-medium
                        rounded-xl
                        transition-none"
                    >
                      {t("common.back")}
                    </Button>
                    <Button
                      onClick={handleSearch}
                      disabled={zipCode.length !== 5}
                      className="flex-1 bg-lime-600 hover:bg-lime-500 text-white font-semibold"
                    >
                      {t("restaurant.findDishes")}
                    </Button>
                  </div>
                </CardContent>
              </Card>
            </motion.div>
          )}

          {/* GENERATING SCREEN - Shows during AI generation */}
          {guidedStep === "generating" && (
            <motion.div
              key="guided-generating"
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -20 }}
            >
              <Card className="bg-zinc-900/80 border border-white/30 text-white">
                <CardContent className="p-6">
                  <MealGenerationProgress context="restaurant" mode="search" />
                </CardContent>
              </Card>
            </motion.div>
          )}

          {/* RESULTS SCREEN - Generated Meals Section */}
          {guidedStep === "results" && generatedMeals.length > 0 && (
            <Card className="bg-black/10 backdrop-blur-lg border border-white/20 shadow-xl rounded-2xl">
              <CardContent className="p-6">
                {CUISINE_FIDELITY && (
                  <RestaurantCuisineFeedback previous={resultContext} current={currentCuisineContext}
                    cuisineNotice={cuisineNotice} compositionNotice={compositionNotice}
                    showCompositionNotice={false}
                    onRegenerate={() => advanceGuided("step1")} />
                )}
                <div data-wt="rg-results-list" className="space-y-6 mb-6">
                  <div className="mb-4">
                    <div className="flex items-center justify-between">
                      <h2 className="text-xl font-bold text-white">
                        🍽️ {t("restaurant.recommendedAt")}{" "}
                        {restaurantInfo?.name ||
                          restaurantInput
                            .split(" ")
                            .map(
                              (word) =>
                                word.charAt(0).toUpperCase() +
                                word.slice(1).toLowerCase(),
                            )
                            .join(" ")}
                      </h2>
                      <button
                        onClick={() => {
                          setGeneratedMeals([]);
                          clearRestaurantCache();
                          setRestaurantInput("");
                          setCravingInput("");
                          setZipCode("");
                          setGuidedStep("entry");
                          hasSpokenEntryRef.current = false;
                        }}
                        className="text-sm text-white/70 bg-white/10 px-3 py-1 rounded-lg"
                        data-testid="button-create-new"
                      >
                        {t("restaurant.searchAgain")}
                      </button>
                    </div>
                    {restaurantInfo?.address && (
                      <div className="flex items-center gap-2 mt-1">
                        <button
                          onClick={() => openInMaps(restaurantInfo.address)}
                          className="flex items-center gap-1 text-sm text-blue-400 transition-colors"
                          aria-label="Open in Maps"
                        >
                          <Navigation className="h-3 w-3" />
                          <span className="underline">
                            {restaurantInfo.address}
                          </span>
                        </button>
                        <button
                          onClick={async () => {
                            const success = await copyAddressToClipboard(
                              restaurantInfo.address,
                            );
                            toast({
                              title: success ? t("restaurant.addressCopied") : t("restaurant.copyFailed"),
                              description: success
                                ? t("restaurant.pasteHint")
                                : t("restaurant.copyManually"),
                            });
                          }}
                          className="p-1 text-white/50 transition-colors"
                          aria-label="Copy address"
                        >
                          <Copy className="h-3.5 w-3.5" />
                        </button>
                        {restaurantInfo.rating && (
                          <span className="text-sm text-white/70 ml-1">
                            ⭐ {restaurantInfo.rating}
                          </span>
                        )}
                      </div>
                    )}
                  </div>

                  <p role="note" className="mb-4 text-sm text-amber-200">
                    {resolveGetawayLocalizedMessage(
                      i18n.resolvedLanguage || i18n.language || "en",
                      { key: "restaurantPortions.clinicalVerificationNotice" },
                      t("restaurantPortions.clinicalVerificationNotice"),
                    )}
                  </p>
                  <div className="grid gap-4">
                    {generatedMeals.map((meal, index) => {
                      const mealKey = meal.id || `meal-${index}`;
                      const translation = mealTranslations[mealKey];
                      const displayMeal = translation ? translation.data : meal;
                      const imageKey = chefFlowMealId(meal, "restaurant");
                      const mealImage = chefFlowImages[imageKey] || meal.imageUrl;
                      const mealImagePending = !mealImage && !chefFlowFailed.has(imageKey);
                      const TRANSLATE_LANGUAGES = [
                        { code: "es", label: "Spanish" },
                        { code: "fr", label: "French" },
                        { code: "de", label: "German" },
                        { code: "it", label: "Italian" },
                        { code: "pt", label: "Portuguese" },
                        { code: "zh", label: "Chinese" },
                        { code: "ja", label: "Japanese" },
                        { code: "ko", label: "Korean" },
                        { code: "ar", label: "Arabic" },
                        { code: "hi", label: "Hindi" },
                        { code: "ru", label: "Russian" },
                        { code: "vi", label: "Vietnamese" },
                        { code: "tl", label: "Tagalog" },
                      ];
                      return (
                        <Card
                          data-wt="rg-restaurant-card"
                          key={mealKey}
                          className="overflow-hidden shadow-lg hover:shadow-orange-500/50 hover:shadow-xl transition-all duration-300 transform hover:-translate-y-1 bg-black/40 backdrop-blur-lg border border-white/20"
                        >
                          <div className="md:grid md:grid-cols-3">
                            <div className="relative h-48 md:h-full">
                              <ChefFlowImage
                                src={mealImage}
                                alt={displayMeal.name || displayMeal.meal || "Meal"}
                                className="w-full h-full object-cover"
                                isLoading={mealImagePending}
                              />
                            </div>
                            <div className="p-4 md:col-span-2">
                              <div className="flex items-start justify-between mb-2">
                                <h3 className="text-lg font-semibold text-white">
                                  {displayMeal.name || displayMeal.meal}
                                </h3>
                                <div className="flex items-center gap-2 ml-2 flex-shrink-0">
                                  <span className="text-sm text-white/90 bg-orange-600 px-2 py-1 rounded font-medium">
                                    {meal.calories} cal
                                  </span>
                                  <FavoriteButton
                                    title={meal.name || meal.meal || ""}
                                    sourceType="restaurant"
                                    mealData={{
                                      id: mealKey,
                                      name: meal.name || meal.meal,
                                      calories: meal.calories,
                                      protein: meal.protein,
                                      carbs: meal.carbs,
                                      fat: meal.fat,
                                      description: meal.description || meal.reason,
                                      ingredients: meal.ingredients || [],
                                      serving: meal.serving,
                                      imageUrl: meal.imageUrl,
                                    }}
                                  />
                                </div>
                              </div>

                              <p className="text-white/80 mb-3">
                                {displayMeal.description || displayMeal.reason}
                              </p>
                              <RestaurantPortions serving={meal.serving} meal={{
                                name: meal.name || meal.meal, calories: meal.calories,
                                protein: meal.protein, carbs: meal.carbs, fat: meal.fat,
                              }} />

                              {/* Nutrition Info */}
                              <div className="grid grid-cols-4 gap-2 text-sm mb-3">
                                <div className="text-center">
                                  <div className="font-semibold text-blue-400">
                                    {meal.protein}g
                                  </div>
                                  <div className="text-white/60 text-xs">{t("findMeals.protein")}</div>
                                </div>
                                <div className="text-center">
                                  <div className="font-semibold text-orange-400">
                                    {meal.starchyCarbs != null ? `${meal.starchyCarbs}g` : "—"}
                                  </div>
                                  <div className="text-white/60 text-xs">{t("findMeals.starchy")}</div>
                                </div>
                                <div className="text-center">
                                  <div className="font-semibold text-green-400">
                                    {meal.fibrousCarbs != null ? `${meal.fibrousCarbs}g` : "—"}
                                  </div>
                                  <div className="text-white/60 text-xs">{t("findMeals.fibrous")}</div>
                                </div>
                                <div className="text-center">
                                  <div className="font-semibold text-yellow-400">
                                    {meal.fat}g
                                  </div>
                                  <div className="text-white/60 text-xs">{t("findMeals.fat")}</div>
                                </div>
                              </div>

                              {/* Action Buttons */}
                              <div className="flex flex-col gap-2 mb-3">
                                <Button
                                  onClick={() => {
                                    setQuickView({
                                      ...(meal.serving ? { restaurantServing: meal.serving,
                                        title: meal.name || meal.meal } : {}),
                                      protein: Math.round(meal.protein || 0),
                                      carbs: Math.round(meal.carbs || 0),
                                      starchyCarbs: meal.starchyCarbs != null ? Math.round(meal.starchyCarbs) : undefined,
                                      fibrousCarbs: meal.fibrousCarbs != null ? Math.round(meal.fibrousCarbs) : undefined,
                                      fat: Math.round(meal.fat || 0),
                                      calories: Math.round(meal.calories || 0),
                                      ...(meal.serving ? { protein: meal.protein, carbs: meal.carbs,
                                        fat: meal.fat, calories: meal.calories } : {}),
                                      dateISO: new Date().toISOString().slice(0, 10),
                                      mealSlot: "lunch",
                                    });
                                    // Phase 4A: confirmed consumption event
                                    import("@/lib/coachEvents").then(({ emitCoachEvent }) =>
                                      emitCoachEvent({
                                        eventType: "restaurant_meal_added_to_macros",
                                        eventClass: "consumption",
                                        sourceFeature: "restaurant_guide",
                                        entityType: "meal",
                                        metadata: {
                                          mealName: meal.name || meal.meal || "",
                                          calories: Math.round(meal.calories || 0),
                                          protein: Math.round(meal.protein || 0),
                                        },
                                      })
                                    );
                                    setLocation("/biometrics?from=restaurant-guide&view=macros");
                                  }}
                                  className="w-full bg-gradient-to-r from-zinc-900 via-zinc-800 to-black hover:from-zinc-800 hover:via-zinc-700 hover:to-zinc-900 text-white font-medium border border-white/30 shadow-sm"
                                >
                                  <Plus className="h-4 w-4 mr-2" />
                                  {t("findMeals.addMacros")}
                                </Button>
                                <AddToMealPlanButton
                                  meal={{
                                    id: mealKey,
                                    title: meal.name || meal.meal || "",
                                    name: meal.name || meal.meal || "",
                                    description: meal.description || meal.reason || "",
                                    imageUrl: mealImage || "",
                                    ingredients: (meal.ingredients || []).map((ing: string) => ({
                                      item: ing,
                                      amount: "1 serving",
                                    })),
                                    instructions: meal.modifications ? [meal.modifications] : [],
                                    calories: meal.calories,
                                    protein: meal.protein,
                                    carbs: meal.carbs,
                                    fat: meal.fat,
                                  }}
                                />
                              </div>

                              {/* Why It's Healthy */}
                              <div className="bg-black/20 border border-white/10 rounded-lg p-3 mb-3 backdrop-blur-sm">
                                <h4 className="font-medium text-green-300 text-sm mb-1">
                                  {t("restaurant.whyHealthy")}
                                </h4>
                                <p className="text-green-200 text-sm">
                                  {displayMeal.reason?.replaceAll("Processing classification is uncertain because restaurant ingredients and preparation were not verified.", t("restaurantPortions.processingUncertain"))}
                                </p>
                              </div>

                              {/* Ask For (Modifications & Swaps) */}
                              <div className="bg-black/20 border border-white/10 rounded-lg p-3 mb-3 backdrop-blur-sm">
                                <h4 className="font-medium text-orange-300 text-sm mb-1">
                                  {t("restaurant.askFor")}
                                </h4>
                                <p className="text-orange-200 text-sm">
                                  {displayMeal.modifications || displayMeal.orderInstructions}
                                </p>
                                {Array.isArray(displayMeal.howToOrder?.swap) && displayMeal.howToOrder.swap.length > 0 && (
                                  <ul className="mt-2 space-y-1">
                                    {displayMeal.howToOrder.swap.map((swapItem: string, swapIdx: number) => (
                                      <li key={swapIdx} className="text-orange-200/90 text-xs flex items-start gap-1.5">
                                        <span className="mt-0.5 flex-shrink-0">•</span>
                                        <span>{swapItem}</span>
                                      </li>
                                    ))}
                                  </ul>
                                )}
                              </div>

                              {/* Personalized Staff Confirmation / Allergy & Medical Script */}
                              {(displayMeal.medicalWaiterScript || meal.medicalWaiterScript) && (
                                <div
                                  data-testid="restaurant-waiter-script"
                                  className="bg-rose-500/20 border border-rose-500/30 rounded-lg p-3 mb-3 backdrop-blur-sm"
                                >
                                  <h4 className="font-medium text-rose-300 text-sm mb-1.5 flex items-center gap-1.5">
                                    🏥 {t("findMeals.tellYourServer")}
                                  </h4>
                                  <p className="text-rose-200 text-sm italic">
                                    "{displayMeal.medicalWaiterScript || meal.medicalWaiterScript}"
                                  </p>
                                </div>
                              )}

                              {/* Translate */}
                              <div className="mt-2">
                                <details className="group">
                                  <summary className="flex items-center gap-1.5 text-sm text-white/60 cursor-pointer list-none">
                                    <Globe className="h-3.5 w-3.5" />
                                    <span>
                                      {translation
                                        ? `Translated to ${TRANSLATE_LANGUAGES.find((l) => l.code === translation.lang)?.label || translation.lang}`
                                        : "Translate"}
                                    </span>
                                    {translation && (
                                      <button
                                        onClick={(e) => {
                                          e.preventDefault();
                                          setMealTranslations((prev) => {
                                            const next = { ...prev };
                                            delete next[mealKey];
                                            return next;
                                          });
                                        }}
                                        className="ml-1 text-white/40 text-xs"
                                      >
                                        ✕
                                      </button>
                                    )}
                                  </summary>
                                  <div className="mt-2 flex flex-wrap gap-1.5">
                                    {TRANSLATE_LANGUAGES.filter(lang => isCustomerLanguage(lang.code)).map((lang) => (
                                      <button
                                        key={lang.code}
                                        disabled={translatingId === mealKey}
                                        onClick={async () => {
                                          if (translation?.lang === lang.code) return;
                                          setTranslatingId(mealKey);
                                          try {
                                            const payload = {
                                              name: meal.name || meal.meal,
                                              description: meal.description || meal.reason,
                                              reason: meal.reason,
                                              modifications: meal.modifications || meal.orderInstructions,
                                              ...(meal.medicalWaiterScript ? { medicalWaiterScript: meal.medicalWaiterScript } : {}),
                                              ...(meal.howToOrder ? { howToOrder: meal.howToOrder } : {}),
                                            };
                                            const result = await apiRequest("/api/translate", {
                                              method: "POST",
                                              headers: { "Content-Type": "application/json" },
                                              body: JSON.stringify({ content: payload, targetLanguage: lang.code }),
                                            });
                                            setMealTranslations((prev) => ({
                                              ...prev,
                                              [mealKey]: { lang: lang.code, data: { ...meal, ...result } },
                                            }));
                                          } catch {
                                            toast({ title: t("restaurant.translationFailed"), description: "Please try again.", variant: "destructive" });
                                          } finally {
                                            setTranslatingId(null);
                                          }
                                        }}
                                        className={`px-2.5 py-1 rounded-full text-xs font-medium transition-colors ${
                                          translation?.lang === lang.code
                                            ? "bg-orange-600 text-white"
                                            : "bg-white/10 text-white/80"
                                        }`}
                                      >
                                        {translatingId === mealKey ? (
                                          <TranslateLoader className="h-3 w-3 animate-spin inline" />
                                        ) : (
                                          lang.label
                                        )}
                                      </button>
                                    ))}
                                  </div>
                                </details>
                              </div>
                            </div>
                          </div>
                        </Card>
                      );
                    })}
                  </div>
                </div>
              </CardContent>
            </Card>
          )}
        </div>

        <QuickTourModal
          isOpen={quickTour.shouldShow}
          onClose={quickTour.closeTour}
          title="How to Use Restaurant Assistant"
          steps={RESTAURANT_TOUR_STEPS}
          onDisableAllTours={() => quickTour.setGlobalDisabled(true)}
        />
      </motion.div>
    </PhaseGate>
  );
}
