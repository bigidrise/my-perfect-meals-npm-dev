import {
  isInvalidCuisinePreference,
  normalizeCuisinePreference,
} from "@shared/cuisinePreference";
import { BackNavigationLabel } from "@/components/navigation/BackNavigationLabel";
import { PREGNANCY_CUSTOMER_AVAILABLE, PREGNANCY_PAUSE_MESSAGE } from "@shared/pregnancyAvailability";
import { PREGNANCY_PAGE_VISIBLE } from "@shared/familyFeatureVisibility";
import { useEffect, useMemo, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useLocation } from "wouter";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { ArrowLeft, CheckCircle2, User, Utensils, Shield, Lock, Unlock, AlertTriangle } from "lucide-react";
import { AlphaGalProfileModal, type AlphaGalProfileData, type AlphaGalDraft, DEFAULT_ALPHA_GAL_DRAFT } from "@/components/AlphaGalProfileModal";
import { PregnancySupportSetupModal } from "@/components/PregnancySupportSetupModal";
import { SafetyPinSettings } from "@/components/SafetyPinSettings";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/contexts/AuthContext";
import { useConsumerOncologySelection } from "@/components/OncologySymptomSelector";
import { OncologySymptomDialog, OncologySymptomSummary } from "@/components/OncologySymptomDialog";
import { oncologyDevelopmentReviewEnabled } from "@/lib/oncologyDevelopmentGate";
import { resolveOncologyActivation } from "@shared/oncologyActivation";
import { useGlycemicSettings } from "@/hooks/useGlycemicSettings";
import { LOW_RANGE_OPTIONS, MID_RANGE_OPTIONS, HIGH_RANGE_OPTIONS } from "@/types/glycemic";
import { apiUrl } from "@/lib/resolveApiBase";
import { apiRequest } from "@/lib/apiRequest";
import { getAuthHeaders, getCurrentUser } from "@/lib/auth";
import { measurementPreference, type MeasurementPreference } from "@shared/units";
import { saveMeasurementPreferences } from "@/lib/measurementPreferences";
import { MeasurementPreferencesControls } from "@/components/profile/MeasurementPreferencesControls";
import { Input } from "@/components/ui/input";
import { PillButton } from "@/components/ui/pill-button";
import { HealthContextControls } from "@/components/profile/HealthContextControls";
import { ConsumerHealthContextSection } from "@/components/profile/ConsumerHealthContextSection";
import { PERSONAL_FOOD_SUPPORT_OVERLAYS_ENABLED, ANTI_INFLAMMATORY_SUPPORT_ENABLED } from "@shared/personalFoodSupportFreeze";
import { AntiInflammatorySupportControl } from "@/components/profile/AntiInflammatorySupportControl";
import { useCopilot } from "@/components/copilot/CopilotContext";
import { getGuestPageExplanation } from "@/components/copilot/CopilotPageExplanations";
import { CopilotExplanationStore } from "@/components/copilot/CopilotExplanationStore";
import { shouldAllowAutoOpen } from "@/components/copilot/CopilotRespectGuard";
import { isGuestMode } from "@/lib/guestMode";
import MobileHeaderGuard from "@/components/layout/MobileHeaderGuard";
import { useConsumerCopy } from "@/i18n/useConsumerCopy";
import { PROFILE_WIZARD_STEPS, nextProfileStep, previousProfileStep, type ProfileStepId } from "@/lib/profileWizardSteps";
import { profileDisplayLabel, profileCuisineLabel, profilePinError, profileSaveError } from "@/lib/profileDisplayLabels";
import { isDiabetesFoodPreferenceEligible } from "@shared/diabetesEligibility";
import { NutritionPrioritiesSelector } from "@/components/NutritionPrioritiesSelector";
import { useAdultNutritionPriorities } from "@/hooks/useNutritionPriorities";

type StepId = ProfileStepId;

function normalizeGoal(value?: string): FitnessGoal {
  switch (value) {
    case "weight_loss":
    case "muscle_gain":
    case "maintenance":
    case "endurance":
      return value;
    case "loss":
      return "weight_loss";
    case "maint":
      return "maintenance";
    default:
      return "maintenance";
  }
}

function normalizeActivity(value?: string): ActivityLevel {
  switch (value) {
    case "sedentary":
    case "lightly_active":
    case "moderately_active":
    case "very_active":
    case "extremely_active":
      return value;
    case "moderate":
      return "moderately_active";
    case "light":
      return "lightly_active";
    default:
      return "moderately_active";
  }
}

type ActivityLevel =
  | "sedentary"
  | "lightly_active"
  | "moderately_active"
  | "very_active"
  | "extremely_active";
type FitnessGoal = "weight_loss" | "muscle_gain" | "maintenance" | "endurance";

type SpiceTolerance = "none" | "mild" | "medium" | "hot";
type SeasoningIntensity = "light" | "balanced" | "bold";
type FlavorStyle = "classic" | "herb" | "savory" | "bright";
type SweetenerPreference =
  | "regular_sugar"
  | "honey"
  | "stevia"
  | "monk_fruit"
  | "equal"
  | "splenda"
  | "avoid_sweeteners";

type GoalType = "lose" | "maintain" | "gain";

type EditProfilePayload = {
  nickname?: string;
  firstName?: string;
  lastName?: string;
  email?: string;
  activityLevel?: ActivityLevel;
  fitnessGoal?: FitnessGoal;
  dietaryRestrictions?: string[];
  allergies?: string[];
  palateSpiceTolerance?: SpiceTolerance;
  palateSeasoningIntensity?: SeasoningIntensity;
  palateFlavorStyle?: FlavorStyle;
  sweetenerPreferences?: SweetenerPreference[];
  goalType?: GoalType | null;
  goalTarget?: string | null;
  goalTimelineWeeks?: number | null;
  goalStartDate?: string | null;
  cuisinePreference?: string | null;
  cuisineIntensity?: "light" | "balanced" | "authentic" | null;
};

function StepShell({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle?: string;
  children: React.ReactNode;
}) {
  return (
    <Card className="bg-black/30 backdrop-blur-lg border border-white/20 shadow-lg">
      <CardContent className="p-4 space-y-3">
        <div className="space-y-1">
          <p className="text-white font-semibold text-base">{title}</p>
          {subtitle && <p className="text-white/70 text-xs">{subtitle}</p>}
        </div>
        {children}
      </CardContent>
    </Card>
  );
}

const ACTIVITY_LABELS: Record<ActivityLevel, string> = {
  sedentary: "Sedentary",
  lightly_active: "Lightly Active",
  moderately_active: "Moderately Active",
  very_active: "Very Active",
  extremely_active: "Extremely Active",
};

const GOAL_LABELS: Record<FitnessGoal, string> = {
  weight_loss: "Weight Loss",
  muscle_gain: "Muscle Gain",
  maintenance: "Maintenance",
  endurance: "Endurance",
};

const DIET_OPTIONS = [
  { label: "No Restriction", value: "none" },
  { label: "Low Carb", value: "low_carb" },
  { label: "Keto", value: "keto" },
  { label: "Carnivore", value: "carnivore" },
  { label: "Mediterranean", value: "mediterranean" },
  { label: "Paleo", value: "paleo" },
  { label: "Vegan", value: "vegan" },
  { label: "Vegetarian", value: "vegetarian" },
  { label: "Pescatarian", value: "pescatarian" },
  { label: "Kosher", value: "kosher" },
  { label: "Halal", value: "halal" },
  { label: "Custom", value: "custom" },
];

const DIETARY_IDENTITY_HINTS: Record<string, string> = {
  low_carb: "Meals will reduce carbohydrates significantly — no white bread, sugary sauces, pasta, rice, or refined grains. Protein and healthy fats are emphasized.",
  kosher: "Meals will follow ingredient, preparation, and combination rules — including no meat with dairy and no pork or shellfish.",
  halal: "Meals will follow ingredient and preparation rules — including no pork, no alcohol in cooking, and certified meat sourcing.",
  vegan: "All meals will be fully plant-based — no meat, dairy, eggs, or animal byproducts.",
  vegetarian: "Meals will contain no meat or seafood. Dairy and eggs are included.",
  pescatarian: "Meals will contain no land-based meat. Fish and seafood are included.",
  carnivore: "This is a strict animal-only eating style. Every meal will use only meat, seafood, eggs, and animal fats. No plant ingredients will appear. For best results, focus on hydration as you adjust.",
};

const KNOWN_DIET_VALUES = new Set(DIET_OPTIONS.map((o) => o.value));

function initDietaryStyle(restrictions: string[]): string {
  if (!restrictions.length) return "none";
  const first = restrictions[0];
  return KNOWN_DIET_VALUES.has(first) ? first : "custom";
}

function initCustomDietInput(restrictions: string[]): string {
  if (!restrictions.length) return "";
  const first = restrictions[0];
  return KNOWN_DIET_VALUES.has(first) ? "" : first;
}

export default function EditProfilePage() {
  const { user } = useAuth();
  return <AccountEditProfilePage key={user?.id ?? "awaiting-account"} />;
}

