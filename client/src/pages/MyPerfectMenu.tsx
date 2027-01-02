import { PillButton } from "@/components/ui/pill-button";
import { WalkthroughPageButton } from "@/components/walkthrough/WalkthroughControls";
import { useEffect, useMemo, useRef, useState } from "react";
import { menuFailureMessage } from "@shared/menuFailureMessage";
import { menuCompletionMealType } from "@shared/myPerfectMenuCompletion";
import { useLocation, useSearch } from "wouter";
import {
  Activity,
  Apple,
  ArrowLeft,
  Coffee,
  Cookie,
  Sparkles,
  Soup,
  UtensilsCrossed,
} from "lucide-react";
import { apiUrl } from "@/lib/resolveApiBase";
import { getAuthHeaders } from "@/lib/auth";
import { handleDefinitiveAuthFailure, SESSION_EXPIRED_MESSAGE } from "@/lib/authRequired";
import { useAuth } from "@/contexts/AuthContext";
import { resolveNutritionTimezone } from "@/components/BuilderCalendarBoundary";
import { publishPlanAddReturnNotice } from "@/lib/planAddReturnNotice";
import { resolveBuilderRouteForNamespace } from "@/lib/activeBuilderNs";
import { useHousehold } from "@/contexts/HouseholdContext";
import { useCreateWithChefRequest } from "@/hooks/useCreateWithChefRequest";
import { useSnackCreatorRequest } from "@/hooks/useSnackCreatorRequest";
import {
  MealPlanDestinationPicker,
  type MealPlanDestination,
} from "@/components/MealPlanDestinationPicker";
import MealGenerationProgress from "@/components/MealGenerationProgress";
import { CopilotBrain } from "@/components/copilot/CopilotBrain";
import MobileHeaderGuard from "@/components/layout/MobileHeaderGuard";
import { HowThisWorksLink } from "@/components/ui/HowThisWorksLink";
import { useLogGlucose, type GlucoseContext } from "@/hooks/useDiabetes";
import { usePageTitle } from "@/contexts/PageTitleContext";
import GLP1MealPreflight from "@/components/glp1/GLP1MealPreflight";
import { glp1HubReturnTarget, shouldRequireGlp1MealPreflight } from "@/lib/glp1MenuFlow";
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
import type { MyPerfectMenuBuilderContext } from "@shared/builderNamespaces";
import { buildMyPerfectMenuReturnTarget } from "@/lib/myPerfectMenuReturn";
import {
  shouldGenerateMissingMyPerfectMenuCategory,
  type MyPerfectMenuRestorationStatus,
} from "@/lib/myPerfectMenuRestoration";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import PerformanceNutritionSetupForm from "@/components/performance/PerformanceNutritionSetupForm";
import { getTodayISOSafe } from "@/utils/midnight";
import { BouncingDots } from "@/components/ui/bouncing-dots";
import type { MyPerfectMenuConcept, MyPerfectMenuSnackType } from "@shared/myPerfectMenu";
import { getMyPerfectMenuSlotGuidance } from "@/lib/myPerfectMenuSlotGuidance";
import { useConsumerCopy } from "@/i18n/useConsumerCopy";
import { useMenuDisplayCopy } from "@/i18n/useMenuDisplayCopy";
import { useBatchOneErrorCopy } from "@/i18n/useBatchOneDisplayCopy";
import { isDevelopmentRuntime } from "@/lib/developmentRuntimeFlag";

type IdeaType = "breakfast" | "lunch" | "dinner" | "snack";

interface MenuConcept {
  id: string;
  ideaType: IdeaType;
  snackType?: MyPerfectMenuSnackType;
  foodIdentity?: MyPerfectMenuConcept["foodIdentity"];
  culinaryIdentity?: MyPerfectMenuConcept["culinaryIdentity"];
  title: string;
  description: string;
  primaryIngredients?: string[];
  cuisine?: string;
  signature?: string;
}

type ConceptSets = Partial<Record<IdeaType, MenuConcept[]>>;
type MenuContextStatus = {
  subject: { id: string; label?: string | null };
  builder: MyPerfectMenuBuilderContext;
  diabetes: {
    applicable: boolean;
    state: "LOW" | "IN_RANGE" | "HIGH" | "STALE" | "NONE";
    needsRefresh: boolean;
    ageMinutes: number | null;
    criticalLow: boolean;
    criticalHigh: boolean;
  };
  glp1: {
    active: boolean;
    shouldEscalate: boolean;
    hasCurrentAdaptations: boolean;
  };
};

function responseError(response: Response, payload: any, fallback: string): Error {
  if (handleDefinitiveAuthFailure(response, payload)) {
    return new Error(SESSION_EXPIRED_MESSAGE);
  }
  return new Error(payload?.error || fallback);
}

function useIdeaTypes(): Array<{
  value: IdeaType;
  title: string;
  description: string;
  icon: typeof Coffee;
  color: string;
}> {
  const { t } = useConsumerCopy();
  return [
  { value: "breakfast", title: t("Breakfast Ideas"), description: t("Comforting, energizing ways to start any meal."), icon: Coffee, color: "from-amber-500/25 to-orange-950/20" },
  { value: "lunch", title: t("Lunch Ideas"), description: t("Fresh, satisfying choices for any time of day."), icon: Soup, color: "from-emerald-500/25 to-emerald-950/20" },
  { value: "dinner", title: t("Dinner Ideas"), description: t("Complete, flavorful meals without the decision fatigue."), icon: UtensilsCrossed, color: "from-violet-500/25 to-violet-950/20" },
  { value: "snack", title: t("Snack Ideas"), description: t("Choose food-style or dessert-style ideas."), icon: Apple, color: "from-rose-500/25 to-rose-950/20" },
  ];
}

function completedMealPayload(meal: any) {
  return {
    id: meal.id,
    name: meal.name || meal.title,
    title: meal.name || meal.title,
    description: meal.description,
    imageUrl: meal.imageUrl,
    mediaAssetId: meal.mediaAssetId,
    ingredients: meal.ingredients,
    ...(meal.servings != null ? { servings: meal.servings } : {}),
    ...(meal.recipeServings != null ? { recipeServings: meal.recipeServings } : {}),
    ...(meal.nutritionBasis ? { nutritionBasis: meal.nutritionBasis } : {}),
    instructions: meal.instructions,
    calories: meal.calories ?? meal.nutrition?.calories,
    protein: meal.protein ?? meal.nutrition?.protein,
    carbs: meal.carbs ?? meal.nutrition?.carbs,
    fat: meal.fat ?? meal.nutrition?.fat,
    starchyCarbs: meal.starchyCarbs ?? meal.nutrition?.starchyCarbs,
    fibrousCarbs: meal.fibrousCarbs ?? meal.nutrition?.fibrousCarbs,
    cookingTime: meal.cookingTime,
    difficulty: meal.difficulty,
    medicalBadges: meal.medicalBadges || [],
    dietClassification: meal.dietClassification,
    builderType: meal.builderType,
    ...(meal.diabeticMemory ? { diabeticMemory: meal.diabeticMemory } : {}),
  };
}

