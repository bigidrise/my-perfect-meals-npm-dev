import { useMemo, useState } from "react";
import "@/styles/entry-readability.css";
import { entryReadabilityClassName } from "@/styles/entryReadabilityGate";
import { useLocation } from "wouter";
import { Button } from "@/components/ui/button";
import { ArrowRight } from "lucide-react";
import { Checkbox } from "@/components/ui/checkbox";
import { NarrationBar } from "@/components/NarrationBar";
import { LegacyNarration } from "@/components/LegacyNarration";
import { useConsumerCopy } from "@/i18n/useConsumerCopy";

const COPILOT_SECTIONS = [
  {
    heading: "A quick intro from Chef",
    text: "Hey, welcome to My Perfect Meals. I'm Chef — your AI nutrition coach in your pocket. I'm here to help guide your food decisions so you can enjoy the meals you love while staying aligned with your goals. Before we get started, take a moment to read the information below. It will explain how the system works and what to expect. When you're ready, continue to onboarding so we can set up your personal nutrition plan.",
  },
];

// Preserve the two approved emphasis spans; never interpret translated HTML.
function renderApprovedEmphasis(text: string) {
  return text.split("**").map((part, index) =>
    index % 2 ? <span key={index} className="font-semibold text-white">{part}</span> : part,
  );
}

export default function ConsumerWelcome() {
  const { t, i18n } = useConsumerCopy();
  const [, setLocation] = useLocation();
  const [hasReadExplanation, setHasReadExplanation] = useState(false);
  const [hasAcceptedDisclaimer, setHasAcceptedDisclaimer] = useState(false);
  const narrationSections = useMemo(() => COPILOT_SECTIONS.map(section => ({
    heading: t(section.heading),
    text: t(section.text),
  })), [t]);
  const narrationControls = useMemo(() => Object.fromEntries(
    ["Listen", "Pause", "Resume", "Play", "10s Back", "Next", "Start Over", "Hide", "Transcript", "Stop"]
      .map(label => [label, t(label)]),
  ), [t]);

  return (
    <div className={`min-h-screen bg-black text-white flex flex-col ${entryReadabilityClassName}`}>
      <div className="flex-1 overflow-y-auto px-4 pb-40">
        <div className="pt-10 pb-2" />

        <div className="flex flex-col items-center mb-4 -mt-2">
          <img
            src="/assets/WelcomeChef2026.png"
            alt="Chef"
            className="w-56 h-auto"
          />
          <h1 className="text-2xl font-bold italic mt-3">
              {t("Welcome to My Perfect Meals")}
          </h1>
          <p className="text-white/60 text-sm leading-relaxed text-center mt-1 max-w-xs">
              {t("Meals built around your goals, your preferences, and your life.")}
          </p>
        </div>

        <LegacyNarration><div className="mb-6 px-4 py-3 rounded-xl bg-gradient-to-r from-orange-900/50 to-amber-900/50 border border-orange-400/20">
          <p className="text-xs text-white/50 mb-2">
              {t("Hear a quick intro from Chef — your AI nutrition coach")}
          </p>
          <NarrationBar
            key={i18n.resolvedLanguage || i18n.language}
            sections={narrationSections}
            controlLabels={narrationControls}
            speedOverride="1.0"
          />
        </div></LegacyNarration>

        <div className="rounded-xl border border-white/10 bg-white/5 backdrop-blur-sm p-5 mb-5">
          <h2 className="text-lg font-bold text-white mb-2.5">
            {t("How My Perfect Meals Works")}
          </h2>
          <div className="space-y-2.5 text-sm text-white/75 leading-relaxed">
            <p>
              {t("During setup, you'll answer a few questions about your goals, preferences, and health needs so the app can set your personal nutrition targets and built-in food guardrails.")}
            </p>
            <p>
              {renderApprovedEmphasis(t("Instead of logging food after the fact, My Perfect Meals acts as a **nutrition coach in your pocket** — helping guide what to eat **before** you eat it."))}
            </p>
          </div>
        </div>

        <div className="flex items-start gap-3 mb-5">
          <Checkbox
            id="read-explanation"
            checked={hasReadExplanation}
            onCheckedChange={(checked) =>
              setHasReadExplanation(checked as boolean)
            }
            className="mt-0.5 border-white/30 data-[state=checked]:bg-orange-500 data-[state=checked]:border-orange-500"
          />
          <label
            htmlFor="read-explanation"
            className="text-sm text-white/80 leading-tight cursor-pointer"
          >
            {t("I have read and understand how My Perfect Meals works")}
          </label>
        </div>

        <div className="rounded-xl border border-red-500/30 bg-red-950/30 p-5 mb-4">
          <h2 className="text-lg font-bold text-red-400 mb-2.5">
            {t("MEDICAL DISCLAIMER")}
          </h2>
          <p className="text-sm text-white/80 leading-relaxed mb-3">
            {t("My Perfect Meals is not a medical service, is not FDA-approved, and does not diagnose, treat, cure, or prevent any disease.")}
          </p>

          <ul className="list-disc pl-5 space-y-2 text-xs text-white/75 leading-relaxed">
            <li>
              {renderApprovedEmphasis(t("**Medical care:** Always consult a qualified healthcare provider before changing your diet or medications — especially if you have medical conditions, food allergies or intolerances, or are pregnant or breastfeeding. Never ignore professional medical advice, and seek immediate care for emergencies."))}
            </li>
            <li>
              {renderApprovedEmphasis(t("**AI-generated content:** Meal suggestions are generated by AI, may contain errors, and nutritional values are not guaranteed. Verify details independently and use your own judgment."))}
            </li>
            <li>
              {renderApprovedEmphasis(t("**Your responsibility:** You are responsible for your own health and food choices. Individual results may vary."))}
            </li>
          </ul>
        </div>

        <div className="flex items-start gap-3 mb-6">
          <Checkbox
            id="accept-disclaimer"
            checked={hasAcceptedDisclaimer}
            onCheckedChange={(checked) =>
              setHasAcceptedDisclaimer(checked as boolean)
            }
            className="mt-0.5 border-white/30 data-[state=checked]:bg-orange-500 data-[state=checked]:border-orange-500"
          />
          <label
            htmlFor="accept-disclaimer"
            className="text-sm text-white/80 leading-tight cursor-pointer"
          >
            {t("I accept the medical disclaimer and understand this app does not replace professional medical advice")}
          </label>
        </div>
      </div>

      <div className="fixed bottom-0 left-0 right-0 p-4 bg-gradient-to-t from-black via-black/95 to-transparent">
        <Button
          onClick={() => setLocation("/onboarding")}
          disabled={!hasReadExplanation || !hasAcceptedDisclaimer}
          className="w-full h-14 text-md font-semibold rounded-2xl bg-gradient-to-r from-orange-600 to-amber-600 text-white shadow-lg transition-all duration-200 flex items-center justify-center gap-2 active:scale-[0.98] disabled:opacity-40 disabled:cursor-not-allowed"
        >
                {t("Continue to Onboarding")}
          <ArrowRight className="w-5 h-5" />
        </Button>
      </div>
    </div>
  );
}
