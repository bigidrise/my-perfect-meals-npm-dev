import { useTranslation } from "react-i18next";
import { useState, useEffect, useCallback } from "react";
import {
  Mail,
  Play,
  RotateCcw,
  Undo2,
  SkipForward,
  Users,
  GraduationCap,
  CreditCard,
  ShieldCheck,
  Copy,
  Check,
  Trash2,
  RefreshCw,
  ExternalLink,
  Building2,
  Stethoscope,
} from "lucide-react";
import i18n from "@/i18n";
import {
  SUPPORTED_COUNTRIES,
  REGIONAL_PRODUCT_MARKETS,
  type SupportedCountryCode,
} from "@shared/regionalConfig";
import { queryClient } from "@/lib/queryClient";
import { storeLanguagePreference } from "@/i18n/languagePreference";
import {
  type DevAcademyStage,
  type DevBillingState,
  type DevCapturedEmail,
  type DevJourneyType,
  type DevStartingPoint,
  type DevTestStatusResponse,
  activateTestOrganizationApi,
  applyAcademyStageApi,
  applyDevSessionTransition,
  clearDevEmailsApi,
  createSimulatedClientApi,
  fetchDevEmailsApi,
  fetchDevTestStatus,
  resetDevTestJourneyApi,
  returnToFounderAccountApi,
  setDevEmailCaptureModeApi,
  setDevTestLanguageApi,
  setDevTestRegionApi,
  setDisposableClinicalAccessApi,
  simulatePhysicianCredentialsApi,
  simulateSubscriptionApi,
  skipOnboardingApi,
  startDevTestJourneyApi,
  switchPersonaApi,
} from "./devTestApi";

interface DevTestSandboxPanelProps {
  onNavigate: (path: string) => void;
  initialTab?: "runner" | "controls" | "inbox";
  onStatusChange?: (status: DevTestStatusResponse | null) => void;
}

const STARTING_POINT_OPTIONS: Array<{
  value: DevStartingPoint;
  label: string;
  tag: string;
}> = [
  { value: "start_from_registration", label: "Start from Registration", tag: "Genuine Walkthrough" },
  { value: "start_at_academy", label: "Start at Academy", tag: "Simulated Onboarding" },
  { value: "start_activated", label: "Start Activated", tag: "Simulated Starting State" },
];

const BILLING_STATES: Array<{ value: DevBillingState; label: string }> = [
  { value: "active", label: "Active" },
  { value: "trialing", label: "Trialing" },
  { value: "past_due", label: "Past Due" },
  { value: "payment_failed", label: "Payment Failed" },
  { value: "canceled", label: "Canceled" },
  { value: "free", label: "Free" },
];