export default function MyPerfectMenu() {
  const { t } = useConsumerCopy();
  const errorCopy = useBatchOneErrorCopy();
  const IDEA_TYPES = useIdeaTypes();
  const menuCopy = useMenuDisplayCopy();
  usePageTitle(t("My Perfect Menu"));
  const [, setLocation] = useLocation();
  const search = useSearch();
  const { user } = useAuth();
  const nutritionTimezone = resolveNutritionTimezone(user?.timezone);
  const {
    activeProfile,
    activeProfileId,
    profiles,
    loading: householdLoading,
    setActive: setActiveHouseholdProfile,
  } = useHousehold();
  const requestedHouseholdProfileId = useMemo(
    () => new URLSearchParams(search).get("householdProfileId") || undefined,
    [search],
  );
  const subjectUserId = activeProfile?.id;
  const requestedBuilderKey = useMemo(
    () => new URLSearchParams(search).get("builder") || undefined,
    [search],
  );
  const requestedBuilderForSubject = subjectUserId ? undefined : requestedBuilderKey;
  const returnedIdeaType = useMemo(() => {
    const value = new URLSearchParams(search).get("category");
    return IDEA_TYPES.some((item) => item.value === value) ? value as IdeaType : null;
  }, [search]);
  const returnedSettingsChanged = useMemo(
    () => new URLSearchParams(search).get("glp1SettingsChanged") === "1",
    [search],
  );
  const returnedDestination = useMemo(() => {
    const params = new URLSearchParams(search);
    const dateISO = params.get("destinationDate");
    const slot = params.get("destinationSlot");
    if (!dateISO || !/^\d{4}-\d{2}-\d{2}$/.test(dateISO)) return null;
    if (!["breakfast", "lunch", "dinner", "meal4", "meal5", "meal6", "snacks"].includes(slot ?? "")) return null;
    return {
      dateISO,
      slot: slot as MealPlanDestination["slot"],
      builderType: "performanceCompetition",
    };
  }, [search]);
  // Day and slot from a Builder's Menu button. Kept apart from destinationDate so
  // it never changes which saved ideas are restored.
  const builderSlot = useMemo(() => {
    const params = new URLSearchParams(search);
    const dateISO = params.get("menuDate");
    const slot = params.get("menuSlot");
    if (!dateISO || !/^\d{4}-\d{2}-\d{2}$/.test(dateISO)) return null;
    if (!["breakfast", "lunch", "dinner", "meal4", "meal5", "meal6", "snacks"].includes(slot ?? "")) return null;
    return { dateISO, slot: slot as MealPlanDestination["slot"] };
  }, [search]);
  const [ideaType, setIdeaType] = useState<IdeaType | null>(() => returnedIdeaType);
  const [conceptSets, setConceptSets] = useState<ConceptSets>({});
  const [partialChoicesEnabled, setPartialChoicesEnabled] = useState(false);
  const [snackType, setSnackType] = useState<MyPerfectMenuSnackType | null>(null);
  const [snackChoiceOpen, setSnackChoiceOpen] = useState(false);
  const [snackSwitchType, setSnackSwitchType] = useState<MyPerfectMenuSnackType | null>(null);
  const [selectedConcept, setSelectedConcept] = useState<MenuConcept | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [loadingIdeas, setLoadingIdeas] = useState(false);
  const [loadingContext, setLoadingContext] = useState(false);
  const [savingMeal, setSavingMeal] = useState(false);
  const [pendingIdeaType, setPendingIdeaType] = useState<IdeaType | null>(null);
  const [contextStatus, setContextStatus] = useState<MenuContextStatus | null>(null);
  const [builderContext, setBuilderContext] = useState<MyPerfectMenuBuilderContext | null>(null);
  const [glucoseValue, setGlucoseValue] = useState("");
  const [glucoseContext, setGlucoseContext] = useState<GlucoseContext>("PRE_MEAL");
  const [error, setError] = useState<string | null>(null);
  const [glp1CheckinOpen, setGlp1CheckinOpen] = useState(false);
  const [glp1ReturnNotice, setGlp1ReturnNotice] = useState<string | null>(null);
  const [tryMoreOpen, setTryMoreOpen] = useState(false);
  const [performanceDestination, setPerformanceDestination] = useState<MealPlanDestination | null>(null);
  const [performanceDate, setPerformanceDate] = useState(() => getTodayISOSafe(nutritionTimezone));
  const previousNutritionTimezoneRef = useRef(nutritionTimezone);

  useEffect(() => {
    const previousTimezone = previousNutritionTimezoneRef.current;
    previousNutritionTimezoneRef.current = nutritionTimezone;

    if (previousTimezone === nutritionTimezone || returnedDestination) return;

    setPerformanceDate(current =>
      current === getTodayISOSafe(previousTimezone)
        ? getTodayISOSafe(nutritionTimezone)
        : current
    );
  }, [nutritionTimezone, returnedDestination]);

  const [performanceSlot, setPerformanceSlot] = useState<MealPlanDestination["slot"] | null>(null);
  const [performanceSetupOpen, setPerformanceSetupOpen] = useState(false);
  const [builderRefreshEpoch, setBuilderRefreshEpoch] = useState(0);
  const [restorationStatus, setRestorationStatus] = useState<MyPerfectMenuRestorationStatus>("loading");
  const categoryOpenedDuringRestorationRef = useRef<IdeaType | null>(null);
  const requestedSnackTypeRef = useRef<MyPerfectMenuSnackType | null>(null);
  const handledReturnRef = useRef(false);
  const subjectRef = useRef(subjectUserId ?? user?.id ?? null);
  const subjectEpochRef = useRef(0);
  const glp1PreflightEpochRef = useRef(-1);
  const { generateMeal, cancel: cancelMeal, failureMessage: mealFailure } = useCreateWithChefRequest(user?.id, undefined, subjectUserId);
  const { generateSnack, cancel: cancelSnack, failureMessage: snackFailure } = useSnackCreatorRequest(user?.id, subjectUserId);
  const logGlucose = useLogGlucose();
  const concepts = ideaType
    ? (conceptSets[ideaType] ?? []).filter((concept) =>
        ideaType !== "snack" || (snackType !== null && concept.snackType === snackType))
    : [];

  useEffect(() => {
    if (!requestedHouseholdProfileId || householdLoading || activeProfileId === requestedHouseholdProfileId) return;
    if (profiles.some((profile) => profile.id === requestedHouseholdProfileId)) {
      void setActiveHouseholdProfile(requestedHouseholdProfileId);
    }
  }, [
    requestedHouseholdProfileId,
    householdLoading,
    activeProfileId,
    profiles,
    setActiveHouseholdProfile,
  ]);

  useEffect(() => {
    const refreshBuilder = () => setBuilderRefreshEpoch((current) => current + 1);
    window.addEventListener("mpm:builderUpdated", refreshBuilder);
    return () => window.removeEventListener("mpm:builderUpdated", refreshBuilder);
  }, []);

  useEffect(() => {
    if (requestedHouseholdProfileId && subjectUserId !== requestedHouseholdProfileId) return;
    subjectEpochRef.current += 1;
    glp1PreflightEpochRef.current = -1;
    subjectRef.current = subjectUserId ?? user?.id ?? null;
    cancelMeal();
    cancelSnack();
    setConceptSets({});
    setPartialChoicesEnabled(false);
    setIdeaType(null);
    setSnackType(null);
    setSnackChoiceOpen(false);
    setSnackSwitchType(null);
    requestedSnackTypeRef.current = null;
    setLoadingIdeas(false);
    setLoadingContext(false);
    setPendingIdeaType(null);
    setContextStatus(null);
    setBuilderContext(null);
    setSelectedConcept(null);
    setPerformanceDestination(returnedDestination);
    setPerformanceDate(returnedDestination?.dateISO ?? getTodayISOSafe(nutritionTimezone));
    setPerformanceSlot(returnedDestination?.slot ?? null);
    setPerformanceSetupOpen(false);
    setPickerOpen(false);
    setTryMoreOpen(false);
    setError(null);
    setRestorationStatus("loading");
    categoryOpenedDuringRestorationRef.current = null;
    let cancelled = false;
    const params = new URLSearchParams();
    if (subjectUserId) params.set("subjectUserId", subjectUserId);
    if (requestedBuilderForSubject) params.set("requestedBuilderKey", requestedBuilderForSubject);
    if (returnedDestination) {
      params.set("destinationDate", returnedDestination.dateISO);
      params.set("mealSlot", returnedDestination.slot);
    }
    const query = params.toString() ? `?${params.toString()}` : "";
    void (async () => {
      try {
        const response = await fetch(apiUrl(`/api/my-perfect-menu/concepts${query}`), {
          credentials: "include",
          headers: getAuthHeaders(),
        });
        const payload = await response.json().catch(() => ({}));
        if (cancelled) return;
        // Performance ideas require a date and slot. The server still supplies
        // the authoritative Builder so the destination picker can be shown.
        if (response.status === 400 && payload.code === "PERFORMANCE_DESTINATION_REQUIRED" && payload.builder) {
          setBuilderContext(payload.builder);
          setRestorationStatus("succeeded");
          return;
        }
        if (!response.ok) throw responseError(response, payload, t("We couldn't restore your menu ideas."));
        const expectedSubject = subjectUserId ?? user?.id;
        if (!payload.subject?.id || payload.subject.id !== expectedSubject || !payload.builder || !payload.categories) {
          throw new Error(t("We couldn't verify your saved menu ideas. Please reload."));
        }
        setConceptSets(payload.categories ?? {});
        setPartialChoicesEnabled(payload.partialChoicesEnabled === true);
        const restoredSnack = payload.categories.snack?.[0]?.snackType;
        if (!requestedSnackTypeRef.current && (restoredSnack === "food" || restoredSnack === "dessert")) setSnackType(restoredSnack);
        setRestorationStatus("succeeded");
        setBuilderContext(payload.builder);
      } catch (cause) {
        if (!cancelled) {
          setRestorationStatus("failed");
          setError(cause instanceof Error ? cause.message : t("We couldn't restore your menu ideas."));
        }
      }
    })();
    return () => { cancelled = true; };
  }, [
    subjectUserId,
    user?.id,
    requestedHouseholdProfileId,
    requestedBuilderForSubject,
    returnedDestination,
    cancelMeal,
    cancelSnack,
    builderRefreshEpoch,
  ]);

  const requestIdeas = async (
    nextType: IdeaType,
    destination = performanceDestination,
    selectedSnackType = snackType,
  ) => {
    if (nextType === "snack" && !selectedSnackType) {
      setError(t("Choose Food Snack or Dessert Snack first."));
      return;
    }
    const requestedSubject = subjectUserId ?? user?.id ?? null;
    const requestedEpoch = subjectEpochRef.current;
    setIdeaType(nextType);
    setError(null);
    setLoadingIdeas(true);
    try {
      const response = await fetch(apiUrl("/api/my-perfect-menu/concepts"), {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json", ...getAuthHeaders() },
        body: JSON.stringify({
          ideaType: nextType,
          ...(nextType === "snack" ? { snackType: selectedSnackType } : {}),
          subjectUserId,
          requestedBuilderKey: requestedBuilderForSubject,
          ...(builderContext?.key === "performance_competition" && destination
            ? { destinationDate: destination.dateISO, mealSlot: destination.slot }
            : {}),
        }),
      });
      const payload = await response.json().catch(() => ({}));
      if (
        subjectEpochRef.current !== requestedEpoch ||
        subjectRef.current !== requestedSubject ||
        (payload.subject?.id && payload.subject.id !== requestedSubject)
      ) return;
      if (!response.ok) {
        const availability = payload.previousChoicesAvailability;
        const verifiedAvailability = availability === "compatible" || availability === "stale" || availability === "none" || availability === "unavailable"
          ? availability : undefined;
        if (verifiedAvailability === "stale" || verifiedAvailability === "none" || verifiedAvailability === "unavailable") {
          setConceptSets(current => {
            const next = { ...current };
            delete next[nextType];
            return next;
          });
        }
        const failure = responseError(response, payload, t("We couldn't create your ideas."));
        throw new Error(menuFailureMessage(failure.message, verifiedAvailability));
      }
      setConceptSets((current) => ({ ...current, [nextType]: payload.concepts || [] }));
      setPartialChoicesEnabled(payload.partialChoicesEnabled === true);
      if (payload.builder) setBuilderContext(payload.builder);
    } catch (cause) {
      if (subjectEpochRef.current !== requestedEpoch || subjectRef.current !== requestedSubject) return;
      setError(cause instanceof Error ? cause.message : t("We couldn't create your ideas."));
    } finally {
      if (subjectEpochRef.current === requestedEpoch && subjectRef.current === requestedSubject) {
        setLoadingIdeas(false);
      }
    }
  };

  const loadContextStatus = async (
    expectedEpoch = subjectEpochRef.current,
    expectedSubject = subjectUserId ?? user?.id ?? null,
    destination = performanceDestination,
  ): Promise<MenuContextStatus | null> => {
    const params = new URLSearchParams();
    if (subjectUserId) params.set("subjectUserId", subjectUserId);
    if (requestedBuilderForSubject) params.set("requestedBuilderKey", requestedBuilderForSubject);
    if (builderContext?.key === "performance_competition" && destination) {
      params.set("destinationDate", destination.dateISO);
      params.set("mealSlot", destination.slot);
    }
    const query = params.toString() ? `?${params.toString()}` : "";
    const response = await fetch(apiUrl(`/api/my-perfect-menu/context-status${query}`), {
      credentials: "include",
      headers: getAuthHeaders(),
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw responseError(response, payload, t("We couldn't check the current food context."));
    if (
      subjectEpochRef.current !== expectedEpoch ||
      subjectRef.current !== expectedSubject ||
      (payload.subject?.id && payload.subject.id !== expectedSubject)
    ) return null;
    setContextStatus(payload);
    if (payload.builder) setBuilderContext(payload.builder);
    return payload;
  };

  const hasGlp1CheckinToday = async () => {
    const response = await fetch(apiUrl("/api/glp1/hub-checkin/today"), {
      credentials: "include",
      headers: getAuthHeaders(),
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw responseError(response, payload, t("We couldn't check today's GLP-1 status."));
    return Boolean(payload.checkin);
  };

  const prepareIdeaRequest = async (
    nextType: IdeaType,
    destination = performanceDestination,
    selectedSnackType = snackType,
  ) => {
    const requestedEpoch = subjectEpochRef.current;
    const requestedSubject = subjectUserId ?? user?.id ?? null;
    setIdeaType(nextType);
    setError(null);
    setLoadingContext(true);
    try {
      if (builderContext?.key === "performance_competition" && !destination) {
        setPendingIdeaType(nextType);
        return;
      }
      const status = await loadContextStatus(requestedEpoch, requestedSubject, destination);
      if (!status) return;
      if (status.glp1.shouldEscalate) {
        setPendingIdeaType(nextType);
        setError("Your current GLP-1 guidance needs attention before creating meal ideas. Review it in the GLP-1 Hub.");
        return;
      }
      const hasToday = status.glp1.active && !subjectUserId
        ? await hasGlp1CheckinToday()
        : false;
      if (subjectEpochRef.current !== requestedEpoch || subjectRef.current !== requestedSubject) return;
      if (shouldRequireGlp1MealPreflight(status.glp1, hasToday, Boolean(subjectUserId))) {
        glp1PreflightEpochRef.current = requestedEpoch;
        setPendingIdeaType(nextType);
        setGlp1CheckinOpen(true);
        return;
      }
      if (status.diabetes.applicable && status.diabetes.needsRefresh) {
        setPendingIdeaType(nextType);
        return;
      }
      setPendingIdeaType(null);
      await requestIdeas(nextType, destination, selectedSnackType);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t("We couldn't check the current food context."));
    } finally {
      setLoadingContext(false);
    }
  };

  const continueAfterGlp1Checkin = async () => {
    const expectedEpoch = glp1PreflightEpochRef.current;
    const expectedSubject = subjectRef.current;
    if (expectedEpoch < 0 || subjectEpochRef.current !== expectedEpoch) return;
    const status = await loadContextStatus(expectedEpoch, expectedSubject);
    if (!status) return;
    if (status.glp1.shouldEscalate) {
      setError("Your current GLP-1 guidance needs attention before creating meal ideas. Review the safety guidance in the GLP-1 Hub.");
      return;
    }
    const nextType = pendingIdeaType;
    setPendingIdeaType(null);
    if (nextType) await requestIdeas(nextType);
  };

  const openGlp1Settings = () => {
    const category = ideaType ?? pendingIdeaType;
    const returnBuilder = isDevelopmentRuntime && builderContext?.key === "diabetic" ? "diabetic" : "glp1";
    setLocation(`/glp1-hub?returnTo=${encodeURIComponent(glp1HubReturnTarget(category, returnBuilder))}`);
  };

  useEffect(() => {
    if (!returnedIdeaType || handledReturnRef.current || !builderContext) return;
    handledReturnRef.current = true;
    setIdeaType(returnedIdeaType);
    if (returnedSettingsChanged) {
      setGlp1ReturnNotice(`Your GLP-1 settings changed, so we refreshed these ${returnedIdeaType} ideas.`);
      void prepareIdeaRequest(returnedIdeaType);
    }
  }, [returnedIdeaType, returnedSettingsChanged, builderContext]);

  const openCategory = (nextType: IdeaType, selectedSnackType = snackType) => {
    if (nextType === "snack" && !selectedSnackType) {
      setSnackChoiceOpen(true);
      return;
    }
    setIdeaType(nextType);
    if (restorationStatus === "loading") {
      categoryOpenedDuringRestorationRef.current = nextType;
      return;
    }
    if (restorationStatus === "failed") {
      setError(t("We couldn't restore your saved menu ideas. Please reload before creating new ones."));
      return;
    }
    setError(null);
    const savedSnackType = conceptSets.snack?.[0]?.snackType;
    if (nextType === "snack" && savedSnackType && savedSnackType !== selectedSnackType) {
      setSnackSwitchType(selectedSnackType);
      return;
    }
    if (builderContext?.key === "performance_competition" && !performanceDestination) {
      setPendingIdeaType(nextType);
      return;
    }
    if (shouldGenerateMissingMyPerfectMenuCategory(
      restorationStatus,
      nextType === "snack" && savedSnackType !== selectedSnackType ? 0 : conceptSets[nextType]?.length ?? 0,
    )) {
      void prepareIdeaRequest(nextType, performanceDestination, selectedSnackType);
    }
  };

  const chooseSnackType = (selected: MyPerfectMenuSnackType) => {
    if (loadingIdeas || loadingContext || savingMeal) return;
    setSnackChoiceOpen(false);
    requestedSnackTypeRef.current = selected;
    setSnackType(selected);
    openCategory("snack", selected);
  };

  useEffect(() => {
    if (restorationStatus !== "succeeded" || !builderContext) return;
    const openedType = categoryOpenedDuringRestorationRef.current;
    if (!openedType || openedType !== ideaType) return;
    categoryOpenedDuringRestorationRef.current = null;
    if (builderContext.key === "performance_competition" && !performanceDestination) {
      setPendingIdeaType(openedType);
    } else if (openedType === "snack" && conceptSets.snack?.[0]?.snackType &&
               conceptSets.snack[0].snackType !== snackType) {
      setSnackSwitchType(snackType);
    } else if (!conceptSets[openedType]?.length) {
      void prepareIdeaRequest(openedType);
    }
  }, [restorationStatus, builderContext, ideaType, performanceDestination, conceptSets, snackType]);

  const startPerformanceIdeas = async () => {
    if (!ideaType || !performanceDate || !performanceSlot || !builderContext) return;
    if (getMyPerfectMenuSlotGuidance(ideaType, performanceSlot)) return;
    const destination: MealPlanDestination = {
      dateISO: performanceDate,
      slot: performanceSlot,
      builderType: builderContext.namespace,
    };
    setPerformanceDestination(destination);
    setPendingIdeaType(null);
    await prepareIdeaRequest(ideaType, destination);
  };

  const saveGlucoseAndContinue = async () => {
    if (!pendingIdeaType || subjectUserId) return;
    const valueMgdl = Number(glucoseValue);
    if (!Number.isFinite(valueMgdl)) {
      setError(t("Enter your current blood glucose reading."));
      return;
    }
    setError(null);
    try {
      await logGlucose.mutateAsync({
        userId: user?.id,
        valueMgdl,
        context: glucoseContext,
      });
      setGlucoseValue("");
      const nextType = pendingIdeaType;
      setPendingIdeaType(null);
      await loadContextStatus();
      await requestIdeas(nextType);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t("We couldn't save your blood glucose reading."));
    }
  };

  const clearCategory = async () => {
    if (!ideaType || loadingIdeas) return;
    const requestedType = ideaType;
    const requestedSubject = subjectUserId ?? user?.id ?? null;
    const requestedEpoch = subjectEpochRef.current;
    setError(null);
    try {
      const response = await fetch(apiUrl("/api/my-perfect-menu/concepts"), {
        method: "DELETE",
        credentials: "include",
        headers: { "Content-Type": "application/json", ...getAuthHeaders() },
        body: JSON.stringify({
          ideaType: requestedType,
          subjectUserId,
          requestedBuilderKey: requestedBuilderForSubject,
        }),
      });
      const payload = await response.json().catch(() => ({}));
       if (!response.ok) throw responseError(response, payload, t("We couldn't clear these ideas."));
      if (
        subjectEpochRef.current !== requestedEpoch ||
        subjectRef.current !== requestedSubject ||
        (payload.subject?.id && payload.subject.id !== requestedSubject)
      ) return;
      setConceptSets((current) => {
        const next = { ...current };
        delete next[requestedType];
        return next;
      });
      setIdeaType(null);
      setPendingIdeaType(null);
    } catch (cause) {
      if (subjectEpochRef.current !== requestedEpoch || subjectRef.current !== requestedSubject) return;
      setError(cause instanceof Error ? cause.message : t("We couldn't clear these ideas."));
    }
  };

  const chooseConcept = (concept: MenuConcept) => {
    if (concept.ideaType === "snack" && (!snackType || concept.snackType !== snackType)) {
      setError(t("Choose the current snack type before completing an idea."));
      return;
    }
    setSelectedConcept(concept);
    if (builderContext?.key === "performance_competition" && performanceDestination) {
      // Changing idea categories can leave a previously chosen destination.
      // Return to the existing slot selector rather than dispatching a mismatch.
      if (getMyPerfectMenuSlotGuidance(concept.ideaType, performanceDestination.slot)) {
        setPerformanceDestination(null);
        setPendingIdeaType(concept.ideaType);
        return;
      }
      void generateForDestination(performanceDestination, concept);
      return;
    }
    setPickerOpen(true);
    setError(null);
  };

  const confirmTryMore = () => {
    if (!ideaType || (ideaType === "snack" && !snackType)) return;
    setTryMoreOpen(false);
    void prepareIdeaRequest(ideaType);
  };

  const addCompletedMeal = async (
    destination: MealPlanDestination,
    meal: any,
    resolvedBuilder: MyPerfectMenuBuilderContext,
  ) => {
    const response = await fetch(apiUrl("/api/weekly-board/add-meal"), {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json", ...getAuthHeaders() },
      body: JSON.stringify({
        dateISO: destination.dateISO,
        slot: destination.slot,
        mpmBuilderKey: resolvedBuilder.key,
        householdProfileId: subjectUserId,
        meal: completedMealPayload(meal),
      }),
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw responseError(response, result, t("The meal couldn't be added to your plan."));
    if (
      result.success !== true ||
      result.subjectId !== (subjectUserId ?? user?.id) ||
      typeof result.boardNamespace !== "string" ||
      resolveBuilderRouteForNamespace(result.boardNamespace) !== resolvedBuilder.route ||
      result.dateISO !== destination.dateISO ||
      result.slot !== destination.slot
    ) {
      throw new Error(t("The meal couldn't be added to your plan."));
    }
    const { invalidateBoardCacheForWeek } = await import("@/lib/boardStorage");
    invalidateBoardCacheForWeek(result.weekStartISO);
    window.dispatchEvent(new CustomEvent("mpm:board-slot-added", {
      detail: {
        weekStartISO: result.weekStartISO,
        dateISO: result.dateISO,
        slot: result.slot,
        updatedDay: result.updatedDay,
        boardNamespace: result.boardNamespace,
      },
    }));
    return result;
  };

  const finalizeMeal = async (meal: any, mealType: string) => {
    try {
      const response = await fetch(apiUrl("/api/meals/finalize"), {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json", ...getAuthHeaders() },
        body: JSON.stringify({ meal, mealType, generationIntent: "initial" }),
      });
       const payload = await response.json().catch(() => ({}));
       if (!response.ok) {
         if (handleDefinitiveAuthFailure(response, payload)) throw new Error(SESSION_EXPIRED_MESSAGE);
         return meal;
       }
       return payload.meal
         ? {
             ...payload.meal,
             ...(payload.meal.diabeticMemory || meal.diabeticMemory
               ? { diabeticMemory: payload.meal.diabeticMemory ?? meal.diabeticMemory }
               : {}),
           }
         : meal;
    } catch {
      return meal;
    }
  };

  const generateForDestination = async (destination: MealPlanDestination, selectedConceptOverride?: MenuConcept) => {
    const conceptToGenerate = selectedConceptOverride ?? selectedConcept;
    if (!conceptToGenerate || savingMeal) return;
    setSavingMeal(true);
    setError(null);
    const requestedSubject = subjectRef.current;
    try {
      const validationResponse = await fetch(apiUrl("/api/my-perfect-menu/validate-selection"), {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json", ...getAuthHeaders() },
        body: JSON.stringify({
          ideaType: conceptToGenerate.ideaType,
          conceptId: conceptToGenerate.id,
          ...(conceptToGenerate.ideaType === "snack" ? { snackType: conceptToGenerate.snackType } : {}),
          subjectUserId,
          requestedBuilderKey: requestedBuilderForSubject,
          destinationDate: destination.dateISO,
          mealSlot: destination.slot,
        }),
      });
      const validationPayload = await validationResponse.json().catch(() => ({}));
      if (!validationResponse.ok) {
        if (validationResponse.status === 409 && validationPayload?.code === "MY_PERFECT_MENU_CONTEXT_STALE") {
          setConceptSets((current) => {
            const next = { ...current };
            delete next[conceptToGenerate.ideaType];
            return next;
          });
          setSelectedConcept(null);
          setIdeaType(null);
        }
        throw responseError(
          validationResponse,
          validationPayload,
          "Your food context changed. Refresh your choices before creating this meal.",
        );
      }
      const resolvedBuilder = validationPayload.builder as MyPerfectMenuBuilderContext | undefined;
      if (!resolvedBuilder) throw new Error(t("We couldn't resolve the assigned Meal Builder. Please try again."));
      const performance = validationPayload.performance as any;
      const performanceAuthorityToken = validationPayload.performanceAuthorityToken as string | null;
      setBuilderContext(resolvedBuilder);
      const conceptIntent = [
        "My Perfect Menu selected concept. Preserve this dish and cuisine identity.",
        validationPayload.occasionSuitabilityRequired
          ? `Original intended eating occasion: ${conceptToGenerate.ideaType}. Preserve its recognizable preparation and occasion even if the user places it in a different Meal 1–6 slot. A slot is a destination, not permission to turn the selected dish into another meal.`
          : "",
        `Resolved builder: ${resolvedBuilder.key}. Use its established generation contract.`,
        `Title: ${conceptToGenerate.title}`,
        validationPayload.occasionSuitabilityRequired && conceptToGenerate.foodIdentity
          ? `Selected food identity (culinary intent, never a safety override): ${JSON.stringify(conceptToGenerate.foodIdentity)}`
          : "",
        validationPayload.occasionSuitabilityRequired && conceptToGenerate.culinaryIdentity
          ? `Selected culinary structure: ${JSON.stringify(conceptToGenerate.culinaryIdentity)}`
          : "",
        conceptToGenerate.snackType === "dessert"
          ? "Selected snack identity: a recognizable dessert. Preserve its dessert format; do not substitute a food-style snack."
          : conceptToGenerate.snackType === "food"
            ? "Selected snack identity: non-dessert food. Do not substitute a dessert."
            : "",
        `Description: ${conceptToGenerate.description}`,
        conceptToGenerate.cuisine ? `Required cuisine: ${conceptToGenerate.cuisine}` : "",
        conceptToGenerate.primaryIngredients?.length
          ? `Concept ingredients: ${conceptToGenerate.primaryIngredients.join(", ")}`
          : "",
        conceptToGenerate.signature ? `Concept signature: ${conceptToGenerate.signature}` : "",
        performance
          ? `Performance authority: ${performance.dateISO} ${performance.slot}; ${performance.sessionLabel || performance.sessionType || "scheduled session"}; remaining ${performance.nutrition.remaining.calories} kcal, ${performance.nutrition.remaining.protein}g protein, ${performance.nutrition.remaining.carbs}g carbs, ${performance.nutrition.remaining.fat}g fat, ${performance.nutrition.remaining.starchyCarbs}g starchy carbs.`
          : "",
      ].filter(Boolean).join("\n");
      const performanceStarchContext = performance ? {
        strategy: "flex" as const,
        starchMealsAllowed: performance.nutrition.remaining.starchMealsRemaining,
        starchyCarbsRemaining: performance.nutrition.remaining.starchyCarbs,
        gramsPerRemainingStarchMeal: performance.nutrition.starch.gramsPerRemainingMeal ?? undefined,
        distributionStrategy: performance.nutrition.starch.distributionStrategy,
        isZeroStarchDay: performance.nutrition.starch.isZeroStarchDay,
        dateISO: performance.dateISO,
      } : undefined;
      const performanceSessionContext = performance ? {
        sessionType: performance.sessionType || "off",
        sessionLabel: performance.sessionLabel || performance.sessionType || "Rest day",
        reasoning: `Server-resolved Performance prescription for ${performance.dateISO} and ${performance.slot}.`,
        starchyCarbs_g: performance.nutrition.targets.starchyCarbs,
        fibrousCarbs_g: performance.nutrition.targets.fibrousCarbs,
      } : undefined;
      // The server opts Development into occasion-preserving completion.
      // Performance retains its signed generation/prescription contract.
      const completionMealType = menuCompletionMealType(
        conceptToGenerate.ideaType, destination.slot, validationPayload.occasionSuitabilityRequired === true,
      );
      const meal = completionMealType === "snack" && !performance
        ? await generateSnack(
            `${conceptToGenerate.title}. ${conceptToGenerate.description}`,
            resolvedBuilder.dietType,
            undefined,
            undefined,
            undefined,
            true,
            undefined,
            false,
            destination.dateISO,
            conceptIntent,
          )
        : await generateMeal(
            `${conceptToGenerate.title}. ${conceptToGenerate.description}`,
            completionMealType,
            resolvedBuilder.dietType,
            undefined,
            performanceStarchContext ?? ({ dateISO: destination.dateISO } as any),
            undefined,
            true,
            undefined,
            false,
            undefined,
            performance?.nutrition.remaining,
            resolvedBuilder.builderMode,
            performanceSessionContext,
            conceptIntent,
            undefined,
            1,
            performanceAuthorityToken ?? undefined,
            resolvedBuilder.key === "performance_competition" ? conceptToGenerate.id : undefined,
            resolvedBuilder.key === "performance_competition",
          );
      if (!meal) throw new Error((completionMealType === "snack" && !performance ? snackFailure?.() : mealFailure?.())
        || t("We couldn't finish this meal. Please choose it again."));
      if (subjectRef.current !== requestedSubject) throw new Error(t("The active food profile changed. Please choose the meal again."));
      const finalMeal = await finalizeMeal(meal, completionMealType);
      if (subjectRef.current !== requestedSubject) throw new Error(t("The active food profile changed. Please choose the meal again."));
      if (validationPayload.occasionSuitabilityRequired || conceptToGenerate.ideaType === "snack") {
        const identityResponse = await fetch(apiUrl("/api/my-perfect-menu/validate-selection"), {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json", ...getAuthHeaders() },
          body: JSON.stringify({
            ideaType: conceptToGenerate.ideaType,
            conceptId: conceptToGenerate.id,
            snackType: conceptToGenerate.snackType,
            subjectUserId,
            requestedBuilderKey: requestedBuilderForSubject,
            destinationDate: destination.dateISO,
            mealSlot: destination.slot,
            [validationPayload.occasionSuitabilityRequired ? "completedMeal" : "completedSnack"]: {
              name: finalMeal.name || finalMeal.title,
              description: finalMeal.description,
              ingredients: finalMeal.ingredients,
              instructions: finalMeal.instructions,
            },
          }),
        });
        const identityPayload = await identityResponse.json().catch(() => ({}));
        if (!identityResponse.ok) throw responseError(identityResponse, identityPayload,
          validationPayload.occasionSuitabilityRequired
            ? "The finished recipe did not match your selected idea."
            : "The finished snack did not match your selected idea.");
      }
      if (validationPayload.occasionSuitabilityRequired && subjectRef.current !== requestedSubject) throw new Error(t("The active food profile changed. Please choose the meal again."));
      if (!user?.id || !requestedSubject || subjectRef.current !== requestedSubject) {
        throw new Error(t("The active food profile changed. Please choose the meal again."));
      }
      const saved = await addCompletedMeal(destination, finalMeal, resolvedBuilder);
      if (subjectRef.current !== requestedSubject) return;
      setPickerOpen(false);
      const routeParams = new URLSearchParams();
      if (subjectUserId) routeParams.set("householdProfileId", subjectUserId);
      routeParams.set("destinationDate", destination.dateISO);
      routeParams.set("destinationSlot", destination.slot);
      routeParams.set("returnTo", buildMyPerfectMenuReturnTarget({
        builderKey: resolvedBuilder.key,
        category: conceptToGenerate.ideaType,
        householdProfileId: subjectUserId,
        destinationDate: resolvedBuilder.key === "performance_competition" ? destination.dateISO : undefined,
        destinationSlot: resolvedBuilder.key === "performance_competition" ? destination.slot : undefined,
        selectedConceptId: conceptToGenerate.id,
      }));
      const routeQuery = routeParams.toString();
      const targetUrl = `${resolvedBuilder.route}${routeQuery ? `?${routeQuery}` : ""}`;
      publishPlanAddReturnNotice({
        sourceRoute: routeParams.get("returnTo") || "/foods-i-enjoy",
        destinationRoute: targetUrl,
        ownerId: user.id,
        subjectId: requestedSubject,
        wasReplaced: saved.wasOccupied === true,
      });
      setLocation(targetUrl);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t("We couldn't finish this meal."));
      setPickerOpen(false);
    } finally {
      setSavingMeal(false);
    }
  };

  const activeType = IDEA_TYPES.find((item) => item.value === ideaType);
  const handleBack = () => {
    if (ideaType) {
      categoryOpenedDuringRestorationRef.current = null;
      setIdeaType(null);
      setError(null);
      setPendingIdeaType(null);
      return;
    }
    setLocation("/dashboard");
  };

  return (
    <main className="min-h-100dvh overflow-y-auto bg-gradient-to-br from-black via-violet-950/80 to-black pb-safe-nav text-white">
      <CopilotBrain
        screenId="MY_PERFECT_MENU"
        persona="default"
        tags={["personalized-menu", "three-choices", ideaType ?? "choose-category"]}
      />
      <MobileHeaderGuard>
        <div
          className="fixed inset-x-0 top-0 z-50 border-b border-violet-300/20 bg-black/80 backdrop-blur-xl"
          style={{ paddingTop: "env(safe-area-inset-top, 0px)" }}
        >
          <div className="flex min-h-14 items-center gap-3 px-4">
            <button
              type="button"
              onClick={handleBack}
              className="inline-flex min-h-11 items-center gap-1.5 px-1 text-sm font-semibold text-orange-400 hover:text-orange-300 hover:underline underline-offset-4 focus-visible:rounded-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-orange-400"
              aria-label={ideaType ? t("Back to menu categories") : t("Back to dashboard")}
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              <span>{t("Back")}</span>
            </button>
            <Sparkles className="h-5 w-5 text-violet-300" />
            <p className="text-base font-black tracking-tight">{t("My Perfect Menu")}</p>
          </div>
        </div>
      </MobileHeaderGuard>
      <div className="pointer-events-none fixed inset-0 overflow-hidden" aria-hidden="true">
        <div className="absolute -left-28 top-20 h-80 w-80 rounded-full bg-violet-500/15 blur-3xl" />
        <div className="absolute -right-28 top-[35rem] h-96 w-96 rounded-full bg-fuchsia-500/10 blur-3xl" />
      </div>
      <div className="relative mx-auto max-w-5xl px-4 pb-28 pt-[calc(env(safe-area-inset-top,0px)+5rem)] sm:px-8 lg:pt-10">
        <div className="flex flex-wrap items-center justify-end gap-3">
          <HowThisWorksLink featureKey="myPerfectMenu" labelKey="tutorialControl.howItWorks" />
          <WalkthroughPageButton />
        </div>
        <div className="flex items-center gap-3">
          <button type="button" onClick={handleBack} className="hidden min-h-11 items-center gap-1.5 px-1 text-sm font-semibold text-orange-400 hover:text-orange-300 hover:underline underline-offset-4 focus-visible:rounded-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-orange-400 lg:inline-flex">
            <ArrowLeft className="h-4 w-4" aria-hidden="true" /> {t("Back")}
          </button>
        </div>

        <header className="mt-5 rounded-[2rem] border border-violet-300/20 bg-black/55 p-6 shadow-2xl backdrop-blur-xl sm:p-8">
          <div className="flex items-center gap-3 text-violet-200">
            <div className="rounded-2xl border border-violet-300/30 bg-violet-400/15 p-3"><Sparkles className="h-6 w-6" /></div>
            <p className="text-xs font-black uppercase tracking-[0.22em]">{t("Personalized for you")}</p>
          </div>
          <h1 className="mt-5 text-3xl font-black tracking-tight sm:text-4xl">{t("My Perfect Menu")}</h1>
          <p data-walkthrough-target="menu-purpose" className="mt-3 max-w-2xl text-base leading-relaxed text-white">
            {t("Not sure what to eat? Pick a meal and we’ll give you 3 personalized ideas.")}
          </p>
          {builderContext?.displayName && (
            <div data-walkthrough-target="menu-active-builder" className="mt-4 inline-flex max-w-full items-center rounded-full border border-emerald-300 bg-emerald-600 px-3 py-1.5 text-xs font-extrabold leading-tight text-white shadow-md shadow-emerald-500/25 sm:px-3.5 sm:py-1.5 sm:text-sm">
              {menuCopy.builders[builderContext.key] ?? builderContext.displayName}
            </div>
          )}
          {activeProfile && <p className="mt-3 text-sm font-semibold text-violet-200">{t("Choosing for {{name}}", { name: activeProfile.displayName })}</p>}
          {builderContext?.key === "performance_competition" && (
            <button type="button" onClick={() => setPerformanceSetupOpen(true)} className="mt-3 block text-xs font-semibold text-orange-200 underline-offset-2 hover:underline">
              {t("Edit Performance setup")}
            </button>
          )}
        </header>

        <details className="group mt-4 rounded-2xl border border-white/15 bg-black/45 px-5 py-4 shadow-xl backdrop-blur-xl">
          <summary data-walkthrough-target="menu-how-it-works" className="flex min-h-8 cursor-pointer list-none items-center justify-between gap-3 text-sm font-bold text-violet-100 [&::-webkit-details-marker]:hidden">
            <span>{t("How It Works")}</span>
            <span className="text-lg leading-none text-orange-400 transition-transform group-open:rotate-45" aria-hidden="true">+</span>
          </summary>
          <div className="mt-4 grid gap-3 border-t border-white/10 pt-4 sm:grid-cols-2">
            {[
              [t("1. Pick an idea type"), t("Choose Breakfast, Lunch, Dinner, or Snack.")],
              [t("2. Pick what sounds good"), t("Choose from 3 personalized ideas. Don’t see one you want? Try 3 More.")],
              [t("3. Choose when you want it"), t("Pick a date and Meal 1–6 or Snack.")],
              [t("4. We’ll create it for you"), t("My Perfect Meals creates the completed meal and adds it to your meal plan.")],
            ].map(([title, description]) => (
              <div key={title} className="rounded-xl bg-white/[0.04] p-3">
                <p className="text-sm font-bold text-white">{title}</p>
                <p className="mt-1 text-sm leading-relaxed text-white">{description}</p>
              </div>
            ))}
          </div>
          <p className="mt-4 text-sm leading-relaxed text-white">
            {t("Breakfast, Lunch, and Dinner describe the kind of food you’re looking for. Meal 1–6 is simply where you want it placed in your plan.")}
          </p>
        </details>

        {!ideaType ? (
          <section className="mt-8">
            <h2 className="text-xl font-bold">{t("What sounds good?")}</h2>
             <p className="mt-1 text-sm text-white">
               {builderContext?.key === "performance_competition"
                 ? t("myPerfectMenuWalkthroughUi.performanceDestination")
                 : t("Choose a food style now. Pick the actual meal slot afterward.")}
             </p>
             {restorationStatus === "loading" && (
               <div role="status" aria-live="polite" className="mt-4 flex items-center gap-3 rounded-2xl border border-violet-300/20 bg-black/45 px-4 py-3 text-sm font-semibold text-violet-100">
                 <BouncingDots dotClassName="h-2 w-2" />
                 {t("Restoring your saved menu ideas…")}
               </div>
             )}
             <div data-walkthrough-target="menu-food-style" className="mt-4 grid gap-3 sm:grid-cols-2">
              {IDEA_TYPES.map(({ value, title, description, icon: Icon, color }) => (
                <button key={value} type="button" onClick={() => value === "snack" ? (!loadingIdeas && !loadingContext && !savingMeal && setSnackChoiceOpen(true)) : openCategory(value)} className={`group rounded-2xl border border-white/15 bg-gradient-to-br ${color} p-5 text-left shadow-xl backdrop-blur-xl transition-all hover:-translate-y-0.5 hover:border-violet-300/45`}>
                  <div className="flex items-center gap-4">
                    <div className="rounded-xl border border-white/15 bg-black/35 p-3"><Icon className="h-6 w-6 text-white/85" /></div>
                    <div><h3 className="font-bold text-white">{title}</h3><p className="mt-1 text-sm text-white">{description}</p></div>
                  </div>
                </button>
              ))}
            </div>
          </section>
        ) : (
          <section className="mt-8">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <p className="text-xs font-bold uppercase tracking-[0.18em] text-violet-300">{partialChoicesEnabled && concepts.length > 0 && concepts.length < 3 ? concepts.length === 1 ? t("{{count}} verified choice", { count: concepts.length }) : t("{{count}} verified choices", { count: concepts.length }) : t("Three choices")}</p>
                <h2 className="mt-1 text-2xl font-black">{ideaType === "snack" && snackType
                  ? snackType === "dessert" ? t("Dessert Snack Ideas") : t("Food Snack Ideas")
                  : activeType?.title}</h2>
                {ideaType === "snack" && <button type="button" disabled={loadingIdeas || loadingContext || savingMeal} onClick={() => setSnackChoiceOpen(true)} className="mt-2 text-sm font-semibold text-violet-200 underline underline-offset-4 disabled:opacity-50">{t("Change snack type")}</button>}
                 {builderContext?.key === "performance_competition" && performanceDestination && (
                   <p className="mt-2 text-xs font-semibold text-orange-200">
                     {t("For {{date}} · {{slot}}", { date: performanceDestination.dateISO, slot: menuCopy.slots[performanceDestination.slot] ?? performanceDestination.slot })}
                   </p>
                 )}
              </div>
               {!loadingIdeas && restorationStatus === "succeeded" && (
                 <div className="flex flex-wrap items-center gap-2">
                    {/* Leaves this list without removing it; only Clear removes saved ideas. */}
                    <button type="button" onClick={handleBack} className="inline-flex min-h-11 items-center gap-1.5 border-0 bg-transparent shadow-none px-1 text-sm font-semibold text-orange-400 hover:text-orange-300 focus-visible:outline focus-visible:outline-2 focus-visible:outline-orange-400">
                      <ArrowLeft className="h-4 w-4" aria-hidden="true" />{t("Back to Menu")}
                    </button>
                    {builderContext?.key === "performance_competition" && (
                      <button
                        type="button"
                        onClick={() => {
                          setConceptSets((current) => ({ ...current, [ideaType!]: [] }));
                          setPerformanceDestination(null);
                          setPendingIdeaType(ideaType);
                          setSelectedConcept(null);
                        }}
                        className="min-h-10 rounded-xl border border-orange-300/20 bg-orange-950/25 px-4 text-sm font-semibold text-orange-100/80"
                      >
                        {t("Change date or slot")}
                      </button>
                    )}
                   <PillButton type="button" debounceMs={0} onClick={clearCategory} className="!bg-white/5 !border-white/20 !text-gray-300 !animate-none !shadow-none">{t("Clear")}</PillButton>
                    <PillButton data-walkthrough-target="menu-try-more" type="button" debounceMs={0} onClick={() => setTryMoreOpen(true)}>{t("Try 3 More")}</PillButton>
                 </div>
               )}
            </div>

            <div className="mt-4 rounded-2xl border border-violet-300/20 bg-violet-950/20 p-4">
              <p className="text-sm font-bold text-violet-100">{menuCopy.instructions[ideaType]?.title}</p>
              <p className="mt-1 text-sm leading-relaxed text-white/75">{menuCopy.instructions[ideaType]?.message}</p>
            </div>

            {!loadingContext && concepts.length > 0 && (
              <div className="mt-4 rounded-2xl border border-violet-300/20 bg-violet-950/20 p-4">
                <p className="text-sm font-bold text-violet-100">{t("Want to explore more than one?")}</p>
                <p className="mt-1 text-sm leading-relaxed text-white/60">
                  {t("Choose an idea to create the full meal. If you like the finished meal, save it to Favorites before replacing or deleting it from your plan. You can return here to try another of these ideas.")}
                </p>
              </div>
            )}

             {builderContext?.key === "performance_competition" && pendingIdeaType && !performanceDestination && (
               <div data-walkthrough-target="menu-performance-destination" className="mt-5 rounded-3xl border border-orange-300/25 bg-orange-950/25 p-5">
                 <h3 className="font-black text-white">{t("When are you planning this meal?")}</h3>
                 <p className="mt-1 text-sm text-white">{t("myPerfectMenuWalkthroughUi.performanceGuidance")}</p>
                 <div className="mt-4 grid gap-3 sm:grid-cols-2">
                   <label className="text-xs font-bold text-white/70">
                     {t("Date")}
                     <input
                       type="date"
                        value={performanceDate}
                        onChange={(event) => setPerformanceDate(event.target.value)}
                       className="mt-1 min-h-11 w-full rounded-xl border border-white/15 bg-black/45 px-3 text-sm text-white"
                     />
                   </label>
                   <label className="text-xs font-bold text-white/70">
                     {t("Intended meal slot")}
                     <select
                        value={performanceSlot ?? ""}
                        onChange={(event) => setPerformanceSlot(event.target.value as MealPlanDestination["slot"])}
                       className="mt-1 min-h-11 w-full rounded-xl border border-white/15 bg-black/45 px-3 text-sm text-white"
                     >
                       <option value="" disabled>{t("Select a slot")}</option>
                       <option value="breakfast">{t("Meal 1")}</option>
                       <option value="lunch">{t("Meal 2")}</option>
                       <option value="dinner">{t("Meal 3")}</option>
                       <option value="meal4">{t("Meal 4")}</option>
                       <option value="meal5">{t("Meal 5")}</option>
                       <option value="meal6">{t("Meal 6")}</option>
                       <option value="snacks">{t("Snack")}</option>
                     </select>
                   </label>
                 </div>
                  {getMyPerfectMenuSlotGuidance(ideaType, performanceSlot) && (
                    <div role="status" aria-live="polite" className="mt-3 text-sm text-violet-100">
                      <p className="font-semibold">{menuCopy.guidance.title}</p>
                      <p className="mt-1">{menuCopy.guidance.message}</p>
                    </div>
                  )}
                  <button type="button" disabled={!performanceDate || !performanceSlot} onClick={() => void startPerformanceIdeas()} className="mt-4 min-h-11 rounded-xl bg-orange-600 px-4 text-sm font-black text-white disabled:opacity-40">
                   {t("Use this Performance prescription")}
                 </button>
               </div>
             )}

             {restorationStatus === "loading" && (
               <div role="status" aria-live="polite" className="mt-6 flex min-h-32 flex-col items-center justify-center rounded-3xl border border-violet-300/20 bg-black/45">
                 <BouncingDots />
                 <p className="mt-3 text-sm font-semibold">{t("Restoring your {{type}}…", { type: activeType?.title ?? t("Menu Ideas") })}</p>
               </div>
             )}

             {restorationStatus !== "loading" && loadingContext && (
               <div role="status" aria-live="polite" className="mt-6 flex min-h-32 flex-col items-center justify-center rounded-3xl border border-violet-300/20 bg-black/45">
                 <BouncingDots />
                <p className="mt-3 text-sm font-semibold">{t("Checking your current food context…")}</p>
              </div>
            )}

            {!loadingContext && pendingIdeaType && contextStatus?.diabetes.applicable && contextStatus.diabetes.needsRefresh && !subjectUserId && (
              <div className="mt-6 rounded-3xl border border-sky-300/25 bg-sky-950/25 p-5">
                <div className="flex items-start gap-3">
                  <Activity className="mt-0.5 h-5 w-5 shrink-0 text-sky-300" />
                  <div>
                    <h3 className="font-black text-white">{t("Update Blood Glucose")}</h3>
                    <p className="mt-1 text-sm leading-relaxed text-white/65">
                      {t("Your latest reading is {{status}}. You can update it here using the same history as the Diabetes Hub, or continue with the information currently available.", { status: contextStatus.diabetes.state === "STALE" ? t("older than the current freshness window") : t("not available") })}
                    </p>
                  </div>
                </div>
                <div className="mt-4 grid gap-3 sm:grid-cols-[1fr_1fr_auto]">
                  <label className="text-xs font-bold text-white/70">
                    {t("Blood glucose (mg/dL)")}
                    <input
                      type="number"
                      inputMode="numeric"
                      min="20"
                      max="600"
                      value={glucoseValue}
                      onChange={(event) => setGlucoseValue(event.target.value)}
                      className="mt-1 min-h-11 w-full rounded-xl border border-white/15 bg-black/45 px-3 text-base text-white outline-none focus:border-sky-300/60"
                    />
                  </label>
                  <label className="text-xs font-bold text-white/70">
                    {t("Reading context")}
                    <select
                      value={glucoseContext}
                      onChange={(event) => setGlucoseContext(event.target.value as GlucoseContext)}
                      className="mt-1 min-h-11 w-full rounded-xl border border-white/15 bg-black/45 px-3 text-sm text-white outline-none focus:border-sky-300/60"
                    >
                      <option value="FASTED">{t("Fasted")}</option>
                      <option value="PRE_MEAL">{t("Before meal")}</option>
                      <option value="POST_MEAL_1H">{t("1 hour after meal")}</option>
                      <option value="POST_MEAL_2H">{t("2 hours after meal")}</option>
                      <option value="RANDOM">{t("Other time")}</option>
                    </select>
                  </label>
                  <button
                    type="button"
                    onClick={() => void saveGlucoseAndContinue()}
                    disabled={logGlucose.isPending}
                    className="min-h-11 self-end rounded-xl bg-sky-500 px-4 text-sm font-black text-white disabled:opacity-60"
                  >
                    {logGlucose.isPending ? t("Saving…") : t("Save & Continue")}
                  </button>
                </div>
                <div className="mt-3 flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      const nextType = pendingIdeaType;
                      setPendingIdeaType(null);
                      void requestIdeas(nextType);
                    }}
                    className="min-h-10 rounded-xl border border-white/15 bg-white/5 px-4 text-sm font-semibold text-white/75"
                  >
                    {t("Continue with available information")}
                  </button>
                  <button
                    type="button"
                    onClick={() => setLocation("/diabetic-hub?returnTo=%2Ffoods-i-enjoy%3Fbuilder%3Ddiabetic")}
                    className="min-h-10 rounded-xl px-3 text-sm font-semibold text-sky-200"
                  >
                    {t("Open Diabetes Hub")}
                  </button>
                </div>
              </div>
            )}

            {!loadingContext && contextStatus?.diabetes.applicable && !contextStatus.diabetes.needsRefresh && (
              <div className="mt-4 rounded-2xl border border-emerald-300/20 bg-emerald-950/20 px-4 py-3 text-sm font-semibold text-emerald-100">
                {t("Using your current diabetes settings")}
              </div>
            )}

            {!loadingContext && (contextStatus?.glp1.active || builderContext?.key === "glp1") && !subjectUserId && (
              <>
                {glp1ReturnNotice && (
                  <div className="mt-4 rounded-2xl border border-emerald-300/20 bg-emerald-950/20 px-4 py-3 text-sm font-semibold text-emerald-100">
                    {glp1ReturnNotice}
                  </div>
                )}
                <GLP1MealPreflight
                  open={glp1CheckinOpen}
                  onOpenChange={(open) => {
                    setGlp1CheckinOpen(open);
                    if (open && ideaType) {
                      glp1PreflightEpochRef.current = subjectEpochRef.current;
                      setPendingIdeaType(ideaType);
                    }
                    if (!open) setPendingIdeaType(null);
                  }}
                  onSaved={continueAfterGlp1Checkin}
                  onOpenSettings={openGlp1Settings}
                />
              </>
            )}

             {partialChoicesEnabled && !loadingIdeas && !loadingContext && concepts.length > 0 && concepts.length < 3 && (
               <div role="status" className="mt-6 rounded-2xl border border-violet-300/25 bg-black/30 p-4 text-sm text-violet-100">
                 {t("We could verify only {{count}} of three ideas this time. You can choose any shown idea or try again for a new set. No unverified ideas are shown, and your food settings and nutrition targets were not changed.", { count: concepts.length })}
               </div>
             )}
             {restorationStatus !== "loading" && !loadingContext && !pendingIdeaType && loadingIdeas && concepts.length === 0 ? (
               <div role="status" aria-live="polite" className="mt-6 flex min-h-56 flex-col items-center justify-center rounded-3xl border border-violet-300/20 bg-black/45 px-6 text-center">
                 <BouncingDots />
                 <p className="mt-4 font-semibold">{t("Creating your {{type}}…", { type: activeType?.title ?? t("Menu Ideas") })}</p>
                <p className="mt-1 max-w-xs text-sm leading-relaxed text-white/45">{t("Using your food preferences and current nutrition context.")}</p>
              </div>
             ) : restorationStatus !== "loading" && !loadingContext && !pendingIdeaType ? (
              <div className="mt-5 grid gap-4">
                {concepts.map((concept, index) => (
                  <article key={concept.id} className="overflow-hidden rounded-3xl border border-white/15 bg-gradient-to-r from-black via-violet-950/35 to-black shadow-2xl">
                    <div className="flex gap-4 p-5 sm:p-6">
                      <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-violet-300/25 bg-violet-400/15 text-lg font-black text-violet-200">{index + 1}</div>
                      <div className="min-w-0 flex-1">
                        <h3 className="text-lg font-black text-white">{concept.title}</h3>
                        <p className="mt-2 text-sm leading-relaxed text-white">{concept.description}</p>
                        <button data-walkthrough-target="menu-choose-idea" type="button" onClick={() => chooseConcept(concept)} className="mt-5 inline-flex min-h-11 items-center justify-center rounded-xl bg-violet-500 px-5 text-sm font-black text-white shadow-lg shadow-violet-950/50 transition-all hover:bg-violet-400">
                          {t("Choose This")}
                        </button>
                      </div>
                    </div>
                  </article>
                ))}
              </div>
            ) : null}
            {loadingIdeas && concepts.length > 0 && (
               <div role="status" aria-live="polite" className="mt-4 flex items-center justify-center gap-3 text-sm font-semibold text-violet-200">
                 <BouncingDots dotClassName="h-2 w-2" /> {t("Creating 3 new {{type}}…", { type: activeType?.title ?? t("Menu Ideas") })}
              </div>
            )}
          </section>
        )}

        {error && <div role="alert" className="mt-5 rounded-2xl border border-red-300/25 bg-red-950/45 p-4 text-sm font-semibold text-red-100">{errorCopy(error)}</div>}
        <div data-walkthrough-target="menu-placement" className="mt-8 flex items-start gap-3 rounded-2xl border border-white/10 bg-black/40 p-4 text-sm text-white">
          <Cookie className="mt-0.5 h-4 w-4 shrink-0 text-violet-300" />
          <p>{t("These are simple ideas, not full recipes yet. Your complete meal is created only after you choose where it belongs in your plan.")}</p>
        </div>
      </div>

      {selectedConcept && (
        <MealPlanDestinationPicker
          open={pickerOpen}
          onOpenChange={setPickerOpen}
          title={selectedConcept.title}
          menuIdeaType={selectedConcept.ideaType}
          busy={savingMeal}
          builderKey={builderContext?.key}
          householdProfileId={subjectUserId}
          initialDestination={builderSlot}
          busyContent={
            <MealGenerationProgress
              active={savingMeal}
              context="general"
              mode="single"
              intervalMs={4000}
            />
          }
          onSelect={generateForDestination}
        />
      )}

      <Dialog open={snackChoiceOpen} onOpenChange={setSnackChoiceOpen}>
        <DialogContent className="border-violet-300/25 bg-black/95 text-white">
          <DialogHeader>
            <DialogTitle>{t("What kind of snack would you like?")}</DialogTitle>
          </DialogHeader>
          {conceptSets.snack?.[0]?.snackType && (
            <p className="mt-4 rounded-xl border border-orange-400/40 bg-orange-950/40 px-3 py-2 text-xs leading-relaxed text-white">
              {conceptSets.snack[0].snackType === "dessert"
                ? t("Your dessert snack ideas are still saved. Choose Dessert Snack to see them. If you choose Food Snack, we'll ask before replacing them.")
                : t("Your food snack ideas are still saved. Choose Food Snack to see them. If you choose Dessert Snack, we'll ask before replacing them.")}
            </p>
          )}
          <div className="grid gap-3 py-2">
            <button type="button" onClick={() => chooseSnackType("food")} className="min-h-20 rounded-2xl border border-white/20 bg-white/5 p-4 text-left hover:border-violet-300 focus-visible:outline focus-visible:outline-2 focus-visible:outline-violet-300">
              <span className="block font-bold">{t("🍽️ Food Snack")}</span>
              <span className="block text-sm text-white/65">{t("Something savory or food-style")}</span>
            </button>
            <button type="button" onClick={() => chooseSnackType("dessert")} className="min-h-20 rounded-2xl border border-white/20 bg-white/5 p-4 text-left hover:border-violet-300 focus-visible:outline focus-visible:outline-2 focus-visible:outline-violet-300">
              <span className="block font-bold">{t("🍰 Dessert Snack")}</span>
              <span className="block text-sm text-white/65">{t("Something dessert-style or sweet")}</span>
            </button>
          </div>
        </DialogContent>
      </Dialog>

      <AlertDialog open={snackSwitchType !== null} onOpenChange={(open) => {
        if (!open) {
          setSnackSwitchType(null);
          setSnackType(conceptSets.snack?.[0]?.snackType ?? null);
        }
      }}>
        <AlertDialogContent className="border-white/15 bg-black/95 text-white shadow-2xl backdrop-blur-xl">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-white">{t("Replace your current snack ideas?")}</AlertDialogTitle>
            <AlertDialogDescription className="text-white/80">
              {t("Switching snack types replaces the three saved snack ideas. Save any finished recipe you want to keep to Favorites first.")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disableHover className="min-h-11 border-white/15 bg-white/10 text-white">{t("Keep These Ideas")}</AlertDialogCancel>
            <AlertDialogAction disableHover className="min-h-11 bg-violet-600 text-white" onClick={(event) => {
              event.preventDefault();
              const next = snackSwitchType;
              setSnackSwitchType(null);
              if (next) {
                setSnackType(next);
                void prepareIdeaRequest("snack", performanceDestination, next);
              }
            }}>{t("Replace Ideas")}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={tryMoreOpen} onOpenChange={setTryMoreOpen}>
        <AlertDialogContent className="border-orange-300/20 bg-black/95 text-white shadow-2xl backdrop-blur-xl">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-white">{t("Try 3 new ideas?")}</AlertDialogTitle>
            <AlertDialogDescription className="text-white/70">
              {t("These three ideas will be replaced with three new personalized choices. If you already created a meal you want to keep, save the finished meal to Favorites first.")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disableHover className="min-h-11 border-white/15 bg-white/10 text-white">{t("Keep These Ideas")}</AlertDialogCancel>
            <AlertDialogAction disableHover className="min-h-11 bg-orange-600 text-white" onClick={confirmTryMore}>{t("Replace with 3 New Ideas")}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <Dialog open={performanceSetupOpen} onOpenChange={setPerformanceSetupOpen}>
        <DialogContent className="max-h-[90vh] overflow-hidden border-orange-300/20 bg-black/95 p-0 text-white sm:max-w-2xl">
          <DialogHeader className="border-b border-white/10 px-5 py-4">
            <DialogTitle className="text-white">{t("Performance setup")}</DialogTitle>
          </DialogHeader>
          <div className="max-h-[calc(90vh-5rem)] overflow-y-auto">
            <PerformanceNutritionSetupForm
              embedded
              onCancel={() => setPerformanceSetupOpen(false)}
              onSave={async () => {
                setPerformanceSetupOpen(false);
                const params = subjectUserId ? `?subjectUserId=${encodeURIComponent(subjectUserId)}` : "";
                const response = await fetch(apiUrl(`/api/my-perfect-menu/effective-builder${params}`), {
                  credentials: "include",
                  headers: getAuthHeaders(),
                });
                if (response.ok) {
                  const payload = await response.json();
                  if (payload.builder) setBuilderContext(payload.builder);
                }
                window.dispatchEvent(new CustomEvent("mpm:builderUpdated"));
              }}
            />
          </div>
        </DialogContent>
      </Dialog>
    </main>
  );
}