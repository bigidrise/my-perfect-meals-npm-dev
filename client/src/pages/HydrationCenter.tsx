import { WalkthroughPageButton } from "@/components/walkthrough/WalkthroughControls";
import { useCallback, useEffect, useRef, useState } from "react";
import { useLocation } from "wouter";
import { motion } from "framer-motion";
import {
  ArrowLeft, BookOpen, Check, Clock3, Droplets, GlassWater, Info,
  Lightbulb, Plus, RotateCcw, Settings2, ShieldCheck, Sparkles,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import { MedicalSourcesInfo } from "@/components/MedicalSourcesInfo";
import { useMeasurementSystem } from "@/hooks/useMeasurementSystem";
import { parseMeasurementNumber } from "@shared/units";
import HydrationFourDoorPanels from "@/components/HydrationFourDoorPanels";
import HydrationHubGuide from "@/components/HydrationHubGuide";
import HydrationInterventionCards from "@/components/HydrationInterventionCards";
import HydrationEverydayCreatorButton from "@/components/HydrationEverydayCreatorButton";
import { useToast } from "@/hooks/use-toast";
import { useConsumerCopy } from "@/i18n/useConsumerCopy";
import { useConsumerNotice, FluidLogNotice } from "@/i18n/ConsumerNotice";
import { useHydrationChoiceLabels } from "@/i18n/useConsumerChoiceLabels";
import { usePageTitle } from "@/contexts/PageTitleContext";
import { isDevelopmentRuntime } from "@/lib/developmentRuntimeFlag";
import {
  addHydrationWater,
  createHydrationHelp,
  getHydrationHubState,
  saveHydrationHubBarriers,
  saveHydrationHubPreferences,
  type HydrationBarrierCode,
  type HydrationBeverageClass,
  type HydrationCenterState,
  type HydrationNumericPolicyState,
  type HydrationPreferenceKey,
  type HydrationPreferences,
} from "@/lib/hydrationApi";
const ML_PER_OUNCE = 29.5735;
const BEVERAGES = [
  ["water", "Plain water"], ["sparkling", "Sparkling"], ["tea", "Tea"],
  ["coffee", "Coffee"], ["milk", "Milk"], ["juice", "Juice"], ["other", "Other"],
] as const satisfies ReadonlyArray<readonly [HydrationBeverageClass, string]>;
const BARRIERS = [
  ["forgetting", "I forget"], ["taste", "Taste"], ["temperature", "Temperature"],
  ["carbonation", "I prefer bubbles"], ["access", "Access"], ["timing", "Timing"],
  ["bathroom_concerns", "Bathroom concerns"], ["nutrition_conflicts", "Nutrition conflicts"],
  ["low_appetite", "Low appetite"],
] as const satisfies ReadonlyArray<readonly [HydrationBarrierCode, string]>;
const PREFERENCE_CONTROLS = [
  { key: "flavor", label: "Flavor", values: ["no_preference", "citrus", "berry", "mild"] },
  { key: "temperature", label: "Temperature", values: ["no_preference", "cold", "room", "warm"] },
  { key: "carbonation", label: "Bubbles", values: ["no_preference", "still", "sparkling"] },
] as const satisfies ReadonlyArray<{
  key: HydrationPreferenceKey;
  label: string;
  values: readonly string[];
}>;
const DEFAULT_PREFERENCES: HydrationPreferences = {
  flavor: "no_preference",
  temperature: "no_preference",
  carbonation: "no_preference",
};

function barrierLabel(code: HydrationBarrierCode) {
  return BARRIERS.find(([value]) => value === code)?.[1] ?? code;
}

function normalizePreferences(value: Record<string, unknown>): HydrationPreferences {
  return {
    flavor: typeof value.flavor === "string" ? value.flavor : DEFAULT_PREFERENCES.flavor,
    temperature: typeof value.temperature === "string" ? value.temperature : DEFAULT_PREFERENCES.temperature,
    carbonation: typeof value.carbonation === "string" ? value.carbonation : DEFAULT_PREFERENCES.carbonation,
  };
}

function isHydrationBeverageClass(value: string): value is HydrationBeverageClass {
  return BEVERAGES.some(([beverageClass]) => beverageClass === value);
}

function mlToOz(value: number) { return Math.round(value / ML_PER_OUNCE); }

function sevenDayStart(localDate: string) {
  const date = new Date(`${localDate}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() - 6);
  return date.toISOString().slice(0, 10);
}
function displayVolume(value: number | null, measurementSystem: "imperial" | "metric") {
  if (value === null) return "—";
  return measurementSystem === "metric"
    ? `${value.toLocaleString()} mL`
    : `${mlToOz(value)} oz (${value.toLocaleString()} mL)`;
}
function usePolicyCopy(
  policy: HydrationNumericPolicyState | undefined,
  measurementSystem: "imperial" | "metric",
) {
  const { t } = useConsumerCopy();
  if (!policy) return null;
  if (policy.status === "TRACK_ONLY") return {
    title: t("Track without a formula"),
    body: t("No personal numeric target has been set by an authorized clinician. You can still track fluids and get practical help."),
  };
  if (policy.status === "PLAN_WITHHELD") return {
    title: t("Numeric plan withheld"),
    body: t("A safety or access requirement is not satisfied. Practical, nonnumeric help is still available."),
  };
  if (policy.status === "NEEDS_REVIEW") return {
    title: t("Clinician review needed"),
    body: t("The saved directive needs review. Your fluid history and practical support remain available."),
  };
  if (policy.targetKind === "ceiling") return {
    title: t("Clinician-set ceiling"),
    body: t("{{amount}} remains before the clinician-set maximum. This is a limit, not a goal.", { amount: displayVolume(policy.headroomToMaximumMl, measurementSystem) }),
  };
  if (policy.targetKind === "range") return {
    title: t("Clinician-set range"),
    body: t("{{minimum}} to the lower bound; {{maximum}} before the upper bound.", { minimum: displayVolume(policy.remainingToMinimumMl, measurementSystem), maximum: displayVolume(policy.headroomToMaximumMl, measurementSystem) }),
  };
  if (policy.targetKind === "floor") return {
    title: t("Clinician-set minimum"),
    body: policy.remainingToMinimumMl === 0 ? t("The clinician-set minimum has been reached.") : t("{{amount}} remains.", { amount: displayVolume(policy.remainingToMinimumMl, measurementSystem) }),
  };
  return {
    title: t("Clinician-set target"),
    body: policy.remainingMl === 0 ? t("The clinician-set target has been reached.") : t("{{amount}} remains today.", { amount: displayVolume(policy.remainingMl, measurementSystem) }),
  };
}

type Intervention = NonNullable<HydrationCenterState["interventions"]>[number];

export default function HydrationCenter() {
  const { t, i18n } = useConsumerCopy();
  const notice = useConsumerNotice();
  const labels = useHydrationChoiceLabels();
  usePageTitle(t("My Perfect Hydration Center"));
  const measurementSystem = useMeasurementSystem();
  const [, navigate] = useLocation();
  const { toast } = useToast();
  const initializedSetup = useRef(false);
  const initialLoadStarted = useRef(false);
  const pageStartedAt = useRef(performance.now());
  const [state, setState] = useState<HydrationCenterState | null>(null);
  const [pendingAction, setPendingAction] = useState<"fluid" | "setup" | "options" | "reset" | null>(null);
  const saving = pendingAction !== null;
  const [error, setError] = useState("");
  const [customAmount, setCustomAmount] = useState("");
  const [customUnit, setCustomUnit] = useState<"oz" | "ml">(() => measurementSystem === "metric" ? "ml" : "oz");

  useEffect(() => {
    const preferredUnit = measurementSystem === "metric" ? "ml" : "oz";
    if (customUnit === preferredUnit) return;

    const numeric = parseMeasurementNumber(customAmount);
    if (customAmount.trim() && numeric === null) return;

    if (numeric !== null) {
      setCustomAmount(String(
        preferredUnit === "ml"
          ? numeric * ML_PER_OUNCE
          : numeric / ML_PER_OUNCE
      ));
    }
    setCustomUnit(preferredUnit);
    // Synchronize only when the account measurement preference changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [measurementSystem]);

  const [beverageClass, setBeverageClass] = useState<HydrationBeverageClass>("water");
  const [historyWindow, setHistoryWindow] = useState<"today" | "7" | "30">("today");
  const [consented, setConsented] = useState(false);
  const [selectedBarriers, setSelectedBarriers] = useState<HydrationBarrierCode[]>([]);
  const [barrierNote, setBarrierNote] = useState("");
  const [preferences, setPreferences] = useState<HydrationPreferences>(DEFAULT_PREFERENCES);
  const [helpOptions, setHelpOptions] = useState<Intervention[]>([]);
  const shellReadyAt = useRef<number | null>(null);

  const load = useCallback(async () => {
    const startedAt = performance.now();
    setError("");
    try {
      const next = await getHydrationHubState({});
      setState(next);
      if (isDevelopmentRuntime) {
        console.info("[hydration:timing] authoritative state ready", {
          requestMs: Math.round(performance.now() - startedAt),
          shellReadyMs: shellReadyAt.current,
        });
      }
      if (!initializedSetup.current && next.setup) {
        setConsented(next.setup.consented);
        setSelectedBarriers(next.setup.barriers.map((item) => item.barrierCode));
        setBarrierNote(next.setup.barriers.find((item) => item.note)?.note || "");
        setPreferences(normalizePreferences(next.setup.preferences));
        initializedSetup.current = true;
      }
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message.replace(/^\d+:\s*/, "") : t("Hydration data is unavailable"));
    }
  }, []);

  useEffect(() => {
    shellReadyAt.current = Math.round(performance.now() - pageStartedAt.current);
    if (isDevelopmentRuntime) {
      console.info("[hydration:timing] safe shell ready", {
        shellReadyMs: shellReadyAt.current,
      });
    }
    if (initialLoadStarted.current) return;
    initialLoadStarted.current = true;
    void load();
  }, [load]);
  useEffect(() => {
    // Profile support changes invalidate derived practical options, not intake
    // history or clinician directives. The server reprojects current context.
    const refresh = () => { void load(); };
    window.addEventListener("mpm:conditionsUpdated", refresh);
    return () => window.removeEventListener("mpm:conditionsUpdated", refresh);
  }, [load]);

  const addFluid = async (amount: number, unit: "oz" | "ml") => {
    if (!Number.isFinite(amount) || amount <= 0) return;
    setPendingAction("fluid");
    try {
      await addHydrationWater({ amount, unit, beverageClass });
      setCustomAmount("");
      await load();
      toast({ title: notice("Fluid logged"), description: <FluidLogNotice amount={amount} unit={unit} beverageClass={beverageClass} /> });
    } catch (saveError) {
      toast({ title: notice("Could not log fluid"), description: saveError instanceof Error ? saveError.message.replace(/^\d+:\s*/, "") : notice("Please try again."), variant: "destructive" });
    } finally { setPendingAction(null); }
  };

  const toggleBarrier = (code: HydrationBarrierCode) => {
    setSelectedBarriers((current) => current.includes(code) ? current.filter((item) => item !== code) : [...current, code]);
  };

  const saveSetup = async () => {
    if (!consented) {
      toast({ title: notice("Consent is required"), description: notice("Choose consent to save optional preferences and barriers."), variant: "destructive" });
      return;
    }
    setPendingAction("setup");
    try {
      await saveHydrationHubPreferences({ consented: true, preferences });
      await saveHydrationHubBarriers({
        barriers: selectedBarriers.map((barrierCode, index) => ({
          barrierCode,
          ...(index === 0 && barrierNote.trim() ? { note: barrierNote.trim() } : {}),
        })),
      });
      await load();
      toast({ title: notice("Hydration setup saved"), description: notice("You can reset or opt out at any time.") });
    } catch (saveError) {
      toast({ title: notice("Could not save setup"), description: saveError instanceof Error ? saveError.message : notice("Please try again."), variant: "destructive" });
    } finally { setPendingAction(null); }
  };

  const optOut = async () => {
    setPendingAction("reset");
    try {
      await saveHydrationHubPreferences({ consented: false, optedOut: true, preferences: {} });
      await saveHydrationHubBarriers({ barriers: [] });
      setConsented(false); setSelectedBarriers([]); setBarrierNote("");
      setPreferences(DEFAULT_PREFERENCES);
      setHelpOptions([]);
      initializedSetup.current = false;
      await load();
      toast({ title: notice("Hydration setup cleared"), description: notice("Fluid history was not deleted.") });
    } finally { setPendingAction(null); }
  };

  const getHelp = async () => {
    if (!consented || !selectedBarriers.length) {
      toast({ title: notice("Choose and save a barrier first"), description: t("Practical options use only the preferences you consent to share.") });
      return;
    }
    setPendingAction("options");
    try {
      const result = await createHydrationHelp({ barriers: selectedBarriers, preferences });
      setHelpOptions(result.options);
      await load();
    } catch (helpError) {
      toast({ title: notice("Could not create options"), description: helpError instanceof Error ? helpError.message : notice("Please try again."), variant: "destructive" });
    } finally { setPendingAction(null); }
  };

  const parsedCustomAmount = parseMeasurementNumber(customAmount);
  const projections = state?.projections;
  const today = projections?.today || { totalFluidsMl: state?.totalLoggedMl || 0, plainWaterMl: state?.totalLoggedMl || 0, beverageMix: [] };
  const policy = state?.numericPolicy;
  const copy = usePolicyCopy(policy, measurementSystem);
  const options = helpOptions.length ? helpOptions : (state?.interventions || []).slice(0, 4);
  const dailyRows = (projections?.dailyTotals || []).filter((row) => {
    if (historyWindow === "30") return true;
    if (historyWindow === "7") {
      return Boolean(state?.localDate &&
        row.localDate >= sevenDayStart(state.localDate) &&
        row.localDate <= state.localDate);
    }
    return row.localDate === state?.localDate;
  }).reverse();

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      className="min-h-screen text-white"
      style={{
        backgroundImage: "url('/images/hydration-hub-bg-waterfall.png?v=waterfall-20260830')",
        backgroundSize: "cover",
        backgroundPosition: "center",
        backgroundAttachment: "fixed",
      }}
    >
      <div className="min-h-screen">
      <header data-testid="hydration-header" className="fixed inset-x-0 top-0 z-40 border-b border-white/10 bg-slate-950/80 backdrop-blur-xl lg:hidden" style={{ paddingTop: "env(safe-area-inset-top, 0px)" }}>
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-3 px-4 pb-3 pt-2">
          <h1 className="text-lg font-semibold leading-tight text-white">{t("My Perfect Hydration Center")}</h1>
          <Badge className="shrink-0 border-sky-300/20 bg-sky-400/10 text-white">{t("Everyday support")}</Badge>
        </div>
      </header>

      <main className="mx-auto max-w-5xl space-y-4 px-4 pb-28 pt-[calc(env(safe-area-inset-top,0px)+5.5rem)] text-white lg:pt-0">
        <div className="flex items-center justify-between gap-3">
        <Button data-testid="hydration-back-button" variant="ghost" size="sm" onClick={() => navigate("/my-biometrics")} className="border-0 bg-transparent text-white shadow-none hover:bg-transparent hover:text-white/80 lg:hidden"><ArrowLeft className="mr-1.5 h-4 w-4" />{t("Biometrics")}</Button>
        <button
          type="button"
          data-testid="desktop-hydration-back-button"
          onClick={() => navigate("/my-biometrics")}
          className="hidden items-center gap-1.5 rounded-lg border-0 bg-transparent px-3 py-2 text-sm font-medium text-white transition-colors hover:text-white/80 lg:inline-flex"
        >
          <ArrowLeft className="h-4 w-4" />
          {t("Biometrics")}
        </button>
          <WalkthroughPageButton />
        </div>

        <Card
          data-testid="hydration-unified-tracker"
          data-walkthrough-target="hydration-tracker"
          className="border-white/15 bg-slate-950/70 text-white shadow-xl backdrop-blur-xl"
        >
          <CardContent className="grid gap-5 p-5 md:grid-cols-[1.15fr_.85fr] sm:p-6">
            {state && policy && copy ? (
            <div className="min-w-0 space-y-2">
                <div className="flex items-start justify-between gap-3">
                  <div><p className="text-xs uppercase tracking-[.2em] text-white">{t("Today")}</p><h2 className="mt-1 text-xl font-semibold text-white">{t("Total fluids and plain water")}</h2></div>
                  <Droplets className="h-7 w-7 text-sky-300" />
                </div>
                <div className="mt-5 grid grid-cols-2 gap-3">
                  <div className="rounded-2xl border border-sky-300/15 bg-sky-400/10 p-4 text-white"><p className="text-xs text-white">{t("Total fluids")}</p><p className="mt-1 text-3xl font-bold text-white">{measurementSystem === "metric" ? today.totalFluidsMl.toLocaleString() : mlToOz(today.totalFluidsMl)} <span className="text-sm font-medium text-white">{measurementSystem === "metric" ? "mL" : "oz"}</span></p>{measurementSystem === "imperial" && <p className="text-xs text-white">{today.totalFluidsMl.toLocaleString()} mL</p>}</div>
                  <div className="rounded-2xl border border-white/10 bg-white/[.04] p-4 text-white"><p className="text-xs text-white">{t("Plain water")}</p><p className="mt-1 text-3xl font-bold text-white">{measurementSystem === "metric" ? today.plainWaterMl.toLocaleString() : mlToOz(today.plainWaterMl)} <span className="text-sm font-medium text-white">{measurementSystem === "metric" ? "mL" : "oz"}</span></p>{measurementSystem === "imperial" && <p className="text-xs text-white">{today.plainWaterMl.toLocaleString()} mL</p>}</div>
                </div>
                {!!today.beverageMix.length && <div className="mt-4 flex flex-wrap gap-2">{today.beverageMix.map((item) => <Badge key={item.beverageClass} variant="outline" className="border-white/10 text-white">{labels.beverages[item.beverageClass] ?? item.beverageClass}: {measurementSystem === "metric" ? `${item.amountMl.toLocaleString()} mL` : `${mlToOz(item.amountMl)} oz`}</Badge>)}</div>}
                <div className="mt-5 rounded-xl border border-white/10 bg-black/15 p-4 text-white"><div className="flex items-center gap-2"><ShieldCheck className="h-5 w-5 text-sky-300" /><h3 className="font-semibold text-white">{copy.title}</h3></div><p className="mt-2 text-sm leading-relaxed text-white">{copy.body}</p><p className="mt-2 text-xs text-white">{t("Preferences may change practical suggestions, never physiological requirements.")}</p></div>
            </div>
            ) : (
              <div className="min-w-0">
                  <div className="flex items-start gap-3">
                    <Droplets className="mt-0.5 h-7 w-7 shrink-0 text-sky-300" />
                    <div>
                      <p className="text-xs uppercase tracking-[.2em] text-white">{t("Today")}</p>
                      <h2 className="mt-1 text-xl font-semibold text-white">{t("Your totals will appear here")}</h2>
                      <p className="mt-2 text-sm leading-relaxed text-white/75">
                        {t("You can use the Hydration doors or log a fluid now. Saved totals and any authorized guidance will appear when verified.")}
                      </p>
                    </div>
                  </div>
              </div>
            )}

            <div className="min-w-0 border-t border-white/15 pt-5 md:border-t-0 md:border-l md:pt-0 md:pl-5">
              <div className="flex items-center gap-2"><Plus className="h-5 w-5 text-sky-300" /><h2 className="font-semibold text-white">{t("Log a fluid")}</h2></div>
              <label className="mt-4 block text-xs text-white">{t("Beverage")}</label>
              <select value={beverageClass} onChange={(event) => { if (isHydrationBeverageClass(event.target.value)) setBeverageClass(event.target.value); }} className="mt-1 w-full rounded-md border border-white/10 bg-slate-900 px-3 py-2.5 text-sm text-white" data-testid="hydration-beverage-class">{BEVERAGES.map(([value, label]) => <option key={value} value={value}>{labels.beverages[value] ?? label}</option>)}</select>
              <div className="mt-3 grid grid-cols-2 gap-2">{[8, 12, 16, 24].map((ounces) => <Button key={ounces} disabled={saving} onClick={() => void addFluid(ounces, "oz")} className="border border-sky-300/20 bg-sky-500/15 text-sky-50 hover:bg-sky-500/25" data-testid={`hydration-add-${ounces}oz`}>+{measurementSystem === "metric" ? `${Math.round(ounces * ML_PER_OUNCE)} mL` : `${ounces} oz`}</Button>)}</div>
              <div className="mt-3 flex gap-2"><Input inputMode="decimal" value={customAmount} onChange={(event) => setCustomAmount(event.target.value)} placeholder={t("Custom amount")} className="border-white/10 bg-white/5 text-white" data-testid="hydration-custom-amount" /><select value={customUnit} onChange={(event) => { const nextUnit = event.target.value as "oz" | "ml"; if (nextUnit === customUnit) return; const numeric = parseMeasurementNumber(customAmount); if (customAmount.trim() && numeric === null) return; if (numeric !== null) setCustomAmount(String(nextUnit === "ml" ? numeric * ML_PER_OUNCE : numeric / ML_PER_OUNCE)); setCustomUnit(nextUnit); }} className="rounded-md border border-white/10 bg-slate-900 px-3 text-sm text-white"><option value="oz">oz</option><option value="ml">mL</option></select></div>
              <Button disabled={saving || parsedCustomAmount === null || parsedCustomAmount <= 0} onClick={() => { if (parsedCustomAmount !== null) void addFluid(parsedCustomAmount, customUnit); }} className="mt-2 w-full bg-sky-500 text-white hover:bg-sky-400 hover:text-white" data-testid="hydration-add-custom">{pendingAction === "fluid" ? t("Saving…") : t("Add to today")}</Button>
              <p className="mt-3 text-xs leading-relaxed text-white">{t("Fluid contribution is tracked separately from calories, sugar, sodium, and other nutrition.")}</p>
            </div>
          </CardContent>
        </Card>
        <HydrationFourDoorPanels
          state={state}
          navigate={navigate}
          onReload={load}
          everydayContent={
            <Card className="border-white/10 bg-slate-950/45 text-white backdrop-blur-xl"><CardContent className="p-5">
              <div className="flex flex-wrap items-center justify-between gap-3"><div className="flex items-center gap-2"><Lightbulb className="h-5 w-5 text-amber-300" /><h2 className="font-semibold text-white">{t("Everyday Hydration Support")}</h2></div><Button size="sm" disabled={saving} aria-busy={pendingAction === "options"} onClick={() => void getHelp()} className="bg-amber-400 text-slate-950 hover:bg-amber-300 hover:text-slate-950"><Sparkles className="mr-1.5 h-4 w-4" />{pendingAction === "options" ? t("Getting options…") : t("Get options")}</Button></div>
              <p className="mt-2 text-sm text-white">{t("Small, nonnumeric strategies based on the barrier you chose.")}</p>
              {pendingAction === "setup" && <p role="status" className="mt-2 text-xs text-white/80">{t("Saving setup. Get options will be available when saving finishes.")}</p>}
              <HydrationEverydayCreatorButton navigate={navigate} testId="hydration-options-creator" className="mt-3 h-auto min-h-10 w-full whitespace-normal bg-sky-400 text-slate-950 hover:bg-sky-300 sm:w-auto" />
              <p className="mt-2 text-xs text-white/80">{t("You can create a drink with any barrier—or without choosing one.")}</p>
              <HydrationInterventionCards options={options} preferences={preferences} barrierLabel={(code) => labels.barriers[code] ?? barrierLabel(code)} navigate={navigate} reload={load} />
            </CardContent></Card>
          }
        />
        {error && !state ? (
          <Card className="border-white/10 bg-slate-950/45 text-white">
            <CardContent className="flex flex-col items-center justify-center p-6 text-center">
              <Info className="mb-3 h-8 w-8 text-amber-300" />
              <p className="font-semibold text-white">{t("Saved Hydration details are unavailable")}</p>
              <p className="mt-1 text-sm text-white">{error}</p>
              <Button onClick={() => void load()} className="mt-4">{t("Try again")}</Button>
            </CardContent>
          </Card>
        ) : null}
          <details
            data-testid="hydration-preferences"
          data-walkthrough-target="hydration-preferences"
            className="rounded-2xl border border-white/15 bg-slate-950/70 p-4 text-white"
          >
            <summary className="cursor-pointer py-1 text-base font-semibold">
              {t("Hydration Preferences")}
            </summary>
            <Card className="border-white/10 bg-slate-950/45 text-white backdrop-blur-xl"><CardContent className="p-5">
              <div className="flex items-center gap-2"><Settings2 className="h-5 w-5 text-violet-300" /><h2 className="font-semibold text-white">{t("What gets in the way?")}</h2></div>
              <p className="mt-2 text-sm text-white">{t("Optional setup helps choose practical strategies. It never changes a hydration requirement.")}</p>
              <div className="mt-4 flex flex-wrap gap-2">{BARRIERS.map(([code, label]) => <button key={code} onClick={() => toggleBarrier(code)} className={`rounded-full border px-3 py-2 text-sm text-white transition ${selectedBarriers.includes(code) ? "border-violet-300/50 bg-violet-400/20" : "border-white/30 bg-white/[.03] hover:bg-white/[.07]"}`}>{selectedBarriers.includes(code) && <Check className="mr-1 inline h-3 w-3" />}{labels.barriers[code] ?? label}</button>)}</div>
              <Textarea value={barrierNote} onChange={(event) => setBarrierNote(event.target.value)} maxLength={500} placeholder={t("Optional note about what makes this hard")} className="mt-3 border-slate-300/45 bg-slate-400/20 text-slate-100 placeholder:text-slate-300/80 focus-visible:ring-violet-300/50" />
              <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
                {PREFERENCE_CONTROLS.map(({ key, label, values }) => <label key={key} className="text-sm text-white">{labels.preferenceLabels[key] ?? label}<select value={preferences[key]} onChange={(event) => setPreferences((current) => ({ ...current, [key]: event.target.value }))} className="mt-1 w-full rounded-md border border-white/30 bg-slate-900 px-2 py-2 text-xs text-white">{values.map((value) => <option key={value} value={value}>{labels.preferenceValues[value] ?? value.replaceAll("_", " ")}</option>)}</select></label>)}
              </div>
              <label className="mt-4 flex items-start gap-2 rounded-xl border border-white/30 bg-white/[.03] p-3 text-xs text-white"><input type="checkbox" checked={consented} onChange={(event) => setConsented(event.target.checked)} className="mt-0.5" /><span>{t("I consent to saving these optional preferences and barriers for My Perfect Hydration Center suggestions.")}</span></label>
              <div className="mt-3 flex flex-wrap gap-2"><Button disabled={saving} aria-busy={pendingAction === "setup"} onClick={() => void saveSetup()} className="flex-1 bg-violet-500 hover:bg-violet-400">{pendingAction === "setup" ? t("Saving setup…") : t("Save setup")}</Button><Button disabled={saving} onClick={() => void optOut()} variant="outline" className="border-white/15 bg-transparent text-white hover:bg-white/10 hover:text-white"><RotateCcw className="mr-1.5 h-4 w-4" />{t("Reset & opt out")}</Button></div>
            </CardContent></Card>


          </details>

        <details
          data-testid="hydration-history"
          data-walkthrough-target="hydration-history"
          className="rounded-2xl border border-white/15 bg-slate-950/70 p-4 text-white"
        >
          <summary className="cursor-pointer py-1 text-base font-semibold">
            {t("Hydration History")}
          </summary>
            <Card className="border-white/10 bg-slate-950/45 text-white backdrop-blur-xl"><CardContent className="p-5">
              <div className="flex flex-wrap items-center justify-between gap-3"><div className="flex items-center gap-2"><Clock3 className="h-5 w-5 text-sky-300" /><h2 className="font-semibold text-white">{t("Hydration History")}</h2></div><div className="flex rounded-lg border border-white/30 bg-black/15 p-1">{(["today", "7", "30"] as const).map((window) => <button key={window} onClick={() => setHistoryWindow(window)} className={`rounded-md px-3 py-1.5 text-xs text-white ${historyWindow === window ? "bg-sky-400/20" : ""}`}>{window === "today" ? t("Today") : t("{{count}} days", { count: Number(window) })}</button>)}</div></div>
              {!state ? (
                <p className="mt-4 rounded-xl border border-dashed border-white/30 p-5 text-center text-sm text-white/70">{t("Saved history will appear here when it is ready.")}</p>
              ) : historyWindow === "today" ? <div className="mt-4 space-y-2">{state.todayHistory?.length ? state.todayHistory.map((item) => <div key={item.id} className="flex items-center justify-between rounded-xl border border-white/30 bg-white/[.04] px-3 py-2.5 text-white"><div><span className="text-sm text-white">{new Intl.DateTimeFormat(i18n.resolvedLanguage, { hour: "numeric", minute: "2-digit" }).format(new Date(item.intakeTime))}</span><span className="ml-2 text-xs text-white">{labels.beverages[item.beverageClass] ?? item.beverageClass}</span></div><span className="font-medium text-white">{measurementSystem === "metric" ? `${item.amountMl.toLocaleString()} mL` : `${mlToOz(item.amountMl)} oz`} {measurementSystem === "imperial" && <span className="ml-1 text-xs font-normal text-white">{item.amountMl.toLocaleString()} mL</span>}</span></div>) : <p className="rounded-xl border border-dashed border-white/30 p-5 text-center text-sm text-white">{t("No fluids logged yet today.")}</p>}</div> : <div className="mt-4 space-y-2">{dailyRows.length ? dailyRows.map((row) => <div key={row.localDate} className="grid grid-cols-[1fr_auto_auto] gap-4 rounded-xl border border-white/30 bg-white/[.04] px-3 py-2.5 text-sm text-white"><span className="text-white">{new Date(`${row.localDate}T12:00:00`).toLocaleDateString(i18n.resolvedLanguage, { month: "short", day: "numeric" })}</span><span className="text-white">{measurementSystem === "metric" ? t("{{amount}} mL total", { amount: row.totalMl.toLocaleString() }) : t("{{amount}} oz total", { amount: mlToOz(row.totalMl) })}</span><span className="text-white">{measurementSystem === "metric" ? t("{{amount}} mL water", { amount: row.plainWaterMl.toLocaleString() }) : t("{{amount}} oz water", { amount: mlToOz(row.plainWaterMl) })}</span></div>) : <p className="rounded-xl border border-dashed border-white/30 p-5 text-center text-sm text-white">{t("No entries in this window.")}</p>}</div>}
              <p className="mt-3 text-xs text-white">{t("History describes what you logged. It does not diagnose hydration status or prescribe a target.")}</p>
            </CardContent></Card>
        </details>

        <details
          data-testid="hydration-learning"
          data-walkthrough-target="hydration-learning"
          className="rounded-2xl border border-white/15 bg-slate-950/70 p-4 text-white"
        >
          <summary className="cursor-pointer py-1 text-base font-semibold">
            {t("Learn about hydration")}
          </summary>
            <Card className="border-white/10 bg-slate-950/45 text-white backdrop-blur-xl"><CardContent className="p-5">
              <div className="flex items-center gap-2"><BookOpen className="h-5 w-5 text-sky-300" /><h2 className="font-semibold text-white">{t("Learn about hydration")}</h2></div>
              <p className="mt-3 text-sm leading-relaxed text-white">{t("Reviewed sources explain hydration concepts without converting population references into a personal target.")}</p>
              <div className="mt-4 flex flex-col gap-2"><MedicalSourcesInfo trigger={<Button className="w-full bg-white/10 text-white hover:bg-white/15"><GlassWater className="mr-2 h-4 w-4" />{t("View hydration sources")}</Button>} /><Button onClick={() => navigate("/learn?topic=hydration")} variant="outline" className="w-full border-white/15 bg-transparent text-white hover:bg-white/10 hover:text-white">{t("Open learning library")}</Button></div>
              <p className="mt-4 text-xs leading-relaxed text-white">{t("Products, sponsorships, and affiliate relationships never determine nutrition or clinical eligibility. My Perfect Hydration Center does not recommend products or supplements.")}</p>
            </CardContent></Card>
          <div className="mt-4">
            <HydrationHubGuide />
          </div>
        </details>
      </main>
      </div>
    </motion.div>
  );
}