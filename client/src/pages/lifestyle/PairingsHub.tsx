import { useConsumerCopy } from "@/i18n/useConsumerCopy";
import { BackNavigationLabel } from "@/components/navigation/BackNavigationLabel";
import { useEffect } from "react";
import { motion } from "framer-motion";
import { Link, useLocation } from "wouter";
import { ArrowLeft, Wine, BookOpen, HeartPulse } from "lucide-react";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  CardDescription,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import PhaseGate from "@/components/PhaseGate";
import { useCopilotPageExplanation } from "@/components/copilot/useCopilotPageExplanation";
import { useIsDesktop } from "@/hooks/useIsDesktop";
import MobileHeaderGuard from "@/components/layout/MobileHeaderGuard";

interface PairingFeature {
  title: string;
  description: string;
  icon: any;
  route: string;
  testId: string;
}

const pairingFeatures: PairingFeature[] = [
  {
    title: "Spirit, Beer & Wine Pairings",
    description:
      "Find the perfect wine or beer for any meal or discover drinks you'll love.",
    icon: Wine,
    route: "/lifestyle/pairings-ai",
    testId: "pairingshub-ai",
  },
  {
    title: "Wine List Translator",
    description:
      "Paste a wine list and get simple explanations and a best choice.",
    icon: BookOpen,
    route: "/lifestyle/wine-list-helper",
    testId: "pairingshub-wine-list",
  },
  {
    title: "Reduce Drinking Tool",
    description:
      "Create a personalized plan to gradually reduce alcohol intake.",
    icon: HeartPulse,
    route: "/lifestyle/reduce-drinking-plan",
    testId: "pairingshub-reduction",
  },
];

export default function PairingsHub() {
  const { t } = useConsumerCopy();
  const [, setLocation] = useLocation();
  const isDesktop = useIsDesktop();
  useCopilotPageExplanation();

  useEffect(() => {
    document.title = t("Pairings Hub | My Perfect Meals");
  }, [t]);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: "instant" });
  }, []);

  return (
    <PhaseGate phase="PHASE_1_CORE" feature="pairings-hub">
      <motion.div
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.6 }}
        className="min-h-screen pb-safe-nav"
        style={{
          backgroundImage: "linear-gradient(rgba(0,0,0,0.44), rgba(0,0,0,0.40)), url('/images/pairings-hub-bg.jpg')",
          backgroundSize: "cover",
          backgroundPosition: "center 30%",
        }}
      >
        <MobileHeaderGuard>
          <header
            aria-label={t("Pairings Hub")}
            className="fixed top-0 left-0 right-0 z-50 bg-black/30 backdrop-blur-lg border-b border-white/10"
            style={{ paddingTop: "env(safe-area-inset-top, 0px)" }}
          >
            <div className="px-8 py-3 flex items-center gap-3">
              <Wine className="h-6 w-6 text-orange-500" aria-hidden="true" />
              <h1 className="text-lg font-bold text-white">{t("Pairings Hub")}</h1>
            </div>
          </header>
        </MobileHeaderGuard>
        <div
          className="flex-1 px-4 py-8"
          data-testid="pairingshub-content"
          style={{
            paddingTop: isDesktop
              ? "0"
              : "calc(env(safe-area-inset-top, 0px) + 6rem)",
          }}
        >
          <div className="max-w-2xl mx-auto space-y-4">
            {!isDesktop && (
              <button
                onClick={() => setLocation("/lifestyle")}
                className="flex items-center gap-1.5 text-orange-400 hover:text-orange-300 mb-2 transition-colors"
              >
                <ArrowLeft className="h-4 w-4" />
                <span className="text-sm font-medium"><BackNavigationLabel /></span>
              </button>
            )}
            <div className="text-center mb-6">
              <h2 className="text-2xl font-bold text-white mb-2">
                {t("Drink Intelligence")}
              </h2>
              <p className="text-sm text-white/70">
                {t("AI-powered drink pairings, wine education, and health planning.")}
              </p>
            </div>

            <div className="flex flex-col gap-3">
              {pairingFeatures.map((feature) => {
                const Icon = feature.icon;
                return (
                  <Card
                    key={feature.testId}
                    className="cursor-pointer transition-all duration-300 hover:scale-[1.02] active:scale-95 bg-black/10 backdrop-blur-lg border border-white/10 hover:shadow-[0_0_30px_rgba(249,115,22,0.4)] hover:border-orange-500/50 rounded-xl shadow-md overflow-hidden"
                    onClick={() => setLocation(feature.route)}
                    data-testid={feature.testId}
                  >
                    <CardContent className="p-3">
                      <div className="flex flex-col gap-1">
                        <div className="flex items-center gap-2">
                          <Icon className="h-4 w-4 flex-shrink-0 text-orange-500" />
                          <h3 className="text-sm font-semibold text-white">
                            {t(feature.title)}
                          </h3>
                        </div>
                        <p className="text-xs text-white/80 ml-6">
                          {t(feature.description)}
                        </p>
                      </div>
                    </CardContent>
                  </Card>
                );
              })}
              <Link
                  href="/lifestyle/ai-pairing-advisor"
                  className="block rounded-xl border border-white/10 bg-black/10 backdrop-blur-lg shadow-md overflow-hidden p-3 text-sm text-white hover:border-orange-400/50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-orange-400"
                  data-testid="pairingshub-advisor-coming-soon"
                >
                  <span className="text-base lg:text-sm font-semibold text-orange-300">{t("AI Pairing Advisor — Coming Soon")}</span>
                  <span className="mt-1 block text-sm lg:text-xs text-white">{t("A future conversational experience. Existing drink pairing tools remain available above.")}</span>
              </Link>
            </div>
          </div>
        </div>
      </motion.div>
    </PhaseGate>
  );
}