export default function DevTestSandboxPanel({
  onNavigate,
  initialTab = "runner",
  onStatusChange,
}: DevTestSandboxPanelProps) {
  const { t } = useTranslation();
  const JOURNEY_OPTIONS: Array<{ value: DevJourneyType; label: string }> = [
    { value: "new_customer", label: "New Customer" },
    { value: "affiliate_creator", label: "Affiliate / Creator" },
    { value: "chef_studio", label: t("devToolsCopy.chefStudio") },
    { value: "business_organization", label: "Business Organization" },
    { value: "trainer_studio", label: "Trainer's Studio" },
    { value: "physician_clinic", label: "Physician's Clinic" },
  ];
  const [tab, setTab] = useState<"runner" | "controls" | "inbox">(initialTab);
  const [status, setStatus] = useState<DevTestStatusResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ kind: "ok" | "error"; text: string } | null>(null);

  // Journey launcher selections
  const [journeyType, setJourneyType] = useState<DevJourneyType>("new_customer");
  const [language, setLanguage] = useState<"en" | "es">("en");
  const [startingPoint, setStartingPoint] = useState<DevStartingPoint>("start_from_registration");

  // Regional simulator selections
  const [regionalCountry, setRegionalCountry] = useState<SupportedCountryCode>("US");
  const [regionalMeasurement, setRegionalMeasurement] =
    useState<"auto" | "imperial" | "metric">("auto");
  const [regionalTimezone, setRegionalTimezone] = useState("America/Chicago");

  // Subscription simulator selections
  const [selectedLookupKey, setSelectedLookupKey] = useState<string>("mpm_ultimate");
  const [selectedBillingState, setSelectedBillingState] = useState<DevBillingState>("active");

  // Email inbox state
  const [emails, setEmails] = useState<DevCapturedEmail[]>([]);
  const [emailLangFilter, setEmailLangFilter] = useState<"all" | "en" | "es">("all");
  const [selectedEmailId, setSelectedEmailId] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const loadStatus = useCallback(async () => {
    try {
      const data = await fetchDevTestStatus();
      setStatus(data);
      if (data.currentUser) {
        setRegionalCountry(data.currentUser.countryCode ?? "US");
        setRegionalMeasurement(data.currentUser.measurementSystem ?? "auto");
        setRegionalTimezone(data.currentUser.timezone ?? "UTC");
      }
      onStatusChange?.(data);
      if (data.currentUser?.planLookupKey) {
        setSelectedLookupKey(data.currentUser.planLookupKey);
      }
      if (data.activeJourney?.language) {
        setLanguage(data.activeJourney.language);
      }
    } catch (err: any) {
      setStatus(null);
      onStatusChange?.(null);
      const rawMsg = String(err?.message || "");
      const friendlyMsg = rawMsg.includes("403")
        ? "Development Test Harness requires an authenticated founder, admin, or sandbox account in Development."
        : rawMsg || "Dev Test Harness unavailable (requires authorized Development session).";
      setFeedback({
        kind: "error",
        text: friendlyMsg,
      });
    } finally {
      setLoading(false);
    }
  }, [onStatusChange]);

  const loadEmails = useCallback(async () => {
    try {
      const res = await fetchDevEmailsApi({ language: emailLangFilter });
      setEmails(res.emails || []);
      if (res.emails?.length && !selectedEmailId) {
        setSelectedEmailId(res.emails[0].id);
      }
    } catch {
      // ignore if unauthorized
    }
  }, [emailLangFilter, selectedEmailId]);

  useEffect(() => {
    void loadStatus();
  }, [loadStatus]);

  useEffect(() => {
    if (tab === "inbox") {
      void loadEmails();
    }
  }, [tab, loadEmails]);

  const copyText = (key: string, value: string) => {
    void navigator.clipboard?.writeText(value);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1500);
  };

  const runAction = async (label: string, fn: () => Promise<void>) => {
    setBusy(label);
    setFeedback(null);
    try {
      await fn();
    } catch (err: any) {
      setFeedback({ kind: "error", text: err?.serverMessage || err?.message || `${label} failed` });
    } finally {
      setBusy(null);
    }
  };

  const handleStartJourney = () =>
    runAction("Starting test journey", async () => {
      const res = await startDevTestJourneyApi({ journeyType, language, startingPoint });
      applyDevSessionTransition({
        authToken: res.authToken ?? null,
        language,
        landingRoute: res.landingRoute,
      });
    });

  const handleReturnToAccount = () =>
    runAction("Returning to founder account", async () => {
      const res = await returnToFounderAccountApi();
      applyDevSessionTransition({
        authToken: res.authToken,
        landingRoute: res.landingRoute || "/dashboard",
      });
    });

  const handleResetJourney = (journeyId: string) =>
    runAction("Resetting test journey", async () => {
      const res = await resetDevTestJourneyApi(journeyId);
      if (res.authToken) {
        applyDevSessionTransition({
          authToken: res.authToken,
          landingRoute: "/dashboard",
        });
        return;
      }
      setFeedback({
        kind: "ok",
        text: `Reset complete: deleted ${res.deletedUserIds?.length ?? 0} disposable account(s), cleared ${res.clearedEmails ?? 0} email(s).`,
      });
      await loadStatus();
      await loadEmails();
    });

  const handleSkipOnboarding = () =>
    runAction("Skipping onboarding", async () => {
      await skipOnboardingApi();
      setFeedback({ kind: "ok", text: "Onboarding marked complete (simulated) for this disposable test account." });
      await loadStatus();
      onNavigate("/dashboard");
    });

  const handleSetLanguage = (nextLang: "en" | "es") =>
    runAction("Switching language", async () => {
      setLanguage(nextLang);
      await setDevTestLanguageApi(nextLang);
      storeLanguagePreference(nextLang);
      await i18n.changeLanguage(nextLang);
      setFeedback({ kind: "ok", text: `Language switched to ${nextLang === "es" ? "Español" : "English"}.` });
      await loadStatus();
    });

  const handleApplyRegion = () =>
    runAction("Applying regional preferences", async () => {
      await setDevTestRegionApi({
        countryCode: regionalCountry,
        measurementSystem: regionalMeasurement,
        timezone: regionalTimezone,
      });
      try {
        localStorage.removeItem("mpm_current_user");
        localStorage.removeItem("mpm_user_cache");
      } catch {}
      queryClient.clear();
      window.location.reload();
    });

  const handleSimulateSubscription = () =>
    runAction("Simulating subscription", async () => {
      await simulateSubscriptionApi({
        lookupKey: selectedLookupKey,
        billingState: selectedBillingState,
      });
      setFeedback({
        kind: "ok",
        text: `Applied ${selectedLookupKey} (${selectedBillingState}) with canonical entitlements. Reloading view...`,
      });
      window.location.reload();
    });

  const handleAcademyStage = (stage: DevAcademyStage) =>
    runAction("Updating Academy stage", async () => {
      const res = await applyAcademyStageApi(stage);
      setFeedback({
        kind: "ok",
        text:
          stage === "reset"
            ? "Academy progress reset to clean starting point for genuine walkthrough."
            : `Simulated Academy stage (${stage}) applied (${res.certificatesIssued?.length ?? 0} certificate(s) & emails captured).`,
      });
      await loadStatus();
      await loadEmails();
    });

  const handleVerifyPhysicianCredentials = () =>
    runAction("Simulating physician credentials", async () => {
      const res = await simulatePhysicianCredentialsApi();
      setFeedback({
        kind: "ok",
        text: `Simulated verified physician credential (${res.credentialNumber}) and clinic workspace.`,
      });
      await loadStatus();
    });

  const handleActivateOrg = () =>
    runAction("Activating test organization", async () => {
      const res = await activateTestOrganizationApi();
      setFeedback({ kind: "ok", text: `Simulated active organization "${res.name}" (${res.status}).` });
      await loadStatus();
    });

  const handleCreateClient = () =>
    runAction("Creating simulated client", async () => {
      if (!status?.activeJourney) return;
      const res = await createSimulatedClientApi({ journeyId: status.activeJourney.journeyId });
      setFeedback({
        kind: "ok",
        text: `Created simulated client ${res.client.email}. Use Persona Switcher below to inspect client view.`,
      });
      await loadStatus();
    });

  const handleSwitchPersona = (userId: string) =>
    runAction("Switching persona", async () => {
      const res = await switchPersonaApi(userId);
      applyDevSessionTransition({
        authToken: res.authToken,
        landingRoute: res.landingRoute,
      });
    });

  const handleToggleCaptureAll = () =>
    runAction("Updating email capture mode", async () => {
      const next = !status?.captureAllDevEmails;
      await setDevEmailCaptureModeApi(next);
      await loadStatus();
      await loadEmails();
    });

  const handleClearInbox = () =>
    runAction("Clearing Test Inbox", async () => {
      await clearDevEmailsApi();
      setSelectedEmailId(null);
      await loadEmails();
      await loadStatus();
    });

  if (loading) {
    return (
      <div className="rounded-xl border border-orange-500/30 bg-zinc-950/90 p-4 text-xs text-gray-200">
        Loading End-to-End Customer Test Harness...
      </div>
    );
  }

  if (!status?.enabled) {
    return (
      <div className="rounded-xl border border-red-500/30 bg-red-950/30 p-4 text-xs text-red-200">
        {feedback?.text || "End-to-End Test Harness requires an authorized Development founder/admin session."}
      </div>
    );
  }

  const activeJourney = status.activeJourney;
  const isDisposable = status.isActingAsDisposableUser;
  const selectedEmail = emails.find((e) => e.id === selectedEmailId) ?? emails[0] ?? null;

  return (
    <section className="rounded-xl border border-orange-500/40 bg-zinc-950/95 p-4 mb-4 space-y-4">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-orange-400" />
            <h2 className="font-semibold text-white text-sm">End-to-End Customer Test Harness</h2>
            <span className="text-[10px] bg-orange-600/30 text-orange-300 px-2 py-0.5 rounded-full font-semibold">
              REAL LOGIC · ISOLATED
            </span>
          </div>
          <p className="text-xs text-gray-300 mt-1">
            Exercises real registration, onboarding, Academy, Affiliate, Organization, Studio & Clinic workflows on disposable{" "}
            <span className="font-mono text-orange-300">@mpm-dev-test.invalid</span> identities. Zero live charges or external emails.
          </p>
        </div>

        {(isDisposable || activeJourney) && (
          <div className="flex flex-wrap gap-2">
            <button
              onClick={handleReturnToAccount}
              disabled={Boolean(busy)}
              className="flex items-center gap-1.5 rounded-lg px-3 py-1.5 bg-white/15 text-white text-xs font-semibold active:scale-[0.98]"
            >
              <Undo2 className="w-3.5 h-3.5" />
              Return to My Account
            </button>
            {activeJourney && (
              <button
                onClick={() => handleResetJourney(activeJourney.journeyId)}
                disabled={Boolean(busy)}
                className="flex items-center gap-1.5 rounded-lg px-3 py-1.5 bg-red-600/80 text-white text-xs font-semibold active:scale-[0.98]"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Reset Test Journey
              </button>
            )}
          </div>
        )}
      </div>

      {/* Navigation Tabs (Pill buttons) */}
      <div className="flex flex-wrap gap-2 border-b border-white/10 pb-3">
        <button
          onClick={() => setTab("runner")}
          className={`flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold transition-colors ${
            tab === "runner" ? "bg-orange-600 text-white" : "bg-white/10 text-gray-200"
          }`}
        >
          <Play className="w-3.5 h-3.5" />
          Journey Runner
        </button>
        <button
          onClick={() => setTab("controls")}
          className={`flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold transition-colors ${
            tab === "controls" ? "bg-orange-600 text-white" : "bg-white/10 text-gray-200"
          }`}
        >
          <CreditCard className="w-3.5 h-3.5" />
          Billing, Academy & Personas
        </button>
        <button
          onClick={() => setTab("inbox")}
          className={`flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold transition-colors ${
            tab === "inbox" ? "bg-orange-600 text-white" : "bg-white/10 text-gray-200"
          }`}
        >
          <Mail className="w-3.5 h-3.5" />
          Test Email Inbox ({status.inboxCount})
        </button>
      </div>

      {feedback && (
        <div
          className={`rounded-lg px-3 py-2 text-xs font-medium ${
            feedback.kind === "error"
              ? "bg-red-950/60 border border-red-500/40 text-red-200"
              : "bg-emerald-950/60 border border-emerald-500/40 text-emerald-200"
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* Active Journey Status Summary */}
      {activeJourney && (
        <div className="rounded-lg border border-amber-500/30 bg-amber-950/25 p-3 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs text-amber-100">
              <span className="font-semibold">Active Journey:</span>{" "}
              <span className="capitalize">{activeJourney.journeyType.replace(/_/g, " ")}</span> ·{" "}
              <span>{activeJourney.language === "es" ? "Español" : "English"}</span> ·{" "}
              <span className="font-mono text-amber-300">#{activeJourney.journeyId}</span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {activeJourney.simulatedStages.length === 0 ? (
                <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-600/30 text-emerald-200 font-semibold">
                  100% Genuine Walkthrough
                </span>
              ) : (
                <span className="text-[10px] px-2 py-0.5 rounded-full bg-amber-600/30 text-amber-200 font-semibold">
                  Simulated States: {activeJourney.simulatedStages.join(", ")}
                </span>
              )}
            </div>
          </div>

          {status.currentUser ? (
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-gray-200">
              <div>
                Signed in as{" "}
                <span className="font-mono text-orange-300">{status.currentUser.email}</span>{" "}
                ({status.currentUser.planLookupKey || "mpm_free"} · {status.currentUser.subscriptionStatus || "active"})
              </div>
              {isDisposable && !status.currentUser.onboardingCompletedAt && (
                <button
                  onClick={handleSkipOnboarding}
                  disabled={Boolean(busy)}
                  className="flex items-center gap-1 rounded-full px-3 py-1 bg-orange-600 text-white text-xs font-semibold"
                >
                  <SkipForward className="w-3 h-3" />
                  Skip Onboarding
                </button>
              )}
            </div>
          ) : (
            <div className="rounded-md bg-black/40 p-2.5 text-xs text-gray-200 space-y-1.5">
              <div className="font-semibold text-orange-300">
                Registration Walkthrough Active — use this disposable email on /auth so emails & reset track automatically:
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono bg-white/10 px-2 py-1 rounded text-white">
                  {activeJourney.suggestedRegistrationEmail}
                </span>
                <button
                  onClick={() => copyText("email", activeJourney.suggestedRegistrationEmail)}
                  className="flex items-center gap-1 rounded px-2 py-1 bg-orange-600 text-white text-[11px] font-semibold"
                >
                  {copiedKey === "email" ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                  {copiedKey === "email" ? "Copied" : "Copy Email"}
                </button>
                <span className="font-mono bg-white/10 px-2 py-1 rounded text-gray-200">
                  Pass: {activeJourney.suggestedRegistrationPassword}
                </span>
                <button
                  onClick={() => copyText("pass", activeJourney.suggestedRegistrationPassword)}
                  className="flex items-center gap-1 rounded px-2 py-1 bg-white/15 text-white text-[11px] font-semibold"
                >
                  {copiedKey === "pass" ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                  {copiedKey === "pass" ? "Copied" : "Copy Pass"}
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 1: JOURNEY RUNNER */}
      {tab === "runner" && (
        <div className="space-y-4">
          <div className="space-y-1.5">
            <div className="text-xs font-semibold text-gray-200">1. Select Customer Journey</div>
            <div className="flex flex-wrap gap-2">
              {JOURNEY_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  onClick={() => setJourneyType(opt.value)}
                  className={`rounded-full px-3 py-1.5 text-xs font-semibold ${
                    journeyType === opt.value
                      ? "bg-orange-600 text-white"
                      : "bg-white/10 text-gray-200"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="text-xs font-semibold text-gray-200">2. Customer Language</div>
            <div className="flex flex-wrap gap-2">
              <button
                onClick={() => setLanguage("en")}
                className={`rounded-full px-3.5 py-1.5 text-xs font-semibold ${
                  language === "en" ? "bg-orange-600 text-white" : "bg-white/10 text-gray-200"
                }`}
              >
                English
              </button>
              <button
                onClick={() => setLanguage("es")}
                className={`rounded-full px-3.5 py-1.5 text-xs font-semibold ${
                  language === "es" ? "bg-orange-600 text-white" : "bg-white/10 text-gray-200"
                }`}
              >
                Español
              </button>
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="text-xs font-semibold text-gray-200">3. Starting Point</div>
            <div className="flex flex-wrap gap-2">
              {STARTING_POINT_OPTIONS.map(opt =>
                journeyType === "chef_studio" &&
                opt.value === "start_at_academy"
                  ? { ...opt, label: t("devToolsCopy.startChef") }
                  : opt
              ).map((opt) => (
                <button
                  key={opt.value}
                  onClick={() => setStartingPoint(opt.value)}
                  className={`rounded-xl px-3 py-2 text-left text-xs ${
                    startingPoint === opt.value
                      ? "bg-orange-600 text-white font-semibold"
                      : "bg-white/10 text-gray-200"
                  }`}
                >
                  <div>{opt.label}</div>
                  <div className="text-[10px] opacity-80 mt-0.5">{opt.tag}</div>
                </button>
              ))}
            </div>
          </div>

          <div className="rounded-lg bg-white/5 border border-white/10 p-3 flex flex-wrap items-center justify-between gap-3">
            <div className="text-xs text-gray-200">
              <div className="font-semibold text-white">
                {JOURNEY_OPTIONS.find((j) => j.value === journeyType)?.label} ·{" "}
                {language === "es" ? "Español" : "English"} ·{" "}
                {journeyType === "chef_studio" &&
                  startingPoint === "start_at_academy"
                    ? t("devToolsCopy.startChef")
                    : STARTING_POINT_OPTIONS.find(
                        (s) => s.value === startingPoint
                      )?.label}
              </div>
              <div className="text-[11px] text-gray-300 mt-0.5">
                No real Stripe charges, no external Rewardful accounts, and all emails captured in Test Inbox.
              </div>
            </div>
            <button
              onClick={handleStartJourney}
              disabled={Boolean(busy)}
              className="flex items-center gap-1.5 rounded-lg px-4 py-2 bg-orange-600 text-white text-xs font-semibold active:scale-[0.98]"
            >
              <Play className="w-3.5 h-3.5" />
              {busy ? busy : "Start Test Journey"}
            </button>
          </div>
        </div>
      )}

      {/* TAB 2: BILLING, ACADEMY & PERSONAS */}
      {tab === "controls" && (
        <div className="space-y-4">
          {!isDisposable ? (
            <div className="rounded-lg bg-white/5 border border-white/10 p-3 text-xs text-gray-200">
              Start a test journey first (or sign into a disposable <span className="font-mono text-orange-300">@mpm-dev-test.invalid</span> account) to use Subscription Simulation, Academy Stage Jumpers, and Persona Switching. Your real founder account is strictly protected from test mutations.
            </div>
          ) : (
            <>
              {/* Quick Actions: Language + Skip Onboarding */}
              <div className="flex flex-wrap items-center gap-2">
                <button
                  onClick={() => handleSetLanguage("en")}
                  disabled={Boolean(busy)}
                  className={`rounded-full px-3 py-1.5 text-xs font-semibold ${
                    status.currentUser?.preferredLanguage !== "es"
                      ? "bg-orange-600 text-white"
                      : "bg-white/10 text-gray-200"
                  }`}
                >
                  English
                </button>
                <button
                  onClick={() => handleSetLanguage("es")}
                  disabled={Boolean(busy)}
                  className={`rounded-full px-3 py-1.5 text-xs font-semibold ${
                    status.currentUser?.preferredLanguage === "es"
                      ? "bg-orange-600 text-white"
                      : "bg-white/10 text-gray-200"
                  }`}
                >
                  Español
                </button>
                <button
                  onClick={handleSkipOnboarding}
                  disabled={Boolean(busy)}
                  className="flex items-center gap-1 rounded-full px-3 py-1.5 bg-white/15 text-white text-xs font-semibold"
                >
                  <SkipForward className="w-3.5 h-3.5" />
                  Skip Onboarding (Simulated)
                </button>
                <button
                  onClick={() =>
                    runAction("Unlocking Clinical Plan", async () => {
                      await setDisposableClinicalAccessApi(true);
                      setFeedback({
                        kind: "ok",
                        text: "Clinical access unlocked on this disposable test account. Reloading view...",
                      });
                      window.location.reload();
                    })
                  }
                  disabled={Boolean(busy)}
                  className="flex items-center gap-1 rounded-full px-3 py-1.5 bg-orange-600 text-white text-xs font-semibold"
                >
                  <ShieldCheck className="w-3.5 h-3.5" />
                  Unlock Clinical Plan
                </button>
              </div>

              {/* Regional Simulator */}
              <div className="rounded-lg bg-white/5 border border-orange-500/30 p-4 space-y-3">
                <h3 className="text-sm font-semibold text-white">
                  Regional Simulator
                </h3>
                <p className="text-sm text-white/80">
                  Test actual regional customer preferences using this disposable account.
                  Language remains independent.
                </p>

                <label className="block space-y-1 text-sm text-white">
                  <span>{t("devToolsCopy.countryMarket")}</span>
                  <select
                    value={regionalCountry}
                    disabled={Boolean(busy)}
                    onChange={(e) => setRegionalCountry(e.target.value as SupportedCountryCode)}
                    className="w-full rounded-lg bg-black border border-white/20 px-3 py-2 text-sm text-white"
                  >
                    {SUPPORTED_COUNTRIES.map(country => (
                      <option key={country} value={country}>
                        {REGIONAL_PRODUCT_MARKETS[country].name}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block space-y-1 text-sm text-white">
                  <span>{t("devToolsCopy.measurementSystem")}</span>
                  <select
                    value={regionalMeasurement}
                    disabled={Boolean(busy)}
                    onChange={(e) => setRegionalMeasurement(e.target.value as "auto" | "imperial" | "metric")}
                    className="w-full rounded-lg bg-black border border-white/20 px-3 py-2 text-sm text-white"
                  >
                    <option value="auto">{t("devToolsCopy.automatic")}</option>
                    <option value="imperial">{t("devToolsCopy.usCustomary")}</option>
                    <option value="metric">{t("devToolsCopy.metric")}</option>
                  </select>
                </label>

                <label className="block space-y-1 text-sm text-white">
                  <span>{t("devToolsCopy.timezone")}</span>
                  <input
                    value={regionalTimezone}
                    disabled={Boolean(busy)}
                    onChange={(e) => setRegionalTimezone(e.target.value)}
                    placeholder={t("devToolsCopy.timezoneExample")}
                    className="w-full rounded-lg bg-black border border-white/20 px-3 py-2 text-sm text-white"
                  />
                </label>

                <button
                  onClick={() => {
                    setRegionalCountry("IN");
                    setRegionalMeasurement("auto");
                    setRegionalTimezone("Asia/Kolkata");
                  }}
                  disabled={Boolean(busy)}
                  className="rounded-lg px-3 py-2 bg-white/10 text-white text-sm"
                >
                  India Preset
                </button>

                <button
                  onClick={handleApplyRegion}
                  disabled={Boolean(busy)}
                  className="w-full rounded-lg px-4 py-2 bg-orange-600 text-white text-sm font-semibold"
                >
                  Apply Regional Preferences
                </button>

                <p className="text-xs text-white/80">
                  Physical location and billing currency are not changed by these controls.
                </p>
              </div>

              {/* Canonical Subscription & Billing Simulator */}
              <div className="rounded-lg bg-white/5 border border-white/10 p-3 space-y-2.5">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-white">
                  <CreditCard className="w-3.5 h-3.5 text-orange-400" />
                  Canonical Subscription & Billing Simulator (No Live Stripe)
                </div>
                <select
                  value={selectedLookupKey}
                  onChange={(e) => setSelectedLookupKey(e.target.value)}
                  className="w-full rounded-lg bg-black/70 border border-white/20 px-3 py-2 text-xs text-white"
                >
                  {status.subscriptionOptions.map((opt) => (
                    <option key={opt.lookupKey} value={opt.lookupKey}>
                      {opt.label}
                    </option>
                  ))}
                </select>
                <div className="flex flex-wrap gap-1.5">
                  {BILLING_STATES.map((st) => (
                    <button
                      key={st.value}
                      onClick={() => setSelectedBillingState(st.value)}
                      className={`rounded-full px-3 py-1 text-[11px] font-semibold ${
                        selectedBillingState === st.value
                          ? "bg-orange-600 text-white"
                          : "bg-white/10 text-gray-200"
                      }`}
                    >
                      {st.label}
                    </button>
                  ))}
                </div>
                <button
                  onClick={handleSimulateSubscription}
                  disabled={Boolean(busy)}
                  className="rounded-lg px-3.5 py-1.5 bg-orange-600 text-white text-xs font-semibold"
                >
                  Apply Subscription & Billing State
                </button>
              </div>

              {/* Academy Stage Jumpers */}
              <div className="rounded-lg bg-white/5 border border-white/10 p-3 space-y-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-white">
                  <GraduationCap className="w-3.5 h-3.5 text-orange-400" />
                  My Perfect Meals Academy Stage Controls
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    onClick={() => handleAcademyStage("phase1")}
                    disabled={Boolean(busy)}
                    className="rounded-full px-3 py-1.5 bg-white/15 text-white text-xs font-semibold"
                  >
                    Simulate Phase 1 Complete
                  </button>
                  <button
                    onClick={() => handleAcademyStage("phase2_specialist")}
                    disabled={Boolean(busy)}
                    className="rounded-full px-3 py-1.5 bg-white/15 text-white text-xs font-semibold"
                  >
                    Simulate Phase 2 + Specialist
                  </button>
                  <button
                    onClick={() => handleAcademyStage("procare_training")}
                    disabled={Boolean(busy)}
                    className="rounded-full px-3 py-1.5 bg-white/15 text-white text-xs font-semibold"
                  >
                    Simulate ProCare Training
                  </button>
                  <button
                    onClick={() => handleAcademyStage("reset")}
                    disabled={Boolean(busy)}
                    className="rounded-full px-3 py-1.5 bg-red-600/70 text-white text-xs font-semibold"
                  >
                    Reset Academy (Walkthrough)
                  </button>
                </div>
              </div>

              {/* Business Suite, Clinical Credentials & Client Personas */}
              <div className="rounded-lg bg-white/5 border border-white/10 p-3 space-y-2.5">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-white">
                  <Users className="w-3.5 h-3.5 text-orange-400" />
                  Business Suite, ProCare & Client Personas
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    onClick={handleVerifyPhysicianCredentials}
                    disabled={Boolean(busy)}
                    className="flex items-center gap-1 rounded-full px-3 py-1.5 bg-white/15 text-white text-xs font-semibold"
                  >
                    <Stethoscope className="w-3.5 h-3.5" />
                    Simulate Physician Credentials
                  </button>
                  <button
                    onClick={handleActivateOrg}
                    disabled={Boolean(busy)}
                    className="flex items-center gap-1 rounded-full px-3 py-1.5 bg-white/15 text-white text-xs font-semibold"
                  >
                    <Building2 className="w-3.5 h-3.5" />
                    Activate Test Organization
                  </button>
                  {activeJourney && (
                    <button
                      onClick={handleCreateClient}
                      disabled={Boolean(busy)}
                      className="flex items-center gap-1 rounded-full px-3 py-1.5 bg-orange-600 text-white text-xs font-semibold"
                    >
                      <Users className="w-3.5 h-3.5" />
                      Create Simulated Client
                    </button>
                  )}
                </div>

                {activeJourney && activeJourney.personas.length > 0 && (
                  <div className="pt-2 border-t border-white/10 space-y-1.5">
                    <div className="text-[11px] font-semibold text-gray-300">
                      Switch Active Persona in Journey #{activeJourney.journeyId}:
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {activeJourney.personas.map((persona) => {
                        const isCurrent = status.currentUser?.id === persona.userId;
                        return (
                          <button
                            key={persona.userId}
                            onClick={() => !isCurrent && handleSwitchPersona(persona.userId)}
                            disabled={isCurrent || Boolean(busy)}
                            className={`rounded-full px-3 py-1.5 text-xs font-semibold ${
                              isCurrent
                                ? "bg-emerald-600 text-white"
                                : "bg-white/10 text-gray-200"
                            }`}
                          >
                            {persona.label} {isCurrent ? "(Active)" : ""}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      )}

      {/* TAB 3: DEVELOPMENT EMAIL INSPECTOR (TEST INBOX) */}
      {tab === "inbox" && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {(["all", "en", "es"] as const).map((langOpt) => (
                <button
                  key={langOpt}
                  onClick={() => setEmailLangFilter(langOpt)}
                  className={`rounded-full px-3 py-1 text-xs font-semibold ${
                    emailLangFilter === langOpt
                      ? "bg-orange-600 text-white"
                      : "bg-white/10 text-gray-200"
                  }`}
                >
                  {langOpt === "all" ? "All" : langOpt === "en" ? "English" : "Español"}
                </button>
              ))}
              <button
                onClick={handleToggleCaptureAll}
                className={`rounded-full px-3 py-1 text-xs font-semibold ${
                  status.captureAllDevEmails
                    ? "bg-amber-600 text-white"
                    : "bg-white/10 text-gray-200"
                }`}
              >
                {status.captureAllDevEmails ? "Capturing ALL Dev Emails" : "Capturing Disposable Only"}
              </button>
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={() => void loadEmails()}
                className="flex items-center gap-1 rounded-full px-2.5 py-1 bg-white/10 text-gray-200 text-xs font-semibold"
              >
                <RefreshCw className="w-3 h-3" />
                Refresh
              </button>
              <button
                onClick={handleClearInbox}
                className="flex items-center gap-1 rounded-full px-2.5 py-1 bg-red-600/70 text-white text-xs font-semibold"
              >
                <Trash2 className="w-3 h-3" />
                Clear
              </button>
            </div>
          </div>

          {emails.length === 0 ? (
            <div className="rounded-lg bg-white/5 border border-white/10 p-4 text-xs text-gray-300 text-center">
              No captured emails yet. Trigger any registration, trial, Academy, affiliate, organization, or invitation flow to inspect the exact rendered email here.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-5 gap-3">
              {/* Email List */}
              <div className="md:col-span-2 max-h-72 overflow-y-auto space-y-1.5 pr-1">
                {emails.map((email) => {
                  const active = selectedEmail?.id === email.id;
                  return (
                    <button
                      key={email.id}
                      onClick={() => setSelectedEmailId(email.id)}
                      className={`w-full text-left rounded-lg p-2.5 border transition-colors ${
                        active
                          ? "bg-orange-600/25 border-orange-500/60"
                          : "bg-white/5 border-white/10"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1 text-[10px] text-gray-300">
                        <span className="uppercase font-semibold text-orange-300">
                          {email.workflow.replace(/_/g, " ")}
                        </span>
                        <span className="uppercase px-1.5 py-0.5 rounded bg-white/10 text-white font-semibold">
                          {email.language}
                        </span>
                      </div>
                      <div className="text-xs font-semibold text-white mt-1 line-clamp-1">
                        {email.subject}
                      </div>
                      <div className="text-[11px] text-gray-300 truncate mt-0.5">
                        To: {email.to.join(", ")}
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* Email Preview */}
              {selectedEmail && (
                <div className="md:col-span-3 rounded-lg bg-white/5 border border-white/10 p-3 space-y-2.5">
                  <div className="space-y-1 text-xs">
                    <div className="font-semibold text-white">{selectedEmail.subject}</div>
                    <div className="text-[11px] text-gray-300">
                      To: <span className="font-mono text-gray-200">{selectedEmail.to.join(", ")}</span> ·{" "}
                      {new Date(selectedEmail.capturedAt).toLocaleTimeString()}
                    </div>
                  </div>

                  {selectedEmail.links.length > 0 && (
                    <div className="space-y-1">
                      <div className="text-[11px] font-semibold text-orange-300">{t("devToolsCopy.extractedLinks")}</div>
                      <div className="flex flex-wrap gap-1.5">
                        {selectedEmail.links.map((link) => {
                          const isSameOrigin = link.href.startsWith("/") || link.href.includes(window.location.host);
                          return (
                            <button
                              key={link.href}
                              onClick={() => {
                                if (isSameOrigin) {
                                  try {
                                    const url = new URL(link.href, window.location.origin);
                                    onNavigate(`${url.pathname}${url.search}${url.hash}`);
                                  } catch {
                                    onNavigate(link.href);
                                  }
                                } else {
                                  window.open(link.href, "_blank", "noopener,noreferrer");
                                }
                              }}
                              className="flex items-center gap-1 rounded-full px-2.5 py-1 bg-orange-600/80 text-white text-[11px] font-semibold"
                            >
                              <ExternalLink className="w-3 h-3" />
                              {link.label.slice(0, 36)}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  <iframe
                    title={`Email preview: ${selectedEmail.subject}`}
                    sandbox=""
                    srcDoc={selectedEmail.html || `<pre style="font-family:sans-serif;padding:12px;">${selectedEmail.text}</pre>`}
                    className="w-full h-64 rounded-lg bg-white border border-white/20"
                  />
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
