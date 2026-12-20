import { BackNavigationLabel } from "@/components/navigation/BackNavigationLabel";
import { useState, useEffect } from "react";
import { useTranslation } from "react-i18next";
import { BC_HEADER } from "@/components/BusinessCenterShell";
import { useIsDesktop } from "@/hooks/useIsDesktop";
import { useLocation } from "wouter";
import { FeatureUpgradeModal } from "@/components/modals/FeatureUpgradeModal";
import { useAuth } from "@/contexts/AuthContext";
import { isProOrAbove } from "@/lib/subscriptionCheck";
import { OFFICIAL_YOUTUBE_CHANNEL_URL } from "@/lib/tutorialVideoRegistry";
import {
  ArrowLeft, ChevronRight, Calculator,
  GraduationCap, PlayCircle, ExternalLink,
} from "lucide-react";
import { motion } from "framer-motion";
import { apiRequest } from "@/lib/queryClient";

const COMMISSION_RATE = 0.30;

function EarningsCalculator() {
  const { t, i18n } = useTranslation();
  const [referrals, setReferrals] = useState(50);
  const [subValue, setSubValue] = useState(29.99);

  const monthly = referrals * subValue * COMMISSION_RATE;

  const money = (value: number) =>
    new Intl.NumberFormat(i18n.resolvedLanguage || i18n.language || "en-US", {
      style: "currency",
      currency: "USD",
    }).format(value);

  const plans = [
    { name: "Essential", price: 19.99 },
    { name: "Pro", price: 29.99 },
    { name: "Clinical", price: 44.99 },
  ];

  return (
    <section className="rounded-2xl bg-black/55 border border-orange-500/30 p-5 space-y-4">
      <h2 className="text-lg font-bold text-white flex items-center gap-2">
        <Calculator className="h-5 w-5 text-orange-400" />
        {t("affiliateOverview.calculator")}
      </h2>

      <div className="space-y-2">
        <label htmlFor="affiliate-plan" className="text-sm font-semibold text-white">
          {t("affiliateOverview.customerPlan")}
        </label>
        <select
          id="affiliate-plan"
          value={subValue}
          onChange={(e) => setSubValue(Number(e.target.value))}
          className="w-full rounded-xl bg-neutral-900 border border-white/20 px-3 py-3 text-white text-sm"
        >
          {plans.map((plan) => (
            <option key={plan.name} value={plan.price}>
              {plan.name} — {t("affiliateOverview.monthlyPrice", { price: money(plan.price) })}
            </option>
          ))}
        </select>
      </div>

      <div className="space-y-2">
        <div className="flex items-center justify-between gap-3">
          <label htmlFor="affiliate-referrals" className="text-sm font-semibold text-white">
            {t("affiliateOverview.customers")}
          </label>
          <output htmlFor="affiliate-referrals" className="text-2xl font-bold text-orange-400 tabular-nums">
            {referrals}
          </output>
        </div>
        <input
          id="affiliate-referrals"
          type="range"
          min={0}
          max={500}
          step={1}
          value={referrals}
          onChange={(e) => setReferrals(Number(e.target.value))}
          className="w-full h-8 accent-orange-500 cursor-pointer"
        />
        <div className="flex justify-between text-sm text-white">
          <span>0</span>
          <span>500</span>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {[
          { label: "monthly", value: monthly },
          { label: "annual", value: monthly * 12 },
          { label: "fullTerm", value: monthly * 24 },
        ].map((item, index) => (
          <div
            key={item.label}
            className={`rounded-xl border border-emerald-500/25 bg-emerald-950/30 p-4 ${index === 2 ? "sm:col-span-2" : ""}`}
          >
            <p className="text-sm text-white">
              {t(`affiliateOverview.${item.label}`)}
            </p>
            <p className="text-2xl font-bold text-emerald-300 tabular-nums break-words">
              {money(item.value)}
            </p>
          </div>
        ))}
      </div>

      <p className="text-sm text-white leading-relaxed">
        {t("affiliateOverview.estimateNote")}
      </p>
    </section>
  );
}

