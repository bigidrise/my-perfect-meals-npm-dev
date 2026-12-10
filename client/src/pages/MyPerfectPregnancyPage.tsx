import { BackNavigationLabel } from "@/components/navigation/BackNavigationLabel";
import { PREGNANCY_CUSTOMER_AVAILABLE, PREGNANCY_PAUSE_MESSAGE } from "@shared/pregnancyAvailability";
import { resolveGetawayLocalizedMessage } from "@shared/getawayProtectedMessages";
import {
  pregnancyProtectedEnglish,
  pregnancyProtectedResolver,
  type PregnancyProtectedMessageKey,
} from "@shared/pregnancyProtectedMessages";
import { PREGNANCY_PAGE_VISIBLE, PREGNANCY_COACH_VISIBLE } from "@shared/familyFeatureVisibility";
import ComingSoonPresentation from "@/components/coming-soon/ComingSoonPresentation";
import { developmentComingSoonEnabled } from "@/lib/developmentComingSoon";
import { useState, useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { useQuery } from "@tanstack/react-query";
import { Link, useLocation } from "wouter";
import { motion, AnimatePresence } from "framer-motion";
import { ArrowLeft, Send, Baby, ShieldCheck, Leaf, BookOpen, ChevronDown, ChevronUp, Heart } from "lucide-react";
import { post, ApiError } from "@/lib/api";
import { useAuth } from "@/contexts/AuthContext";
import { MedicalSourcesInfo } from "@/components/MedicalSourcesInfo";
import MobileHeaderGuard from "@/components/layout/MobileHeaderGuard";
import { useIsDesktop } from "@/hooks/useIsDesktop";
import { PregnancySupportSetupModal } from "@/components/PregnancySupportSetupModal";
import { derivePregnancyStatus } from "@/lib/pregnancyUtils";
import { VoiceInputButton } from "@/components/voice/VoiceInputButton";
import { HowThisWorksLink } from "@/components/ui/HowThisWorksLink";

// ─── Types ────────────────────────────────────────────────────────────────────
import { apiUrl } from "@/lib/resolveApiBase";

type Stage = "trying-to-conceive" | "trimester-1" | "trimester-2" | "trimester-3" | "breastfeeding" | "postpartum";

interface MealAction {
  actionType: "create_pregnancy_meal";
  label: string;
  mealIdea: string;
}
interface Message {
  role: "user" | "assistant";
  content: string;
  suggestedMealActions?: MealAction[];
}

// ─── Static educational content by stage ────────────────────────────────────

const STAGE_DATA: Record<Stage, {
  label: string;
  emoji: string;
  focus: string;
  nutrients: string[];
  avoidFoods: string[];
  symptoms: { symptom: string; support: string }[];
  calorieNote: string;
}> = {
  "trying-to-conceive": {
    label: "Trying to Conceive",
    emoji: "🌸",
    focus: "Optimizing nutrient stores before conception",
    calorieNote: "Maintain your current calorie intake — focus on nutrient quality.",
    nutrients: ["Folate / Folic Acid (400–800 mcg/day)", "Iron", "Omega-3 DHA", "Antioxidants (vitamins C & E)", "Choline"],
    avoidFoods: ["High-mercury fish (shark, swordfish, king mackerel)", "Alcohol", "Excessive caffeine"],
    symptoms: [],
  },
  "trimester-1": {
    label: "First Trimester",
    emoji: "🌱",
    focus: "Neural tube development · Weeks 1–13",
    calorieNote: "No extra calories needed yet — focus on folate and iron quality.",
    nutrients: ["Folate / Folic Acid (600–800 mcg)", "Iron (27mg)", "Vitamin B6 (1.9mg)", "Choline", "Vitamin C"],
    avoidFoods: ["Raw fish & sushi", "Raw or soft-boiled eggs", "Deli meats", "Soft unpasteurized cheeses", "High-mercury fish", "Alcohol"],
    symptoms: [
      { symptom: "Nausea", support: "Ginger tea, bland crackers, small frequent meals, bananas, B6-rich foods" },
      { symptom: "Fatigue", support: "Iron + vitamin C pairs (spinach + lemon), complex carbs, whole grains" },
      { symptom: "Food aversions", support: "Mild, familiar foods — plain grains, soft proteins, cool or room-temperature options" },
    ],
  },
  "trimester-2": {
    label: "Second Trimester",
    emoji: "🌿",
    focus: "Rapid fetal growth · Weeks 14–27",
    calorieNote: "+340 calories above your pre-pregnancy baseline.",
    nutrients: ["Protein (75–100g/day)", "Calcium (1,000mg)", "Vitamin D (600 IU)", "Magnesium", "Fiber (25–35g)"],
    avoidFoods: ["Raw fish & sushi", "Raw or soft-boiled eggs", "Deli meats", "Soft unpasteurized cheeses", "High-mercury fish", "Alcohol"],
    symptoms: [
      { symptom: "Heartburn", support: "Avoid acidic/spicy/fried foods, eat smaller meals, oatmeal, bananas, yogurt" },
      { symptom: "Constipation", support: "Prunes, chia seeds, oats, vegetables, beans — pair with plenty of water" },
    ],
  },
  "trimester-3": {
    label: "Third Trimester",
    emoji: "🌺",
    focus: "Brain development · Iron reserves · Weeks 28–40",
    calorieNote: "+450 calories above your pre-pregnancy baseline.",
    nutrients: ["DHA Omega-3 (200–300mg)", "Iron (27mg)", "Choline (450mg)", "Vitamin K", "Potassium"],
    avoidFoods: ["Raw fish & sushi", "High-mercury fish", "Deli meats", "Excess sodium", "Large heavy meals", "Alcohol"],
    symptoms: [
      { symptom: "Swelling", support: "Low-sodium meals, potassium-rich foods (banana, sweet potato, avocado, spinach)" },
      { symptom: "Shortness of breath", support: "Smaller, lighter meals — avoid bloating foods; high-nutrient-density, small portions" },
      { symptom: "Fatigue", support: "Iron + vitamin C at the same meal; complex carbs; avoid high-sugar foods" },
    ],
  },
  "breastfeeding": {
    label: "Breastfeeding",
    emoji: "🤱",
    focus: "Milk production · Infant nourishment",
    calorieNote: "+500 calories above your pre-pregnancy baseline.",
    nutrients: ["Protein (71g/day)", "Calcium (1,000mg)", "Iodine (290 mcg)", "DHA (200–300mg)", "Vitamin D (600 IU)"],
    avoidFoods: ["Alcohol (passes into breast milk)", "High-mercury fish", "Excess caffeine"],
    symptoms: [],
  },
  "postpartum": {
    label: "Postpartum Recovery",
    emoji: "🩷",
    focus: "Recovery · Body recomposition · Hormone support · Strength",
    calorieNote: "Return to pre-pregnancy maintenance. Do not restrict — crash dieting disrupts hormones and recovery. If breastfeeding, add +500 calories.",
    nutrients: [
      "Fiber (25–35g/day — gut restoration, estrogen clearance)",
      "Complex carbs — whole grains, legumes, starchy veg (keep them in)",
      "Protein (80–100g/day — tissue repair, collagen rebuilding)",
      "Omega-3 fats — salmon, walnuts, chia (anti-inflammatory)",
      "Vitamin C + Zinc (collagen & skin elasticity)",
      "Iron (replenish birth blood loss)",
    ],
    avoidFoods: [
      "Refined sugar & ultra-processed foods (drive inflammation)",
      "Excess sodium (prolongs swelling)",
      "Alcohol (disrupts hormone recovery)",
      "Extreme diets — carnivore, keto, very low carb (contraindicated postpartum)",
    ],
    symptoms: [],
  },
};

const MERCURY_PREFERRED = ["Salmon", "Sardines", "Trout", "Tilapia", "Cod", "Catfish", "Shrimp", "Canned light tuna"];
const MERCURY_LIMIT = ["Albacore tuna", "Halibut", "Mahi-mahi", "Grouper"];
const MERCURY_AVOID = ["Shark", "Swordfish", "King mackerel", "Tilefish", "Bigeye tuna", "Orange roughy", "Marlin"];

// ─── Component ────────────────────────────────────────────────────────────────

export default function MyPerfectPregnancyPage() {
  const { t, i18n } = useTranslation();
  const localizedPauseMessage = resolveGetawayLocalizedMessage(
    i18n.resolvedLanguage || i18n.language || "en",
    { key: "getaway.pregnancyPause" },
    PREGNANCY_PAUSE_MESSAGE,
  );
  if (!PREGNANCY_PAGE_VISIBLE && developmentComingSoonEnabled) {
    return (
      <ComingSoonPresentation
        title={t("pregnancyPage.comingSoonTitle")}
        description={localizedPauseMessage}
        headerLabel={t("routeTitles.pregnancy")}
        headerAriaLabel={t("pregnancyPage.pageHeader")}
        backHref="/lifestyle"
        backLabel={t("pregnancyPage.backToLifestyle")}
        testId="pregnancy-coming-soon"
      />
    );
  }
  return PREGNANCY_PAGE_VISIBLE ? <PregnancyPageContent /> : (
    <section
      className="text-white"
      data-testid="pregnancy-coming-soon"
      style={{ paddingTop: "env(safe-area-inset-top, 0px)" }}
    >
      <MobileHeaderGuard>
        <div
          aria-label={t("pregnancyPage.pageHeader")}
          className="border-b border-pink-500/20 bg-black/80 px-4 py-3"
        >
          <span className="text-base lg:text-sm font-semibold">{t("pregnancyPage.pageHeader")}</span>
          <span className="ml-2 text-sm lg:text-xs text-pink-300">{t("pregnancyPage.comingSoon")}</span>
        </div>
      </MobileHeaderGuard>
      <div className="mx-auto max-w-xl p-6">
        <h1 className="text-2xl font-semibold">{t("pregnancyPage.comingSoonTitle")}</h1>
        <p className="mt-4">{localizedPauseMessage}</p>
        <Link className="mt-6 inline-block underline" href="/lifestyle"><BackNavigationLabel label={t("pregnancyPage.backToLifestyle")} /></Link>
      </div>
    </section>
  );
}

function PregnancyPageContent() {
  const { t, i18n } = useTranslation();

  function localizedPregnancyMessage(
    key: PregnancyProtectedMessageKey,
    fallback: string,
  ) {
    return pregnancyProtectedResolver.resolve(
      i18n.resolvedLanguage || i18n.language || "en",
      { key },
      fallback,
    );
  }

  function localizedPregnancyNutrients(
    stage: Stage,
    nutrients: string[],
  ): string[] {
    return localizedPregnancyMessage(
      `pregnancy.stage.${stage}.nutrients`,
      nutrients.join(" · "),
    ).split(" · ");
  }

  function localizedPregnancySymptomSupport(
    stage: Stage,
    symptom: string,
    support: string,
  ): string {
    const symptomId = symptom.toLowerCase().replace(/[ _]+/g, "-");
    const key = `pregnancy.stage.${stage}.symptom.${symptomId}`;

    if (!Object.prototype.hasOwnProperty.call(
      pregnancyProtectedEnglish, key
    )) {
      return support;
    }

    return localizedPregnancyMessage(
      key as PregnancyProtectedMessageKey,
      support,
    );
  }

  const stageTranslationKeys: Record<string, string> = {
    "trying-to-conceive": "pregnancySupport.stage.tryingToConceive.label",
    "trimester-1": "pregnancySupport.stage.trimester1.label",
    "trimester-2": "pregnancySupport.stage.trimester2.label",
    "trimester-3": "pregnancySupport.stage.trimester3.label",
    "breastfeeding": "pregnancySupport.stage.breastfeeding.label",
    "postpartum": "pregnancyPage.postpartumRecovery",
  };

  const symptomTranslationKeys: Record<string, string> = {
    nausea: "nausea",
    heartburn: "heartburn",
    constipation: "constipation",
    fatigue: "fatigue",
    foodaversions: "foodAversions",
    swelling: "swelling",
    shortnessofbreath: "shortnessOfBreath",
    lowappetite: "lowAppetite",
  };

  function localizedStage(stage: string, fallback: string) {
    const key = stageTranslationKeys[stage];
    return key ? t(key) : fallback;
  }

  function localizedSymptom(symptom: string) {
    const id = symptom.toLowerCase().replace(/[ _-]/g, "");
    const key = symptomTranslationKeys[id];
    return key
      ? t(`pregnancySupport.symptom.${key}`)
      : symptom.replace(/_/g, " ");
  }
  const [, setLocation] = useLocation();
  const isDesktop = useIsDesktop();
  const { user, refreshUser } = useAuth();

  // ── Clinical paywall ─────────────────────────────────────────────────────
  const entitlements: string[] = (user as any)?.entitlements || [];
  const hasPregnancyAccess =
    entitlements.includes("pregnancy") || entitlements.includes("FULL_ACCESS");

  // Pregnancy context — loaded from API
  const [pregnancyData, setPregnancyData] = useState<{
    stage: Stage;
    weekOfPregnancy: number | null;
    symptoms: string[];
    isBreastfeeding: boolean;
    dueDate: string | null;
    trackingMode: string;
  } | null>(null);

  // UI state
  const [setupOpen, setSetupOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<"coach" | "learn" | "safety">(
    PREGNANCY_COACH_VISIBLE ? "coach" : "learn",
  );
  const [expandedSection, setExpandedSection] = useState<string | null>(null);

  // Coach state
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [bootstrapApplied, setBootstrapApplied] = useState(false);
  // Track which user the applied bootstrap belongs to
  const [bootstrapUserId, setBootstrapUserId] = useState<string | null>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  // Single bootstrap query — scoped by user ID to prevent cross-account cache leaks.
  // Disabled until user.id is available; enabled once authenticated.
  const {
    data: bootstrapData,
    isSuccess: bootstrapReady,
    isError: bootstrapFailed,
  } = useQuery({
    queryKey: ["pregnancy-bootstrap", user?.id ?? null],
    queryFn: async () => {
      const res = await fetch(apiUrl("/api/pregnancy/bootstrap"), {
        credentials: "include",
      });
      if (!res.ok) throw new Error("bootstrap failed");
      return res.json() as Promise<{
        messages: Message[];
        stage: Stage | null;
        weekOfPregnancy: number | null;
        symptoms: string[];
        isBreastfeeding: boolean;
        dueDate: string | null;
        trackingMode: string;
      }>;
    },
    enabled: !!user?.id,
    staleTime: 30_000,
    retry: 1,
  });

  // Reset all account-sensitive state whenever the authenticated user changes.
  // This prevents a prior account's messages/pregnancy data from remaining rendered
  // during an in-place account switch (e.g. shared device, devtools account swap).
  useEffect(() => {
    if (!user?.id) return;
    if (bootstrapUserId !== null && bootstrapUserId !== user.id) {
      setMessages([]);
      setPregnancyData(null);
      setBootstrapApplied(false);
      setBootstrapUserId(null);
    }
  }, [user?.id, bootstrapUserId]);

  // Apply bootstrap data once it arrives for the current user.
  // On terminal failure we still flip bootstrapApplied so historyLoaded becomes
  // true and the empty-state coach prompt is shown (mirrors old finally behavior).
  useEffect(() => {
    if (bootstrapApplied) return;
    if (bootstrapFailed) {
      setBootstrapApplied(true);
      setBootstrapUserId(user?.id ?? null);
      return;
    }
    if (!bootstrapReady || !bootstrapData) return;
    if (Array.isArray(bootstrapData.messages) && bootstrapData.messages.length > 0) {
      setMessages(bootstrapData.messages);
    }
    // Only overwrite pregnancy context when bootstrap returns a configured stage.
    // A null stage means the user hasn't set up pregnancy yet — preserve the
    // auth-user seed so the setup/unconfigured state renders correctly.
    if (bootstrapData.stage) {
      setPregnancyData({
        stage: bootstrapData.stage,
        weekOfPregnancy: bootstrapData.weekOfPregnancy,
        symptoms: bootstrapData.symptoms ?? [],
        isBreastfeeding: bootstrapData.isBreastfeeding ?? false,
        dueDate: bootstrapData.dueDate,
        trackingMode: bootstrapData.trackingMode ?? "manual",
      });
    }
    setBootstrapApplied(true);
    setBootstrapUserId(user?.id ?? null);
  }, [bootstrapReady, bootstrapFailed, bootstrapData, bootstrapApplied, user?.id]);

  // historyLoaded is true once bootstrap settles (success or failure)
  const historyLoaded = bootstrapApplied;

  // Seed from the already-loaded auth user immediately — no extra round-trip
  useEffect(() => {
    if (user) applyUserToPregnancyData(user);
  }, [user]);

  useEffect(() => {
    document.title = `${t("routeTitles.pregnancy")} | My Perfect Meals`;
  }, [t, i18n.resolvedLanguage, i18n.language]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  function applyUserToPregnancyData(u: any) {
    const status = derivePregnancyStatus(u);
    if (!status) {
      setPregnancyData(null);
      return;
    }
    setPregnancyData({
      stage: status.stage as Stage,
      weekOfPregnancy: status.weekOfPregnancy,
      symptoms: status.symptoms,
      isBreastfeeding: status.isBreastfeeding,
      dueDate: status.dueDate,
      trackingMode: status.trackingMode,
    });
  }

  async function loadPregnancyContext() {
    try {
      const freshUser = await refreshUser();
      applyUserToPregnancyData(freshUser);
    } catch {
      // ignore — user not logged in or network error
    }
  }

  async function startFresh() {
    setMessages([]);
    try {
      await fetch(apiUrl("/api/pregnancy/conversation"), {
        method: "DELETE",
        credentials: "include",
      });
    } catch {
      // Silently ignore — local state is already cleared
    }
  }

  async function sendMessage() {
    if (!input.trim() || loading) return;
    const userMsg: Message = { role: "user", content: input.trim() };
    const newHistory = [...messages, userMsg];
    setMessages(newHistory);
    setInput("");
    setLoading(true);

    try {
      // post() uses apiJSON(), which sends a native bearer only in Capacitor
      // and otherwise relies on the browser session cookie.
      const data = await post<{
        reply: string;
        stage: string;
        weekOfPregnancy: number | null;
        suggestedMealActions?: { actionType: string; label: string; mealIdea: string }[];
      }>(
        "/api/pregnancy/ask",
        {
          message: userMsg.content,
          conversationHistory: newHistory.slice(-10).map(m => ({ role: m.role, content: m.content })),
        }
      );

      if (typeof data.reply === "string" && data.reply) {
        const mealActions: MealAction[] = Array.isArray(data.suggestedMealActions)
          ? (data.suggestedMealActions.filter(
              (a) => a.actionType === "create_pregnancy_meal" && typeof a.label === "string" && typeof a.mealIdea === "string"
            ) as MealAction[]).slice(0, 2)
          : [];
        setMessages(prev => [
          ...prev,
          {
            role: "assistant",
            content: data.reply,
            suggestedMealActions: mealActions.length > 0 ? mealActions : undefined,
          },
        ]);
      } else {
        console.error("[PregnancyCoach] Unexpected response shape:", data);
        setMessages(prev => [...prev, { role: "assistant", content: t("pregnancyPage.coachEmptyResponse") }]);
      }
    } catch (err) {
      if (err instanceof ApiError) {
        let responseCode: string | undefined;

        try {
          const body = JSON.parse(err.body);
          if (typeof body?.code === "string") {
            responseCode = body.code;
          }
        } catch {
          // Non-JSON errors use localized status fallbacks.
        }

        let errorMsg = t("pregnancyPage.coachResponseError");

        if (
          err.status === 403 &&
          responseCode === "pregnancy_coming_soon"
        ) {
          errorMsg = resolveGetawayLocalizedMessage(
            i18n.resolvedLanguage || i18n.language || "en",
            { key: "getaway.pregnancyPause" },
            PREGNANCY_PAUSE_MESSAGE
          );
        } else if (err.status === 401) {
          errorMsg = t("pregnancyPage.coachSignInRequired");
        } else if (
          err.status === 403 &&
          responseCode === "CLINICAL_REQUIRED"
        ) {
          errorMsg = t("pregnancyPage.coachPlanRequired");
        } else if (err.status === 422) {
          errorMsg = pregnancyProtectedResolver.resolve(
            i18n.resolvedLanguage || i18n.language || "en",
            { key: "pregnancy.status.wholeFoodRejected" },
            pregnancyProtectedEnglish["pregnancy.status.wholeFoodRejected"]
          );
        } else if (err.status === 0) {
          errorMsg = t("pregnancyPage.coachNetworkError");
        } else if (err.status >= 500) {
          errorMsg = t("pregnancyPage.coachServerError");
        } else {
          errorMsg = t("pregnancyPage.coachStatusError", { status: err.status });
        }
        console.error("[PregnancyCoach] HTTP error:", err.status);
        setMessages(prev => [...prev, { role: "assistant", content: errorMsg }]);
      } else {
        console.error("[PregnancyCoach] Network error:", err);
        setMessages(prev => [...prev, { role: "assistant", content: t("pregnancyPage.coachNetworkError") }]);
      }
    } finally {
      setLoading(false);
    }
  }

  function handleBuildMeal(mealIdea: string) {
    setLocation(`/lifestyle/create-a-dish?idea=${encodeURIComponent(mealIdea)}`);
  }

  const stageInfo = pregnancyData ? STAGE_DATA[pregnancyData.stage] : null;

  const SUGGESTED_QUESTIONS: Record<Stage, string[]> = {
    "trying-to-conceive": [t("pregnancyPage.question_ttc1"), t("pregnancyPage.question_ttc2"), t("pregnancyPage.question_ttc3")],
    "trimester-1": [t("pregnancyPage.question_t1q1"), t("pregnancyPage.question_t1q2"), t("pregnancyPage.question_t1q3")],
    "trimester-2": [t("pregnancyPage.question_t2q1"), t("pregnancyPage.question_t2q2"), t("pregnancyPage.question_t2q3")],
    "trimester-3": [t("pregnancyPage.question_t3q1"), t("pregnancyPage.question_t3q2"), t("pregnancyPage.question_t3q3")],
    "breastfeeding": [t("pregnancyPage.question_bf1"), t("pregnancyPage.question_bf2"), t("pregnancyPage.question_bf3")],
    "postpartum": [t("pregnancyPage.question_pp1"), t("pregnancyPage.question_pp2"), t("pregnancyPage.question_pp3")],
  };

  const suggestions = pregnancyData ? SUGGESTED_QUESTIONS[pregnancyData.stage] : SUGGESTED_QUESTIONS["trimester-2"];

  if (!hasPregnancyAccess) {
    return (
      <div className="min-h-screen bg-gradient-to-b from-black via-orange-950/20 to-black text-white pb-20">
        <div className="sticky top-0 z-30 bg-black/80 backdrop-blur-xl border-b border-orange-500/20">
          <div className="flex items-center justify-between px-4 py-3">
            <button onClick={() => setLocation("/lifestyle")} className="p-1">
              <ArrowLeft className="w-5 h-5 text-white" /><span className="sr-only"><BackNavigationLabel /></span>
            </button>
            <div className="flex items-center gap-2">
              <span className="text-base">🩷</span>
              <span className="text-white font-semibold text-base lg:text-sm">{t("pregnancyPage.pageHeader")}</span>
            </div>
            <div className="w-8" />
          </div>
        </div>
        <div className="flex flex-col items-center justify-center min-h-[70vh] px-6 text-center gap-6">
          <div className="w-20 h-20 rounded-full bg-orange-600/20 border border-orange-500/30 flex items-center justify-center">
            <Baby className="w-10 h-10 text-orange-400" />
          </div>
          <div className="space-y-2">
            <h2 className="text-2xl font-bold text-white">{t("routeTitles.pregnancy")}™</h2>
            <p hidden={!PREGNANCY_CUSTOMER_AVAILABLE} className="text-white text-base lg:text-sm max-w-xs leading-relaxed">
              {t("pregnancyPage.paywallDescription")}
            </p>
          </div>
          <div className="bg-orange-950/40 border border-orange-500/30 rounded-2xl px-5 py-4 max-w-xs w-full space-y-3">
            <p className="text-orange-300 font-semibold text-base lg:text-sm">{t("pregnancyPage.clinicalRequired")}</p>
            <ul hidden={!PREGNANCY_CUSTOMER_AVAILABLE} className="text-white text-sm lg:text-xs text-left space-y-1.5">
              <li>✓ {t("pregnancyPage.paywallMealProtocols")}</li>
              <li>✓ {t("pregnancyPage.paywallCoach")}</li>
              <li>✓ {t("pregnancyPage.paywallFoodSafety")}</li>
              <li>✓ {t("pregnancyPage.paywallSymptoms")}</li>
              <li>✓ {t("pregnancyPage.paywallPostpartum")}</li>
            </ul>
          </div>
          <button
            onClick={() => setLocation("/pricing")}
            className="bg-orange-600 hover:bg-orange-500 text-white font-semibold rounded-xl px-8 py-3 text-base lg:text-sm w-full max-w-xs"
          >
            {t("pregnancyPage.viewClinical")}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div
      className="min-h-screen text-white pb-36"
      style={{
        backgroundImage: "linear-gradient(rgba(2,8,14,0.80), rgba(1,5,12,0.76)), url('/images/pregnancy-hero-bg.jpg')",
        backgroundSize: "cover",
        backgroundPosition: "center",
        backgroundAttachment: "fixed",
      }}
    >

      {/* Header — mobile only; DesktopHeader handles title on desktop */}
      <MobileHeaderGuard>
        <div className="sticky top-0 z-30 bg-black/80 backdrop-blur-xl border-b border-pink-500/20" style={{ paddingTop: "env(safe-area-inset-top, 0px)" }}>
          <div className="flex items-center justify-between px-4 py-3">
            <div className="flex items-center gap-2">
              <span className="text-base">🩷</span>
              <span className="text-white font-semibold text-base lg:text-sm">{t("pregnancyPage.pageHeader")}</span>
            </div>
            <MedicalSourcesInfo asPillButton />
          </div>
        </div>
      </MobileHeaderGuard>

      <div className="px-4 pt-4 space-y-4 max-w-lg mx-auto">
        {!isDesktop && (
          <button
            onClick={() => setLocation("/lifestyle")}
            className="flex items-center gap-1.5 text-orange-400 hover:text-orange-300 transition-colors"
          >
            <ArrowLeft className="h-4 w-4" />
            <span className="text-base lg:text-sm font-medium"><BackNavigationLabel /></span>
          </button>
        )}

        {/* Hub Intro — matches Pairings Hub pattern */}
        <div className="text-center mb-2">
          <h2 className="text-2xl font-bold text-white mb-2">{t("pregnancyPage.nutritionTitle")}</h2>
          <p hidden className="text-base lg:text-sm text-white">{t("pregnancyPage.hiddenSubtitle")}</p>
        </div>
        <div className="flex justify-end">
          <HowThisWorksLink featureKey="pregnancy" labelKey="tutorialControl.howItWorks" className="[&>span]:!block [&>span]:!text-white [&>span]:!text-sm lg:[&>span]:!text-xs" />
        </div>

        {/* Hero card */}
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          className="relative rounded-2xl overflow-hidden bg-gradient-to-br from-pink-950/60 via-black to-orange-950/30 border border-pink-500/30 p-4"
        >
          {stageInfo ? (
            <>
              {/* Protocol active indicator */}
              <div hidden={!PREGNANCY_CUSTOMER_AVAILABLE} className="flex items-center gap-1.5 mb-3" style={!PREGNANCY_CUSTOMER_AVAILABLE ? { display: "none" } : undefined}>
                <span className="w-2 h-2 rounded-full bg-green-400 flex-shrink-0" />
                <p className="text-green-300 text-sm lg:text-xs font-semibold">{t("pregnancyPage.protocolActive")}</p>
              </div>

              {/* Week + trimester — primary status */}
              {pregnancyData?.weekOfPregnancy ? (
                <p className="text-white font-bold text-3xl leading-none">
                  {t("pregnancyPage.week", { week: pregnancyData.weekOfPregnancy })}
                  <span className="text-pink-300 font-medium text-base ml-3">
                    {stageInfo.emoji} {localizedStage(pregnancyData?.stage ?? "", stageInfo.label)}
                  </span>
                </p>
              ) : (
                <div className="flex items-center gap-2">
                  <span className="text-2xl">{stageInfo.emoji}</span>
                  <p className="text-white font-bold text-xl">{localizedStage(pregnancyData?.stage ?? "", stageInfo.label)}</p>
                </div>
              )}

              {/* Due date */}
              {pregnancyData?.dueDate && (
                <p className="text-white text-sm lg:text-xs mt-1.5">
                  {t("pregnancyPage.dueDate")}{" "}
                  <span className="text-white">
                    {new Date(pregnancyData.dueDate + "T12:00:00").toLocaleDateString(i18n.resolvedLanguage || i18n.language || "en", {
                      year: "numeric", month: "long", day: "numeric",
                    })}
                  </span>
                </p>
              )}

              {/* Next milestone */}
              {(() => {
                const ps = derivePregnancyStatus(
                  user,
                  (key, count) => t(key, count === undefined ? {} : { count }),
                );
                if (!ps?.nextMilestone) return null;
                return (
                  <p className="text-pink-300 text-sm lg:text-xs mt-1 font-medium">
                    {t("pregnancyPage.next")} {ps.nextMilestone}
                  </p>
                );
              })()}

              {/* Active symptoms */}
              {pregnancyData?.symptoms && pregnancyData.symptoms.length > 0 && (
                <div className="mt-3 pt-3 border-t border-white/10">
                  <p className="text-white text-sm lg:text-xs mb-1.5">{t("pregnancyPage.trackedSymptoms")}</p>
                  <div className="flex flex-wrap gap-1.5">
                    {pregnancyData.symptoms.map(s => (
                      <span key={s} className="text-sm lg:text-xs px-2 py-0.5 rounded-full bg-pink-900/40 border border-pink-500/30 text-pink-200">
                        {localizedSymptom(s)}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {/* Action buttons */}
              <div className="flex gap-2 mt-4 pt-3 border-t border-white/10">
                {PREGNANCY_COACH_VISIBLE && <button
                  onClick={() => setActiveTab("coach")}
                  className="flex-1 py-2 rounded-xl text-sm lg:text-xs font-semibold bg-pink-700/50 border border-pink-400/40 text-white active:scale-95 transition-all"
                >
                  {t("pregnancyPage.askCoach")}
                </button>}
                <button
                  onClick={() => setSetupOpen(true)}
                  className="flex-1 py-2 rounded-xl text-sm lg:text-xs font-semibold bg-white/8 border border-white/15 text-white active:scale-95 transition-all"
                >
                  {t("pregnancyPage.updateProtocol")}
                </button>
              </div>
            </>
          ) : (
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-white font-bold text-lg">{t("pregnancyPage.setupTitle")}</p>
                <p hidden={!PREGNANCY_CUSTOMER_AVAILABLE} className="text-white text-sm lg:text-xs mt-1 leading-relaxed">
                  {t("pregnancyPage.setupDescription")}
                </p>
              </div>
              <button
                onClick={() => setSetupOpen(true)}
                className="shrink-0 text-sm lg:text-xs px-3 py-1.5 rounded-full bg-pink-600/40 border border-pink-400/40 text-pink-200 active:scale-95 transition-all"
              >
                {t("pregnancyPage.setupButton")}
              </button>
            </div>
          )}
        </motion.div>

        {/* Nutrient priorities — quick view */}
        {stageInfo && stageInfo.nutrients.length > 0 && (
          <motion.div
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.1 }}
            className="rounded-xl bg-white/5 border border-white/10 p-3"
          >
            <div className="flex items-center gap-2 mb-2">
              <Leaf className="w-4 h-4 text-green-400" />
              <p className="text-green-300 text-base lg:text-sm font-semibold">{t("pregnancyPage.currentNutrients")}</p>
            </div>
            <ul className="space-y-1">
              {localizedPregnancyNutrients(
                pregnancyData!.stage,
                stageInfo.nutrients,
              ).map((n, i) => (
                <li key={i} className="text-white text-sm lg:text-xs flex items-start gap-1.5">
                  <span className="text-green-400 mt-0.5">•</span> {n}
                </li>
              ))}
            </ul>
          </motion.div>
        )}


        {/* Tab nav */}
        <div className="flex gap-2">
          {(["coach", "learn", "safety"] as const)
            .filter(tab => tab !== "coach" || PREGNANCY_COACH_VISIBLE).map(tab => (
            <button
              key={tab}
              onClick={() => setActiveTab(tab)}
              className={`flex-1 py-2 rounded-xl text-sm lg:text-xs font-semibold transition-all border ${
                activeTab === tab
                  ? "bg-pink-700/50 border-pink-400/50 text-white"
                  : "bg-white/5 border-white/10 text-white"
              }`}
            >
              {t(tab === "coach" ? "pregnancyPage.askCoach" : tab === "learn" ? "pregnancyPage.learn" : "pregnancyPage.foodSafety")}
            </button>
          ))}
        </div>

        <AnimatePresence mode="wait">
          {/* ── ASK PREGNANCY COACH ── */}
          {PREGNANCY_COACH_VISIBLE && activeTab === "coach" && (
            <motion.div
              key="coach"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="space-y-3"
            >
              {/* Start Fresh button — only shown when there is conversation history */}
              {messages.length > 0 && (
                <div className="flex justify-end">
                  <button
                    onClick={startFresh}
                    disabled={loading}
                    className="text-sm lg:text-xs text-white hover:text-white transition-colors px-2 py-1 rounded-lg hover:bg-white/5"
                  >
                    {t("pregnancyPage.startFresh")}
                  </button>
                </div>
              )}

              {/* Messages */}
              {messages.length === 0 && historyLoaded && (
                <div className="rounded-xl bg-gradient-to-br from-pink-950/40 to-black border border-pink-500/20 p-4">
                  <div className="flex items-center gap-2 mb-2">
                    <Baby className="w-5 h-5 text-pink-400" />
                    <p className="text-pink-300 font-semibold text-base lg:text-sm">{t("pregnancyPage.coachTitle")}</p>
                  </div>
                  <p className="text-white text-base lg:text-sm leading-relaxed mb-3">
                    {t("pregnancyPage.coachGreeting")}
                  </p>
                  <p className="text-white text-sm lg:text-xs mb-2">{t("pregnancyPage.tryAsking")}</p>
                  <div className="space-y-1.5">
                    {suggestions.map((q, i) => (
                      <button
                        key={i}
                        onClick={() => setInput(q)}
                        className="w-full text-left text-sm lg:text-xs px-3 py-2 rounded-lg bg-white/5 border border-white/10 text-white active:bg-white/10 transition-all"
                      >
                        {q}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {messages.map((msg, i) => (
                <div key={i} className={`flex flex-col ${msg.role === "user" ? "items-end" : "items-start"}`}>
                  <div className={`flex ${msg.role === "user" ? "justify-end" : "justify-start"} w-full`}>
                    {msg.role === "assistant" && (
                      <span className="mr-2 mt-1 text-base flex-shrink-0">🩷</span>
                    )}
                    <div
                      className={`max-w-[85%] rounded-2xl px-3 py-2.5 text-base lg:text-sm leading-relaxed whitespace-pre-wrap ${
                        msg.role === "user"
                          ? "bg-orange-600/80 text-white rounded-br-sm"
                          : "bg-white/10 text-white rounded-bl-sm"
                      }`}
                    >
                      {msg.content}
                    </div>
                  </div>
                  {msg.role === "assistant" && msg.suggestedMealActions && msg.suggestedMealActions.length > 0 && (
                    <div className="flex flex-col gap-2 mt-2 ml-8 w-full max-w-[85%]">
                      {msg.suggestedMealActions.map((action, ai) => (
                        <button
                          key={ai}
                          onClick={() => handleBuildMeal(action.mealIdea)}
                          className="flex items-center gap-2 px-3 py-2 rounded-xl bg-orange-600/80 border border-orange-400/50 text-white text-sm lg:text-xs font-semibold active:scale-95 transition-all text-left"
                        >
                          <span className="text-base lg:text-sm">🍳</span>
                          <span>{action.label} →</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              ))}

              {loading && (
                <div className="flex justify-start">
                  <span className="mr-2 text-base">🩷</span>
                  <div className="bg-white/10 rounded-2xl rounded-bl-sm px-3 py-2.5">
                    <div className="flex gap-1">
                      <div className="w-1.5 h-1.5 bg-pink-400/60 rounded-full animate-bounce" style={{ animationDelay: "0ms" }} />
                      <div className="w-1.5 h-1.5 bg-pink-400/60 rounded-full animate-bounce" style={{ animationDelay: "150ms" }} />
                      <div className="w-1.5 h-1.5 bg-pink-400/60 rounded-full animate-bounce" style={{ animationDelay: "300ms" }} />
                    </div>
                  </div>
                </div>
              )}

              <div ref={messagesEndRef} />

              {/* Input */}
              <div className="flex gap-2 items-end">
                <textarea
                  value={input}
                  onChange={e => setInput(e.target.value)}
                  onKeyDown={e => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); sendMessage(); } }}
                  placeholder={t("pregnancyPage.coachPlaceholder")}
                  rows={2}
                  className="flex-1 bg-white/10 border border-white/20 rounded-xl px-3 py-2.5 text-white text-base lg:text-sm placeholder-white/80 focus:outline-none focus:border-pink-400/60 resize-none"
                />
                <VoiceInputButton
                  value={input}
                  onChange={setInput}
                  disabled={loading}
                  label={t("pregnancyPage.voiceInput")}
                  className="shrink-0"
                />
                <button
                  onClick={sendMessage}
                  disabled={!input.trim() || loading}
                  className="p-3 rounded-xl bg-pink-600/70 border border-pink-400/40 text-white disabled:opacity-40 active:scale-95 transition-all"
                >
                  <Send className="w-4 h-4" />
                </button>
              </div>

              <p className="text-white text-sm lg:text-xs text-center leading-relaxed">
                Pregnancy Coach provides nutrition education only — not medical advice. Always follow your OB/GYN or midwife&apos;s guidance.
              </p>
            </motion.div>
          )}

          {/* ── LEARN ABOUT YOUR STAGE ── */}
          {activeTab === "learn" && (
            <motion.div
              key="learn"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="space-y-3"
            >
              {/* How the System Adapts — shown at the top of the Learn tab */}
              <div hidden className="rounded-xl bg-pink-950/40 border border-pink-500/20 p-4 space-y-3">
                <div className="flex items-center gap-2">
                  <BookOpen className="w-4 h-4 text-pink-300 flex-shrink-0" />
                  <p className="text-pink-200 text-base lg:text-sm font-semibold">{t("pregnancyPage.adaptsTitle")}</p>
                </div>
                <p className="text-white text-sm lg:text-xs leading-relaxed">
                  {localizedPregnancyMessage(
                      "pregnancy.adaptation.overview",
                      pregnancyProtectedEnglish["pregnancy.adaptation.overview"],
                    )}
                </p>
                <div className="space-y-2.5">
                  <div>
                    <p className="text-white text-sm lg:text-xs font-semibold mb-1">{t("pregnancyPage.adaptsFoodSafety")}</p>
                    <p className="text-white text-sm lg:text-xs leading-relaxed">{localizedPregnancyMessage(
                      "pregnancy.adaptation.foodSafety",
                      pregnancyProtectedEnglish["pregnancy.adaptation.foodSafety"],
                    )}</p>
                  </div>
                  <div>
                    <p className="text-white text-sm lg:text-xs font-semibold mb-1">{t("pregnancyPage.adaptsNutrients")}</p>
                    <p className="text-white text-sm lg:text-xs leading-relaxed">{localizedPregnancyMessage(
                      "pregnancy.adaptation.nutrients",
                      pregnancyProtectedEnglish["pregnancy.adaptation.nutrients"],
                    )}</p>
                  </div>
                  <div>
                    <p className="text-white text-sm lg:text-xs font-semibold mb-1">{t("pregnancyPage.adaptsSymptoms")}</p>
                    <p className="text-white text-sm lg:text-xs leading-relaxed">{localizedPregnancyMessage(
                      "pregnancy.adaptation.symptoms",
                      pregnancyProtectedEnglish["pregnancy.adaptation.symptoms"],
                    )}</p>
                  </div>
                  <div>
                    <p className="text-white text-sm lg:text-xs font-semibold mb-1">{t("pregnancyPage.adaptsProtocols")}</p>
                    <p className="text-white text-sm lg:text-xs leading-relaxed">{localizedPregnancyMessage(
                      "pregnancy.adaptation.protocols",
                      pregnancyProtectedEnglish["pregnancy.adaptation.protocols"],
                    )}</p>
                  </div>
                </div>
              </div>

              <p className="text-white text-sm lg:text-xs px-1 pt-1">{t("pregnancyPage.stageReference")}</p>

              {Object.entries(STAGE_DATA).map(([stageKey, data]) => {
                const isExpanded = expandedSection === stageKey;
                const isCurrentStage = pregnancyData?.stage === stageKey;
                return (
                  <div
                    key={stageKey}
                    className={`rounded-xl border overflow-hidden ${
                      isCurrentStage
                        ? "border-pink-400/50 bg-pink-950/30"
                        : "border-white/10 bg-white/5"
                    }`}
                  >
                    <button
                      onClick={() => setExpandedSection(isExpanded ? null : stageKey)}
                      className="w-full flex items-center justify-between p-3 text-left"
                    >
                      <div className="flex items-center gap-2">
                        <span className="text-lg">{data.emoji}</span>
                        <div>
                          <p className={`text-base lg:text-sm font-semibold ${isCurrentStage ? "text-pink-200" : "text-white"}`}>
                            {localizedStage(stageKey, data.label)}
                            {isCurrentStage && <span className="ml-2 text-sm lg:text-xs text-pink-400">{t("pregnancyPage.youAreHere")}</span>}
                          </p>
                          <p className="text-white text-sm lg:text-xs">{localizedPregnancyMessage(
                            `pregnancy.stage.${stageKey as Stage}.focus`,
                            data.focus,
                          )}</p>
                        </div>
                      </div>
                      {isExpanded
                        ? <ChevronUp className="w-4 h-4 text-white flex-shrink-0" />
                        : <ChevronDown className="w-4 h-4 text-white flex-shrink-0" />
                      }
                    </button>
                    {isExpanded && (
                      <div className="px-3 pb-3 space-y-3 border-t border-white/10 pt-3">
                        <div>
                          <p className="text-orange-300 text-sm lg:text-xs font-semibold mb-1">{t("pregnancyPage.calorieGuidance")}</p>
                          <p className="text-white text-sm lg:text-xs">
                            {localizedPregnancyMessage(
                              `pregnancy.stage.${stageKey as Stage}.calorieNote`,
                              data.calorieNote,
                            )}
                          </p>
                        </div>
                        <div>
                          <p className="text-green-300 text-sm lg:text-xs font-semibold mb-1.5">{t("pregnancyPage.priorityNutrients")}</p>
                          <ul className="space-y-1">
                            {localizedPregnancyNutrients(
                              stageKey as Stage,
                              data.nutrients,
                            ).map((n, i) => (
                              <li key={i} className="text-white text-sm lg:text-xs flex items-start gap-1.5">
                                <span className="text-green-400 mt-0.5 flex-shrink-0">•</span> {n}
                              </li>
                            ))}
                          </ul>
                        </div>
                        {data.symptoms.length > 0 && (
                          <div>
                            <p className="text-yellow-300 text-sm lg:text-xs font-semibold mb-1.5">{t("pregnancyPage.symptomSupport")}</p>
                            <ul className="space-y-2">
                              {data.symptoms.map((s, i) => (
                                <li key={i} className="text-sm lg:text-xs">
                                  <span className="text-white font-medium">{localizedSymptom(s.symptom)}:</span>{" "}
                                  <span className="text-white">
                                    {localizedPregnancySymptomSupport(
                                      stageKey as Stage,
                                      s.symptom,
                                      s.support,
                                    )}
                                  </span>
                                </li>
                              ))}
                            </ul>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </motion.div>
          )}

          {/* ── FOOD SAFETY ── */}
          {activeTab === "safety" && (
            <motion.div
              key="safety"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="space-y-4"
            >
              {/* Hard blocks */}
              <div className="rounded-xl bg-red-950/30 border border-red-500/30 p-3">
                <div className="flex items-center gap-2 mb-2">
                  <ShieldCheck className="w-4 h-4 text-red-400" />
                  <p className="text-red-300 text-base lg:text-sm font-semibold">{t("pregnancyPage.alwaysAvoid")}</p>
                </div>
                <ul className="space-y-1.5">
                  {([
                    "pregnancy.alwaysAvoid.alcohol",
                    "pregnancy.alwaysAvoid.rawFish",
                    "pregnancy.alwaysAvoid.rawEggs",
                    "pregnancy.alwaysAvoid.deliMeats",
                    "pregnancy.alwaysAvoid.smokedSeafood",
                    "pregnancy.alwaysAvoid.unpasteurizedDairy",
                    "pregnancy.alwaysAvoid.rawSprouts",
                    "pregnancy.alwaysAvoid.highMercuryFish",
                  ] as const).map((item, i) => (
                    <li
                      key={i}
                      hidden={
                        item === "pregnancy.alwaysAvoid.smokedSeafood" ||
                        item === "pregnancy.alwaysAvoid.highMercuryFish"
                      }
                      className="text-white text-sm lg:text-xs gap-2"
                      style={{ display: (
                        item === "pregnancy.alwaysAvoid.smokedSeafood" ||
                        item === "pregnancy.alwaysAvoid.highMercuryFish"
                      ) ? "none" : "flex" }}
                    >
                      <span className="text-red-400 flex-shrink-0 mt-0.5">✗</span>{" "}
                      {localizedPregnancyMessage(
                        item,
                        pregnancyProtectedEnglish[item],
                      )}
                    </li>
                  ))}
                </ul>
                <p className="text-white text-sm lg:text-xs mt-2">{t("pregnancyPage.sourceAll")}</p>
              </div>

              {/* Mercury tiers */}
              <div className="rounded-xl bg-white/5 border border-white/10 p-3">
                <div className="flex items-center gap-2 mb-2">
                  <ShieldCheck className="w-4 h-4 text-blue-400" />
                  <p className="text-blue-300 text-base lg:text-sm font-semibold">{t("pregnancyPage.mercuryGuide")}</p>
                </div>
                <div className="space-y-3">
                  <div>
                    <p className="text-green-300 text-sm lg:text-xs font-semibold mb-1">{localizedPregnancyMessage(
                      "pregnancy.mercury.preferredHeading",
                      pregnancyProtectedEnglish["pregnancy.mercury.preferredHeading"],
                    )}</p>
                    <p className="text-white text-sm lg:text-xs">{localizedPregnancyMessage(
                      "pregnancy.mercury.preferredFish",
                      MERCURY_PREFERRED.join(" · "),
                    )}</p>
                  </div>
                  <div>
                    <p className="text-yellow-300 text-sm lg:text-xs font-semibold mb-1">{localizedPregnancyMessage(
                      "pregnancy.mercury.limitHeading",
                      pregnancyProtectedEnglish["pregnancy.mercury.limitHeading"],
                    )}</p>
                    <p className="text-white text-sm lg:text-xs">{localizedPregnancyMessage(
                      "pregnancy.mercury.limitFish",
                      MERCURY_LIMIT.join(" · "),
                    )}</p>
                  </div>
                  <div>
                    <p className="text-red-300 text-sm lg:text-xs font-semibold mb-1">{localizedPregnancyMessage(
                      "pregnancy.mercury.avoidHeading",
                      pregnancyProtectedEnglish["pregnancy.mercury.avoidHeading"],
                    )}</p>
                    <p className="text-white text-sm lg:text-xs">{localizedPregnancyMessage(
                      "pregnancy.mercury.avoidFish",
                      MERCURY_AVOID.join(" · "),
                    )}</p>
                  </div>
                </div>
                <p className="text-white text-sm lg:text-xs mt-2">{t("pregnancyPage.sourceMercury")}</p>
              </div>

              {/* Listeria guide */}
              <div className="rounded-xl bg-amber-950/20 border border-amber-500/20 p-3">
                <div className="flex items-center gap-2 mb-2">
                  <ShieldCheck className="w-4 h-4 text-amber-400" />
                  <p className="text-amber-300 text-base lg:text-sm font-semibold">{t("pregnancyPage.listeriaGuide")}</p>
                </div>
                <ul className="space-y-1.5">
                  {[
                    localizedPregnancyMessage(
                      "pregnancy.listeria.deliMeats",
                      pregnancyProtectedEnglish["pregnancy.listeria.deliMeats"],
                    ),
                    localizedPregnancyMessage(
                      "pregnancy.listeria.pates",
                      pregnancyProtectedEnglish["pregnancy.listeria.pates"],
                    ),
                    localizedPregnancyMessage(
                      "pregnancy.listeria.softCheeses",
                      pregnancyProtectedEnglish["pregnancy.listeria.softCheeses"],
                    ),
                    localizedPregnancyMessage(
                      "pregnancy.listeria.smokedSeafood",
                      pregnancyProtectedEnglish["pregnancy.listeria.smokedSeafood"],
                    ),
                    localizedPregnancyMessage(
                      "pregnancy.listeria.rawSprouts",
                      pregnancyProtectedEnglish["pregnancy.listeria.rawSprouts"],
                    ),
                    localizedPregnancyMessage(
                      "pregnancy.listeria.milkJuice",
                      pregnancyProtectedEnglish["pregnancy.listeria.milkJuice"],
                    ),
                  ].map((item, i) => (
                    <li key={i} className="text-white text-sm lg:text-xs flex items-start gap-2">
                      <span className="text-amber-400 flex-shrink-0 mt-0.5">⚠</span> {item}
                    </li>
                  ))}
                </ul>
                <p className="text-white text-sm lg:text-xs mt-2">{t("pregnancyPage.sourceListeria")}</p>
              </div>

              {/* Safe cheeses */}
              <div className="rounded-xl bg-white/5 border border-white/10 p-3">
                <p className="text-green-300 text-sm lg:text-xs font-semibold mb-1.5">{localizedPregnancyMessage(
                      "pregnancy.safeCheesesHeading",
                      pregnancyProtectedEnglish["pregnancy.safeCheesesHeading"],
                    )}</p>
                <p className="text-white text-sm lg:text-xs">
                  {localizedPregnancyMessage(
                      "pregnancy.safeCheeses",
                      pregnancyProtectedEnglish["pregnancy.safeCheeses"],
                    )}
                </p>
              </div>

              <div className="bg-white/5 border border-white/10 rounded-xl p-3">
                <p className="text-white text-sm lg:text-xs leading-relaxed">
                  {localizedPregnancyMessage(
                      "pregnancy.foodSafetyDisclaimer",
                      pregnancyProtectedEnglish["pregnancy.foodSafetyDisclaimer"],
                    )}
                </p>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* Setup modal */}
      <PregnancySupportSetupModal
        open={setupOpen}
        onOpenChange={setSetupOpen}
        onSaved={({ stage, dueDate }) => {
          loadPregnancyContext();
        }}
      />
    </div>
  );
}
