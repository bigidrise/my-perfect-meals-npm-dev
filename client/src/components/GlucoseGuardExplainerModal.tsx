import { useState, useCallback, useRef, useEffect } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { X, Droplets, Target, AlertTriangle, Activity } from "lucide-react";
import { PillButton } from "@/components/ui/pill-button";
import { ttsService } from "@/lib/tts";
import { LegacyNarration } from "@/components/LegacyNarration";
import {
  GLUCOSE_GUARD_EXPLANATION_SCRIPT,
  GLUCOSE_GUARD_EXPLANATION_SCRIPT_ES,
} from "@/components/copilot/scripts/glucoseGuardScripts";
import { useConsumerCopy } from "@/i18n/useConsumerCopy";

interface GlucoseGuardExplainerModalProps {
  isOpen: boolean;
  onClose: () => void;
}

const GLUCOSE_LEVELS = [
  {
    icon: AlertTriangle,
    label: "Elevated Glucose",
    range: "Above your target range",
    color: "text-red-400",
    bgColor: "bg-red-500/20 border-red-500/30",
    iconColor: "text-red-400",
    description: "Meal guidance may emphasize lower-impact carbohydrates, protein, and fiber-rich foods.",
  },
  {
    icon: Target,
    label: "In-Range Glucose",
    range: "Within your target range",
    color: "text-green-400",
    bgColor: "bg-green-500/20 border-green-500/30",
    iconColor: "text-green-400",
    description: "Balanced meals may include appropriate portions of preferred carbohydrates.",
  },
  {
    icon: Droplets,
    label: "Low Glucose",
    range: "< 70 mg/dL",
    color: "text-amber-400",
    bgColor: "bg-amber-500/20 border-amber-500/30",
    iconColor: "text-amber-400",
    description: "Follow your hypoglycemia treatment plan promptly. Do not wait for a generated meal to treat low blood sugar.",
  },
];

function cleanupAudio(audioRef: React.MutableRefObject<HTMLAudioElement | null>) {
  if (audioRef.current) {
    const src = audioRef.current.src;
    audioRef.current.pause();
    audioRef.current.currentTime = 0;
    audioRef.current.onended = null;
    audioRef.current.onerror = null;
    audioRef.current = null;
    if (src.startsWith("blob:")) {
      URL.revokeObjectURL(src);
    }
  }
}