interface AffiliateAccount {
  scope?: "personal" | "organization";
  affiliateTrack?: string | null;
  isActive?: boolean;
  hasLinkedRewardful?: boolean;
  activatedAt?: string | null;
  requiredPhases?: string | null;
  phase1CompletedAt?: string | null;
  phase2CompletedAt?: string | null;
  academyProgression?: {
    phase1: { complete: boolean; completed: number; total: number };
    phase2: { complete: boolean; completed: number; total: number };
    specialist: { eligible: boolean; complete: boolean };
    summary: { coreComplete: boolean };
    nextStep: { route: string; label: string };
  } | null;
}

function StatusPanel({
  acct,
  hasPro,
}: {
  acct: AffiliateAccount | null;
  hasPro: boolean;
}) {
  const { t } = useTranslation();
  const isActive = Boolean(acct?.isActive || acct?.activatedAt || acct?.hasLinkedRewardful);
  const phase1 = acct?.academyProgression?.phase1;
  const phase2 = acct?.academyProgression?.phase2;
  const specialist = acct?.academyProgression?.specialist;

  const phase1Complete = Boolean(phase1?.complete || acct?.phase1CompletedAt);
  const phase2Complete = Boolean(phase2?.complete || acct?.phase2CompletedAt);
  const specialistComplete = Boolean(
    specialist?.complete || acct?.academyProgression?.summary?.coreComplete || (phase1Complete && phase2Complete),
  );
  const hasTrack = Boolean(acct?.affiliateTrack || phase1Complete || phase2Complete || isActive);
  const dashboardAvailable = isActive && hasPro;

  const phase1Text = phase1Complete
    ? t("affiliateProgress.status.complete")
    : phase1 && phase1.completed > 0
      ? t("affiliateProgress.status.inProgress", { completed: phase1.completed, total: phase1.total || 9 })
      : t("affiliateProgress.status.notStarted");

  const phase2Text = phase2Complete
    ? t("affiliateProgress.status.complete")
    : phase2 && phase2.completed > 0
      ? t("affiliateProgress.status.inProgress", { completed: phase2.completed, total: phase2.total || 6 })
      : t("affiliateProgress.status.notStarted");

  const dot = (done: boolean, partial?: boolean) => (
    <div
      className={`h-4 w-4 rounded-full border flex-shrink-0 flex items-center justify-center ${
        done
          ? "bg-green-500 border-green-500"
          : partial
          ? "border-orange-400 bg-orange-400/20"
          : "border-gray-500"
      }`}
    >
      {done && (
        <svg className="w-2.5 h-2.5 text-white" fill="none" viewBox="0 0 12 12">
          <path d="M2 6l3 3 5-5" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      )}
    </div>
  );

  const milestones: Array<{
    key: string;
    label: string;
    status: string;
    done: boolean;
    partial?: boolean;
  }> = [
    {
      key: "subscription",
      label: t("affiliateProgress.steps.subscription"),
      status: hasPro ? t("affiliateProgress.status.eligible") : t("affiliateProgress.status.upgradeRequired"),
      done: hasPro,
    },
    {
      key: "enrollment",
      label: t("affiliateProgress.steps.enrollment"),
      status: hasTrack ? t("affiliateProgress.status.enrolled") : t("affiliateProgress.status.notStarted"),
      done: hasTrack,
    },
    {
      key: "phase1",
      label: t("affiliateProgress.steps.phase1"),
      status: phase1Text,
      done: phase1Complete,
      partial: Boolean(!phase1Complete && phase1 && phase1.completed > 0),
    },
    {
      key: "phase2",
      label: t("affiliateProgress.steps.phase2"),
      status: phase2Text,
      done: phase2Complete,
      partial: Boolean(!phase2Complete && phase2 && phase2.completed > 0),
    },
    {
      key: "specialist",
      label: t("affiliateProgress.steps.specialist"),
      status: specialistComplete ? t("affiliateProgress.status.complete") : t("affiliateProgress.status.pending"),
      done: specialistComplete,
    },
    {
      key: "activation",
      label: t("affiliateProgress.steps.activation"),
      status: isActive
        ? t("affiliateProgress.status.active")
        : specialistComplete && hasPro
          ? t("affiliateProgress.status.readyToActivate")
          : t("affiliateProgress.status.pending"),
      done: isActive,
      partial: specialistComplete && hasPro && !isActive,
    },
    {
      key: "dashboard",
      label: t("affiliateProgress.steps.dashboard"),
      status: dashboardAvailable
        ? t("affiliateProgress.status.available")
        : t("affiliateProgress.status.unavailable"),
      done: dashboardAvailable,
    },
  ];

  return (
    <details
      data-testid="affiliate-progress-panel"
      className="rounded-2xl bg-black/40 border border-white/15 p-4"
    >
      <summary className="cursor-pointer text-sm font-bold text-white">
        {t("affiliateProgress.heading")}
      </summary>
      <div className="pt-4">
      <div className="space-y-2.5">
        {milestones.map((m) => (
          <div key={m.key} className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              {dot(m.done, m.partial)}
              <span className={`text-xs sm:text-sm leading-snug ${m.done ? "text-white font-medium" : "text-gray-200"}`}>
                {m.label}
              </span>
            </div>
            <span
              className={`text-xs font-semibold shrink-0 text-right ${
                m.done ? "text-emerald-300" : m.partial ? "text-orange-300" : "text-gray-300"
              }`}
            >
              {m.status}
            </span>
          </div>
        ))}

        {isActive && (
          <div className="flex items-center justify-between pt-2 border-t border-white/10 mt-1">
            <span className="text-xs text-gray-300">{t("affiliateProgress.commissionRate")}</span>
            <span className="text-xs font-bold text-orange-400 text-right">
              {t("affiliateProgress.commissionValue")}
            </span>
          </div>
        )}

      </div>
      </div>
    </details>
  );
}

