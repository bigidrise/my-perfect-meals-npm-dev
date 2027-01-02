import {
  chefLaunchAudienceSchema,
  CHEF_LAUNCH_MIN_AUDIENCE,
  CHEF_LAUNCH_PLATFORMS,
} from "@shared/chefLaunchEligibility";
import { useTranslation } from "react-i18next";
import { BackNavigationLabel } from "@/components/navigation/BackNavigationLabel";
import { useState, useRef } from "react";
import { useLocation } from "wouter";
import { useEffect } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { ChefHat, ArrowRight, ArrowLeft, Check, Plus, X } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { apiUrl } from "@/lib/resolveApiBase";
import { getAuthHeaders } from "@/lib/auth";

const TECHNIQUES = ["Searing", "Grilling", "Roasting", "Baking", "Frying", "Slow cooking", "Steaming", "Braising"];
const FLAVORS = ["Bold", "Smoky", "Light", "Citrus-forward", "Spicy", "Savory", "Sweet", "Umami"];
const CREATOR_TYPES = [
  { value: "chef", label: "Chef" },
  { value: "baker", label: "Baker" },
  { value: "nutrition_coach", label: "Nutrition Coach" },
  { value: "performance_coach", label: "Performance Coach" },
  { value: "physician", label: "Physician" },
];
const CAPABILITIES = ["Meals", "Desserts", "Beverages"];
const TONES = [
  { value: "chef", label: "Chef-style", desc: "Process-driven, technique-forward" },
  { value: "coaching", label: "Coaching", desc: "Guidance-first, motivating" },
  { value: "clinical", label: "Clinical", desc: "Precise, minimal, evidence-based" },
];

function slugify(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 60);
}

function PillSelect({ options, selected, onToggle, single }: {
  options: string[] | { value: string; label: string; desc?: string }[];
  selected: string[];
  onToggle: (v: string) => void;
  single?: boolean;
}) {
  return (
    <div className="flex flex-wrap gap-2">
      {options.map((opt) => {
        const value = typeof opt === "string" ? opt : opt.value;
        const label = typeof opt === "string" ? opt : opt.label;
        const desc = typeof opt === "object" ? opt.desc : undefined;
        const isSelected = selected.includes(value);
        return (
          <button
            key={value}
            type="button"
            onClick={() => onToggle(value)}
            className={`px-3 py-2 rounded-lg text-sm font-medium border transition-all ${
              isSelected
                ? "bg-orange-600 border-orange-500 text-white"
                : "bg-white/5 border-white/15 text-white/70 hover:border-white/30 hover:text-white"
            }`}
          >
            {label}
            {desc && <span className="block text-[10px] font-normal opacity-70 mt-0.5">{desc}</span>}
          </button>
        );
      })}
    </div>
  );
}

function PillSelectWithCustom({ presets, selected, onToggle, placeholder }: {
  presets: string[];
  selected: string[];
  onToggle: (v: string) => void;
  placeholder: string;
}) {
  const [custom, setCustom] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

  function addCustom() {
    const trimmed = custom.trim();
    if (!trimmed) return;
    const normalized = trimmed.charAt(0).toUpperCase() + trimmed.slice(1).toLowerCase();
    if (!selected.includes(normalized)) onToggle(normalized);
    setCustom("");
    inputRef.current?.focus();
  }

  const customSelected = selected.filter(s => !presets.includes(s));

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        {presets.map((opt) => {
          const isSelected = selected.includes(opt);
          return (
            <button
              key={opt}
              type="button"
              onClick={() => onToggle(opt)}
              className={`px-3 py-2 rounded-lg text-sm font-medium border transition-all ${
                isSelected
                  ? "bg-orange-600 border-orange-500 text-white"
                  : "bg-white/5 border-white/15 text-white/70 hover:border-white/30 hover:text-white"
              }`}
            >
              {opt}
            </button>
          );
        })}
        {customSelected.map((opt) => (
          <button
            key={opt}
            type="button"
            onClick={() => onToggle(opt)}
            className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-sm font-medium border bg-orange-600 border-orange-500 text-white transition-all"
          >
            {opt}
            <X className="h-3 w-3 opacity-70" />
          </button>
        ))}
      </div>

      <div className="flex gap-2 mt-1">
        <input
          ref={inputRef}
          type="text"
          value={custom}
          onChange={e => setCustom(e.target.value)}
          onKeyDown={e => e.key === "Enter" && (e.preventDefault(), addCustom())}
          placeholder={placeholder}
          className="flex-1 px-3 py-2 rounded-lg bg-white/5 border border-white/15 text-white placeholder-white/30 focus:outline-none focus:border-orange-500/40 text-sm"
          maxLength={40}
        />
        <button
          type="button"
          onClick={addCustom}
          disabled={!custom.trim()}
          className="flex items-center gap-1 px-3 py-2 rounded-lg bg-white/10 border border-white/15 text-white/70 hover:text-white hover:bg-white/15 transition-all text-sm disabled:opacity-30 disabled:cursor-not-allowed"
        >
          <Plus className="h-3.5 w-3.5" />
          Add
        </button>
      </div>
      <p className="text-[10px] text-white/30">Not seeing yours? Type it in and press Add.</p>
    </div>
  );
}

