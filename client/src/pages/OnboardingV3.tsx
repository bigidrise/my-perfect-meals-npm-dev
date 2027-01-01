import {
  isInvalidCuisinePreference,
  normalizeCuisinePreference,
} from "@shared/cuisinePreference";
import { PREGNANCY_CUSTOMER_AVAILABLE, PREGNANCY_PAUSE_MESSAGE } from "@shared/pregnancyAvailability";
import { PREGNANCY_PAGE_VISIBLE } from "@shared/familyFeatureVisibility";
import "@/styles/entry-readability.css";
import { entryReadabilityClassName } from "@/styles/entryReadabilityGate";
import { useState, useEffect, useRef } from "react";
import { PERSONAL_FOOD_SUPPORT_OVERLAYS_ENABLED } from "@shared/personalFoodSupportFreeze";
import { useLocation } from "wouter";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import { ArrowRight, ArrowLeft, Shield, Eye, EyeOff, Check } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { useHousehold } from "@/contexts/HouseholdContext";
import { IS_DEVELOPMENT } from "@/lib/developmentAuthRoutes";
import { GUIDED_SETUP_ENABLED } from "@/lib/guidedJourney/rollout";
import { beginWorkflowSave, personalWorkflowSaveEnabled } from "@/lib/guidedJourney/workflow";
import { GuidedWorkflowNextStep } from "@/components/guided/GuidedWorkflowNextStep";
import {
  getOnboardingPrimaryButtonClassName,
  isOnboardingNextStepReady,
} from "@/lib/onboardingStepValidation";
import { OnboardingWelcome } from "@/components/guided/OnboardingWelcome";
import { onboardingWelcomeEligible } from "@/lib/onboardingWelcomeEligibility";
import { useConsumerOncologySelection } from "@/components/OncologySymptomSelector";
import { OncologySymptomDialog, OncologySymptomSummary } from "@/components/OncologySymptomDialog";
import { oncologyDevelopmentReviewEnabled } from "@/lib/oncologyDevelopmentGate";
import { getAuthHeaders, getCurrentUser } from "@/lib/auth";
import { measurementPreference, type MeasurementPreference } from "@shared/units";
import { saveMeasurementPreferences } from "@/lib/measurementPreferences";
import { consumePostOnboardingReturnTo } from "@/lib/safeReturnTo";
import { MeasurementPreferencesControls } from "@/components/profile/MeasurementPreferencesControls";
import { useTranslation as useMeasurementTranslation, Trans } from "react-i18next";
import { apiUrl } from "@/lib/resolveApiBase";
import { useToast } from "@/hooks/use-toast";
import { PillButton } from "@/components/ui/pill-button";
import { HealthContextControls } from "@/components/profile/HealthContextControls";
import { ConsumerHealthContextSection } from "@/components/profile/ConsumerHealthContextSection";
import { persistOnboardingHealthInformation } from "@/lib/onboardingHealthPersistence";
import { resolveOncologyActivation } from "@shared/oncologyActivation";
import { captureException } from "@/lib/sentry";
import { useConsumerCopy as useTranslation } from "@/i18n/useConsumerCopy";
import { computeTrialDays } from "@shared/trialDays";
import { NutritionPrioritiesSelector } from "@/components/NutritionPrioritiesSelector";
import { useAdultNutritionPriorities } from "@/hooks/useNutritionPriorities";
import { readOnboardingResumeStep, writeOnboardingResumeStep, clearOnboardingResume } from "@/lib/onboardingResume";

// Paused per founder request until dedicated trainer support is staffed;
// flip to true to restore the 11-step flow with treatment-related nutrition support.
const SHOW_ONCOLOGY_ONBOARDING_STEP = false;
const ACTIVE_STEPS = SHOW_ONCOLOGY_ONBOARDING_STEP
  ? ([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11] as const)
  : ([1, 2, 3, 5, 6, 7, 8, 9, 10, 11] as const);
const RESUME_FLOW_VERSION = SHOW_ONCOLOGY_ONBOARDING_STEP
  ? "nutrition-priorities-v1"
  : "nutrition-priorities-v2";

const TOTAL_STEPS = ACTIVE_STEPS.length;
const RESUME_FLOW = { flowVersion: RESUME_FLOW_VERSION, totalSteps: TOTAL_STEPS };

const CUISINE_OPTIONS = [
  "American", "Soul Food", "Mexican", "Italian", "Indian", "Chinese",
  "Japanese", "Mediterranean", "Thai", "Korean", "Middle Eastern",
];

const PRESET_CUISINES_LOWER = CUISINE_OPTIONS.map(c => c.toLowerCase());

const GOAL_OPTIONS = [
  { label: "Lose Weight", value: "lose", emoji: "🔥" },
  { label: "Maintain Weight", value: "maintain", emoji: "⚖️" },
  { label: "Gain Muscle", value: "gain", emoji: "💪" },
];

const TIMELINE_OPTIONS = [
  { label: "4 weeks", value: 4 },
  { label: "8 weeks", value: 8 },
  { label: "12 weeks", value: 12 },
  { label: "16 weeks", value: 16 },
  { label: "6 months", value: 26 },
  { label: "1 year", value: 52 },
];

const ALLERGY_OPTIONS = [
  "Peanuts", "Tree Nuts", "Dairy", "Lactose Intolerance", "Eggs",
  "Wheat/Gluten", "Soy", "Fish", "Shellfish", "Sesame",
  "Corn", "Nightshades", "Garlic", "Onions", "Artificial Sweeteners",
];

const MEDICAL_CONDITIONS = [
  { label: "Type 1 Diabetes", value: "diabetes-type1" },
  { label: "Type 2 Diabetes", value: "diabetes-type2" },
  { label: "Prediabetes", value: "prediabetes" },
  { label: "Metabolic Medication", value: "glp1" },
  { label: "Crohn's Disease", value: "crohns" },
  { label: "Ulcerative Colitis", value: "ulcerative-colitis" },
  { label: "Irritable Bowel Syndrome (IBS)", value: "ibs" },
  { label: "Celiac Disease", value: "celiac" },
  { label: "Rheumatoid Arthritis", value: "rheumatoid-arthritis" },
  { label: "Psoriasis", value: "psoriasis" },
  { label: "Lupus", value: "lupus" },
  { label: "Hypertension", value: "hypertension" },
  { label: "High Cholesterol", value: "high-cholesterol" },
  { label: "PCOS", value: "pcos" },
  { label: "Anti-Inflammatory Focus", value: "anti-inflammatory" },
  { label: "None", value: "none" },
];

const FLAVOR_OPTIONS = [
  { label: "Bold & Flavorful", value: "bold-spicy" },
  { label: "Comfort Style", value: "comfort" },
  { label: "Mediterranean", value: "mediterranean" },
  { label: "Balanced", value: "balanced" },
  { label: "Not sure", value: "unsure" },
];

const HEAT_OPTIONS = [
  { label: "No Heat", value: "none", description: "I want flavor, not spice" },
  { label: "Mild", value: "mild", description: "A little kick is okay" },
  { label: "Medium", value: "medium", description: "I like noticeable heat" },
  { label: "Hot", value: "hot", description: "I enjoy spicy food regularly" },
  { label: "Very Hot", value: "very-hot", description: "Bring the fire" },
  { label: "Not Sure", value: "unsure", description: "Surprise me" },
];

const SWEETENER_OPTIONS = [
  { label: "Regular Sugar", value: "regular_sugar" },
  { label: "Honey / Natural Sugar", value: "honey" },
  { label: "Stevia", value: "stevia" },
  { label: "Monk Fruit", value: "monk_fruit" },
  { label: "Equal (Aspartame)", value: "equal" },
  { label: "Splenda (Sucralose)", value: "splenda" },
  { label: "Avoid Sweeteners", value: "avoid_sweeteners" }
];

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

const BUILDER_OPTIONS = [
  { id: "general_nutrition", name: "General Nutrition Builder", description: "Balanced, healthy meals for everyday life" },
  { id: "diabetic", name: "Diabetes Support", description: "Blood-sugar awareness and stability" },
  { id: "glp1", name: "Metabolic Med Support", description: "For users on metabolic medications" },
  { id: "anti_inflammatory", name: "Anti-Inflammatory", description: "Support long-term inflammation management" },
];