const ACKNOWLEDGMENTS = [
  "affiliateOverview.ackCommission",
  "affiliateOverview.ackMarketing",
  "affiliateOverview.ackViolations",
];

export default function AffiliateProgramOverview() {
  const { t } = useTranslation();
  const [, setLocation] = useLocation();
  const { user } = useAuth();
  const isDesktop = useIsDesktop();
  const hasPro = isProOrAbove(user);
  const [upgradeOpen, setUpgradeOpen] = useState(false);
  const [checked, setChecked] = useState<boolean[]>([false, false, false]);
  const [loading, setLoading] = useState(true);
  const [acct, setAcct] = useState<AffiliateAccount | null>(null);
  const [dashboardLoading, setDashboardLoading] = useState(false);
  const [activating, setActivating] = useState(false);
  const [activationError, setActivationError] = useState("");

  const allChecked = checked.every(Boolean);

  function toggle(i: number) {
    setChecked((prev) => prev.map((v, idx) => (idx === i ? !v : v)));
  }

  useEffect(() => {
    (async () => {
      try {
        const data = await apiRequest("/api/affiliate/account?scope=personal") as {
          account: AffiliateAccount | null;
        };
        const a = data?.account ?? null;
        setAcct(a);

      } catch {
        setAcct(null);
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  async function handleDashboard() {
    if (dashboardLoading) return;
    setDashboardLoading(true);
    setLocation("/business-center/affiliate/dashboard?scope=personal&from=affiliate");
    setDashboardLoading(false);
  }

  async function handleActivatePersonalAffiliate() {
    if (activating) return;
    if (!hasPro) {
      setUpgradeOpen(true);
      return;
    }
    if (!allChecked) return;
    setActivating(true);
    setActivationError("");
    try {
      const updated = await apiRequest("/api/affiliate/personal/activate", {
        method: "POST",
        body: JSON.stringify({ termsAccepted: allChecked }),
        headers: { "Content-Type": "application/json" },
      }) as AffiliateAccount;
      setAcct(updated);
      setLocation("/business-center/affiliate/dashboard?scope=personal&from=affiliate");
    } catch (err: any) {
      console.error("Affiliate activation failed", err);
      setActivationError(t("affiliateOverview.activationFailed"));
    } finally {
      setActivating(false);
    }
  }

  function handleContinueAcademy() {
    setLocation("/business-center/academy");
  }

  async function handleStartAcademy() {
    try {
      await apiRequest("/api/affiliate/register-track", {
        method: "POST",
        body: JSON.stringify({ track: "social_affiliate" }),
        headers: { "Content-Type": "application/json" },
      });
    } catch {
      // Non-blocking — proceed to Academy even if already registered
    }
    setLocation("/business-center/academy");
  }

  const isActive = acct?.isActive || !!acct?.activatedAt || !!acct?.hasLinkedRewardful;
  const academyComplete = Boolean(acct?.academyProgression?.summary?.coreComplete) || (!!acct?.phase1CompletedAt && !!acct?.phase2CompletedAt);
  const hasTrack = !!acct?.affiliateTrack;
  const hasStartedJourney = hasTrack || academyComplete || isActive;

  if (loading) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-black via-gray-900 to-black flex items-center justify-center">
        <div className="w-8 h-8 border-2 border-orange-400/40 border-t-orange-400 rounded-full animate-spin" />
      </div>
    );
  }

  return (
    <motion.div
      className="min-h-screen bg-gradient-to-br from-black via-gray-900 to-black pb-32"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
    >
      {/* Header */}
      {/* Header — mobile only; desktop uses DesktopLayout shell header */}
      {!isDesktop && (
        <div
          className={`fixed top-0 left-0 right-0 z-50 ${BC_HEADER}`}
          style={{ paddingTop: "env(safe-area-inset-top, 0px)" }}
        >
          <div className="px-4 py-3 flex items-center gap-3 max-w-2xl mx-auto">
            <button
              onClick={() => setLocation("/business-center/partners")}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/10 text-white text-xs font-medium active:scale-[0.95] transition-transform"
            >
              <ArrowLeft className="h-4 w-4" />
              <BackNavigationLabel label="Partner Programs" />
            </button>
            <div className="flex-1 min-w-0">
              <h1 className="text-base font-bold text-white">{t("affiliateOverview.title")}</h1>

            </div>
          </div>
        </div>
      )}

      <div
        className="px-4 max-w-2xl mx-auto space-y-4"
        style={{ paddingTop: isDesktop ? "1rem" : "calc(env(safe-area-inset-top, 0px) + 5.5rem)" }}
      >
        {/* In-content back button — always visible on desktop where fixed header is trapped */}
        <button
          onClick={() => setLocation("/business-center/partners")}
          className="flex items-center gap-1.5 text-orange-400 text-sm font-medium"
        >
          <ArrowLeft className="h-4 w-4" />
          <BackNavigationLabel label="Partner Programs" />
        </button>

        <header className="text-center py-4 space-y-3">
          <h1 className="text-3xl sm:text-4xl font-black text-white leading-tight">
            {t("affiliateOverview.title")}
          </h1>
          <p className="text-orange-300 font-semibold text-lg">
            {t("affiliateOverview.tagline")}
          </p>
          <p className="text-white text-base leading-relaxed">
            {t("affiliateOverview.intro")}
          </p>
          <div className="grid grid-cols-2 gap-3">
            <div className="rounded-xl bg-orange-500/10 border border-orange-500/30 p-3">
              <p className="text-3xl font-black text-orange-400">30%</p>
              <p className="text-sm text-white">{t("affiliateOverview.commission")}</p>
            </div>
            <div className="rounded-xl bg-orange-500/10 border border-orange-500/30 p-3">
              <p className="text-3xl font-black text-orange-400">24</p>
              <p className="text-sm text-white">{t("affiliateOverview.months")}</p>
            </div>
          </div>
        </header>

        <EarningsCalculator />

        <section className="rounded-2xl bg-black/45 border border-white/15 p-5 space-y-4">
          <h2 className="text-lg font-bold text-white">
            {t("affiliateOverview.getStarted")}
          </h2>
          <ol className="space-y-3">
            {["stepSubscription", "stepAcademy", "stepActivation"].map((key, index) => (
              <li key={key} className="flex items-start gap-3 text-white text-sm leading-relaxed">
                <span className="rounded-full bg-orange-500/20 text-orange-300 w-7 h-7 shrink-0 flex items-center justify-center font-bold">
                  {index + 1}
                </span>
                <span>{t(`affiliateOverview.${key}`)}</span>
              </li>
            ))}
          </ol>
          <p className="text-sm text-orange-300 leading-relaxed">
            {t("affiliateProgress.independentNote")}
          </p>
        </section>

        <StatusPanel acct={acct} hasPro={hasPro} />

        <details className="rounded-2xl bg-black/40 border border-white/15 p-4">
          <summary className="cursor-pointer text-sm font-bold text-white">
            {t("affiliateOverview.guidelines")}
          </summary>
          <div className="pt-3 text-sm text-white leading-relaxed space-y-3">
            <p>{t("affiliateOverview.commissionTerms")}</p>
            <p>{t("affiliateOverview.marketingTerms")}</p>
            <p>{t("affiliateOverview.violationTerms")}</p>
          </div>
        </details>

        <section className="rounded-2xl bg-black/40 border border-white/15 p-4 space-y-3">
          <h2 className="text-sm font-bold text-white">
            {t("affiliateProgress.educationHeading")}
          </h2>
          <p className="text-sm text-white leading-relaxed">
            {t("affiliateProgress.educationDescription")}
          </p>
          <a
            href={OFFICIAL_YOUTUBE_CHANNEL_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center gap-2 text-sm font-semibold text-orange-300"
          >
            <PlayCircle className="h-4 w-4" />
            {t("affiliateProgress.watchVideosCta")}
            <ExternalLink className="h-3.5 w-3.5" />
          </a>
        </section>

        {hasPro && !isActive && (!hasStartedJourney || academyComplete) && (
          <section className="rounded-2xl bg-orange-500/10 border border-orange-500/30 p-4 space-y-3">
            <h2 className="text-base font-bold text-white">
              {t("affiliateOverview.beforeContinue")}
            </h2>
            {ACKNOWLEDGMENTS.map((key, i) => (
              <label key={key} className="flex items-start gap-3 text-sm text-white leading-relaxed cursor-pointer">
                <input
                  type="checkbox"
                  checked={checked[i]}
                  onChange={() => toggle(i)}
                  className="w-5 h-5 shrink-0 mt-0.5 accent-orange-500"
                />
                <span>{t(key)}</span>
              </label>
            ))}
          </section>
        )}

        {activationError && (
          <p role="alert" className="text-sm text-red-300">
            {activationError}
          </p>
        )}

        {!hasPro ? (
          <button
            type="button"
            onClick={() => setUpgradeOpen(true)}
            className="w-full py-4 px-4 rounded-xl bg-orange-600 text-white font-bold text-sm"
          >
            {t("affiliateProgress.upgradeCta")}
          </button>
        ) : isActive ? (
          <button
            type="button"
            onClick={handleDashboard}
            disabled={dashboardLoading}
            className="w-full py-4 px-4 rounded-xl bg-orange-600 text-white font-bold text-sm"
          >
            {t("affiliateProgress.openDashboardCta")}
          </button>
        ) : academyComplete ? (
          <button
            type="button"
            onClick={handleActivatePersonalAffiliate}
            disabled={activating || !allChecked}
            className="w-full py-4 px-4 rounded-xl bg-orange-600 text-white font-bold text-sm disabled:opacity-60"
          >
            {t(activating ? "affiliateProgress.activatingCta" : "affiliateProgress.activateCta")}
          </button>
        ) : (
          <button
            type="button"
            onClick={() => {
              if (hasStartedJourney) {
                handleContinueAcademy();
              } else if (allChecked) {
                void handleStartAcademy();
              }
            }}
            disabled={!hasStartedJourney && !allChecked}
            className="w-full py-4 px-4 rounded-xl bg-orange-600 text-white font-bold text-sm flex items-center justify-center gap-2 disabled:opacity-60"
          >
            <GraduationCap className="h-5 w-5" />
            {t(hasStartedJourney ? "affiliateProgress.continueAcademyCta" : "affiliateOverview.startAcademy")}
            <ChevronRight className="h-4 w-4" />
          </button>
        )}

      <FeatureUpgradeModal
        open={upgradeOpen}
        onClose={() => setUpgradeOpen(false)}
        featureName={t("affiliateOverview.activationTitle")}
        description={t("affiliateOverview.upgradeDescription")}
      />
      </div>
    </motion.div>
  );
}