function AccountEditProfilePage() {
  const [, setLocation] = useLocation();
  const { user, refreshUser } = useAuth();
  const oncologySelection = useConsumerOncologySelection(user?.oncologySupportContext, user?.id);
  const oncologyDevelopment = oncologyDevelopmentReviewEnabled();
  const [oncologySymptomsOpen, setOncologySymptomsOpen] = useState(false);
  const { toast } = useToast();
  const { t } = useConsumerCopy("editProfile");
  const { isOpen, open, setLastResponse } = useCopilot();
  const queryClient = useQueryClient();
  const nutritionPriorities = useAdultNutritionPriorities(user?.id);

  const [step, setStep] = useState<StepId>(1);
  const wizardTop = useRef<HTMLDivElement>(null);
  useEffect(() => {
    wizardTop.current?.scrollIntoView({ block: "start" });
  }, [step]);
  const [saving, setSaving] = useState(false);
  const glycemicEligible = isDiabetesFoodPreferenceEligible(user as any);

  useEffect(() => {
    if (!shouldAllowAutoOpen()) return;
    const stepPath = `/profile/edit-step-${step}`;
    const explanation = getGuestPageExplanation(stepPath, isGuestMode());
    if (!explanation) return;

    setLastResponse({
      title: explanation.title,
      description: explanation.description,
      spokenText: explanation.spokenText,
      autoClose: explanation.autoClose ?? true,
    });

    if (CopilotExplanationStore.hasSessionOpened(stepPath)) return;

    CopilotExplanationStore.markSessionOpened(stepPath);

    const timer = setTimeout(() => {
      if (!isOpen) {
        open();
      }
    }, 800);

    return () => clearTimeout(timer);
  }, [step, isOpen, open, setLastResponse]);

  const initial = useMemo(() => {
    const u: any = user || {};
    return {
      firstName: u?.firstName || u?.name?.split(" ")[0] || "",
      lastName: u?.lastName || u?.name?.split(" ").slice(1).join(" ") || "",
      nickname: u?.nickname || "",
      email: u?.email || "",
      activityLevel: normalizeActivity(u?.activityLevel),
      fitnessGoal: normalizeGoal(u?.fitnessGoal),
      dietaryRestrictions: Array.isArray(u?.dietaryRestrictions)
        ? u.dietaryRestrictions
        : [],
      allergies: Array.isArray(u?.allergies) ? u.allergies : [],
      palateSpiceTolerance: (u?.palateSpiceTolerance || "mild") as SpiceTolerance,
      palateSeasoningIntensity: (u?.palateSeasoningIntensity || "balanced") as SeasoningIntensity,
      palateFlavorStyle: (u?.palateFlavorStyle || "classic") as FlavorStyle,
      sweetenerPreferences: Array.isArray(u?.sweetenerPreferences)
        ? u.sweetenerPreferences
        : [],
      cuisinePreference: normalizeCuisinePreference((u as any)?.cuisinePreference),
      cuisineIntensity: ((u as any)?.cuisineIntensity as "light" | "balanced" | "authentic" | null) || null,
    };
  }, [user]);

  const [form, setForm] = useState<EditProfilePayload>(initial);
  const [dietaryStyle, setDietaryStyle] = useState(
    initDietaryStyle(initial.dietaryRestrictions),
  );
  const [customDietInput, setCustomDietInput] = useState(
    initCustomDietInput(initial.dietaryRestrictions),
  );
  const [allergiesText, setAllergiesText] = useState(
    initial.allergies.join(", "),
  );
  
  const [sweetenerPreferences, setSweetenerPreferences] = useState<SweetenerPreference[]>(
    initial.sweetenerPreferences || []
  );

  const [heatPreference, setHeatPreference] = useState<string>(
    user?.heatPreference || "unsure"
  );

  const [goalType, setGoalType] = useState<GoalType | null>(((user as any)?.goalType as GoalType) || null);
  const [goalTarget, setGoalTarget] = useState<string>((user as any)?.goalTarget || "");
  const [goalTimelineWeeks, setGoalTimelineWeeks] = useState<number | null>((user as any)?.goalTimelineWeeks || null);

  const [avoidedFoods, setAvoidedFoods] = useState<string[]>(
    Array.isArray((user as any)?.avoidedFoods) ? (user as any).avoidedFoods : []
  );
  const [avoidedFoodInput, setAvoidedFoodInput] = useState("");
  const CUISINE_PILLS = ["American", "Soul Food", "Mexican", "Italian", "Indian", "Chinese", "Japanese", "Mediterranean", "Thai", "Korean", "Middle Eastern"];
  const [customCuisineInput, setCustomCuisineInput] = useState(
    CUISINE_PILLS.map(c => c.toLowerCase()).includes((form.cuisinePreference || "").toLowerCase())
      ? ""
      : (form.cuisinePreference || "")
  );

  const oncologyActive = user ? resolveOncologyActivation(user).active : false;
  const persistedSpecialtyConditions = useMemo(() => {
    const conditions: string[] =
      (user as any)?.specialtyConditions ??
      (user?.specialtyCondition ? [user.specialtyCondition] : []);

    return oncologyActive
      ? [...new Set([...conditions, "oncology-support"])]
      : conditions.filter(condition => condition !== "oncology-support");
  }, [(user as any)?.specialtyConditions, user?.specialtyCondition, oncologyActive]);

  const [specialtyConditions, setSpecialtyConditions] = useState<string[]>(
    persistedSpecialtyConditions
  );
  const [pregnancyPersistedActive, setPregnancyPersistedActive] = useState<boolean>(
    ((user as any)?.specialtyConditions ?? (user?.specialtyCondition ? [user.specialtyCondition] : []))
      .includes("pregnancy-support")
  );
  const [cardiacLabOffPending, setCardiacLabOffPending] = useState(false);
  const [glp1Active, setGlp1Active] = useState<boolean>(
    !!((user as any)?.medicalConditions as string[] | undefined)?.includes("glp1")
  );
  const [localMeasurementSystem, setLocalMeasurementSystem] = useState<MeasurementPreference>(
    measurementPreference(user?.measurementSystem)
  );
  const [localCountryCode, setLocalCountryCode] = useState<string>(
    (user as any)?.countryCode ?? "US"
  );
  const [thyroidMedication, setThyroidMedication] = useState<string>(
    (user as any)?.thyroidMedication ?? ""
  );
  const [thyroidType, setThyroidType] = useState<"hypothyroid" | "hyperthyroid" | "hashimotos" | null>(
    ((user as any)?.thyroidType as "hypothyroid" | "hyperthyroid" | "hashimotos" | null) ?? null
  );

  // Alpha-gal Syndrome state
  const [showAlphaGalModal, setShowAlphaGalModal] = useState(false);
  const [showPregnancySetupModal, setShowPregnancySetupModal] = useState(false);
  const [alphaGalProfile, setAlphaGalProfile] = useState<AlphaGalProfileData | null>(
    (user as any)?.alphaGalProfile ?? null
  );
  const [alphaGalDraft, setAlphaGalDraft] = useState<AlphaGalDraft>(
    (user as any)?.alphaGalProfile
      ? {
          diagnosisStatus: (user as any).alphaGalProfile.diagnosisStatus ?? DEFAULT_ALPHA_GAL_DRAFT.diagnosisStatus,
          dairyTolerance: (user as any).alphaGalProfile.dairyTolerance ?? DEFAULT_ALPHA_GAL_DRAFT.dairyTolerance,
          gelatinRestriction: (user as any).alphaGalProfile.gelatinRestriction ?? DEFAULT_ALPHA_GAL_DRAFT.gelatinRestriction,
          severeReactionHistory: (user as any).alphaGalProfile.severeReactionHistory ?? DEFAULT_ALPHA_GAL_DRAFT.severeReactionHistory,
        }
      : DEFAULT_ALPHA_GAL_DRAFT
  );

  const [antiInflammatorySupport, setAntiInflammatorySupport] = useState(false);
  const [savedAntiInflammatorySupport, setSavedAntiInflammatorySupport] = useState(false);
  const [antiInflammatoryPersonalEnabled, setAntiInflammatoryPersonalEnabled] = useState<boolean | null>(null);
  const [antiInflammatoryConfirmPending, setAntiInflammatoryConfirmPending] = useState(false);
  const [antiInflammatorySupportLoadedFor, setAntiInflammatorySupportLoadedFor] = useState<string | null>(null);
  const antiInflammatorySupportLoaded = !!user?.id && antiInflammatorySupportLoadedFor === user.id;

  // Protocol Ownership Model — physician-set oncology context (read from server)
  const oncologyCtx = user?.oncologySupportContext ?? null;
  const physicianOncologyActive = !!(oncologyCtx?.enabled && oncologyCtx?.source === "physician");
  const physicianOncologyLocked = false;
  const [physicianProtocolClearing, setPhysicianProtocolClearing] = useState(false);

  // ── Control hierarchy ────────────────────────────────────────────────────
  // Tier 1 — Physician lock: physician controls everything
  // Tier 2 — Lab-driven lock: conditions triggered by objective lab values cannot
  //           be silently removed. User sees them illuminated with a lab indicator.
  // Tier 3 — Self-select: user controls all non-lab, non-physician conditions.
  const physicianLocked: boolean = !!(user as any)?.physicianLocked;
  const labDrivenConditions: string[] = (user as any)?.labDrivenConditions ?? [];
  const isConditionLocked = (val: string): boolean =>
    physicianLocked || labDrivenConditions.includes(val);

  const [allergiesUnlocked, setAllergiesUnlocked] = useState(false);
  const [allergyEditToken, setAllergyEditToken] = useState<string | null>(null);
  const [showPinModal, setShowPinModal] = useState(false);
  const [pinInput, setPinInput] = useState("");
  const [pinError, setPinError] = useState("");

  const {
    data: glycemicData,
    save: saveGlycemic,
    isSaving: glycemicSaving,
    isLoading: glycemicLoading,
    isError: glycemicUnavailable,
  } = useGlycemicSettings(glycemicEligible);

  const [glycemicDirty, setGlycemicDirty] = useState(false);
  const [lowRangeCarbs, setLowRangeCarbs] = useState<string[]>(glycemicData.lowRangeCarbs ?? []);
  const [midRangeCarbs, setMidRangeCarbs] = useState<string[]>(glycemicData.midRangeCarbs ?? []);
  const [highRangeCarbs, setHighRangeCarbs] = useState<string[]>(glycemicData.highRangeCarbs ?? []);

  useEffect(() => {
    if (glycemicData && !glycemicDirty) {
      setLowRangeCarbs(glycemicData.lowRangeCarbs ?? []);
      setMidRangeCarbs(glycemicData.midRangeCarbs ?? []);
      setHighRangeCarbs(glycemicData.highRangeCarbs ?? []);
    }
  }, [glycemicData, glycemicDirty]);

  useEffect(() => {
    setForm(initial);
    setDietaryStyle(initDietaryStyle(initial.dietaryRestrictions));
    setCustomDietInput(initCustomDietInput(initial.dietaryRestrictions));
    setAllergiesText(initial.allergies.join(", "));
    setSweetenerPreferences(initial.sweetenerPreferences || []);
    setHeatPreference(user?.heatPreference || "unsure");
    const savedCuisine = (initial.cuisinePreference || "").trim();
    const isPresetCuisine = CUISINE_PILLS.map(c => c.toLowerCase()).includes(savedCuisine.toLowerCase());
    setCustomCuisineInput(
      savedCuisine && !isPresetCuisine
        ? savedCuisine.replace(/\b\w/g, (c: string) => c.toUpperCase())
        : ""
    );
    setGoalType(((user as any)?.goalType as GoalType) || null);
    setGoalTarget((user as any)?.goalTarget || "");
    setGoalTimelineWeeks((user as any)?.goalTimelineWeeks ?? null);
    setAvoidedFoods(Array.isArray((user as any)?.avoidedFoods) ? (user as any).avoidedFoods : []);
    // NOTE: intentionally NOT resetting allergiesUnlocked / allergyEditToken here
    // so that a background user-data refresh doesn't wipe the PIN unlock mid-flow
  }, [initial]);

  useEffect(() => {
    document.title = `${t("title")} | My Perfect Meals`;
  }, [t]);

  // Sync specialtyConditions from user object — handles async load and protocol persistence
  useEffect(() => {
    setSpecialtyConditions(persistedSpecialtyConditions);
    setPregnancyPersistedActive(persistedSpecialtyConditions.includes("pregnancy-support"));
  }, [persistedSpecialtyConditions]);

  useEffect(() => {
    setCardiacLabOffPending(false);
  }, [user?.id]);

  // Sync glp1Active from user object
  useEffect(() => {
    const mc = (user as any)?.medicalConditions as string[] | undefined;
    setGlp1Active(!!(mc?.includes("glp1")));
  }, [(user as any)?.medicalConditions]);

  // Sync alphaGalProfile from user object — handles async load after refreshUser()
  useEffect(() => {
    const profile = (user as any)?.alphaGalProfile;
    if (profile) {
      setAlphaGalProfile(profile);
      setAlphaGalDraft({
        diagnosisStatus: profile.diagnosisStatus ?? DEFAULT_ALPHA_GAL_DRAFT.diagnosisStatus,
        dairyTolerance: profile.dairyTolerance ?? DEFAULT_ALPHA_GAL_DRAFT.dairyTolerance,
        gelatinRestriction: profile.gelatinRestriction ?? DEFAULT_ALPHA_GAL_DRAFT.gelatinRestriction,
        severeReactionHistory: profile.severeReactionHistory ?? DEFAULT_ALPHA_GAL_DRAFT.severeReactionHistory,
      });
    }
  }, [(user as any)?.alphaGalProfile]);

  // Load anti-inflammatory support preference from server (stored in app-preferences)
  useEffect(() => {
    if (!user?.id) return;
    let current = true;
    setAntiInflammatorySupportLoadedFor(null);
    setAntiInflammatoryPersonalEnabled(null);
    setAntiInflammatoryConfirmPending(false);
    apiRequest(`/api/users/${user.id}/app-preferences`)
      .then(prefs => {
        if (!current) return;
        setAntiInflammatorySupport(prefs?.antiInflammatorySupport === true);
        setSavedAntiInflammatorySupport(prefs?.antiInflammatorySupport === true);
        setAntiInflammatorySupportLoadedFor(user.id);
      })
      .catch(() => { if (current) setAntiInflammatorySupportLoadedFor(null); });
    return () => { current = false; };
  }, [user?.id]);
  
  const verifyPinForAllergies = async () => {
    if (pinInput.length !== 4) {
      setPinError(t("PIN must be 4 digits"));
      return;
    }
    
    try {
      const res = await fetch(apiUrl("/api/safety/verify-pin"), {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...getAuthHeaders(),
        },
        body: JSON.stringify({ pin: pinInput }),
      });
      
      if (res.ok) {
        const data = await res.json();
        setAllergiesUnlocked(true);
        setAllergyEditToken(data.allergyEditToken);
        setShowPinModal(false);
        setPinInput("");
        setPinError("");
        toast({
          title: t("allergiesUnlocked"),
          description: t("You can now edit your allergies. Changes will be saved when you complete your profile."),
        });
      } else {
        const errorData = await res.json().catch(() => ({}));
        console.warn("Allergy PIN verification rejected", res.status);
        setPinError(profilePinError(t, errorData.error, "Incorrect PIN. Please try again."));
      }
    } catch {
      setPinError(t("Could not verify PIN. Please try again."));
    }
  };

  const currentBuilderLabel = useMemo(() => {
    const isProfessional = ["admin", "coach", "physician", "trainer"].includes(user?.professionalRole || user?.role || "");
    const isActualProCareClient = user?.isProCare && !isProfessional;
    const builderType = isActualProCareClient
      ? (user?.activeBoard || user?.selectedMealBuilder)
      : (user?.selectedMealBuilder || user?.activeBoard);
    
    const builderNames: Record<string, string> = {
      weekly: "Weekly Meal Board",
      diabetic: "Diabetic Builder",
      glp1: "Metabolic Medication Builder",
      general_nutrition: "General Nutrition Builder",
      performance_competition: "Performance Builder",
      anti_inflammatory: "Anti-Inflammatory",
      "anti-inflammatory": "Anti-Inflammatory",
      beach_body: "Performance Nutrition",
    };
    
    return builderType ? t(builderNames[builderType] || builderType) : t("Not Set");
  }, [user, t]);

  const canContinueStep1 = Boolean(form.firstName?.trim());
  const canContinueStep2 =
    Boolean(form.fitnessGoal) && Boolean(form.activityLevel);
  const canContinueStep3 = true;

  const handleSave = async () => {
    if (isInvalidCuisinePreference(customCuisineInput)) {
      toast({ title: t("Enter a cuisine name, not an email address."), variant: "destructive" });
      return;
    }
    const savingAccountId = user?.id;
    const assertSavingAccount = () => {
      if (!savingAccountId || getCurrentUser()?.id !== savingAccountId) {
        throw new Error("Could not save your health information. Please try again.");
      }
    };

    setSaving(true);
    try {
      assertSavingAccount();
      if (nutritionPriorities.isDirty) {
        await nutritionPriorities.save();
      }
      const dietaryArray =
        dietaryStyle === "none"
          ? []
          : [
              dietaryStyle === "custom"
                ? customDietInput.trim().toLowerCase()
                : dietaryStyle,
            ].filter(Boolean);
      const allergiesArray = allergiesText
        .split(",")
        .map((s: string) => s.trim())
        .filter(Boolean);

      const originalAllergies = (initial.allergies || []).sort().join(",");
      const newAllergies = allergiesArray.sort().join(",");
      const allergiesChanged = originalAllergies !== newAllergies;

      if (allergiesChanged && !allergiesUnlocked) {
        toast({
          title: t("allergiesProtected"),
          description: t("You must unlock allergies with your Safety PIN before making changes."),
          variant: "destructive",
        });
        setSaving(false);
        setStep(3);
        return;
      }

      const originalGoalTarget = (user as any)?.goalTarget || "";
      const originalGoalTimelineWeeks = (user as any)?.goalTimelineWeeks || null;
      const goalChanged = goalTarget !== originalGoalTarget || goalTimelineWeeks !== originalGoalTimelineWeeks;

      const payload: EditProfilePayload & { allergyEditToken?: string; heatPreference?: string; avoidedFoods?: string[] } = {
        ...form,
        dietaryRestrictions: dietaryArray,
        allergies: allergiesChanged ? allergiesArray : undefined,
        sweetenerPreferences,
        heatPreference,
        avoidedFoods,
        goalType: goalType || null,
        goalTarget: goalTarget.trim() || null,
        goalTimelineWeeks: goalTimelineWeeks,
        goalStartDate: goalChanged && (goalTarget.trim() || goalTimelineWeeks) ? new Date().toISOString() : undefined,
        ...(allergiesChanged && allergyEditToken ? { allergyEditToken } : {}),
      } as any;

      // Existing live meal setting only. New DEV support choices are saved
      // separately and NEVER merged into medicalConditions by profile Save.
      // Keep the legacy behavior until the coordinated food cutover.
      if (!import.meta.env.DEV) {
        const existingMedical: string[] = Array.isArray((user as any)?.medicalConditions)
          ? (user as any).medicalConditions : [];
        const medicalWithoutGlp1 = existingMedical.filter((v: string) => v !== "glp1");
        (payload as any).medicalConditions = glp1Active
          ? [...medicalWithoutGlp1, "glp1"] : medicalWithoutGlp1;
      }

      const authHeaders = getAuthHeaders();
      // These preferences now live within Preferences, not a fifth wizard step.
      if (glycemicEligible && glycemicDirty) {
        await saveGlycemic({ ...glycemicData, lowRangeCarbs, midRangeCarbs, highRangeCarbs });
        setGlycemicDirty(false);
      }
      const res = await fetch(apiUrl("/api/users/profile"), {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          ...authHeaders,
        },
        credentials: "include",
        body: JSON.stringify(payload),
      });

      if (!res.ok) {
        const failure = await res.json().catch(() => ({}));
        throw new Error(profileSaveError(t, failure.code));
      }

      const profileSpecialtyConditions = persistedSpecialtyConditions;
      const savedSpecialtyConditions = pregnancyPersistedActive
        ? Array.from(new Set([...profileSpecialtyConditions, "pregnancy-support"]))
        : profileSpecialtyConditions.filter((condition) => condition !== "pregnancy-support");
      const conditionsToSave = cardiacLabOffPending
        ? specialtyConditions.filter((condition) => condition !== "cardiac")
        : specialtyConditions;
      const pregnancyWasActive = savedSpecialtyConditions.includes("pregnancy-support");
      const pregnancyWillBeActive = conditionsToSave.includes("pregnancy-support");
      const restoredSpecialtyConditions = pregnancyWasActive && !pregnancyWillBeActive
        ? savedSpecialtyConditions.filter((condition) => condition !== "pregnancy-support")
        : savedSpecialtyConditions;
      const alphaGalWasActive = savedSpecialtyConditions.includes("alpha-gal-syndrome");
      const alphaGalWillBeActive = conditionsToSave.includes("alpha-gal-syndrome");
      const specialtyConditionsChanged =
        JSON.stringify(conditionsToSave.filter((condition) => condition !== "pregnancy-support").sort()) !==
        JSON.stringify(savedSpecialtyConditions.filter((condition) => condition !== "pregnancy-support").sort());
      // Pregnancy owns its stage and activation in the dedicated setup route.
      // Do not let the generic specialty PATCH activate a stage-less pregnancy.
      if (pregnancyWasActive && !pregnancyWillBeActive) {
        await apiRequest("/api/pregnancy/setup", { method: "DELETE" });
        setPregnancyPersistedActive(false);
      }
      if (alphaGalWillBeActive && !alphaGalProfile?.profileComplete) {
        setSpecialtyConditions(restoredSpecialtyConditions);
        throw new Error("Complete your Alpha-gal profile details before activating Alpha-gal support.");
      }

      // Persist the clinical allergy details before enabling the selection so
      // a rejected profile write cannot leave an apparently active protocol.
      if (alphaGalWillBeActive && alphaGalProfile) {
        const alphaRes = await fetch(apiUrl("/api/user/alpha-gal-profile"), {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            ...authHeaders,
          },
          credentials: "include",
          body: JSON.stringify({ profile: alphaGalProfile }),
        });
        if (!alphaRes.ok) {
          const alphaErr = await alphaRes.json().catch(() => ({}));
          if (alphaGalWasActive !== alphaGalWillBeActive) {
            setSpecialtyConditions(restoredSpecialtyConditions);
          }
          throw new Error(alphaErr.message || alphaErr.error || "Failed to save Alpha-gal profile details.");
        }
      }

      // Health protocols have separate clinical ownership rules. Do not submit
      // this provider-controlled field when the user only changed unrelated
      // profile data such as their personal dietary preference.
      if (cardiacLabOffPending) {
        await apiRequest("/api/user/lab-cardiac-support", {
          method: "PATCH",
          body: JSON.stringify({ enabled: false }),
        });
      }
      const oncologyChanged =
        savedSpecialtyConditions.includes("oncology-support") !==
          conditionsToSave.includes("oncology-support") ||
        (oncologyDevelopment && oncologySelection.changed);

      if (specialtyConditionsChanged || (oncologyDevelopment && oncologySelection.changed)) {
        assertSavingAccount();
        const condRes = await fetch(apiUrl("/api/user/specialty-condition"), {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            ...authHeaders,
          },
          credentials: "include",
          body: JSON.stringify({ conditions: conditionsToSave,
            ...(savedSpecialtyConditions.includes("oncology-support") !==
                conditionsToSave.includes("oncology-support")
              ? { oncologyEnabled: conditionsToSave.includes("oncology-support") }
              : {}),
            ...(oncologyDevelopment && !oncologySelection.readOnly ? { oncologySupport: oncologySelection.payload() } : {}),
          }),
        });
        if (!condRes.ok) {
          const condErr = await condRes.json().catch(() => ({}));
          setSpecialtyConditions(restoredSpecialtyConditions);
          if (cardiacLabOffPending) {
            throw new Error(condErr.message || "Cardiac support was turned off, but your other health changes could not be saved. Please reload and try again.");
          }
          if (condErr.error === "lab_driven") {
            toast({
              title: t("Protocol locked by lab values"),
              description: t("One or more protocols are controlled by your lab results. Go to Biometrics → Lab Values to update them."),
              variant: "destructive",
            });
          } else if (condErr.error === "physician_locked") {
            toast({
              title: t("Protocol controlled by your physician"),
              description: t("Contact your care team to make changes to your active protocols."),
              variant: "destructive",
            });
          }
          throw new Error(condErr.message || condErr.error || "Your specialty health settings could not be saved. Please reload and try again.");
        }
        if (oncologyChanged) {
          try {
            assertSavingAccount();
            const refreshed = await refreshUser({ fresh: true });
            assertSavingAccount();
            if (refreshed?.id !== savingAccountId) {
              throw new Error("transient:account-refresh-unverified");
            }
            window.dispatchEvent(new CustomEvent("mpm:conditionsUpdated"));
          } catch {
            throw new Error("Your health choices were saved, but could not be refreshed. Please reload to confirm them.");
          }
        }
      }
      if (cardiacLabOffPending) setCardiacLabOffPending(false);

      // Save thyroid type (only relevant when thyroid-support is active, but always sync)
      if (specialtyConditions.includes("thyroid-support") || thyroidType) {
        assertSavingAccount();
        await fetch(apiUrl("/api/user/thyroid-type"), {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            ...authHeaders,
          },
          credentials: "include",
          body: JSON.stringify({ thyroidType }),
        }).catch(() => {});
      }

      // Save thyroid medication (only relevant when thyroid-support is active, but always sync)
      assertSavingAccount();
      await fetch(apiUrl("/api/user/thyroid-medication"), {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          ...authHeaders,
        },
        credentials: "include",
        body: JSON.stringify({ medication: thyroidMedication.trim() || null }),
      }).catch(() => {});

      assertSavingAccount();
      await saveMeasurementPreferences({
        measurementSystem: localMeasurementSystem, countryCode: localCountryCode, accountId: user!.id,
      }, {
        request: payload => fetch(apiUrl("/api/user/preferences"), {
          method: "PATCH", credentials: "include",
          headers: { "Content-Type": "application/json", ...authHeaders },
          body: JSON.stringify(payload),
        }),
        refresh: refreshUser,
        isCurrentAccount: () => getCurrentUser()?.id === user?.id,
        message: key => key === "saveFailed" ? t("measurementPreferences:saveFailed") : t("measurementPreferences:refreshFailed"),
      });

      // Only an explicit changed choice creates or discontinues the personal
      // food source in Development. Never promote an old preference merely
      // because the user saved unrelated profile fields.
      assertSavingAccount();
      let currentMealPreferenceSaved = !PERSONAL_FOOD_SUPPORT_OVERLAYS_ENABLED || !user?.id || antiInflammatorySupportLoaded;
      if (PERSONAL_FOOD_SUPPORT_OVERLAYS_ENABLED && user?.id && antiInflammatorySupportLoaded) {
        try {
          if (import.meta.env.DEV) {
            if (antiInflammatorySupport !== savedAntiInflammatorySupport || antiInflammatoryConfirmPending) {
              await apiRequest("/api/health-context/support/anti_inflammatory", {
                method: "PUT",
                body: JSON.stringify({ enabled: antiInflammatorySupport }),
              });
              setSavedAntiInflammatorySupport(antiInflammatorySupport);
              setAntiInflammatoryConfirmPending(false);
            }
          } else {
            await apiRequest(`/api/users/${user.id}/app-preferences`, {
              method: "PATCH",
              body: JSON.stringify({ antiInflammatorySupport }),
            });
          }
        } catch {
          currentMealPreferenceSaved = false;
        }
      }

      assertSavingAccount();
      await refreshUser?.();
      assertSavingAccount();
      window.dispatchEvent(new CustomEvent("mpm:dietaryUpdated")); window.dispatchEvent(new CustomEvent("mpm:conditionsUpdated"));
      queryClient.invalidateQueries({ queryKey: ["nutrition-summary"] });

      if (!currentMealPreferenceSaved) {
        toast({
          title: t("Profile partly saved"),
          description: t("Your current Anti-Inflammatory meal preference could not be loaded or saved. Please retry before changing it."),
          variant: "destructive",
        });
        return;
      }
      toast({
        title: t("Profile updated"),
        description: t("Your changes were saved successfully."),
      });

      setLocation("/dashboard");
    } catch (e: any) {
      console.error("EditProfile save error:", e);
      const healthRefreshFailed =
        e?.message === "Your health choices were saved, but could not be refreshed. Please reload to confirm them.";
      toast({
        title: healthRefreshFailed ? t("Profile partly saved") : t("Save failed"),
        description: t(e?.message || "Could not save your profile. Try again."),
        variant: "destructive",
      });
    } finally {
      setSaving(false);
    }
  };

  const antiInflammatoryPreferenceCard = (
    <div className="rounded-lg border border-white/20 bg-black/30 p-3">
      <p className="text-white font-semibold text-sm">{t("Anti-Inflammatory Support")}</p>
      <p className="text-white/70 text-xs mt-1">
        {import.meta.env.DEV
          ? t("Save your profile to apply this personal preference to meal guidance in Development. It stays separate from the Anti-Inflammatory Builder and clinical care.")
          : t("Save your profile to keep this preference. It is separate from the Anti-Inflammatory Builder and clinical guidance; this preference alone is not verified to change your current meals.")}
      </p>
      <div className="mt-3">
        <PillButton
          disabled={!antiInflammatorySupportLoaded}
          active={antiInflammatorySupport && (antiInflammatoryPersonalEnabled !== false || antiInflammatoryConfirmPending)}
          onClick={() => {
            if (import.meta.env.DEV && antiInflammatorySupport && antiInflammatoryPersonalEnabled === false && !antiInflammatoryConfirmPending) {
              setAntiInflammatoryConfirmPending(true);
            } else {
              setAntiInflammatorySupport(prev => !prev);
              setAntiInflammatoryConfirmPending(false);
            }
          }}
        >
          {!antiInflammatorySupportLoaded ? t("Current preference unavailable")
            : antiInflammatoryConfirmPending ? t("Apply preference on Save")
            : antiInflammatorySupport && antiInflammatoryPersonalEnabled === false ? t("Apply preference to meals")
            : antiInflammatorySupport ? t("Preference on · turn off") : t("Turn on preference")}
        </PillButton>
      </div>
      {import.meta.env.DEV && antiInflammatorySupport && antiInflammatoryPersonalEnabled === false && !antiInflammatoryConfirmPending && (
        <p className="text-amber-200 text-xs mt-2">{t("An earlier preference is saved but is not active for meals. Apply it explicitly to start meal guidance.")}</p>
      )}
    </div>
  );

  return (
    <div ref={wizardTop} className="min-h-screen bg-gradient-to-br from-black/60 via-orange-600 to-black/80 pb-24">
      <MobileHeaderGuard>
      <div
        className="fixed top-0 left-0 right-0 z-40 bg-black/30 backdrop-blur-lg border-b border-white/10"
        style={{ paddingTop: "env(safe-area-inset-top, 0px)" }}
      >
        <div className="px-4 pb-3 flex items-center gap-2">
          <button
            onClick={() => setLocation("/dashboard")}
            className="flex-shrink-0 flex items-center gap-2 text-white hover:bg-white/10 transition-all duration-200 p-2 rounded-lg"
          >
            <ArrowLeft className="h-5 w-5" />
            <span className="text-sm font-medium"><BackNavigationLabel /></span>
          </button>

          <h1 className="text-base font-bold text-white flex-1 min-w-0 truncate">{t("title")}</h1>

          <div className="flex-shrink-0 flex items-center gap-2">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/5 border border-white/10 max-w-[140px]">
              <Utensils className="h-3.5 w-3.5 text-lime-400 flex-shrink-0" />
              <span className="text-[11px] text-white/80 truncate">
                {String(currentBuilderLabel)}
              </span>
            </div>
          </div>
        </div>
      </div>
      </MobileHeaderGuard>

      <div
        className="px-4 space-y-4"
        style={{ paddingTop: "calc(env(safe-area-inset-top, 0px) + 80px)" }}
      >
        <Card className="bg-black/30 backdrop-blur-lg border border-white/20 shadow-lg">
          <CardContent className="p-4">
            <p className="text-white text-sm font-semibold mb-1">
              {t("Meal Builder (Read-only)")}
            </p>
            <p className="text-white/70 text-xs">
              {t("This page does not change your Meal Builder. To switch builders, use Meal Builder Exchange in My Hub.")}
            </p>
          </CardContent>
        </Card>

        <div className="flex flex-wrap items-center gap-2" role="group" aria-label={t("Profile progress")}>
          {PROFILE_WIZARD_STEPS.map(({ id: n, title }) => (
            <div
              key={n}
              data-testid={`profile-step-${n}`}
              aria-current={step === n ? "step" : undefined}
              aria-label={t(title)}
              className={`h-2.5 w-2.5 rounded-full ${
                step === (n as StepId)
                  ? "bg-lime-400"
                  : n < step
                    ? "bg-white/50"
                    : "bg-white/20"
              }`}
            />
          ))}
          <span className="text-white/60 text-xs ml-2" aria-live="polite">{t("Step {{current}} of {{total}}", { current: PROFILE_WIZARD_STEPS.findIndex(item => item.id === step) + 1, total: PROFILE_WIZARD_STEPS.length })}</span>
        </div>

        {step === 1 && (
          <StepShell
            title={t("Personal Information")}
            subtitle={t("This helps personalize your experience.")}
          >
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-xl border border-white/10 bg-black/30 p-3">
                  <label className="text-white/70 text-xs">{t("First Name")}</label>
                  <input
                    value={form.firstName || ""}
                    onChange={(e) =>
                      setForm((p) => ({ ...p, firstName: e.target.value }))
                    }
                    className="mt-1 w-full bg-black/40 border border-white/15 rounded-lg px-3 py-2 text-white text-sm focus:outline-none focus:ring-2 focus:ring-lime-500/40"
                    placeholder={t("First name")}
                  />
                </div>
                <div className="rounded-xl border border-white/10 bg-black/30 p-3">
                  <label className="text-white/70 text-xs">{t("Last Name")}</label>
                  <input
                    value={form.lastName || ""}
                    onChange={(e) =>
                      setForm((p) => ({ ...p, lastName: e.target.value }))
                    }
                    className="mt-1 w-full bg-black/40 border border-white/15 rounded-lg px-3 py-2 text-white text-sm focus:outline-none focus:ring-2 focus:ring-lime-500/40"
                    placeholder={t("Last name")}
                  />
                </div>
              </div>

              <div className="rounded-xl border border-white/10 bg-black/30 p-3">
                <label className="text-white/70 text-xs">{t("Preferred Name / Nickname")}</label>
                <input
                  value={form.nickname || ""}
                  onChange={(e) =>
                    setForm((p) => ({ ...p, nickname: e.target.value }))
                  }
                  className="mt-1 w-full bg-black/40 border border-white/15 rounded-lg px-3 py-2 text-white text-sm focus:outline-none focus:ring-2 focus:ring-lime-500/40"
                  placeholder={t("What should we call you?")}
                />
                <p className="text-white/40 text-[10px] mt-1">{t("If set, this name will be used throughout the app instead of your first name")}</p>
              </div>

              <div className="rounded-xl border border-white/10 bg-black/30 p-3">
                <label className="text-white/70 text-xs">{t("Email Address")}</label>
                <input
                  type="email"
                  value={form.email || ""}
                  onChange={(e) =>
                    setForm((p) => ({ ...p, email: e.target.value }))
                  }
                  className="mt-1 w-full bg-black/40 border border-white/15 rounded-lg px-3 py-2 text-white text-sm focus:outline-none focus:ring-2 focus:ring-lime-500/40"
                  placeholder="you@example.com"
                  inputMode="email"
                  autoCapitalize="off"
                  autoCorrect="off"
                />
              </div>

              <div className="space-y-2 pt-3">
                <Button
                  className="w-full bg-zinc-700 text-white"
                  disabled={!canContinueStep1 || saving}
                  onClick={handleSave}
                >
                  {saving ? t("saving") : t("saveExit")}
                </Button>
                <Button
                  className="w-full bg-lime-600 text-white"
                  disabled={!canContinueStep1}
                  onClick={() => setStep(nextProfileStep(step))}
                >
                  {t("Continue")}
                </Button>
              </div>
            </div>
          </StepShell>
        )}

        {step === 2 && (
          <StepShell
            title={t("Goals & Activity")}
            subtitle={t("This impacts recommendations and daily targets.")}
          >
            <div className="space-y-3">
              <div className="rounded-xl border border-white/10 bg-black/30 p-3">
                <label className="text-white/70 text-xs">{t("Fitness Goal")}</label>
                <select
                  aria-label={t("Fitness Goal")}
                  value={form.fitnessGoal}
                  onChange={(e) =>
                    setForm((p) => ({
                      ...p,
                      fitnessGoal: e.target.value as FitnessGoal,
                    }))
                  }
                  className="mt-1 w-full bg-black/40 border border-white/15 rounded-lg px-3 py-2 text-white text-sm focus:outline-none"
                >
                  {Object.entries(GOAL_LABELS).map(([value, label]) => (
                    <option key={value} value={value}>
                      {t(label)}
                    </option>
                  ))}
                </select>
              </div>

              <div className="rounded-xl border border-white/10 bg-black/30 p-3">
                <label className="text-white/70 text-xs">{t("Activity Level")}</label>
                <select
                  aria-label={t("Activity Level")}
                  value={form.activityLevel}
                  onChange={(e) =>
                    setForm((p) => ({
                      ...p,
                      activityLevel: e.target.value as ActivityLevel,
                    }))
                  }
                  className="mt-1 w-full bg-black/40 border border-white/15 rounded-lg px-3 py-2 text-white text-sm focus:outline-none"
                >
                  {Object.entries(ACTIVITY_LABELS).map(([value, label]) => (
                    <option key={value} value={value}>
                      {t(label)}
                    </option>
                  ))}
                </select>
              </div>

              <div className="rounded-xl border border-white/10 bg-black/30 p-3">
                <label className="text-white/70 text-xs">{t("Personal Goal (optional)")}</label>
                <div className="flex gap-2 mt-2 flex-wrap">
                  {([
                    { value: "lose", label: "🔥 Lose Weight" },
                    { value: "maintain", label: "⚖️ Maintain" },
                    { value: "gain", label: "💪 Gain Muscle" },
                  ] as { value: GoalType; label: string }[]).map((opt) => (
                    <PillButton
                      key={opt.value}
                      active={goalType === opt.value}
                      onClick={() => setGoalType(goalType === opt.value ? null : opt.value)}
                    >
                      {t(opt.label)}
                    </PillButton>
                  ))}
                </div>
                {goalType && (
                  <div className="mt-3 space-y-2">
                    <input
                      type="text"
                      value={goalTarget}
                      onChange={(e) => setGoalTarget(e.target.value)}
                      placeholder={t(goalType === "lose" ? "e.g. 20 lbs or 9 kg — optional" : goalType === "gain" ? "e.g. 10 lbs or 4.5 kg — optional" : "e.g. stay at 160 lbs — optional")}
                      maxLength={100}
                      className="w-full bg-black/40 border border-white/15 rounded-lg px-3 py-2 text-white text-sm placeholder-white/30 focus:outline-none"
                    />
                    <select
                      value={goalTimelineWeeks ?? ""}
                      onChange={(e) => setGoalTimelineWeeks(e.target.value ? Number(e.target.value) : null)}
                      className="w-full bg-black/40 border border-white/15 rounded-lg px-3 py-2 text-white text-sm focus:outline-none"
                    >
                      <option value="">{t("No timeline — optional")}</option>
                      {[4, 8, 12, 16, 20, 26, 52].map(weeks => <option key={weeks} value={weeks}>{weeks === 52 ? t("1 year") : weeks === 26 ? t("6 months") : t("{{count}} weeks", { count: weeks })}</option>)}
                    </select>
                  </div>
                )}
              </div>

              <div className="space-y-2 pt-3">
                <Button
                  className="w-full bg-zinc-700 text-white"
                  disabled={saving}
                  onClick={handleSave}
                >
                  {saving ? t("saving") : t("saveExit")}
                </Button>
                <div className="flex gap-2">
                  <Button
                    variant="outline"
                    className="flex-1 bg-black text-white"
                    onClick={() => setStep(previousProfileStep(step))}
                  >
                    <BackNavigationLabel />
                  </Button>
                  <Button
                    className="flex-1 bg-lime-600 text-white"
                    disabled={!canContinueStep2}
                    onClick={() => setStep(nextProfileStep(step))}
                  >
                    {t("Continue")}
                  </Button>
                </div>
              </div>
            </div>
          </StepShell>
        )}

        {step === 3 && (
          <StepShell
            title={t("Preferences & Restrictions")}
            subtitle={t("Optional — leave blank if you don't have any.")}
          >
            <div className="space-y-3">
              <div className="rounded-xl border border-white/10 bg-black/30 p-4">
                <div className="mb-3">
                  <p className="text-white font-semibold text-sm">{t("Preferences & Restrictions")}</p>
                  <p className="text-white/60 text-xs mt-0.5">{t("Pick your eating style — we'll tailor every meal to it automatically.")}</p>
                </div>
                <div className="flex flex-wrap gap-2">
                  {DIET_OPTIONS.map((opt) => (
                    <PillButton
                      key={opt.value}
                      data-testid={`profile-diet-${opt.value}`}
                      active={dietaryStyle === opt.value}
                      onClick={() => setDietaryStyle(opt.value)}
                    >
                      {t(opt.label)}
                    </PillButton>
                  ))}
                </div>
                {DIETARY_IDENTITY_HINTS[dietaryStyle] && (
                  <div className="mt-3 animate-in fade-in slide-in-from-bottom-2 duration-200">
                    <p className="text-xs text-white/50 leading-relaxed">
                      {t(DIETARY_IDENTITY_HINTS[dietaryStyle])}
                    </p>
                  </div>
                )}
                {dietaryStyle === "custom" && (
                  <div className="mt-3">
                    <input
                      type="text"
                      value={customDietInput}
                      onChange={(e) => setCustomDietInput(e.target.value)}
                      placeholder={t("e.g. Whole30, raw food, flexitarian...")}
                      className="w-full bg-black/40 border border-white/20 rounded-lg px-3 py-2.5 text-white text-sm focus:outline-none focus:ring-2 focus:ring-lime-500/40 placeholder:text-white/30"
                      autoFocus
                    />
                  </div>
                )}
              </div>

              <div className="rounded-xl border border-white/10 bg-black/30 p-4">
                <div className="mb-4 space-y-1">
                  <p className="text-white font-semibold text-sm">{t("Nutrition Priorities")}</p>
                  <p className="text-white/75 text-xs font-medium">
                    {t("Tell us what you'd like My Perfect Meals to consider more often.")}
                  </p>
                  <p className="text-white/55 text-xs leading-relaxed">
                    {t("Choose foods, ingredients, or nutrition characteristics you'd like us to work into your meals when they fit. We'll still consider your dietary needs, allergies, health context, preferences, and what you're asking for right now.")}
                  </p>
                  <p className="text-white/40 text-[11px]">
                    {t("Select any number, or none. These are optional food-inclusion preferences, not medical treatment or nutrition targets.")}
                  </p>
                </div>
                <NutritionPrioritiesSelector
                  selectedPriorityIds={nutritionPriorities.selectedPriorityIds}
                  onChange={nutritionPriorities.setSelectedPriorityIds}
                  disabled={saving || nutritionPriorities.isSaving}
                  isLoading={nutritionPriorities.isLoading}
                  error={nutritionPriorities.error}
                  onRetry={() => { void nutritionPriorities.retry(); }}
                  compact
                />
              </div>

              <div className="rounded-xl border border-amber-500/30 bg-amber-950/20 p-3">
                <div className="flex items-center justify-between mb-2">
                  <div className="flex items-center gap-2">
                    <Shield className="h-4 w-4 text-amber-400" />
                  <span className="text-amber-300 font-semibold text-sm">{t("SafetyGuard™ — Allergy Protection")}</span>
                  </div>
                  {allergiesUnlocked ? (
                    <div className="flex items-center gap-1 text-emerald-400 text-xs">
                      <Unlock className="h-3.5 w-3.5" />
                      <span>{t("Unlocked")}</span>
                    </div>
                  ) : (
                    <div className="flex items-center gap-1 text-amber-400 text-xs">
                      <Lock className="h-3.5 w-3.5" />
                      <span>{t("Locked")}</span>
                    </div>
                  )}
                </div>
                
                <label className="text-white/70 text-xs">
                  {t("Allergies (comma-separated)")}
                </label>
                {allergiesUnlocked ? (
                  <textarea
                    value={allergiesText}
                    onChange={(e) => setAllergiesText(e.target.value)}
                    className="mt-1 w-full min-h-[90px] bg-black/40 border border-emerald-500/30 rounded-lg px-3 py-2 text-white text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500/40"
                    placeholder={t("e.g. peanuts, dairy, shellfish...")}
                  />
                ) : (
                  <div className="mt-1">
                    <div className="flex justify-center mb-2">
                      <PillButton
                        active={true}
                        onClick={() => setShowPinModal(true)}
                      >
                        {t("Unlock to Edit")}
                      </PillButton>
                    </div>
                    <div className="w-full min-h-[70px] bg-black/40 border border-amber-500/20 rounded-lg px-3 py-2 text-white/60 text-sm flex items-center justify-center">
                      <div className="text-center">
                        <p className="text-amber-300 text-xs font-medium">
                          {allergiesText.trim() || t("No allergies set")}
                        </p>
                      </div>
                    </div>
                  </div>
                )}
                
                <p className="text-white/60 text-xs mt-2">
                  {t("Your allergies are protected by your Safety PIN. This prevents accidental changes.")}
                </p>
              </div>

              {/* Foods to Avoid Section */}
              <div className="rounded-xl border border-white/10 bg-black/30 p-3">
                <div className="flex items-center gap-2 mb-1">
                  <span className="text-base">🚫</span>
                  <span className="text-white/80 font-semibold text-sm">{t("Foods to Avoid")}</span>
                </div>
                <p className="text-white/60 text-xs mb-3">
                  {t("Foods or categories you never want in your meals. No PIN needed — this is a preference, not a medical safety setting.")}
                </p>

                {/* Quick-tap category pills */}
                <div className="flex flex-wrap gap-2 mb-3">
                  {["Vegetables", "Mushrooms", "Onions", "Seafood", "Pork", "Red Meat"].map((cat) => {
                    const stored = cat.toLowerCase();
                    return (
                      <PillButton
                        key={cat}
                        active={avoidedFoods.includes(stored)}
                        onClick={() =>
                          setAvoidedFoods((prev) =>
                            prev.includes(stored)
                              ? prev.filter((f) => f !== stored)
                              : [...prev, stored]
                          )
                        }
                      >
                        {t(cat)}
                      </PillButton>
                    );
                  })}
                </div>

                {/* Custom food input */}
                <div className="flex gap-2 mb-3">
                  <input
                    type="text"
                    value={avoidedFoodInput}
                    onChange={(e) => setAvoidedFoodInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        const trimmed = avoidedFoodInput.trim().toLowerCase();
                        if (trimmed && !avoidedFoods.includes(trimmed)) {
                          setAvoidedFoods((prev) => [...prev, trimmed]);
                          setAvoidedFoodInput("");
                        }
                      }
                    }}
                    placeholder={t("Type a specific food...")}
                    className="flex-1 bg-black/40 border border-white/15 rounded-lg px-3 py-2 text-white text-sm focus:outline-none focus:ring-2 focus:ring-white/20 placeholder:text-white/30"
                  />
                  <PillButton
                    active={false}
                    disabled={!avoidedFoodInput.trim()}
                    onClick={() => {
                      const trimmed = avoidedFoodInput.trim().toLowerCase();
                      if (trimmed && !avoidedFoods.includes(trimmed)) {
                        setAvoidedFoods((prev) => [...prev, trimmed]);
                        setAvoidedFoodInput("");
                      }
                    }}
                  >
                    {t("Add")}
                  </PillButton>
                </div>

                {/* Custom avoided foods — shown as active pills */}
                {avoidedFoods.filter(f => !["vegetables","mushrooms","onions","seafood","pork","red meat"].includes(f)).length > 0 && (
                  <div className="flex flex-wrap gap-2">
                    {avoidedFoods
                      .filter(f => !["vegetables","mushrooms","onions","seafood","pork","red meat"].includes(f))
                      .map((food) => (
                        <PillButton
                          key={food}
                          active={true}
                          onClick={() => setAvoidedFoods((prev) => prev.filter((f) => f !== food))}
                        >
                          {food} ×
                        </PillButton>
                      ))}
                  </div>
                )}
              </div>

              {/* Specialty Health Protocol Section */}
              <div className="rounded-xl border border-sky-500/30 bg-sky-950/20 p-3">
                <div className="flex items-center gap-2 mb-1">
                  <span className="text-base">🩺</span>
                  <span className="text-sky-300 font-semibold text-sm">{t("Specialty Health Protocol")}</span>
                </div>

                {/* ── Physician-set oncology protocol banner ─────────────────── */}
                {physicianOncologyActive && (
                  <div className={`mb-3 rounded-xl border p-3 ${physicianOncologyLocked ? "border-amber-500/40 bg-amber-950/30" : "border-rose-500/40 bg-rose-950/20"}`}>
                    <div className="flex items-start gap-2">
                      <span className="text-base mt-0.5">🎗️</span>
                      <div className="flex-1">
                        {physicianOncologyLocked ? (
                          <>
                            <p className="text-amber-300 text-xs font-semibold mb-0.5">
                              {t("Cancer / Oncology Protocol — Managed by Your Care Team")}
                            </p>
                            <p className="text-white/60 text-xs">
                              {oncologyCtx?.ownerName
                                ? t("Set by {{name}}.", { name: oncologyCtx.ownerName })
                                : t("Set by your physician.")}{" "}
                              {t("This protocol is active and controlled by your care team while you remain connected. To make changes, contact your physician.")}
                            </p>
                          </>
                        ) : (
                          <>
                            <p className="text-rose-300 text-xs font-semibold mb-0.5">
                              {t("Cancer / Oncology Protocol — Previously Set by Your Care Team")}
                            </p>
                            <p className="text-white/60 text-xs mb-2">
                              {oncologyCtx?.ownerName
                                ? t("Originally set by {{name}}.", { name: oncologyCtx.ownerName })
                                : t("Originally set by a physician.")}{" "}
                              {t("You are no longer connected to this provider. You may keep or remove this protocol.")}
                            </p>
                            <button
                              onClick={async () => {
                                setPhysicianProtocolClearing(true);
                                try {
                                  const response = await fetch("/api/user/physician-protocol/oncology", { method: "DELETE", credentials: "include" });
                                  if (!response.ok) {
                                    const body = await response.json().catch(() => null);
                                    throw new Error(body?.message || "Could not save your health information. Please try again.");
                                  }
                                  window.location.reload();
                                } catch (error) {
                                  toast({
                                    title: t("Save failed"),
                                    description: t(error instanceof Error ? error.message : "Could not save your health information. Please try again."),
                                    variant: "destructive",
                                  });
                                  setPhysicianProtocolClearing(false);
                                }
                              }}
                              disabled={physicianProtocolClearing}
                              className="text-xs px-3 py-1.5 rounded-lg bg-rose-600/70 hover:bg-rose-600 text-white border border-rose-500/50 transition-colors disabled:opacity-50"
                            >
                              {physicianProtocolClearing ? t("Removing…") : t("Remove This Protocol")}
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  </div>
                )}

                <p className="text-white/60 text-xs mb-3">
                  {t("Select all conditions that apply — you can choose more than one. Each condition activates its full clinical protocol across every meal generator.")}{labDrivenConditions.length > 0 ? "" : ` ${t("No lab entry required; you can add labs later for precision.")}`}
                </p>

                {/* ── Lab-driven lock banner ─────────────────────────────── */}
                {labDrivenConditions.length > 0 && !physicianLocked && (
                  <div className="mb-3 rounded-xl border border-sky-500/30 bg-sky-950/20 p-3">
                    <div className="flex items-start gap-2">
                      <span className="text-sky-400 text-xs mt-0.5">🔬</span>
                      <p className="text-sky-300/80 text-xs leading-relaxed">
                        {t("Lab-activated protocols are marked 🔬. You can turn off Cardiac / Heart Disease here and save your profile without changing your lab values. This stops Cardiac nutrition guidance unless your physician controls it. Other lab-activated protocols are managed through Biometrics.")}
                      </p>
                    </div>
                  </div>
                )}

                {/* ── General physician lock banner ──────────────────────── */}
                {physicianLocked && !physicianOncologyActive && (
                  <div className="mb-3 rounded-xl border border-amber-500/40 bg-amber-950/30 p-3">
                    <div className="flex items-start gap-2">
                      <Lock className="h-3.5 w-3.5 text-amber-400 mt-0.5 shrink-0" />
                      <div>
                        <p className="text-amber-300 text-xs font-semibold mb-0.5">{t("Clinical Protocol Review Required")}</p>
                        <p className="text-white/60 text-xs leading-relaxed">
                          {t("Your clinical settings include physician-directed or earlier clinical assignments. Contact your care team for review before changing them.")}
                        </p>
                      </div>
                    </div>
                  </div>
                )}

                <div className="flex flex-wrap gap-2">
                  {([
                    { label: "Kidney / Renal Disease", value: "renal" },
                    { label: "Cardiac / Heart Disease", value: "cardiac" },
                    { label: "Liver Disease", value: "liver-disease" },
                    { label: "Liver Support", value: "liver-support" },
                    { label: "Cancer / Oncology Support", value: "oncology-support" },
                    { label: "Thyroid Support", value: "thyroid-support" },
                    { label: "Hashimoto's", value: "hashimotos" },
                    { label: "Hypothyroid", value: "hypothyroid" },
                    { label: "Hyperthyroid", value: "hyperthyroid" },
                    { label: "Hormone Optimization", value: "hormone-optimization" },
                    { label: "Menopause", value: "menopause" },
                    { label: "Perimenopause", value: "perimenopause" },
                    { label: "Metabolic Recovery", value: "metabolic-recovery" },
                    { label: "🩷 My Perfect Pregnancy", value: "pregnancy-support" },
                  ] as const).map((opt) => {
                    const isLabDriven = labDrivenConditions.includes(opt.value);
                    const editableLabCardiac = opt.value === "cardiac" && isLabDriven && !physicianLocked;
                    const locked = isConditionLocked(opt.value) && !editableLabCardiac;
                    const isActive = specialtyConditions.includes(opt.value)
                      && !(editableLabCardiac && cardiacLabOffPending);
                    return (
                      <PillButton
                        key={opt.value}
                        active={isActive}
                        disabled={saving || (opt.value === "pregnancy-support" && !PREGNANCY_CUSTOMER_AVAILABLE)}
                          onClick={() => {
                          if (opt.value === "pregnancy-support" && !PREGNANCY_CUSTOMER_AVAILABLE) return;
                          if (locked) return;
                          if ((physicianOncologyLocked || (oncologyDevelopment && oncologySelection.readOnly)) && opt.value === "oncology-support") {
                            if (oncologyDevelopment) setOncologySymptomsOpen(true);
                            return;
                          }
                          if (oncologyDevelopment && opt.value === "oncology-support") {
                            setOncologySymptomsOpen(!specialtyConditions.includes(opt.value));
                          }
                            if (opt.value === "pregnancy-support") {
                              if (specialtyConditions.includes(opt.value)) {
                                setSpecialtyConditions((prev) => prev.filter((c) => c !== opt.value));
                              } else {
                                setShowPregnancySetupModal(true);
                              }
                              return;
                            }
                          if (editableLabCardiac) {
                            setCardiacLabOffPending((pending) => !pending);
                            return;
                          }
                          setSpecialtyConditions((prev) =>
                            prev.includes(opt.value) ? prev.filter(c => c !== opt.value) : [...prev, opt.value]
                          );
                        }}
                        className={locked ? "opacity-80 cursor-not-allowed" : ""}
                      >
                        {isLabDriven ? <span className="mr-1 text-[10px]">🔬</span> : null}{opt.value === "pregnancy-support" ? t("clinicalConditionLabels.pregnancy-support") : t(opt.label)}{opt.value === "pregnancy-support" && !PREGNANCY_PAGE_VISIBLE ? ` — ${t("Coming Soon (Clinical)")}` : ""}
                      </PillButton>
                    );
                  })}
                  {import.meta.env.DEV ? (
                    glp1Active && <p className="text-sm text-muted-foreground">{t("Earlier GLP-1 information is on your profile. It does not activate meal guidance by itself; current medication or care-team guidance needs review.")}</p>
                  ) : (
                    <PillButton active={glp1Active} onClick={() => setGlp1Active(prev => !prev)}>
                      {t("Existing meal-generation GLP-1 setting")}</PillButton>
                  )}
                  {/* Alpha-gal Syndrome — clinical allergy, handled separately from specialty conditions */}
                  <PillButton
                    data-testid="profile-alpha-gal"
                    active={specialtyConditions.includes("alpha-gal-syndrome")}
                    onClick={() => {
                      if (physicianLocked) return;
                      if (specialtyConditions.includes("alpha-gal-syndrome")) {
                        // Deactivate: remove from conditions.
                        // Profile data is intentionally preserved in local state + DB
                        // so it survives accidental unchecks and re-checks.
                        setSpecialtyConditions(prev => prev.filter(c => c !== "alpha-gal-syndrome"));
                      } else {
                        setSpecialtyConditions(prev => [...prev, "alpha-gal-syndrome"]);
                        // Always open modal when activating so user can verify/update details
                        setShowAlphaGalModal(true);
                      }
                    }}
                    className={physicianLocked ? "opacity-80 cursor-not-allowed" : ""}
                  >
                    {t("🩸 Alpha-gal Syndrome")}
                  </PillButton>
                  {(specialtyConditions.filter(c => !labDrivenConditions.includes(c)).length > 0 || (!import.meta.env.DEV && glp1Active)) && !physicianOncologyLocked && !physicianLocked && (
                    <PillButton
                      active={false}
                      onClick={() => {
                        setSpecialtyConditions(prev => prev.filter(c => labDrivenConditions.includes(c) ||
                          (!PREGNANCY_CUSTOMER_AVAILABLE && c === "pregnancy-support")));
                        if (!import.meta.env.DEV) setGlp1Active(false);
                      }}
                    >
                      {t("Clear All ×")}
                    </PillButton>
                  )}
                </div>
                {specialtyConditions.includes("pregnancy-support") && (
                  <div className="mt-3 rounded-xl border border-pink-500/40 bg-pink-950/20 p-3">
                    <div className="flex items-start gap-2">
                      <span className="text-pink-400 text-base mt-0.5">🩷</span>
                      <div>
                        <p className="text-pink-300 text-sm lg:text-xs font-semibold mb-1">{t("clinicalConditionLabels.pregnancy-support").replace("🩷 ", "")} — {PREGNANCY_PAGE_VISIBLE ? t("nutritionalGuidanceOnly") : t("Coming Soon (Clinical)")}</p>
                        <p className="text-white text-sm lg:text-xs leading-relaxed">
                          {t(PREGNANCY_PAGE_VISIBLE ? PREGNANCY_PAUSE_MESSAGE.replace("My Perfect Pregnancy — Coming Soon in Clinical. ", "") : PREGNANCY_PAUSE_MESSAGE)}
                        </p>
                      </div>
                    </div>
                  </div>
                )}
                {specialtyConditions.includes("thyroid-support") && (
                  <div className="mt-3 rounded-xl border border-teal-500/40 bg-teal-950/30 p-3 space-y-3">
                    <div className="flex items-start gap-2">
                      <span className="text-teal-400 text-base mt-0.5">🦋</span>
                      <div>
                        <p className="text-teal-300 text-xs font-semibold mb-1">{t("Thyroid Support — Nutritional Guidance Only")}</p>
                        <p className="text-white/70 text-xs leading-relaxed">
                          {t("This activates anti-inflammatory, selenium-focused meal guidance designed to complement thyroid wellness — including smart medication timing awareness if you take thyroid medication. This is not a medical diagnosis and is not a substitute for your doctor or endocrinologist's care. Always follow your healthcare provider's recommendations.")}
                        </p>
                      </div>
                    </div>
                    <div>
                      <label className="text-teal-300/80 text-xs font-medium block mb-1.5">
                        {t("My thyroid condition")} <span className="text-white/40 font-normal">{t("(optional — sharpens the protocol)")}</span>
                      </label>
                      <div className="flex flex-wrap gap-2">
                        {([
                          { label: "Hypothyroid", value: "hypothyroid" as const },
                          { label: "Hyperthyroid", value: "hyperthyroid" as const },
                          { label: "Hashimoto's", value: "hashimotos" as const },
                        ]).map((opt) => (
                          <PillButton
                            key={opt.value}
                            active={thyroidType === opt.value}
                            onClick={() => setThyroidType(prev => prev === opt.value ? null : opt.value)}
                          >
                            {t(opt.label)}
                          </PillButton>
                        ))}
                      </div>
                    </div>
                    <div>
                      <label className="text-teal-300/80 text-xs font-medium block mb-1">
                        {t("Thyroid Medication")} <span className="text-white/40 font-normal">{t("(optional)")}</span>
                      </label>
                      <input
                        type="text"
                        value={thyroidMedication}
                        onChange={(e) => setThyroidMedication(e.target.value)}
                        placeholder={t("e.g. Levothyroxine 50mcg")}
                        className="w-full bg-black/40 border border-teal-500/30 rounded-lg px-3 py-2 text-sm text-white placeholder:text-white/30 focus:outline-none focus:border-teal-400/60"
                      />
                      <p className="text-white/35 text-[10px] mt-1">{t("Helps the AI suggest appropriate meal timing around your medication schedule.")}</p>
                    </div>
                  </div>
                )}
                {specialtyConditions.includes("hormone-optimization") && (
                  <div className="mt-3 rounded-xl border border-orange-500/40 bg-orange-950/20 p-3">
                    <div className="flex items-start gap-2">
                      <span className="text-orange-400 text-base mt-0.5">⚡</span>
                      <div>
                        <p className="text-orange-300 text-xs font-semibold mb-1">{t("Hormone Optimization — Nutritional Guidance Only")}</p>
                        <p className="text-white/70 text-xs leading-relaxed">
                          {t("Activates hormone-supportive meal generation — healthy fats, zinc-rich proteins, minimal processed foods, no refined sugars or seed oils. This is not a medical protocol and is not a substitute for your doctor's care.")}
                        </p>
                      </div>
                    </div>
                  </div>
                )}
                {oncologyDevelopment && (specialtyConditions.includes("oncology-support") || (oncologySelection.readOnly && oncologySelection.enabled)) && (
                  <>
                    <OncologySymptomSummary profileValues={oncologySelection.profileValues} onReview={() => setOncologySymptomsOpen(true)}
                      readOnly={oncologySelection.readOnly} error={oncologySelection.error} />
                    <OncologySymptomDialog open={oncologySymptomsOpen} onOpenChange={setOncologySymptomsOpen}
                      profileValues={oncologySelection.profileValues} onFieldChange={oncologySelection.setProfileField}
                      readOnly={oncologySelection.readOnly} error={oncologySelection.error}
                      saveHint={t("Save your profile to save these choices.")} />
                  </>
                )}
                {specialtyConditions.includes("oncology-support") && !physicianOncologyActive && (
                  <div className="mt-3 rounded-xl border border-rose-500/40 bg-rose-950/30 p-3">
                    <div className="flex items-start gap-2">
                      <span className="text-rose-400 text-base mt-0.5">🎗️</span>
                      <div>
                        <p className="text-rose-300 text-xs font-semibold mb-1">{t("Important — Not a Medical Diagnosis")}</p>
                        <p className="text-white/70 text-xs leading-relaxed">
                          {t("Selecting this activates general nutritional guidance designed to support people going through cancer treatment — things like managing appetite, nausea, and energy needs. This is not a diagnosis, not a treatment plan, and not a substitute for your oncology team's medical care. Always follow your doctor's guidance first.")}
                        </p>
                      </div>
                    </div>
                  </div>
                )}
                {glp1Active && (
                  <div className="mt-3 rounded-xl border border-orange-500/40 bg-orange-950/20 p-3">
                    <div className="flex items-start gap-2">
                      <span className="text-orange-400 text-base mt-0.5">💉</span>
                      <div>
                        <p className="text-orange-300 text-xs font-semibold mb-1">{t("Existing GLP-1 meal-generation guidance")}</p>
                        <p className="text-white/70 text-xs leading-relaxed">
                          {t("This older profile setting currently affects meal generation, including alongside a Diabetic Builder. It does not prove current medication use. Your separate nutrition support choice below does not yet change today's meals. Follow your clinician's guidance where applicable.")}
                        </p>
                      </div>
                    </div>
                  </div>
                )}

                {/* Alpha-gal Syndrome sub-panel */}
                {specialtyConditions.includes("alpha-gal-syndrome") && (
                  <div className="mt-3 rounded-xl border border-red-900/40 bg-red-950/20 p-3">
                    <div className="flex items-start gap-2">
                      <span className="text-red-400 text-base mt-0.5">🩸</span>
                      <div className="flex-1 min-w-0">
                        <p className="text-red-300 text-xs font-semibold mb-1">{t("Alpha-gal Syndrome — Clinical Allergy Protocol")}</p>
                        <p className="text-white/70 text-xs leading-relaxed">
                          {t("Activates allergy-safe meal generation with mammalian meats (beef, pork, lamb), organ meats, and mammalian fats hard-blocked. Dairy and gelatin restrictions depend on your profile below. This is a clinical food allergy, not a dietary preference.")}
                        </p>
                      </div>
                    </div>
                    {alphaGalProfile?.profileComplete ? (
                      <div className="mt-3 flex items-center justify-between gap-2">
                        <div className="flex items-center flex-wrap gap-x-1.5 gap-y-0.5">
                          <span className="text-green-400 text-xs">✓</span>
                          <span className="text-green-300 text-xs font-medium">{t("Details saved")}</span>
                          <span className="text-white/30 text-xs">·</span>
                          <span className="text-white/50 text-xs">
                            {t("Dairy: {{status}}", { status: t(alphaGalProfile.dairyTolerance === "yes" ? "tolerated" : alphaGalProfile.dairyTolerance === "no" ? "avoided" : "verify") })}
                          </span>
                          <span className="text-white/30 text-xs">·</span>
                          <span className="text-white/50 text-xs">
                            {t("Gelatin: {{status}}", { status: t(alphaGalProfile.gelatinRestriction === "yes" ? "avoided" : alphaGalProfile.gelatinRestriction === "no" ? "no restriction" : "verify") })}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => setShowAlphaGalModal(true)}
                          className="text-red-400 text-xs font-medium hover:text-red-300 flex-shrink-0"
                        >
                          {t("Edit")}
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setShowAlphaGalModal(true)}
                        className="mt-3 flex items-center gap-1.5 text-amber-400 text-xs font-medium hover:text-amber-300"
                      >
                        <AlertTriangle className="w-3 h-3" />
                        {t("Details incomplete — tap to complete")}
                      </button>
                    )}
                  </div>
                )}
              </div>

              {ANTI_INFLAMMATORY_SUPPORT_ENABLED && user?.id && (
                <AntiInflammatorySupportControl key={user.id} userId={user.id} />
              )}

              <ConsumerHealthContextSection>
                {import.meta.env.DEV && user?.id ? (
                  <HealthContextControls
                    key={user.id}
                    userId={user.id}
                    profilePreferenceCard={PERSONAL_FOOD_SUPPORT_OVERLAYS_ENABLED ? antiInflammatoryPreferenceCard : undefined}
                    onPersonalAntiStatus={setAntiInflammatoryPersonalEnabled}
                  />
                ) : (
                  <section className="rounded-xl border border-amber-400/40 bg-amber-950/20 p-3 space-y-3" aria-label={t("Health and nutrition support settings")}>
                    <p className="text-amber-200 text-sm font-bold">{t("Health & Nutrition Support")}</p>
                    {PERSONAL_FOOD_SUPPORT_OVERLAYS_ENABLED && <div className="grid gap-3 sm:grid-cols-2">{antiInflammatoryPreferenceCard}</div>}
                  </section>
                )}
              </ConsumerHealthContextSection>

              <div className="rounded-xl border border-white/10 bg-black/30 p-3">
                <div className="flex items-center gap-2 mb-2">
                  <Shield className="h-4 w-4 text-white/60" />
                  <span className="text-white/80 font-semibold text-sm">{t("Manage Safety PIN")}</span>
                </div>
                <p className="text-white/60 text-xs mb-3">
                  {t("Your PIN protects your allergies and allows meal overrides.")}
                </p>
                <SafetyPinSettings />
              </div>

              {/* Cuisine Identity Section */}
              <div className="rounded-xl border border-orange-500/20 bg-orange-950/10 p-3">
                <div className="flex items-center gap-2 mb-3">
                  <span className="text-lg">🌍</span>
                  <span className="text-orange-200 font-semibold text-sm">{t("Cuisine Identity")}</span>
                </div>
                <p className="text-white/60 text-xs mb-4">
                  {t("Every feature honors your cuisine style — meals, pairings, and more. Works alongside your diet, not instead of it.")}
                </p>

                <div className="space-y-4">
                  <div className="flex flex-wrap gap-2">
                    {CUISINE_PILLS.map((cuisine) => (
                      <PillButton
                        key={cuisine}
                        data-testid={`profile-cuisine-${cuisine.toLowerCase()}`}
                        active={form.cuisinePreference === cuisine.toLowerCase()}
                        onClick={() => {
                          if (form.cuisinePreference === cuisine.toLowerCase()) {
                            setForm((p) => ({ ...p, cuisinePreference: null }));
                          } else {
                            setForm((p) => ({
                              ...p,
                              cuisinePreference: cuisine.toLowerCase(),
                              cuisineIntensity: p.cuisineIntensity || "balanced",
                            }));
                            setCustomCuisineInput("");
                          }
                        }}
                      >
                        {t(cuisine)}
                      </PillButton>
                    ))}
                    {form.cuisinePreference && !CUISINE_PILLS.map(c => c.toLowerCase()).includes(form.cuisinePreference.toLowerCase()) && (
                      <PillButton
                        data-testid="profile-cuisine-custom-active"
                        active
                        onClick={() => {
                          setForm((p) => ({ ...p, cuisinePreference: null }));
                          setCustomCuisineInput("");
                        }}
                      >
                        {profileCuisineLabel(t, form.cuisinePreference, CUISINE_PILLS)}
                      </PillButton>
                    )}
                    <PillButton
                      active={!!customCuisineInput || (!CUISINE_PILLS.map(c => c.toLowerCase()).includes(form.cuisinePreference || "") && !!form.cuisinePreference)}
                      onClick={() => {}}
                    >
                      {t("Something else…")}
                    </PillButton>
                  </div>

                  <input
                    type="text"
                    name="mpm-profile-cuisine"
                    autoComplete="off"
                    aria-invalid={isInvalidCuisinePreference(customCuisineInput)}
                    placeholder={t("e.g. Armenian, Ethiopian, Caribbean, Filipino…")}
                    value={customCuisineInput}
                    onChange={(e) => {
                      const nextVal = e.target.value;
                      setCustomCuisineInput(nextVal);
                      const trimmed = normalizeCuisinePreference(nextVal)?.toLowerCase() ?? null;
                      setForm((p) => ({
                        ...p,
                        cuisinePreference: trimmed,
                        cuisineIntensity: trimmed ? (p.cuisineIntensity || "balanced") : p.cuisineIntensity,
                      }));
                    }}
                    className="w-full bg-black/40 text-white border border-white/20 px-3 py-2 rounded-lg text-sm placeholder:text-white/40"
                  />

                  {form.cuisinePreference && (
                    <div className="space-y-2">
                      <label className="text-white/80 text-xs">{t("How strongly should we follow this style?")}</label>
                      <div className="flex flex-wrap gap-2">
                        {([
                          ["light", "Light Influence"],
                          ["balanced", "Balanced"],
                          ["authentic", "Authentic"],
                        ] as const).map(([value, label]) => (
                          <PillButton
                            key={value}
                            active={form.cuisineIntensity === value}
                            onClick={() => setForm((p) => ({ ...p, cuisineIntensity: value }))}
                          >
                            {t(label)}
                          </PillButton>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {/* Palate Preferences Section */}
              <div className="rounded-xl border border-amber-500/20 bg-amber-950/10 p-3">
                <div className="flex items-center gap-2 mb-3">
                  <span className="text-lg">🍽️</span>
                  <span className="text-amber-200 font-semibold text-sm">{t("Flavor Preferences")}</span>
                </div>
                <p className="text-white/60 text-xs mb-4">
                  {t("Adjust how your meals are seasoned without affecting nutrition.")}
                </p>

                <div className="space-y-4">
                  <div className="space-y-2">
                    <label className="text-white/80 text-xs flex items-center gap-1">
                      <span>🔥</span> {t("Heat Preference")}
                    </label>
                    <p className="text-white/40 text-xs">{t("Separate from flavor style — bold food doesn't have to mean spicy")}</p>
                    <div className="flex flex-wrap gap-2">
                      {(["none", "mild", "medium", "hot", "very-hot", "unsure"] as const).map((level) => (
                        <PillButton
                          key={level}
                          active={heatPreference === level}
                          onClick={() => setHeatPreference(level)}
                        >
                          {profileDisplayLabel(t, "heat", level)}
                        </PillButton>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-2">
                    <label className="text-white/80 text-xs flex items-center gap-1">
                      <span>🌶️</span> {t("Spice Tolerance")}
                    </label>
                    <div className="flex flex-wrap gap-2">
                      {(["none", "mild", "medium", "hot"] as const).map((level) => (
                        <PillButton
                          key={level}
                          active={form.palateSpiceTolerance === level}
                          onClick={() => setForm((p) => ({ ...p, palateSpiceTolerance: level }))}
                        >
                          {profileDisplayLabel(t, "spice", level)}
                        </PillButton>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-2">
                    <label className="text-white/80 text-xs flex items-center gap-1">
                      <span>🧂</span> {t("Seasoning Intensity")}
                    </label>
                    <div className="flex flex-wrap gap-2">
                      {(["light", "balanced", "bold"] as const).map((level) => (
                        <PillButton
                          key={level}
                          active={form.palateSeasoningIntensity === level}
                          onClick={() => setForm((p) => ({ ...p, palateSeasoningIntensity: level }))}
                        >
                          {profileDisplayLabel(t, "seasoning", level)}
                        </PillButton>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-2">
                    <label className="text-white/80 text-xs flex items-center gap-1">
                      <span>🌿</span> {t("Flavor Style")}
                    </label>
                    <div className="flex flex-wrap gap-2">
                      {(["classic", "herb", "savory", "bright"] as const).map((style) => (
                        <PillButton
                          key={style}
                          active={form.palateFlavorStyle === style}
                          onClick={() => setForm((p) => ({ ...p, palateFlavorStyle: style }))}
                        >
                          {profileDisplayLabel(t, "flavor", style)}
                        </PillButton>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-2">
                    <label className="text-white/80 text-xs flex items-center gap-1">
                      <span>🍯</span> {t("Sweetener Preference")}
                    </label>
                    <div className="flex flex-wrap gap-2">
                      {([
                        ["regular_sugar", "Regular Sugar"],
                        ["honey", "Honey"],
                        ["stevia", "Stevia"],
                        ["monk_fruit", "Monk Fruit"],
                        ["equal", "Equal"],
                        ["splenda", "Splenda"],
                        ["avoid_sweeteners", "Avoid Sweeteners"],
                      ] as const).map(([value, label]) => (
                        <PillButton
                          key={value}
                          data-testid={`profile-sweetener-${value}`}
                          active={sweetenerPreferences.includes(value as SweetenerPreference)}
                          onClick={() =>
                            setSweetenerPreferences((prev) =>
                              prev.includes(value as SweetenerPreference)
                                ? prev.filter((v) => v !== value)
                                : [...prev, value as SweetenerPreference]
                            )
                          }
                        >
                          {t(label)}
                        </PillButton>
                      ))}
                    </div>
                  </div>
                </div>
              </div>

              {glycemicEligible && <section aria-label={t("Glucose-Based Carb Choices")}>
                <h3 className="text-white font-semibold">{t("Glucose-Based Carb Choices")}</h3>
                <p className="text-white/70 text-xs mb-3">{t("Your glucose-based carb choices help MPM decide which fruits and carb sources to prioritize when building meals for diabetic support.")}</p>
                {glycemicLoading && <p role="status" className="text-white/70 text-xs">{t("Loading glucose preferences…")}</p>}
                {glycemicUnavailable && <p role="alert" className="text-amber-200 text-xs">{t("Glucose preferences could not be loaded. Reload before changing them. Your saved choices are unchanged.")}</p>}
                <fieldset disabled={glycemicLoading || glycemicUnavailable}>
            <div className="space-y-4">
              <div className="rounded-xl border border-white/10 bg-white/5 p-3">
                <p className="text-white/70 text-xs">{t("Choose what you prefer to eat when your blood sugar is low, in range, or elevated. MPM will use these choices automatically during meal generation.")}</p>
              </div>

              <div className="rounded-xl border border-blue-500/30 bg-blue-950/20 p-3">
                <div className="flex items-center justify-between mb-1">
                  <div>
                    <p className="text-blue-300 text-sm font-semibold flex items-center gap-2">
                      <span className="text-lg">🔵</span> {t("Low Glucose Range")}
                    </p>
                    <p className="text-blue-200/50 text-xs">{t("What helps you recover when blood sugar is low")}</p>
                  </div>
                  <PillButton
                    active={LOW_RANGE_OPTIONS.every((f) => lowRangeCarbs.includes(f))}
                    onClick={() => {
                      setGlycemicDirty(true);
                      const allSelected = LOW_RANGE_OPTIONS.every((f) => lowRangeCarbs.includes(f));
                      setLowRangeCarbs((prev) =>
                        allSelected
                          ? prev.filter((f) => !LOW_RANGE_OPTIONS.includes(f))
                          : [...new Set([...prev, ...LOW_RANGE_OPTIONS])]
                      );
                    }}
                  >
                    {t(LOW_RANGE_OPTIONS.every((f) => lowRangeCarbs.includes(f)) ? "Clear All" : "Select All")}
                  </PillButton>
                </div>
                <div className="flex flex-wrap gap-2 mt-2">
                  {LOW_RANGE_OPTIONS.map((food) => (
                    <PillButton
                      key={food}
                      active={lowRangeCarbs.includes(food)}
                      onClick={() => {
                        setGlycemicDirty(true);
                        setLowRangeCarbs((prev) =>
                          prev.includes(food) ? prev.filter((f) => f !== food) : [...prev, food]
                        );
                      }}
                    >
                      {t(food)}
                    </PillButton>
                  ))}
                </div>
              </div>

              <div className="rounded-xl border border-green-500/30 bg-green-950/20 p-3">
                <div className="flex items-center justify-between mb-1">
                  <div>
                    <p className="text-green-300 text-sm font-semibold flex items-center gap-2">
                      <span className="text-lg">🟢</span> {t("In-Range Glucose")}
                    </p>
                    <p className="text-green-200/50 text-xs">{t("Balanced carbs for stable blood sugar")}</p>
                  </div>
                  <PillButton
                    active={MID_RANGE_OPTIONS.every((f) => midRangeCarbs.includes(f))}
                    onClick={() => {
                      setGlycemicDirty(true);
                      const allSelected = MID_RANGE_OPTIONS.every((f) => midRangeCarbs.includes(f));
                      setMidRangeCarbs((prev) =>
                        allSelected
                          ? prev.filter((f) => !MID_RANGE_OPTIONS.includes(f))
                          : [...new Set([...prev, ...MID_RANGE_OPTIONS])]
                      );
                    }}
                  >
                    {t(MID_RANGE_OPTIONS.every((f) => midRangeCarbs.includes(f)) ? "Clear All" : "Select All")}
                  </PillButton>
                </div>
                <div className="flex flex-wrap gap-2 mt-2">
                  {MID_RANGE_OPTIONS.map((food) => (
                    <PillButton
                      key={food}
                      active={midRangeCarbs.includes(food)}
                      onClick={() => {
                        setGlycemicDirty(true);
                        setMidRangeCarbs((prev) =>
                          prev.includes(food)
                            ? prev.filter((f) => f !== food)
                            : [...prev, food]
                        );
                      }}
                    >
                      {t(food)}
                    </PillButton>
                  ))}
                </div>
              </div>

              <div className="rounded-xl border border-orange-500/30 bg-orange-950/20 p-3">
                <div className="flex items-center justify-between mb-1">
                  <div>
                    <p className="text-orange-300 text-sm font-semibold flex items-center gap-2">
                      <span className="text-lg">🟠</span> {t("High Glucose Range")}
                    </p>
                    <p className="text-orange-200/50 text-xs">{t("Lower-carb choices when blood sugar is elevated")}</p>
                  </div>
                  <PillButton
                    active={HIGH_RANGE_OPTIONS.every((f) => highRangeCarbs.includes(f))}
                    onClick={() => {
                      setGlycemicDirty(true);
                      const allSelected = HIGH_RANGE_OPTIONS.every((f) => highRangeCarbs.includes(f));
                      setHighRangeCarbs((prev) =>
                        allSelected
                          ? prev.filter((f) => !HIGH_RANGE_OPTIONS.includes(f))
                          : [...new Set([...prev, ...HIGH_RANGE_OPTIONS])]
                      );
                    }}
                  >
                    {t(HIGH_RANGE_OPTIONS.every((f) => highRangeCarbs.includes(f)) ? "Clear All" : "Select All")}
                  </PillButton>
                </div>
                <div className="flex flex-wrap gap-2 mt-2">
                  {HIGH_RANGE_OPTIONS.map((food) => (
                    <PillButton
                      key={food}
                      active={highRangeCarbs.includes(food)}
                      onClick={() => {
                        setGlycemicDirty(true);
                        setHighRangeCarbs((prev) =>
                          prev.includes(food)
                            ? prev.filter((f) => f !== food)
                            : [...prev, food]
                        );
                      }}
                    >
                      {t(food)}
                    </PillButton>
                  ))}
                </div>
              </div>

            </div>
                </fieldset>
              </section>}
              <div className="space-y-2 pt-3">
                <Button
                  className="w-full bg-zinc-700 text-white"
                  disabled={saving || glycemicSaving}
                  onClick={handleSave}
                >
                  {(saving || glycemicSaving) ? t("saving") : t("saveExit")}
                </Button>
                <div className="flex gap-2">
                  <Button
                    variant="outline"
                    className="flex-1 bg-black text-white"
                    onClick={() => setStep(previousProfileStep(step))}
                  >
                    <BackNavigationLabel />
                  </Button>
                  <Button
                    className="flex-1 bg-lime-600 text-white"
                    disabled={!canContinueStep3 || glycemicSaving}
                    onClick={() => setStep(nextProfileStep(step))}
                  >
                    {t("Continue")}
                  </Button>
                </div>
              </div>
            </div>
          </StepShell>
        )}

        {step === PROFILE_WIZARD_STEPS[PROFILE_WIZARD_STEPS.length - 1].id && (
          <StepShell
            title={t("Review & Save")}
            subtitle={t("Double-check your info. Save when ready.")}
          >
            <div className="rounded-xl border border-white/10 bg-black/30 p-3 space-y-3">
              <MeasurementPreferencesControls value={localMeasurementSystem} country={localCountryCode}
                onChange={setLocalMeasurementSystem} onCountryChange={setLocalCountryCode} disabled={saving} />
            </div>
            <div className="space-y-3">
              <div className="rounded-xl border border-white/10 bg-black/30 p-3 space-y-1">
                <div className="flex items-center gap-2 text-white">
                  <User className="h-4 w-4 text-lime-400" />
                  <span className="text-sm font-semibold">{t("Summary")}</span>
                </div>
                <p className="text-white/80 text-xs">
                  {t("Name")}: {form.firstName || "—"} {form.lastName || ""}
                </p>
                {form.nickname?.trim() && (
                  <p className="text-white/80 text-xs">
                    {t("Preferred Name")}: {form.nickname}
                  </p>
                )}
                <p className="text-white/80 text-xs">
                  {t("Goal")}: {form.fitnessGoal ? t(GOAL_LABELS[form.fitnessGoal]) : "—"}
                </p>
                <p className="text-white/80 text-xs">
                  {t("Activity")}:{" "}
                  {form.activityLevel
                    ? t(ACTIVITY_LABELS[form.activityLevel])
                    : "—"}
                </p>
                <p className="text-white/80 text-xs">
                  {t("Personal Goal")}:{" "}
                  {goalType
                    ? `${t(goalType === "lose" ? "🔥 Lose Weight" : goalType === "gain" ? "💪 Gain Muscle" : "⚖️ Maintain Weight")}${goalTarget.trim() ? ` — ${goalTarget.trim()}` : ""}${goalTimelineWeeks ? t(" in {{duration}}", { duration: goalTimelineWeeks >= 52 ? t("1 year") : goalTimelineWeeks >= 26 ? t("6 months") : t("{{count}} weeks", { count: goalTimelineWeeks }) }) : ""}`
                    : t("Not set")}
                </p>
                <p className="text-white/80 text-xs">
                  {t("Restrictions")}:{" "}
                  {dietaryStyle === "none" || !dietaryStyle
                    ? t("None")
                    : dietaryStyle === "custom"
                      ? customDietInput.trim() || t("Custom")
                      : t(DIET_OPTIONS.find((o) => o.value === dietaryStyle)?.label || dietaryStyle)}
                </p>
                <p className="text-white/80 text-xs">
                  {t("Allergies")}: {allergiesText.trim() || t("None")}
                </p>
                <p className="text-white/80 text-xs">
                  {t("Foods to Avoid")}: {avoidedFoods.length > 0 ? avoidedFoods.map(food => profileDisplayLabel(t, "avoidedFood", food)).join(", ") : t("None")}
                </p>
                <p className="text-white/80 text-xs">
                  {t("Flavor")}: {t("Spice: {{spice}}; seasoning: {{seasoning}}; style: {{style}}", { spice: profileDisplayLabel(t, "spice", form.palateSpiceTolerance), seasoning: profileDisplayLabel(t, "seasoning", form.palateSeasoningIntensity), style: profileDisplayLabel(t, "flavor", form.palateFlavorStyle) })}
                </p>
                <p className="text-white/80 text-xs">
                  {t("Sweeteners")}: {sweetenerPreferences.length > 0 ? sweetenerPreferences.map(value => profileDisplayLabel(t, "sweetener", value)).join(", ") : t("None selected")}
                </p>
                {glycemicEligible && (
                  <p className="text-white/80 text-xs">
                    {t("Glucose Carb Choices")}: {[...new Set([...lowRangeCarbs, ...midRangeCarbs, ...highRangeCarbs])].length > 0 ? t("{{count}} foods selected across ranges", { count: [...new Set([...lowRangeCarbs, ...midRangeCarbs, ...highRangeCarbs])].length }) : t("None selected")}
                  </p>
                )}
                <p className="text-white/80 text-xs">
                  {t("Heat Preference")}: {profileDisplayLabel(t, "heat", heatPreference)}
                </p>
                <p className="text-white/80 text-xs">
                  {t("Cuisine Identity")}: {form.cuisinePreference ? `${profileCuisineLabel(t, form.cuisinePreference, CUISINE_PILLS)} — ${profileDisplayLabel(t, "cuisineIntensity", form.cuisineIntensity || "balanced")}` : t("Not set")}
                </p>
                <p className="text-white/80 text-xs">
                  {t("Special Protocol")}: {specialtyConditions.length === 0 ? t("None") : specialtyConditions.map(value => profileDisplayLabel(t, "protocol", value)).join(", ")}
                </p>
              </div>

              <div className="flex gap-2 pt-3">
                <Button
                  variant="outline"
                  className="flex-1 bg-black text-white"
                  onClick={() => setStep(previousProfileStep(step))}
                  disabled={saving}
                >
                  <BackNavigationLabel />
                </Button>
                <Button
                  className="flex-1 bg-lime-600 text-white"
                  onClick={handleSave}
                  disabled={saving}
                >
                  {saving ? (
                    t("saving")
                  ) : (
                    <span className="inline-flex items-center gap-2">
                      <CheckCircle2 className="h-4 w-4" />
                      {t("saveChanges")}
                    </span>
                  )}
                </Button>
              </div>
            </div>
          </StepShell>
        )}
      </div>
      
      {showPinModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm">
          <div className="bg-zinc-900 border border-white/20 rounded-2xl p-6 w-[90%] max-w-sm mx-4">
            <div className="flex items-center gap-2 mb-4">
              <Shield className="h-5 w-5 text-amber-400" />
              <h3 className="text-white font-semibold">{t("Unlock Allergies")}</h3>
            </div>
            <p className="text-white/70 text-sm mb-4">
              {t("Enter your 4-digit Safety PIN to edit your allergies.")}
            </p>
            
            <Input
              type="password"
              inputMode="numeric"
              maxLength={4}
              value={pinInput}
              onChange={(e) => {
                setPinInput(e.target.value.replace(/\D/g, ""));
                setPinError("");
              }}
              placeholder="• • • •"
              className="text-center text-2xl tracking-[0.5em] bg-black/40 border-white/20 text-white mb-2"
              autoFocus
            />
            
            {pinError && (
              <p className="text-red-400 text-xs mb-3 text-center">{pinError}</p>
            )}
            
            <div className="flex gap-2 mt-4">
              <Button
                variant="outline"
                className="flex-1 bg-black/40 border-white/20 text-white"
                onClick={() => {
                  setShowPinModal(false);
                  setPinInput("");
                  setPinError("");
                }}
              >
                {t("Cancel")}
              </Button>
              <Button
                className="flex-1 bg-amber-600 text-white hover:bg-amber-500"
                onClick={verifyPinForAllergies}
                disabled={pinInput.length !== 4}
              >
                {t("Unlock")}
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Alpha-gal Profile Modal — shared with onboarding */}
      <AlphaGalProfileModal
        open={showAlphaGalModal}
        draft={alphaGalDraft}
        onChange={setAlphaGalDraft}
        onSave={(profile) => setAlphaGalProfile(profile)}
        onClose={() => setShowAlphaGalModal(false)}
        isUpdate={!!alphaGalProfile?.profileComplete}
      />
      <PregnancySupportSetupModal
        open={showPregnancySetupModal}
        onOpenChange={setShowPregnancySetupModal}
        onSaved={({ stage }) => {
          setPregnancyPersistedActive(!!stage);
          setSpecialtyConditions((prev) =>
            stage
              ? prev.includes("pregnancy-support") ? prev : [...prev, "pregnancy-support"]
              : prev.filter((condition) => condition !== "pregnancy-support")
          );
        }}
      />
    </div>
  );
}