function getRecommendedBuilder(conditions: string[]): string {
  if (
    conditions.includes("diabetes-type1") ||
    conditions.includes("diabetes-type2") ||
    conditions.includes("prediabetes")
  ) return "diabetic";
  if (conditions.includes("glp1")) return "glp1";
  if (
    conditions.includes("anti-inflammatory") ||
    conditions.includes("crohns") ||
    conditions.includes("ulcerative-colitis") ||
    conditions.includes("ibs") ||
    conditions.includes("rheumatoid-arthritis") ||
    conditions.includes("psoriasis") ||
    conditions.includes("lupus")
  ) return "anti_inflammatory";
  return "general_nutrition";
}

export default function OnboardingV3() {
  const { user } = useAuth();
  // An account change must not retain the prior person's step or form state.
  return <AccountOnboardingV3 key={user?.id ?? "awaiting-account"} />;
}

function AccountOnboardingV3() {
  const [, setLocation] = useLocation();
  const { refreshUser, user, loading } = useAuth();
  const { activeProfileId: guidedHouseholdProfileId } = useHousehold();
  const welcomeExperiment = onboardingWelcomeEligible(IS_DEVELOPMENT, loading, user);
  const oncologySelection = useConsumerOncologySelection(user?.oncologySupportContext, user?.id);
  const oncologyDevelopment = oncologyDevelopmentReviewEnabled();
  const [oncologySymptomsOpen, setOncologySymptomsOpen] = useState(false);
  const { toast } = useToast();
  const { t, i18n } = useTranslation("onboarding");
  const { t: measurementT } = useMeasurementTranslation("measurementPreferences");
  const { t: profileT } = useMeasurementTranslation("editProfile");

  const [step, setStep] = useState(1);
  const [saving, setSaving] = useState(false);
  const [showTrialModal, setShowTrialModal] = useState(false);
  const [trialEndsAt, setTrialEndsAt] = useState<string | null>(null);
  const [trialStartedAtFromResponse, setTrialStartedAtFromResponse] = useState<string | null>(null);
  const restoredRef = useRef(false);

  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [allergies, setAllergies] = useState<string[]>([]);
  const [customAllergyInput, setCustomAllergyInput] = useState("");
  const [avoidedFoods, setAvoidedFoods] = useState<string[]>([]);
  const [avoidedFoodInput, setAvoidedFoodInput] = useState("");
  const [medicalConditions, setMedicalConditions] = useState<string[]>([]);
  const [currentGlp1Use, setCurrentGlp1Use] = useState<boolean | undefined>(undefined);
  const [customConditionInput, setCustomConditionInput] = useState("");
  const [flavorPreference, setFlavorPreference] = useState("");
  const [heatPreference, setHeatPreference] = useState("");
  const [sweetenerPreferences, setSweetenerPreferences] = useState<string[]>([]);
  const [goalType, setGoalType] = useState<"lose" | "maintain" | "gain" | "">("");
  const [goalTarget, setGoalTarget] = useState("");
  const [goalTimelineWeeks, setGoalTimelineWeeks] = useState<number | null>(null);
  const [selectedBuilder, setSelectedBuilder] = useState("");
  const [cuisinePreference, setCuisinePreference] = useState("");
  const [cuisineIntensity, setCuisineIntensity] = useState<"light" | "balanced" | "authentic">("balanced");
  const [customCuisineInput, setCustomCuisineInput] = useState("");
  const [pin, setPin] = useState("");
  const [confirmPin, setConfirmPin] = useState("");
  const [showPin, setShowPin] = useState(false);
  const [pinError, setPinError] = useState("");
  const [oncologyIntroAnswer, setOncologyIntroAnswer] = useState<"yes" | "skip" | null>(null);
  const [oncologySupportIntentChoice, setOncologySupportIntentChoice] = useState<"own_provider" | "request_support" | "self_directed" | null>(null);
  const [specialtyConditions, setSpecialtyConditions] = useState<string[]>([]);
  const [supportStatus, setSupportStatus] = useState<"loading" | "ready" | "saving" | "error">("loading");
  const [thyroidType, setThyroidType] = useState<"hypothyroid" | "hyperthyroid" | "hashimotos" | null>(null);
  const [dietaryStyle, setDietaryStyle] = useState("");
  const [customDietInput, setCustomDietInput] = useState("");
  const [countryCode, setCountryCode] = useState<string>("US");
  const [measurementSystem, setMeasurementSystem] = useState<MeasurementPreference>("auto");
  const nutritionPriorities = useAdultNutritionPriorities(user?.id);

  const activeCaseStep = ACTIVE_STEPS[step - 1] ?? 1;
  const progress = (step / TOTAL_STEPS) * 100;

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: "instant" });
    document.documentElement.scrollTop = 0;
    document.body.scrollTop = 0;
  }, [step]);

  useEffect(() => {
    const rec = getRecommendedBuilder(medicalConditions);
    if (!selectedBuilder) setSelectedBuilder(rec);
  }, [medicalConditions]);

  // Persist current step so we can resume after refresh / app close
  useEffect(() => {
    if (!restoredRef.current || !user?.id) return;
    writeOnboardingResumeStep(localStorage, user.id, step, RESUME_FLOW);
  }, [step]);

  // On mount: restore step position and pre-populate fields from already-saved profile
  useEffect(() => {
    if (restoredRef.current || !user?.id) return;
    restoredRef.current = true;

    setStep(readOnboardingResumeStep(localStorage, user.id, RESUME_FLOW));

    if (user.firstName) setFirstName(user.firstName);
    if (user.lastName) setLastName(user.lastName);
    if (user.allergies?.length) setAllergies(user.allergies);
    if (user.avoidedFoods?.length) setAvoidedFoods(user.avoidedFoods);
    if (user.medicalConditions?.length) setMedicalConditions(user.medicalConditions);
    const restoredConditions: string[] =
      (user as any).specialtyConditions?.length
        ? (user as any).specialtyConditions
        : user.specialtyCondition ? [user.specialtyCondition] : [];
    const restoredOncology = resolveOncologyActivation(user);
    setSpecialtyConditions(restoredOncology.active
      ? [...new Set([...restoredConditions, "oncology-support"])]
      : restoredConditions.filter(condition => condition !== "oncology-support"));
    if (user.oncologySupportIntent) {
      setOncologyIntroAnswer("yes");
      setOncologySupportIntentChoice(user.oncologySupportIntent);
    }
    if (user.dietaryRestrictions?.length) {
      const firstVal = user.dietaryRestrictions[0];
      const preset = DIET_OPTIONS.find((o) => o.value === firstVal);
      if (preset) {
        setDietaryStyle(firstVal);
      } else if (firstVal) {
        setDietaryStyle("custom");
        setCustomDietInput(firstVal);
      }
    }
    if (user.goalType) setGoalType(user.goalType);
    if (user.goalTarget) setGoalTarget(user.goalTarget);
    if (user.goalTimelineWeeks) setGoalTimelineWeeks(user.goalTimelineWeeks);
    if (user.flavorPreference) setFlavorPreference(user.flavorPreference);
    if (user.heatPreference) setHeatPreference(user.heatPreference);
    if (user.sweetenerPreferences?.length) {
      // Normalize legacy values stored before vocabulary was standardized
      const normalizeSweetener = (v: string) =>
        v === "sugar" ? "regular_sugar" : v === "avoid" ? "avoid_sweeteners" : v === "monk-fruit" ? "monk_fruit" : v;
      setSweetenerPreferences(user.sweetenerPreferences.map(normalizeSweetener));
    }
    if (user.cuisinePreference) {
      const normalizedCuisine = normalizeCuisinePreference(user.cuisinePreference)?.toLowerCase() ?? "";
      setCuisinePreference(normalizedCuisine);
      if (!PRESET_CUISINES_LOWER.includes(normalizedCuisine)) {
        const displayCuisine = normalizedCuisine.replace(/\b\w/g, (c) => c.toUpperCase());
        setCustomCuisineInput(displayCuisine);
      }
    }
    if ((user as any).cuisineIntensity) {
      setCuisineIntensity((user as any).cuisineIntensity);
    }
    if (user.preferredBuilder) setSelectedBuilder(user.preferredBuilder);
    setMeasurementSystem(measurementPreference(user.measurementSystem));
    if ((user as any).countryCode) setCountryCode((user as any).countryCode);
  }, [user]);

  /** Fetch with a 15-second timeout to surface hung requests as a clear error */
  const fetchWithTimeout = async (url: string, options: RequestInit, timeoutMs = 15000): Promise<Response> => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      return await fetch(url, { ...options, signal: controller.signal });
    } catch (err: any) {
      if (err?.name === "AbortError") throw new Error("Request timed out after 15 seconds. Check your connection and try again.");
      throw err;
    } finally {
      clearTimeout(timer);
    }
  };

  /** Returns a human-readable message from a non-ok profile response */
  const parseProfileError = async (res: Response, step: string): Promise<string> => {
    let body: any = {};
    try { body = await res.json(); } catch { /* ignore parse errors */ }
    const code = body?.code || "";
    const serverMsg = body?.error || "";
    console.error(`[onboarding] saveProfile failed — step: ${step}, status: ${res.status}, code: ${code}, server: ${serverMsg}`);
    if (res.status === 401) return "Your session expired. Please sign out and sign back in to continue.";
    if (res.status === 403) return serverMsg || t("Action not permitted at this step.");
    if (res.status === 400) return serverMsg || "Some profile data was invalid. Please review your entries.";
    return t("Something went wrong saving your profile (step: {{step}}). Please try again.", { step });
  };

  const saveProfile = async (fields: Record<string, unknown>, step: string) => {
    const res = await fetchWithTimeout(
      apiUrl("/api/users/profile"),
      {
        method: "PUT",
        headers: { "Content-Type": "application/json", ...getAuthHeaders() },
        body: JSON.stringify({ ...fields, fromOnboarding: true, _step: step }),
      }
    );
    if (!res.ok) {
      const msg = await parseProfileError(res, step);
      throw new Error(msg);
    }
  };

  const handleAllergyToggle = (item: string) => {
    if (item === "None") {
      setAllergies(allergies.includes("None") ? [] : ["None"]);
    } else {
      setAllergies((prev) => {
        const without = prev.filter((a) => a !== "None");
        return without.includes(item) ? without.filter((a) => a !== item) : [...without, item];
      });
    }
  };

  const handleAddCustomAllergy = () => {
    const trimmed = customAllergyInput.trim();
    if (trimmed && !allergies.includes(trimmed)) {
      setAllergies((prev) => [...prev.filter((a) => a !== "None"), trimmed]);
      setCustomAllergyInput("");
    }
  };

  const toggleSweetener = (value: string) => {
    setSweetenerPreferences(prev =>
      prev.includes(value)
        ? prev.filter(v => v !== value)
        : [...prev, value]
    );
  };

  const handleMedicalToggle = (value: string) => {
    if (import.meta.env.DEV && value === "glp1") {
      const currentUse = currentGlp1Use !== true;
      setCurrentGlp1Use(currentUse);
      setMedicalConditions((prev) => currentUse
        ? [...prev.filter((condition) => condition !== "none" && condition !== "glp1"), "glp1"]
        : prev.filter((condition) => condition !== "glp1"));
      return;
    }
    if (import.meta.env.DEV && value === "none") setCurrentGlp1Use(false);
    if (value === "none") {
      setMedicalConditions(medicalConditions.includes("none") ? [] : ["none"]);
    } else {
      setMedicalConditions((prev) => {
        const without = prev.filter((c) => c !== "none");
        return without.includes(value) ? without.filter((c) => c !== value) : [...without, value];
      });
    }
  };

  const handleAddCustomCondition = () => {
    const trimmed = customConditionInput.trim().toLowerCase();
    if (trimmed && !medicalConditions.includes(trimmed)) {
      setMedicalConditions((prev) => [...prev.filter((c) => c !== "none"), trimmed]);
      setCustomConditionInput("");
    }
  };

  const handleNext = async () => {
    setSaving(true);
    try {
      switch (activeCaseStep) {
        case 1:
          if (!firstName.trim() || !lastName.trim()) {
            toast({ title: t("Please enter your first and last name"), variant: "destructive" });
            setSaving(false);
            return;
          }
          await saveProfile({ firstName: firstName.trim(), lastName: lastName.trim() }, "name");
          break;
        case 2: {
          const toSave = allergies.filter((a) => a !== "None");
          await saveProfile({ allergies: toSave, avoidedFoods }, "allergies");
          break;
        }
        case 3:
          if (PERSONAL_FOOD_SUPPORT_OVERLAYS_ENABLED && import.meta.env.DEV && user?.id && supportStatus !== "ready") {
            throw new Error("Please wait for your nutrition support choices to finish saving before continuing.");
          }
          if (medicalConditions.length === 0) {
            toast({ title: t("Please select at least one condition, or choose 'None'"), variant: "destructive" });
            setSaving(false);
            return;
          }
          const healthSavingAccountId = user?.id;
          const assertHealthSavingAccount = () => {
            if (!healthSavingAccountId || getCurrentUser()?.id !== healthSavingAccountId) {
              throw new Error("Could not save your health information. Please try again.");
            }
          };
          assertHealthSavingAccount();
          let oncologyRefreshNotified = false;
          await persistOnboardingHealthInformation({
            medicalConditions, specialtyConditions, thyroidType,
            ...(user && !oncologySelection.readOnly &&
                resolveOncologyActivation(user).active !==
                  specialtyConditions.includes("oncology-support")
              ? { oncologyEnabled: specialtyConditions.includes("oncology-support") }
              : {}),
            ...(import.meta.env.DEV ? {
              currentGlp1Use,
              saveCurrentGlp1Use: async (currentUse: boolean) => {
                assertHealthSavingAccount();
                const response = await fetchWithTimeout(apiUrl("/api/health-context/glp1/current-use"), {
                  method: "PUT",
                  headers: { "Content-Type": "application/json", ...getAuthHeaders() },
                  body: JSON.stringify({ currentUse }),
                });
                if (!response.ok) throw new Error("Could not save current GLP-1 medication use. Please retry.");
              },
            } : {}),
            refreshUser: async () => {
              const accountId = user?.id;
              if (!accountId || getCurrentUser()?.id !== accountId) {
                throw new Error("transient:account-changed");
              }

              const refreshed = await refreshUser({ fresh: true });

              if (refreshed?.id !== accountId ||
                  getCurrentUser()?.id !== accountId) {
                throw new Error("transient:account-refresh-unverified");
              }

              window.dispatchEvent(new CustomEvent("mpm:conditionsUpdated"));
              oncologyRefreshNotified = true;
              return refreshed;
            },
            ...(oncologyDevelopment ? {
              oncologySupport: oncologySelection.payload(),
              skipUnchangedOwnedSpecialty: oncologySelection.readOnly &&
                JSON.stringify([...specialtyConditions].sort()) === JSON.stringify([...(user?.specialtyConditions ?? (user?.specialtyCondition ? [user.specialtyCondition] : []))].sort()),
            } : {}),
            saveMedical: (conditions) => saveProfile({ medicalConditions: conditions }, "medical_conditions"),
            patch: (path, body) => {
              assertHealthSavingAccount();

              return fetchWithTimeout(apiUrl(path), {
                method: "PATCH",
                headers: { "Content-Type": "application/json", ...getAuthHeaders() },
                body: JSON.stringify(body),
              });
            },
          });
          assertHealthSavingAccount();
          if (oncologyDevelopment && !oncologyRefreshNotified) {
            window.dispatchEvent(new CustomEvent("mpm:conditionsUpdated"));
          }
          break;
        case 4: {
          const intent = oncologyIntroAnswer === "yes" ? oncologySupportIntentChoice : null;
          if (intent) {
            localStorage.setItem("mpm:oncologySupportIntent", intent);
          } else {
            localStorage.removeItem("mpm:oncologySupportIntent");
          }
          // Non-blocking — failure does not block step advance
          fetch(apiUrl("/api/user/oncology-support-intent"), {
            method: "PATCH",
            headers: { "Content-Type": "application/json", ...getAuthHeaders() },
            body: JSON.stringify({ intent }),
          }).catch((err) => {
            captureException(err, { step: "oncology_support_intent", intent });
          });
          break;
        }
        case 5: {
          if (!dietaryStyle) {
            toast({ title: t("Please select an eating style, or choose 'No Restriction'"), variant: "destructive" });
            setSaving(false);
            return;
          }
          if (dietaryStyle === "custom" && !customDietInput.trim()) {
            toast({ title: t("Please describe your eating style"), variant: "destructive" });
            setSaving(false);
            return;
          }
          const restrictions =
            dietaryStyle === "none"
              ? []
              : [dietaryStyle === "custom" ? customDietInput.trim().toLowerCase() : dietaryStyle];
          await saveProfile({ dietaryRestrictions: restrictions }, "dietary_style");
          window.dispatchEvent(new CustomEvent("mpm:dietaryUpdated"));
          break;
        }
        case 6:
          await nutritionPriorities.save({ force: true });
          break;
        case 7:
          if (!goalType) {
            toast({ title: t("Please select your main goal"), variant: "destructive" });
            setSaving(false);
            return;
          }
          await saveProfile({
            goalType,
            goalTarget: goalTarget.trim() || null,
            goalTimelineWeeks: goalTimelineWeeks ?? null,
            goalStartDate: new Date().toISOString(),
          }, "goals");
          break;
        case 8:
          if (!flavorPreference) {
            toast({ title: t("Please pick a flavor style"), variant: "destructive" });
            setSaving(false);
            return;
          }
          await saveProfile({
            flavorPreference,
            heatPreference: heatPreference || "unsure",
            sweetenerPreferences
          }, "flavor");
          break;
        case 9:
          if (isInvalidCuisinePreference(customCuisineInput)) {
            toast({ title: t("Enter a cuisine name, not an email address."), variant: "destructive" });
            setSaving(false);
            return;
          }
          await saveProfile({
            cuisinePreference: cuisinePreference || null,
            cuisineIntensity: cuisinePreference ? cuisineIntensity : null,
          }, "cuisine");
          break;
        case 10:
          await saveMeasurementPreferences({ measurementSystem, countryCode, accountId: user!.id }, {
            request: payload => fetchWithTimeout(apiUrl("/api/user/preferences"), {
              method: "PATCH", credentials: "include",
              headers: { "Content-Type": "application/json", ...getAuthHeaders() },
              body: JSON.stringify(payload),
            }),
            refresh: refreshUser,
            isCurrentAccount: () => getCurrentUser()?.id === user?.id,
            message: key => key === "saveFailed" ? measurementT("saveFailed") : measurementT("refreshFailed"),
          });
          break;
      }
      setStep((s) => s + 1);
    } catch (err: any) {
      const msg = err?.message || "Something went wrong. Please try again.";
      toast({ title: t(msg), variant: "destructive" });
    } finally {
      setSaving(false);
    }
  };

  const handleBack = () => {
    if (step > 1) setStep((s) => s - 1);
  };

  const validatePin = () => {
    if (pin.length !== 4) return "PIN must be exactly 4 digits";
    if (pin !== confirmPin) return "PINs do not match";
    return "";
  };

  const handleFinish = async () => {
    const err = validatePin();
    if (err) {
      setPinError(err);
      return;
    }
    if (!selectedBuilder) {
      toast({ title: t("Please select a builder"), variant: "destructive" });
      return;
    }
    setSaving(true);
    try {
      await saveProfile({ preferredBuilder: selectedBuilder }, "builder");

      const pinRes = await fetchWithTimeout(apiUrl("/api/safety-pin/set"), {
        method: "POST",
        headers: { "Content-Type": "application/json", ...getAuthHeaders() },
        body: JSON.stringify({ pin }),
      });
      if (!pinRes.ok) {
        let pinMsg = "Failed to save your safety PIN.";
        if (pinRes.status === 401) pinMsg = "Your session expired. Please sign out and sign back in.";
        console.error(`[onboarding] safety-pin/set failed — status: ${pinRes.status}`);
        throw new Error(pinMsg);
      }

      const completeRes = await fetchWithTimeout(apiUrl("/api/user/complete-onboarding"), {
        method: "POST",
        headers: { "Content-Type": "application/json", ...getAuthHeaders() },
        body: JSON.stringify({ onboardingMode: "independent" }),
      });
      if (!completeRes.ok) {
        let completeMsg = "Could not activate your plan. Tap 'Start My Plan' to try again.";
        if (completeRes.status === 401) completeMsg = "Your session expired. Please sign out and sign back in.";
        if (completeRes.status === 400) {
          let body: any = {};
          try { body = await completeRes.json(); } catch { /* ignore */ }
          completeMsg = body?.error || completeMsg;
        }
        console.error(`[onboarding] complete-onboarding failed — status: ${completeRes.status}`);
        captureException(new Error("complete-onboarding failed"), { status: completeRes.status });
        throw new Error(completeMsg);
      }

      // Parse response to get the trial end date stamped by the server
      let completionData: any = {};
      try { completionData = await completeRes.json(); } catch { /* ignore */ }

      clearOnboardingResume(localStorage, user?.id);
      await refreshUser();
      beginWorkflowSave(user?.id, "get_to_know_you",
        personalWorkflowSaveEnabled(GUIDED_SETUP_ENABLED, user, guidedHouseholdProfileId)).saved();

      // Show trial welcome modal if the server confirmed a trial was stamped
      if (completionData.trialEndsAt) {
        setTrialEndsAt(completionData.trialEndsAt);
        if (completionData.trialStartedAt) {
          setTrialStartedAtFromResponse(completionData.trialStartedAt);
        }
        setShowTrialModal(true);
      } else {
        setLocation(consumePostOnboardingReturnTo() || "/macro-counter?from=onboarding");
      }
    } catch (err: any) {
      const msg = err?.message || "Something went wrong. Please try again.";
      toast({ title: t(msg), variant: "destructive" });
    } finally {
      setSaving(false);
    }
  };

  useEffect(() => {
    if (pin && confirmPin) {
      setPinError(validatePin());
    } else {
      setPinError("");
    }
  }, [pin, confirmPin]);

  const recommended = getRecommendedBuilder(medicalConditions);

  const canFinish = selectedBuilder && pin.length === 4 && pin === confirmPin;

  const renderPage = () => {
    switch (activeCaseStep) {
      case 1:
        return (
          <div className="space-y-6 animate-in fade-in slide-in-from-right-4 duration-300">
            <div className="text-center space-y-2">
              <h1 className="text-2xl font-bold text-white">{t("What's your name?")}</h1>
              <p className="text-white/60 text-sm">{t("You can personalize your display name later in settings")}</p>
            </div>
            <div className="max-w-sm mx-auto space-y-3">
              <Input
                value={firstName}
                onChange={(e) => setFirstName(e.target.value)}
                placeholder={t("First name")}
                className="text-white bg-white/10 border-white/20 text-lg h-12 text-center"
                autoFocus
              />
              <Input
                value={lastName}
                onChange={(e) => setLastName(e.target.value)}
                placeholder={t("Last name")}
                className="text-white bg-white/10 border-white/20 text-lg h-12 text-center"
              />
            </div>
          </div>
        );

      case 2:
        return (
          <div className="space-y-6 animate-in fade-in slide-in-from-right-4 duration-300">
            <div className="text-center space-y-2">
              <h1 className="text-2xl font-bold text-white">{t("Any food allergies?")}</h1>
            </div>
            <div className="flex flex-wrap gap-2 max-w-md mx-auto">
              {ALLERGY_OPTIONS.map((item) => (
                <PillButton
                  key={item}
                  active={allergies.includes(item)}
                  onClick={() => handleAllergyToggle(item)}
                >
                  {t(item)}
                </PillButton>
              ))}
              <PillButton
                active={allergies.includes("None")}
                onClick={() => handleAllergyToggle("None")}
              >
                {t("None")}
              </PillButton>
            </div>
            <div className="max-w-md mx-auto flex gap-2">
              <Input
                value={customAllergyInput}
                onChange={(e) => setCustomAllergyInput(e.target.value)}
                placeholder={t("Add custom allergy...")}
                className="text-white bg-white/10 border-white/20 flex-1"
                onKeyDown={(e) => e.key === "Enter" && handleAddCustomAllergy()}
              />
              <PillButton
                active={false}
                disabled={!customAllergyInput.trim()}
                onClick={handleAddCustomAllergy}
              >
                {t("Add")}
              </PillButton>
            </div>
            {allergies.filter((a) => !ALLERGY_OPTIONS.includes(a) && a !== "None").length > 0 && (
              <div className="max-w-md mx-auto flex flex-wrap gap-2">
                {allergies.filter((a) => !ALLERGY_OPTIONS.includes(a) && a !== "None").map((custom) => (
                  <PillButton
                    key={custom}
                    active={true}
                    onClick={() => setAllergies((prev) => prev.filter((a) => a !== custom))}
                  >
                    {custom} ×
                  </PillButton>
                ))}
              </div>
            )}

            {/* Foods to Avoid */}
            <div className="max-w-md mx-auto w-full pt-2">
              <div className="rounded-xl border border-rose-500/30 bg-rose-950/10 p-4 space-y-3">
                <div>
                  <p className="text-rose-300 font-semibold text-sm mb-0.5">{t("Foods to Avoid")}</p>
                  <p className="text-white/50 text-xs">{t("Foods or categories you never want in your meals — different from allergies, no PIN needed.")}</p>
                </div>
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
                        {profileT("avoidedFoodCategories." + stored, { defaultValue: cat })}
                      </PillButton>
                    );
                  })}
                </div>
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
            </div>
          </div>
        );

      case 3:
        return (
          <div className="space-y-6 animate-in fade-in slide-in-from-right-4 duration-300">
            <div className="text-center space-y-2">
              <h1 className="text-2xl font-bold text-white">{t("Any relevant medical conditions?")}</h1>
            </div>
            <div className="flex flex-wrap gap-2 max-w-sm mx-auto">
              {MEDICAL_CONDITIONS.map((item) => (
                <PillButton
                  key={item.value}
                  active={import.meta.env.DEV && item.value === "glp1" ? currentGlp1Use === true : medicalConditions.includes(item.value)}
                  onClick={() => handleMedicalToggle(item.value)}
                >
                  {import.meta.env.DEV && item.value === "glp1" ? t("Currently taking GLP-1 medication") : t(item.label)}
                </PillButton>
              ))}
            </div>
            <div className="max-w-sm mx-auto flex gap-2">
              <Input
                value={customConditionInput}
                onChange={(e) => setCustomConditionInput(e.target.value)}
                placeholder={t("Add another condition...")}
                className="text-white bg-white/10 border-white/20 flex-1"
                onKeyDown={(e) => e.key === "Enter" && handleAddCustomCondition()}
              />
              <PillButton
                active={false}
                disabled={!customConditionInput.trim()}
                onClick={handleAddCustomCondition}
              >
                {t("Add")}
              </PillButton>
            </div>
            {medicalConditions.filter(
              (c) => !MEDICAL_CONDITIONS.map((m) => m.value).includes(c) && c !== "none"
            ).length > 0 && (
              <div className="max-w-sm mx-auto flex flex-wrap gap-2">
                {medicalConditions
                  .filter((c) => !MEDICAL_CONDITIONS.map((m) => m.value).includes(c) && c !== "none")
                  .map((custom) => (
                    <PillButton
                      key={custom}
                      active={true}
                      onClick={() => setMedicalConditions((prev) => prev.filter((c) => c !== custom))}
                    >
                      {custom} ×
                    </PillButton>
                  ))}
              </div>
            )}

            {/* Specialty Health Protocol — optional */}
            <div className="max-w-sm mx-auto rounded-xl border border-sky-500/30 bg-sky-950/20 p-4 mt-2">
              <div className="flex items-center gap-2 mb-1">
                <span className="text-base">🩺</span>
                <span className="text-sky-300 font-semibold text-sm">
                  {t("Health information for your current meals")}
                </span>
                <span className="text-white/40 text-xs">{t("(optional)")}</span>
              </div>
              <p className="text-white/60 text-xs mb-3">
                {t("Tell us what you already know applies to you. Health information is used by current meal settings and may require care-team or lab review.")}
              </p>
              <div className="flex flex-wrap gap-2">
                {[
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
                ].map((opt) => (
                  <PillButton
                    key={opt.value}
                    active={specialtyConditions.includes(opt.value)}
                    disabled={opt.value === "pregnancy-support" && !PREGNANCY_CUSTOMER_AVAILABLE}
                    onClick={() => {
                      if (opt.value === "pregnancy-support" && !PREGNANCY_CUSTOMER_AVAILABLE) return;
                      if (oncologyDevelopment && opt.value === "oncology-support") {
                        if (oncologySelection.readOnly) {
                          setOncologySymptomsOpen(true);
                          return;
                        }
                        setOncologySymptomsOpen(!specialtyConditions.includes(opt.value));
                      }
                      setSpecialtyConditions((prev) =>
                        prev.includes(opt.value)
                          ? prev.filter((c) => c !== opt.value)
                          : [...prev, opt.value]
                      );
                    }}
                  >
                    {profileT("clinicalConditionLabels." + opt.value, { defaultValue: opt.label })}{opt.value === "pregnancy-support" && !PREGNANCY_PAGE_VISIBLE ? " — " + t("Coming Soon (Clinical)") : ""}
                  </PillButton>
                ))}
              </div>
              {specialtyConditions.includes("pregnancy-support") && (
                <div className="mt-3 rounded-xl border border-pink-500/40 bg-pink-950/20 p-3">
                  <div className="flex items-start gap-2">
                    <span className="text-pink-400 text-base mt-0.5">🩷</span>
                    <div>
                      <p className="text-pink-300 text-sm lg:text-xs font-semibold mb-1">{profileT("clinicalConditionLabels.pregnancy-support").replace("🩷 ", "")} — {PREGNANCY_PAGE_VISIBLE ? profileT("nutritionalGuidanceOnly") : t("Coming Soon (Clinical)")}</p>
                      <p className="text-white text-sm lg:text-xs leading-relaxed">
                        {PREGNANCY_CUSTOMER_AVAILABLE ? t("General nutrition education only. Daily calorie and macro targets are not pregnancy-adjusted; follow your healthcare provider's guidance.") : t(PREGNANCY_PAUSE_MESSAGE)}
                      </p>
                    </div>
                  </div>
                </div>
              )}
              {specialtyConditions.includes("thyroid-support") && (
                <div className="mt-3 rounded-xl border border-teal-500/40 bg-teal-950/30 p-3 space-y-2">
                  <div className="flex items-start gap-2">
                    <span className="text-teal-400 text-base mt-0.5">🦋</span>
                    <div>
                      <p className="text-teal-300 text-xs font-semibold mb-1">{t("Thyroid Support — Nutritional Guidance Only")}</p>
                      <p className="text-white/70 text-xs leading-relaxed">
                        <Trans ns="onboarding" i18nKey="thyroidGuidanceRich" components={[<span className="text-white font-medium" />, <span className="text-white font-medium" />]} />
                      </p>
                    </div>
                  </div>
                  <div>
                    <p className="text-teal-300/80 text-xs font-medium mb-1.5">{t("My thyroid condition")} <span className="text-white/40 font-normal">{t("(optional — sharpens the protocol)")}</span></p>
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
                          {profileT("clinicalConditionLabels." + opt.value, { defaultValue: opt.label })}
                        </PillButton>
                      ))}
                    </div>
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
                        <Trans ns="onboarding" i18nKey="hormoneGuidanceRich" components={[<span className="text-white font-medium" />, <span className="text-white font-medium" />]} />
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
                    saveHint={t("Continue onboarding to save these choices.")} />
                </>
              )}
              {specialtyConditions.includes("oncology-support") && (
                <div className="mt-3 rounded-xl border border-rose-500/40 bg-rose-950/30 p-3">
                  <div className="flex items-start gap-2">
                    <span className="text-rose-400 text-base mt-0.5">🎗️</span>
                    <div>
                      <p className="text-rose-300 text-xs font-semibold mb-1">{t("Important — Not a Medical Diagnosis")}</p>
                      <p className="text-white/70 text-xs leading-relaxed">
                        <Trans ns="onboarding" i18nKey="oncologyGuidanceRich" components={[<span className="text-white font-medium" />, <span className="text-white font-medium" />]} />
                      </p>
                    </div>
                  </div>
                </div>
              )}
              <ConsumerHealthContextSection>
                {PERSONAL_FOOD_SUPPORT_OVERLAYS_ENABLED && import.meta.env.DEV && user?.id && (
                  <div className="mt-4">
                    <HealthContextControls
                      key={user.id} userId={user.id} placement="onboarding"
                      onStatusChange={setSupportStatus}
                    />
                  </div>
                )}
              </ConsumerHealthContextSection>
            </div>
          </div>
        );

      case 4:
        return (
          <div className="space-y-6 animate-in fade-in slide-in-from-right-4 duration-300">
            <div className="text-center space-y-2">
              <div className="text-4xl mb-1">🎗️</div>
              <h1 className="text-2xl font-bold text-white">
                {t("Need extra support with treatment-related nutrition?")}
              </h1>
              <p className="text-white/60 text-sm max-w-sm mx-auto">
                {t("Appetite changes, nausea, or food intolerances during treatment can make nutrition more complex. This step is completely optional — skip it and you can revisit any time in your settings.")}
              </p>
            </div>

            <div className="max-w-sm mx-auto flex flex-col gap-3">
              <button
                onClick={() => setOncologyIntroAnswer("yes")}
                className={`px-5 py-4 rounded-xl border text-left text-sm font-medium transition-all ${
                  oncologyIntroAnswer === "yes"
                    ? "bg-rose-600/30 border-rose-500 text-white"
                    : "bg-white/5 border-white/20 text-white/80"
                }`}
              >
                <div className="font-semibold">{t("Yes, I may need this")}</div>
                <div className="text-xs mt-1 opacity-70">{t("Show me the support options")}</div>
              </button>
              <button
                onClick={() => {
                  setOncologyIntroAnswer("skip");
                  setOncologySupportIntentChoice(null);
                }}
                className={`px-5 py-4 rounded-xl border text-left text-sm font-medium transition-all ${
                  oncologyIntroAnswer === "skip"
                    ? "bg-white/15 border-white/40 text-white"
                    : "bg-white/5 border-white/20 text-white/70"
                }`}
              >
                <div className="font-semibold">{t("Skip for now")}</div>
                <div className="text-xs mt-1 opacity-60">{t("I can revisit this any time in settings")}</div>
              </button>
            </div>

            {oncologyIntroAnswer === "yes" && (
              <div className="space-y-4 animate-in fade-in slide-in-from-bottom-2 duration-300">
                <div className="border-t border-white/10 pt-4">
                  <div className="text-center space-y-2">
                    <h2 className="text-lg font-bold text-white">{t("How would you like to proceed?")}</h2>
                    <p className="text-white/60 text-sm max-w-sm mx-auto">
                      {t("We recommend working with a qualified provider for oncology-related nutrition. Choose the path that fits your situation.")}
                    </p>
                  </div>

                  <div className="flex flex-col gap-3 mt-4 max-w-sm mx-auto">
                    {[
                      {
                        value: "own_provider" as const,
                        emoji: "🩺",
                        title: "Use My Provider",
                        description: "I already work with a physician, oncologist, or dietitian who supports my care.",
                      },
                      {
                        value: "request_support" as const,
                        emoji: "🤝",
                        title: "Request Professional Support",
                        description: "I'd like to be notified when professional support through My Perfect Meals is available.",
                      },
                      {
                        value: "self_directed" as const,
                        emoji: "🥗",
                        title: "Continue with Nutrition Support",
                        description: "I'll use the supportive nutrition tools independently for now.",
                      },
                    ].map((path) => (
                      <button
                        key={path.value}
                        onClick={() => setOncologySupportIntentChoice(path.value)}
                        className={`px-4 py-4 rounded-xl border text-left transition-all ${
                          oncologySupportIntentChoice === path.value
                            ? "bg-rose-600/25 border-rose-500 text-white"
                            : "bg-white/5 border-white/15 text-white/80"
                        }`}
                      >
                        <div className="flex items-start gap-3">
                          <span className="text-xl mt-0.5">{path.emoji}</span>
                          <div className="flex-1">
                            <div className={`font-semibold text-sm ${oncologySupportIntentChoice === path.value ? "text-rose-200" : ""}`}>
                              {t(path.title)}
                            </div>
                            <div className="text-xs text-white/60 mt-0.5">{t(path.description)}</div>
                          </div>
                          {oncologySupportIntentChoice === path.value && (
                            <Check className="w-4 h-4 text-rose-400 flex-shrink-0 mt-0.5" />
                          )}
                        </div>
                      </button>
                    ))}
                  </div>

                  <p className="text-center text-xs text-white/40 mt-4 max-w-sm mx-auto px-2">
                    {t("My Perfect Meals provides supportive nutrition tools. It does not diagnose, prescribe, or replace medical care. Provider involvement may still be appropriate.")}
                  </p>
                </div>
              </div>
            )}
          </div>
        );

      case 5:
        return (
          <div className="space-y-6 animate-in fade-in slide-in-from-right-4 duration-300">
            <div className="text-center space-y-2">
              <h1 className="text-2xl font-bold text-white">{t("What eating style fits you best?")}</h1>
              <p className="text-white/60 text-sm">{t("We'll tailor every meal to this automatically.")}</p>
            </div>
            <div className="flex flex-wrap justify-center gap-2 max-w-sm mx-auto">
              {DIET_OPTIONS.map((opt) => (
                <PillButton
                  key={opt.value}
                  active={dietaryStyle === opt.value}
                  onClick={() => setDietaryStyle(opt.value)}
                >
                  {t(opt.label)}
                </PillButton>
              ))}
            </div>
            {DIETARY_IDENTITY_HINTS[dietaryStyle] && (
              <div className="max-w-sm mx-auto animate-in fade-in slide-in-from-bottom-2 duration-200">
                <p className="text-center text-xs text-white/50 leading-relaxed px-2">
                  {t(DIETARY_IDENTITY_HINTS[dietaryStyle])}
                </p>
              </div>
            )}
            {dietaryStyle === "custom" && (
              <div className="max-w-sm mx-auto animate-in fade-in slide-in-from-bottom-2 duration-200">
                <input
                  type="text"
                  value={customDietInput}
                  onChange={(e) => setCustomDietInput(e.target.value)}
                  placeholder={t("e.g. Whole30, raw food, flexitarian...")}
                  className="w-full bg-black/40 border border-white/20 rounded-lg px-4 py-3 text-white text-sm focus:outline-none focus:ring-2 focus:ring-orange-500/60 placeholder:text-white/30"
                  autoFocus
                />
              </div>
            )}
          </div>
        );

      case 6:
        return (
          <div className="space-y-6 animate-in fade-in slide-in-from-right-4 duration-300">
            <div className="text-center space-y-2 max-w-2xl mx-auto">
              <h1 className="text-2xl font-bold text-white">{t("Nutrition Priorities")}</h1>
              <p className="text-white/80 text-sm font-medium">
                {t("Tell us what you'd like My Perfect Meals to consider more often.")}
              </p>
              <p className="text-white/55 text-sm leading-relaxed">
                {t("Choose foods, ingredients, or nutrition characteristics you'd like us to work into your meals when they fit. We'll still consider your dietary needs, allergies, health context, preferences, and what you're asking for right now.")}
              </p>
              <p className="text-white/45 text-xs">
                {t("Select any number, or none. A selection means: consider this when it safely, naturally, and culinarily makes sense.")}
              </p>
            </div>
            <div className="max-w-2xl mx-auto">
              <NutritionPrioritiesSelector
                selectedPriorityIds={nutritionPriorities.selectedPriorityIds}
                onChange={nutritionPriorities.setSelectedPriorityIds}
                disabled={saving || nutritionPriorities.isSaving}
                isLoading={nutritionPriorities.isLoading}
                error={nutritionPriorities.error}
                onRetry={() => { void nutritionPriorities.retry(); }}
              />
            </div>
          </div>
        );

      case 7:
        return (
          <div className="space-y-6 animate-in fade-in slide-in-from-right-4 duration-300">
            <div className="text-center space-y-2">
              <h1 className="text-2xl font-bold text-white">{t("goal")}</h1>
              <p className="text-white/60 text-sm">{t("goalSub")}</p>
            </div>
            <div className="flex flex-col gap-3 max-w-xs mx-auto">
              {GOAL_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  onClick={() => setGoalType(opt.value as "lose" | "maintain" | "gain")}
                  className={`flex items-center gap-3 px-5 py-4 rounded-2xl border text-left text-sm font-medium transition-all ${
                    goalType === opt.value
                      ? "bg-orange-500 border-orange-500 text-white"
                      : "bg-white/5 border-white/20 text-white/80"
                  }`}
                >
                  <span className="text-2xl">{opt.emoji}</span>
                  {t(opt.label)}
                </button>
              ))}
            </div>
            {goalType && goalType !== "maintain" && (
              <div className="max-w-xs mx-auto space-y-2">
                <label className="text-white/70 text-sm">
                  {goalType === "lose" ? t("How much do you want to lose?") : t("How much muscle do you want to gain?")}
                  <span className="text-white/40 ml-1">{t("(optional)")}</span>
                </label>
                <Input
                  value={goalTarget}
                  onChange={(e) => setGoalTarget(e.target.value)}
                  placeholder={goalType === "lose" ? t("e.g. 20 lbs") : t("e.g. 10 lbs")}
                  className="text-white bg-white/10 border-white/20"
                />
              </div>
            )}
            <div className="max-w-xs mx-auto space-y-2">
              <label className="text-white/70 text-sm">
                {t("Timeline")} <span className="text-white/40">{t("(optional)")}</span>
              </label>
              <div className="flex flex-wrap gap-2">
                {TIMELINE_OPTIONS.map((opt) => (
                  <PillButton
                    key={opt.value}
                    active={goalTimelineWeeks === opt.value}
                    onClick={() => setGoalTimelineWeeks(goalTimelineWeeks === opt.value ? null : opt.value)}
                  >
                    {t(opt.label)}
                  </PillButton>
                ))}
              </div>
            </div>
          </div>
        );

      case 8:
        return (
          <div className="space-y-6 animate-in fade-in slide-in-from-right-4 duration-300">
            <div className="text-center space-y-2">
              <h1 className="text-2xl font-bold text-white">{t("What's your flavor style?")}</h1>
            </div>
            <div className="flex flex-wrap justify-center gap-3 max-w-md mx-auto">
              {FLAVOR_OPTIONS.map((opt) => (
                <PillButton
                  key={opt.value}
                  active={flavorPreference === opt.value}
                  onClick={() => setFlavorPreference(opt.value)}
                >
                  {t(opt.label)}
                </PillButton>
              ))}
            </div>

            <div className="text-center space-y-2 mt-8">
              <h2 className="text-xl font-bold text-white">{t("How much heat do you like?")}</h2>
              <p className="text-white/60 text-sm">{t("This is separate from flavor — you can love bold food with zero heat")}</p>
            </div>
            <div className="flex flex-col gap-2 max-w-sm mx-auto">
              {HEAT_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  onClick={() => setHeatPreference(opt.value)}
                  className={`flex items-center justify-between px-5 py-3 rounded-xl border text-left text-sm font-medium transition-all ${
                    heatPreference === opt.value
                      ? "bg-orange-500 border-orange-500 text-white"
                      : "bg-white/5 border-white/20 text-white/80 hover:border-white/30"
                  }`}
                >
                  <span>{t(opt.label)}</span>
                  <span className={`text-xs ${heatPreference === opt.value ? "text-white/80" : "text-white/40"}`}>
                    {t(opt.description)}
                  </span>
                </button>
              ))}
            </div>

            <div className="text-center space-y-2 mt-8">
              <h2 className="text-xl font-bold text-white">{t("Sweetener Preference")}</h2>
              <p className="text-white/60 text-sm">{t("Select all that apply")}</p>
            </div>
            <div className="flex flex-wrap justify-center gap-3 max-w-md mx-auto">
              {SWEETENER_OPTIONS.map((opt) => (
                <PillButton
                  key={opt.value}
                  active={sweetenerPreferences.includes(opt.value)}
                  onClick={() => toggleSweetener(opt.value)}
                >
                  {t(opt.label)}
                </PillButton>
              ))}
            </div>
          </div>
        );

      case 9:
        return (
          <div className="space-y-6 animate-in fade-in slide-in-from-right-4 duration-300">
            <div className="text-center space-y-2">
              <h1 className="text-2xl font-bold text-white">{t("What cuisine feels like home?")}</h1>
              <p className="text-white/60 text-sm">{t("Optional — every feature in the app will honor your food culture automatically.")}</p>
            </div>

            <div className="flex flex-wrap justify-center gap-2 max-w-sm mx-auto">
              {CUISINE_OPTIONS.map((cuisine) => (
                <PillButton
                  key={cuisine}
                  active={cuisinePreference === cuisine.toLowerCase()}
                  onClick={() => {
                    if (cuisinePreference === cuisine.toLowerCase()) {
                      setCuisinePreference("");
                    } else {
                      setCuisinePreference(cuisine.toLowerCase());
                      setCustomCuisineInput("");
                    }
                  }}
                >
                  {t(cuisine)}
                </PillButton>
              ))}
              {cuisinePreference && !PRESET_CUISINES_LOWER.includes(cuisinePreference) && (
                <PillButton
                  active
                  onClick={() => {
                    setCuisinePreference("");
                    setCustomCuisineInput("");
                  }}
                >
                  {cuisinePreference.replace(/\b\w/g, (c) => c.toUpperCase())}
                </PillButton>
              )}
              <PillButton
                active={!!customCuisineInput || (!PRESET_CUISINES_LOWER.includes(cuisinePreference) && !!cuisinePreference)}
                onClick={() => {}}
              >
                {t("Something else…")}
              </PillButton>
            </div>

            <div className="max-w-sm mx-auto">
              <input
                type="text"
                name="mpm-onboarding-cuisine"
                autoComplete="off"
                aria-invalid={isInvalidCuisinePreference(customCuisineInput)}
                placeholder={t("e.g. Armenian, Ethiopian, Caribbean, Filipino…")}
                value={customCuisineInput}
                onChange={(e) => {
                  setCustomCuisineInput(e.target.value);
                  setCuisinePreference(normalizeCuisinePreference(e.target.value)?.toLowerCase() ?? "");
                }}
                className="w-full bg-black/40 border border-white/20 rounded-lg px-4 py-3 text-white text-sm focus:outline-none focus:ring-2 focus:ring-orange-500/60 placeholder:text-white/30"
              />
              <p className="text-white/40 text-xs mt-2 text-center">
                {t("We'll use this to shape meals, snacks, drinks, and recipes across the app.")}
              </p>
            </div>

            {cuisinePreference && (
              <div className="max-w-sm mx-auto space-y-3">
                <label className="text-white/90 text-sm font-medium flex items-center gap-2">
                  <span className="text-base">🎚️</span> {t("How strongly should we follow this style?")}
                </label>
                <div className="flex flex-col gap-2">
                  {([
                    ["light", "Light Influence", "Health-first — your cultural flavors added on top"],
                    ["balanced", "Balanced", "Real dish formats from your cuisine, ingredients adjusted for your health"],
                    ["authentic", "Authentic", "Traditional recipes as actually made. If you have no dietary restrictions or health conditions, this includes traditional fats, oils, and sugars. Active health conditions are still protected."],
                  ] as const).map(([value, label, desc]) => (
                    <button
                      key={value}
                      onClick={() => setCuisineIntensity(value)}
                      className={`flex items-start gap-3 px-4 py-3 rounded-xl border text-left transition-all ${
                        cuisineIntensity === value
                          ? "bg-orange-500/20 border-orange-500 text-white"
                          : "bg-white/5 border-white/20 text-white/80 hover:border-white/30"
                      }`}
                    >
                      <div>
                        <p className="text-sm font-medium">{t(label)}</p>
                        <p className="text-xs text-white/50 mt-0.5">{t(desc)}</p>
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        );

      case 10:
        return (
          <div className="space-y-6 animate-in fade-in slide-in-from-right-4 duration-300">
            <div className="text-center space-y-2">
              <div className="text-4xl mb-1">🌍</div>
              <h1 className="text-2xl font-bold text-white">{t("Where are you located?")}</h1>
              <p className="text-white/60 text-sm max-w-sm mx-auto">
                {t("Optional — skip this step if you prefer. We use this to suggest the right measurement system for your meals and shopping list.")}
              </p>
            </div>

            <div className="max-w-sm mx-auto space-y-4">
              <MeasurementPreferencesControls value={measurementSystem} country={countryCode}
                onChange={setMeasurementSystem} onCountryChange={setCountryCode} disabled={saving} />

              <div className="rounded-xl border border-orange-500/20 bg-orange-950/20 p-3 text-xs text-white/60">
                {t("You can always change this later in your profile settings.")}
              </div>
            </div>
          </div>
        );

      case 11:
        return (
          <div className="space-y-6 animate-in fade-in slide-in-from-right-4 duration-300">
            <div className="text-center space-y-2">
              <h1 className="text-2xl font-bold text-white">{t("Based on your profile, we recommend:")}</h1>
            </div>
            <div className="grid grid-cols-1 gap-3 max-w-md mx-auto">
              {BUILDER_OPTIONS.map((builder) => (
                <Card
                  key={builder.id}
                  onClick={() => setSelectedBuilder(builder.id)}
                  className={`cursor-pointer transition-all border-2 ${
                    selectedBuilder === builder.id
                      ? "bg-orange-500/20 border-orange-500"
                      : "bg-white/5 border-white/10 hover:border-white/25"
                  }`}
                >
                  <CardContent className="p-4">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <h3 className={`font-semibold ${selectedBuilder === builder.id ? "text-orange-300" : "text-white"}`}>
                          {t(builder.name)}
                        </h3>
                        <p className="text-white/60 text-sm mt-1">{t(builder.description)}</p>
                      </div>
                      {builder.id === recommended && (
                        <PillButton
                          type="button"
                          active
                          variant="amber"
                          className="shrink-0 mt-0.5"
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedBuilder(builder.id);
                          }}
                        >
                          {t("Recommended")}
                        </PillButton>
                      )}
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>

            <div className="max-w-md mx-auto border-t border-white/10 pt-6 space-y-4">
              <div className="flex items-center gap-2 text-white">
                <Shield className="w-5 h-5 text-orange-400" />
                <h2 className="text-lg font-semibold">{t("Create Your Safety PIN")}</h2>
              </div>
              <p className="text-white/60 text-sm">
                {t("This PIN protects your allergy settings from accidental changes")}
              </p>
              <div className="space-y-3">
                <div className="relative">
                  <Input
                    type={showPin ? "text" : "password"}
                    value={pin}
                    onChange={(e) => setPin(e.target.value.replace(/\D/g, "").slice(0, 4))}
                    placeholder={t("Enter 4-digit PIN")}
                    className="text-white bg-white/10 border-white/20 pr-10"
                    inputMode="numeric"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPin(!showPin)}
                    aria-label={showPin ? t("Hide PIN") : t("Show PIN")}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-white/50 hover:text-white"
                  >
                    {showPin ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
                <Input
                  type={showPin ? "text" : "password"}
                  value={confirmPin}
                  onChange={(e) => setConfirmPin(e.target.value.replace(/\D/g, "").slice(0, 4))}
                  placeholder={t("Confirm PIN")}
                  className="text-white bg-white/10 border-white/20"
                  inputMode="numeric"
                />
                {pinError && <p className="text-red-400 text-sm">{t(pinError)}</p>}
              </div>
            </div>
          </div>
        );

      default:
        return null;
    }
  };

  return (
    <div className={`min-h-screen bg-black text-white flex flex-col ${entryReadabilityClassName}`}>
      {welcomeExperiment
        ? <OnboardingWelcome key={user!.id} accountId={user!.id} />
        : <GuidedWorkflowNextStep busy={saving} />}
      {/* Trial welcome modal — shown immediately after onboarding completes */}
      {showTrialModal && (() => {
        // Priority for trialStartedAt:
        //   1. Value captured directly from the completion response (avoids the
        //      race where refreshUser() hasn't resolved yet)
        //   2. Value from the auth context (available after refreshUser())
        const startStr: string | null =
          trialStartedAtFromResponse ?? ((user as any)?.trialStartedAt as string | null) ?? null;
        const actualDays = computeTrialDays({
          trialStartedAt: startStr,
          trialEndsAt,
          daysRemaining: (user as any)?.daysRemaining as number | undefined,
        });

        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/90 px-6">
            <div className="bg-black/80 backdrop-blur-xl border border-white/10 rounded-2xl p-8 max-w-sm w-full text-center space-y-5 shadow-2xl">
              <div className="text-5xl">🎉</div>
              <h2 className="text-2xl font-bold text-white">
                {t("Your {{days}}-Day Trial Has Started!", { days: actualDays })}
              </h2>
              <p className="text-white/60 text-sm leading-relaxed">
                {trialEndsAt
                  ? <Trans ns="onboarding" i18nKey="trialAccessDateRich"
                      values={{ date: new Date(trialEndsAt).toLocaleDateString(i18n.resolvedLanguage || i18n.language, { month: "long", day: "numeric", year: "numeric" }) }}
                      components={[<span className="font-semibold text-white" />]} />
                  : <Trans ns="onboarding" i18nKey="trialAccessDaysRich"
                      values={{ days: actualDays }}
                      components={[<span className="font-semibold text-white" />]} />}
              </p>
              <Button
                className="w-full bg-orange-500 hover:bg-orange-600 active:bg-orange-700 text-white font-semibold"
                onClick={() => {
                  setShowTrialModal(false);
                  setLocation(consumePostOnboardingReturnTo() || "/macro-counter?from=onboarding");
                }}
              >
                {t("Let's Go →")}
              </Button>
            </div>
          </div>
        );
      })()}

      <div className="sticky top-0 z-10 bg-black/90 backdrop-blur-sm px-4 pb-4 pt-[max(1rem,env(safe-area-inset-top))] space-y-2">
        <div className="mpm-onboarding-progress flex items-center justify-between text-xs text-white/50">
          <span>{t("Step {{step}} of {{total}}", { step, total: TOTAL_STEPS })}</span>
          <span>{Math.round(progress)}%</span>
        </div>
        <Progress value={progress} className="h-2" />
      </div>

      <div className="flex-1 px-4 py-8">
        {renderPage()}
      </div>

      <div className="sticky bottom-0 bg-black/90 backdrop-blur-sm border-t border-white/10 px-4 pt-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
        <div className="flex gap-3 max-w-md mx-auto">
          {step > 1 && (
            <Button
              variant="outline"
              onClick={handleBack}
              className="flex-1 bg-white/10 border-white/30 text-white active:bg-white/20"
              disabled={saving}
            >
              <ArrowLeft className="w-4 h-4 mr-2" />
              {t("back")}
            </Button>
          )}
          {step < TOTAL_STEPS ? (() => {
            const nextStepReady = isOnboardingNextStepReady({
              activeCaseStep,
              firstName,
              lastName,
              medicalConditions,
              oncologyIntroAnswer,
              oncologySupportIntentChoice,
              dietaryStyle,
              customDietInput,
              nutritionPrioritiesLoading: nutritionPriorities.isLoading,
              nutritionPrioritiesError: nutritionPriorities.error,
              goalType,
              flavorPreference,
            });
            const nextEnabled = !saving && nextStepReady;
            return (
              <Button
                onClick={handleNext}
                disabled={!nextEnabled}
                data-testid="onboarding-next-button"
                className={getOnboardingPrimaryButtonClassName(nextEnabled)}
              >
                {saving
                  ? t("saving")
                  : activeCaseStep === 4 && !oncologyIntroAnswer
                    ? t("skip")
                    : activeCaseStep === 4 && oncologyIntroAnswer === "yes" && !oncologySupportIntentChoice
                      ? t("selectPath")
                      : t("next")}
                {!saving && <ArrowRight className="w-4 h-4 ml-2" />}
              </Button>
            );
          })() : (
            <Button
              onClick={handleFinish}
              disabled={saving || !canFinish}
              data-testid="onboarding-finish-button"
              className={getOnboardingPrimaryButtonClassName(!saving && Boolean(canFinish))}
            >
              {saving ? t("settingUp") : t("startPlan")}
              {!saving && <ArrowRight className="w-4 h-4 ml-2" />}
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