function YesNoPill({ value, onChange }: { value: boolean; onChange: (v: boolean) => void }) {
  return (
    <div className="flex gap-2">
      <button
        type="button"
        onClick={() => onChange(true)}
        className={`px-4 py-2 rounded-lg text-sm font-medium border transition-all ${value ? "bg-orange-600 border-orange-500 text-white" : "bg-white/5 border-white/15 text-white/70"}`}
      >
        Yes
      </button>
      <button
        type="button"
        onClick={() => onChange(false)}
        className={`px-4 py-2 rounded-lg text-sm font-medium border transition-all ${!value ? "bg-orange-600 border-orange-500 text-white" : "bg-white/5 border-white/15 text-white/70"}`}
      >
        No
      </button>
    </div>
  );
}

export default function CreatorSetupPage() {
  const [location, setLocation] = useLocation();
  const { t } = useTranslation();
  const launchApplication =
    new URLSearchParams(window.location.search).get("program") === "launch";

  const businessEntry = location.startsWith("/business-center/creator-studio");
  const { user } = useAuth();
  const [step, setStep] = useState(0);
  const [launchAudience, setLaunchAudience] = useState({
    platform: "instagram",
    profileUrl: "",
    audienceSize: "",
    activeOriginalContent: false,
  });

  const audienceResult = chefLaunchAudienceSchema.safeParse({
    ...launchAudience,
    audienceSize: Number(launchAudience.audienceSize),
  });
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [form, setForm] = useState({
    name: "",
    slug: "",
    type: "chef",
    supports: ["Meals"] as string[],
    techniques: [] as string[],
    flavors: [] as string[],
    ingredients: "",
    namingPattern: "technique-first",
    includeSauce: true,
    highHeat: false,
    sauceBuild: false,
    layering: false,
    tone: "chef",
  });

  useEffect(() => {
    document.title = "Studio Setup — My Perfect Meals";
    window.scrollTo({ top: 0, behavior: "instant" });
  }, []);

  if (submitted) {
    return (
      <motion.div
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.5 }}
        className="min-h-screen bg-gradient-to-br from-black via-orange-950/20 to-black pb-24"
      >
        <div className="px-6 max-w-lg mx-auto text-center" style={{ paddingTop: "max(4rem, calc(env(safe-area-inset-top, 0px) + 12px))" }}>
          <div className="flex items-center justify-center mb-6">
            <div className="p-4 rounded-2xl bg-orange-500/20 border border-orange-500/30">
              <Check className="h-10 w-10 text-orange-400" />
            </div>
          </div>
          <h1 className="text-2xl font-bold text-white mb-3">Application Received</h1>
          <p className="text-white/60 text-sm leading-relaxed mb-8">
            {t("chefLaunchApplication.received")}
          </p>
          <div className="bg-white/5 rounded-xl border border-white/10 p-4 mb-8 text-left space-y-2">
            <p className="text-xs text-white/50 uppercase tracking-wider font-medium mb-3">What happens next</p>
            {[
              "We review your application",
              "We contact you to confirm your build",
              launchApplication ? t("chefLaunchApplication.confirmLaunchTerms") : t("chefLaunchApplication.depositStep"),
              "We build and deliver your system",
              launchApplication ? t("chefLaunchApplication.activationStep") : t("chefLaunchApplication.balanceStep"),
            ].map((step, i) => (
              <div key={i} className="flex items-center gap-3">
                <span className="w-5 h-5 rounded-full bg-orange-500/20 border border-orange-500/30 text-orange-300 text-[10px] font-bold flex items-center justify-center flex-shrink-0">{i + 1}</span>
                <span className="text-sm text-white/70">{step}</span>
              </div>
            ))}
          </div>
          <button
            onClick={() => setLocation(businessEntry ? "/business-center/partners" : "/lifestyle")}
            className="w-full py-3 text-sm text-white/50 hover:text-white/80 transition-colors"
          >
            <BackNavigationLabel label={businessEntry ? "Business Suite" : "Back to Lifestyle Hub"} />
          </button>
        </div>
      </motion.div>
    );
  }

  if (user?.isCreator) {
    setLocation("/creator/studio");
    return null;
  }

  const TOTAL_STEPS = 7;

  function toggleMulti(field: "techniques" | "flavors" | "supports", value: string) {
    setForm(f => ({
      ...f,
      [field]: f[field].includes(value)
        ? f[field].filter(v => v !== value)
        : [...f[field], value],
    }));
  }

  function setSingle(field: string, value: string | boolean) {
    setForm(f => ({ ...f, [field]: value }));
  }

  function canAdvance(): boolean {
    if (step === 0) return form.name.trim().length >= 2 &&
      (!launchApplication || audienceResult.success);
    if (step === 1) return form.supports.length > 0;
    if (step === 2) return form.techniques.length > 0;
    if (step === 3) return form.flavors.length > 0;
    return true;
  }

  async function submit() {
    if (launchApplication && !audienceResult.success) {
      setError(t("chefLaunchEligibility.invalid"));
      return;
    }
    if (form.name.trim().length < 2) {
      setError("A studio name is required before creating your studio.");
      return;
    }
    if (form.techniques.length === 0) {
      setError("Please select at least one cooking technique before creating your studio.");
      return;
    }
    if (form.flavors.length === 0) {
      setError("Please select at least one flavor style before creating your studio.");
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const slug = form.slug || slugify(form.name);
      const body = {
        requestedProgram: launchApplication ? "launch" : "custom-build",
        ...(launchApplication && audienceResult.success
          ? { launchAudience: audienceResult.data }
          : {}),
        name: form.name.trim(),
        slug,
        type: form.type,
        supports: form.supports as any,
        techniques: form.techniques.map(t => t.toLowerCase()),
        flavors: form.flavors.map(f => f.toLowerCase()),
        ingredients: form.ingredients.split(",").map(s => s.trim()).filter(Boolean),
        namingPattern: form.namingPattern as "technique-first" | "flavor-first",
        includeSauce: form.includeSauce,
        highHeat: form.highHeat,
        sauceBuild: form.sauceBuild,
        layering: form.layering,
        tone: form.tone as "chef" | "coaching" | "clinical",
      };

      const res = await fetch(apiUrl("/api/creator/onboard"), {
        method: "POST",
        headers: { "Content-Type": "application/json", ...getAuthHeaders() },
        body: JSON.stringify(body),
      });

      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(data.error || "Something went wrong. Try again.");
        setSubmitting(false);
        return;
      }

      setSubmitted(true);
    } catch (err) {
      setError("Connection error. Please try again.");
      setSubmitting(false);
    }
  }

  const steps = [
    {
      title: "What's your studio name?",
      subtitle: "This is how your audience will know you.",
      content: (
        <div className="space-y-4">
          {launchApplication && (
            <section className="rounded-xl bg-orange-950/20 border border-orange-500/30 p-4 space-y-3">
              <h2 className="font-semibold text-white">
                {t("chefLaunchEligibility.heading")}
              </h2>

              <p className="text-sm text-white/90">
                {t("chefLaunchEligibility.requirements")}
              </p>

              <label className="block text-sm text-white">
                {t("chefLaunchEligibility.platform")}
                <select
                  value={launchAudience.platform}
                  onChange={e => setLaunchAudience(v => ({
                    ...v, platform: e.target.value
                  }))}
                  className="mt-1 w-full rounded-lg bg-black border border-white/20 p-3"
                >
                  {CHEF_LAUNCH_PLATFORMS.map(platform => (
                    <option key={platform} value={platform}>
                      {platform === "youtube" ? t("chefLaunchEligibility.youtube") :
                       platform === "tiktok" ? t("chefLaunchEligibility.tiktok") :
                       platform === "facebook" ? t("chefLaunchEligibility.facebook") :
                       t("chefLaunchEligibility.instagram")}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block text-sm text-white">
                {t("chefLaunchEligibility.profile")}
                <input
                  type="url"
                  value={launchAudience.profileUrl}
                  onChange={e => setLaunchAudience(v => ({
                    ...v, profileUrl: e.target.value
                  }))}
                  placeholder={t("chefLaunchEligibility.profilePlaceholder")}
                  maxLength={500}
                  className="mt-1 w-full rounded-lg bg-black border border-white/20 p-3"
                />
              </label>

              <label className="block text-sm text-white">
                {t("chefLaunchEligibility.audience")}
                <input
                  type="number"
                  min={CHEF_LAUNCH_MIN_AUDIENCE}
                  max={1000000000}
                  step={1}
                  value={launchAudience.audienceSize}
                  onChange={e => setLaunchAudience(v => ({
                    ...v, audienceSize: e.target.value
                  }))}
                  className="mt-1 w-full rounded-lg bg-black border border-white/20 p-3"
                />
              </label>

              <label className="flex items-start gap-3 text-sm text-white">
                <input
                  type="checkbox"
                  checked={launchAudience.activeOriginalContent}
                  onChange={e => setLaunchAudience(v => ({
                    ...v, activeOriginalContent: e.target.checked
                  }))}
                  className="mt-1 shrink-0"
                />
                {t("chefLaunchEligibility.contentConfirmation")}
              </label>

              <p className="text-sm text-orange-200">
                {t("chefLaunchEligibility.review")}
              </p>
            </section>
          )}

          <div>
            <label className="text-xs text-white/60 font-medium uppercase tracking-wider block mb-2">Studio Name</label>
            <input
              type="text"
              value={form.name}
              onChange={e => setForm(f => ({ ...f, name: e.target.value, slug: slugify(e.target.value) }))}
              placeholder="e.g. Chef Mike's Kitchen"
              className="w-full px-4 py-3 rounded-xl bg-white/5 border border-white/15 text-white placeholder-white/30 focus:outline-none focus:border-orange-500/60 text-sm"
              maxLength={80}
            />
            {form.slug && (
              <p className="text-[10px] text-white/30 mt-1.5">Studio ID: {form.slug}</p>
            )}
          </div>
          <div>
            <label className="text-xs text-white/60 font-medium uppercase tracking-wider block mb-2">Creator Type</label>
            <PillSelect
              options={CREATOR_TYPES}
              selected={[form.type]}
              onToggle={v => setSingle("type", v)}
              single
            />
          </div>
        </div>
      ),
    },
    {
      title: "What do you create?",
      subtitle: "Select everything that fits your style.",
      content: (
        <PillSelect
          options={CAPABILITIES}
          selected={form.supports}
          onToggle={v => toggleMulti("supports", v)}
        />
      ),
    },
    {
      title: "How do you cook?",
      subtitle: "Select your techniques — or type in your own.",
      content: (
        <PillSelectWithCustom
          presets={TECHNIQUES}
          selected={form.techniques}
          onToggle={v => toggleMulti("techniques", v)}
          placeholder="e.g. Smoking, Wok cooking, Fermenting…"
        />
      ),
    },
    {
      title: "What's your flavor style?",
      subtitle: "Choose from the list — or add your own.",
      content: (
        <PillSelectWithCustom
          presets={FLAVORS}
          selected={form.flavors}
          onToggle={v => toggleMulti("flavors", v)}
          placeholder="e.g. Earthy, Tangy, Herbaceous…"
        />
      ),
    },
    {
      title: "Key ingredients",
      subtitle: "What do you reach for most? (optional)",
      content: (
        <div className="space-y-4">
          <div>
            <label className="text-xs text-white/60 font-medium uppercase tracking-wider block mb-2">Type them in, separated by commas</label>
            <input
              type="text"
              value={form.ingredients}
              onChange={e => setForm(f => ({ ...f, ingredients: e.target.value }))}
              placeholder="garlic, olive oil, citrus, herbs, miso…"
              className="w-full px-4 py-3 rounded-xl bg-white/5 border border-white/15 text-white placeholder-white/30 focus:outline-none focus:border-orange-500/60 text-sm"
            />
            <p className="text-[10px] text-white/30 mt-1.5">These bias the ingredient suggestions toward your kitchen's identity.</p>
          </div>
          <div>
            <label className="text-xs text-white/60 font-medium uppercase tracking-wider block mb-2">Dish naming style</label>
            <PillSelect
              options={[
                { value: "technique-first", label: "Technique first", desc: "Pan-Seared Chicken…" },
                { value: "flavor-first", label: "Flavor first", desc: "Garlic-Herb Chicken…" },
              ]}
              selected={[form.namingPattern]}
              onToggle={v => setSingle("namingPattern", v)}
              single
            />
          </div>
          <div>
            <label className="text-xs text-white/60 font-medium uppercase tracking-wider block mb-2">Include sauce in dish names?</label>
            <YesNoPill value={form.includeSauce} onChange={v => setSingle("includeSauce", v)} />
          </div>
        </div>
      ),
    },
    {
      title: "Your cooking rules",
      subtitle: "Tell the system how your kitchen works.",
      content: (
        <div className="space-y-5">
          <div>
            <p className="text-sm text-white mb-2">Do you use high-heat cooking for protein? (sear, char, roast)</p>
            <YesNoPill value={form.highHeat} onChange={v => setSingle("highHeat", v)} />
          </div>
          <div>
            <p className="text-sm text-white mb-2">Do you build sauces? (deglaze, reduce, emulsify)</p>
            <YesNoPill value={form.sauceBuild} onChange={v => setSingle("sauceBuild", v)} />
          </div>
          <div>
            <p className="text-sm text-white mb-2">Do you layer flavors step-by-step?</p>
            <YesNoPill value={form.layering} onChange={v => setSingle("layering", v)} />
          </div>
        </div>
      ),
    },
    {
      title: "How should meals be described?",
      subtitle: "Pick the voice that fits your brand.",
      content: (
        <PillSelect
          options={TONES}
          selected={[form.tone]}
          onToggle={v => setSingle("tone", v)}
          single
        />
      ),
    },
  ];

  const currentStep = steps[step];

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      className="min-h-screen bg-gradient-to-br from-black via-orange-950/20 to-black pb-24"
    >
      <div className="px-6 max-w-lg mx-auto" style={{ paddingTop: "max(3rem, calc(env(safe-area-inset-top, 0px) + 12px))" }}>

        <div className="flex items-center gap-3 mb-8">
          <button
            onClick={() => step > 0 ? setStep(s => s - 1) : setLocation(
              (businessEntry ? "/business-center/creator-studio/start" : "/creator/start")
              + (launchApplication ? "?program=launch" : "")
            )}
            className="p-2 rounded-lg bg-white/5 text-white/60 hover:text-white transition-colors"
          >
            <ArrowLeft className="h-4 w-4" /><span className="sr-only"><BackNavigationLabel /></span>
          </button>
          <div className="flex-1 bg-white/10 rounded-full h-1.5">
            <div
              className="bg-orange-500 h-full rounded-full transition-all duration-300"
              style={{ width: `${((step + 1) / TOTAL_STEPS) * 100}%` }}
            />
          </div>
          <span className="text-xs text-white/40">{step + 1}/{TOTAL_STEPS}</span>
        </div>

        <AnimatePresence mode="wait">
          <motion.div
            key={step}
            initial={{ opacity: 0, x: 20 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -20 }}
            transition={{ duration: 0.2 }}
          >
            <div className="flex items-center gap-2 mb-1">
              <ChefHat className="h-4 w-4 text-orange-400" />
              <span className="text-xs text-orange-300 font-medium uppercase tracking-wider">Creator Setup</span>
            </div>
            <h2 className="text-xl font-bold text-white mb-1">{currentStep.title}</h2>
            <p className="text-sm text-white/60 mb-6">{currentStep.subtitle}</p>

            {currentStep.content}
          </motion.div>
        </AnimatePresence>

        {error && (
          <div className="mt-4 p-3 rounded-lg bg-red-500/20 border border-red-500/30 text-red-300 text-sm">
            {error}
          </div>
        )}

        <div className="mt-8">
          {step < TOTAL_STEPS - 1 ? (
            <button
              onClick={() => setStep(s => s + 1)}
              disabled={!canAdvance()}
              className="w-full flex items-center justify-center gap-2 py-4 rounded-xl bg-orange-600 hover:bg-orange-500 active:bg-orange-700 text-white font-semibold text-base transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
            >
              Continue
              <ArrowRight className="h-4 w-4" />
            </button>
          ) : (
            <button
              onClick={submit}
              disabled={submitting}
              className="w-full flex items-center justify-center gap-2 py-4 rounded-xl bg-orange-600 hover:bg-orange-500 active:bg-orange-700 text-white font-semibold text-base transition-colors disabled:opacity-60"
            >
              {submitting ? "Creating your studio…" : (
                <>
                  <Check className="h-4 w-4" />
                  Create My Studio
                </>
              )}
            </button>
          )}
        </div>

      </div>
    </motion.div>
  );
}