export function GlucoseGuardExplainerModal({ isOpen, onClose }: GlucoseGuardExplainerModalProps) {
  const { t, i18n } = useConsumerCopy();
  const narrationScript = (i18n.resolvedLanguage || i18n.language || "en")
    .toLowerCase().startsWith("es")
    ? GLUCOSE_GUARD_EXPLANATION_SCRIPT_ES
    : GLUCOSE_GUARD_EXPLANATION_SCRIPT;
  const [isPlaying, setIsPlaying] = useState(false);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    return () => {
      ttsService.stop();
      cleanupAudio(audioRef);
    };
  }, []);

  const handleListenToggle = useCallback(async () => {
    if (isPlaying) {
      ttsService.stop();
      cleanupAudio(audioRef);
      setIsPlaying(false);
      return;
    }

    setIsPlaying(true);

    try {
      const result = await ttsService.speak(narrationScript, {
        onStart: () => setIsPlaying(true),
        onEnd: () => setIsPlaying(false),
        onError: () => setIsPlaying(false),
      });

      if (result.audioUrl) {
        const audio = new Audio(result.audioUrl);
        audioRef.current = audio;
        audio.onended = () => {
          setIsPlaying(false);
          cleanupAudio(audioRef);
        };
        audio.onerror = () => {
          setIsPlaying(false);
          cleanupAudio(audioRef);
        };
        await audio.play();
      }
    } catch {
      setIsPlaying(false);
      cleanupAudio(audioRef);
    }
  }, [isPlaying, narrationScript]);

  const handleClose = () => {
    ttsService.stop();
    cleanupAudio(audioRef);
    setIsPlaying(false);
    onClose();
  };

  if (!isOpen) return null;

  return (
    <AnimatePresence>
      <motion.div
        role="dialog"
        aria-modal="true"
        aria-label={t("How Blood Glucose Informs Your Meals")}
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        className="fixed inset-0 z-[100] bg-gradient-to-br from-[#0f0f0f] via-[#1a1a1a] to-[#2b2b2b] overflow-y-auto"
        style={{ paddingTop: "env(safe-area-inset-top, 0px)" }}
      >
        <div className="min-h-full flex flex-col">
          <div className="flex justify-end p-4">
            <button
              onClick={handleClose}
              aria-label={t("Close")}
              className="p-2 rounded-full bg-white/10 active:scale-[0.98] transition-transform"
            >
              <X className="h-5 w-5 text-white/70" />
            </button>
          </div>

          <div className="flex-1 max-w-2xl mx-auto px-5 pb-8">
            <motion.div
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.1 }}
              className="text-center mb-8"
            >
              <div className="inline-flex items-center gap-2 px-4 py-2 rounded-full border mb-5 bg-orange-500/20 border-orange-500/30 text-orange-300">
                <Activity className="h-4 w-4" />
                <span className="text-sm font-medium">GlucoseGuard™</span>
              </div>

              <h1 className="text-2xl sm:text-3xl font-bold text-white mb-3">
                {t("How Blood Glucose Informs Your Meals")}
              </h1>

              <p className="text-white/60 text-base max-w-lg mx-auto">
                {t("GlucoseGuard helps personalize meal suggestions using available glucose information, nutritional boundaries, and food preferences.")}
              </p>

              <LegacyNarration><div className="flex flex-col items-center gap-1.5 mt-5">
                <div
                  className="rounded-full overflow-hidden"
                  style={{
                    width: 40,
                    height: 40,
                    backgroundImage: "url(/icons/chef.png?v=2026c)",
                    backgroundSize: "130%",
                    backgroundPosition: "center",
                    backgroundRepeat: "no-repeat",
                  }}
                />
                <PillButton onClick={handleListenToggle} active={isPlaying}>
                  {isPlaying ? t("Stop") : t("Listen")}
                </PillButton>
              </div></LegacyNarration>
            </motion.div>

            <motion.div
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.15 }}
              className="rounded-xl p-5 bg-white/5 border border-white/10 mb-5"
            >
              <h2 className="text-lg font-semibold text-white mb-2">
                {t("The Core Rule")}
              </h2>
              <p className="text-white/80 text-sm leading-relaxed">
                {t("Supported meal-generation tools can use recent glucose readings to adjust carbohydrate choices and portions.")}
              </p>
            </motion.div>

            <motion.div
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.2 }}
              className="rounded-xl p-5 bg-white/5 border border-white/10 mb-5"
            >
              <h2 className="text-lg font-semibold text-white mb-4">
                {t("What Happens at Each Level")}
              </h2>
              <div className="space-y-3">
                {GLUCOSE_LEVELS.map((level, idx) => (
                  <div
                    key={idx}
                    className={`rounded-lg border p-4 ${level.bgColor}`}
                  >
                    <div className="flex items-center gap-3 mb-2">
                      <div className="p-1.5 rounded-lg bg-black/30">
                        <level.icon className={`h-4 w-4 ${level.iconColor}`} />
                      </div>
                      <div className="flex-1">
                        <div className="flex items-center justify-between">
                          <span className={`font-semibold text-sm ${level.color}`}>
                            {t(level.label)}
                          </span>
                          <span className="text-xs text-white/50 font-mono">
                            {t(level.range)}
                          </span>
                        </div>
                      </div>
                    </div>
                    <p className="text-white/70 text-xs leading-relaxed mb-1.5">
                      {t(level.description)}
                    </p>
                  </div>
                ))}
              </div>
            </motion.div>

            <motion.div
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.25 }}
              className="rounded-xl p-5 bg-white/5 border border-white/10 mb-5"
            >
              <h2 className="text-lg font-semibold text-white mb-3">
                {t("Why This Matters")}
              </h2>
              <div className="space-y-3">
                <div className="flex items-start gap-3">
                  <span className="w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold bg-orange-500/20 text-orange-400 flex-shrink-0 mt-0.5">1</span>
                  <p className="text-white/80 text-sm">{t("Your carbohydrate choices may vary according to your glucose information and nutritional boundaries.")}</p>
                </div>
                <div className="flex items-start gap-3">
                  <span className="w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold bg-orange-500/20 text-orange-400 flex-shrink-0 mt-0.5">2</span>
                  <p className="text-white/80 text-sm">{t("Missing or outdated readings should not be treated as current measurements.")}</p>
                </div>
                <div className="flex items-start gap-3">
                  <span className="w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold bg-orange-500/20 text-orange-400 flex-shrink-0 mt-0.5">3</span>
                  <p className="text-white/80 text-sm">{t("Follow your healthcare provider's glucose monitoring guidance.")}</p>
                </div>
              </div>
            </motion.div>

            <section className="rounded-xl p-5 bg-white/5 border border-white/10 mb-5">
              <p className="text-white/80 text-sm leading-relaxed mb-4">
                {t("Choose your preferred foods for each glucose range in Glycemic Settings in the Diabetic Hub.")}
              </p>
              <h2 className="text-lg font-semibold text-white mb-3">
                {t("General Meal and Snack Examples")}
              </h2>
              <ul className="list-disc pl-5 space-y-2 text-white/80 text-sm">
                <li>{t("Grilled salmon with vegetables")}</li>
                <li>{t("Quinoa with lean protein")}</li>
                <li>{t("Greek yogurt with berries")}</li>
                <li>{t("Apple slices with almond butter")}</li>
                <li>{t("Nuts and seeds")}</li>
                <li>{t("Celery with cream cheese")}</li>
              </ul>
              <p className="text-white/60 text-xs leading-relaxed mt-4">
                {t("These are general examples, not personalized recommendations. Individual suitability depends on your dietary and medical requirements.")}
              </p>
            </section>

            <motion.div
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.3 }}
              className="rounded-xl p-4 bg-amber-500/10 border border-amber-500/20 mb-8"
            >
              <p className="text-xs text-amber-400/90 leading-relaxed">
                {t("GlucoseGuard supports nutrition planning and does not replace medical care. Follow your healthcare provider's guidance for medication, insulin, and treatment decisions.")}
              </p>
            </motion.div>

            <motion.div
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.35 }}
            >
              <button
                onClick={handleClose}
                className="w-full py-4 text-base font-semibold text-white rounded-xl shadow-lg bg-gradient-to-r from-orange-500 to-orange-600 active:scale-[0.98] transition-transform"
              >
                {t("Got It")}
              </button>
            </motion.div>
          </div>
        </div>
      </motion.div>
    </AnimatePresence>
  );
}

export default GlucoseGuardExplainerModal;
