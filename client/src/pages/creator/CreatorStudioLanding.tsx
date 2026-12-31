import { PartnerEarningsCalculator } from "@/components/business/PartnerEarningsCalculator";
import { BackNavigationLabel } from "@/components/navigation/BackNavigationLabel";
import { useLocation } from "wouter";
import { useTranslation } from "react-i18next";
import { WalkthroughPageButton } from "@/components/walkthrough/WalkthroughControls";
import { useEffect } from "react";
import { motion } from "framer-motion";
import { ChefHat, Droplets, ArrowRight, ArrowLeft, CheckCircle } from "lucide-react";

export default function CreatorStudioLanding() {
  const [location, setLocation] = useLocation();
  const { t } = useTranslation();
  const businessEntry = location.startsWith("/business-center/creator-studio");

  useEffect(() => {
    document.title = `${t("creatorStudioPage.heading")} — My Perfect Meals`;
    window.scrollTo({ top: 0, behavior: "instant" });
  }, [t]);

  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.5 }}
      className="min-h-screen bg-gradient-to-br from-black via-orange-950/20 to-black pb-24"
    >
      <div className="px-6 pt-12 max-w-lg mx-auto">

        <button
          onClick={() => setLocation(businessEntry ? "/business-center/partners" : "/business-center")}
          className="flex items-center gap-1.5 text-orange-400 text-sm font-medium mb-8"
        >
          <ArrowLeft className="h-4 w-4" />
          <BackNavigationLabel label="Business Suite" />
        </button>

        {businessEntry && (
          <div className="flex justify-end mb-4">
            <WalkthroughPageButton />
          </div>
        )}

        <div className="text-center mb-10">
          <div className="inline-flex items-center justify-center w-14 h-14 rounded-2xl bg-orange-500/20 border border-orange-500/30 mb-5">
            <ChefHat className="h-7 w-7 text-orange-400" />
          </div>
          <h1 className="text-2xl font-bold text-white mb-2">{t("creatorStudioPage.heading")}</h1>
          <p className="text-white/90 text-sm leading-relaxed">
            {t("creatorStudioPage.intro")}
          </p>
        </div>

        <div className="space-y-4 mb-10">

          {/* Chef Studio */}
          <div data-walkthrough-target="creator-studio-chef" className="rounded-2xl border border-orange-500/30 bg-orange-950/20 backdrop-blur p-5">
            <div className="flex items-center gap-3 mb-3">
              <div className="p-2 rounded-lg bg-orange-500/20 flex-shrink-0">
                <ChefHat className="h-5 w-5 text-orange-400" />
              </div>
              <div>
                <h2 className="text-white font-semibold text-base">{t("creatorStudioPage.chefTitle")}</h2>
                <p className="text-orange-300/70 text-xs">{t("creatorStudioPage.chefSubtitle")}</p>
              </div>
            </div>
            <p className="text-white/90 text-sm leading-relaxed mb-4">
              {t("creatorStudioPage.chefDescription")}
            </p>
            <div className="space-y-1.5 mb-5">
              {[
                t("creatorStudioPage.studioName"),
                t("creatorStudioPage.techniques"),
                t("creatorStudioPage.catalog"),
                t("creatorStudioPage.productCode"),
              ].map((item, i) => (
                <div key={i} className="flex items-start gap-2">
                  <CheckCircle className="h-3.5 w-3.5 text-orange-400 mt-0.5 flex-shrink-0" />
                  <span className="text-white/90 text-xs">{item}</span>
                </div>
              ))}
            </div>
            <div className="border-t border-white/10 pt-4 mb-4">
              <div className="flex items-baseline gap-2">
                <span className="text-white font-bold text-xl">$2,500</span>
                <span className="text-white/90 text-sm">{t("creatorStudioPage.fullBuild")}</span>
              </div>
              <p className="text-orange-300/70 text-xs mt-1">{t("creatorStudioPage.deposit")}</p>
            </div>
            <button
              onClick={() => setLocation(businessEntry ? "/business-center/creator-studio/start" : "/creator/start")}
              className="w-full flex items-center justify-center gap-2 py-3 px-5 rounded-xl bg-orange-600 hover:bg-orange-500 active:bg-orange-700 text-white font-semibold text-sm transition-colors"
            >
              {t("creatorStudioPage.apply")}
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>


          <section className="rounded-2xl border border-orange-500/40 bg-black/60 p-5 space-y-3">
            <h2 className="text-lg font-bold text-white">
              {t("chefLaunchOffer.heading")}
            </h2>

            <p className="text-sm text-white/90">
              {t("chefLaunchOffer.description")}
            </p>

            <div className="grid grid-cols-2 gap-3">
              <div className="rounded-xl bg-orange-500/10 border border-orange-500/30 p-3">
                <p className="text-2xl font-bold text-orange-400">50%</p>
                <p className="text-xs text-white">
                  {t("chefLaunchOffer.rate")}
                </p>
              </div>

              <div className="rounded-xl bg-orange-500/10 border border-orange-500/30 p-3">
                <p className="text-2xl font-bold text-orange-400">48</p>
                <p className="text-xs text-white">
                  {t("chefLaunchOffer.term")}
                </p>
              </div>
            </div>

            <p className="text-sm text-white/90">
              {t("chefLaunchOffer.approval")}
            </p>
          </section>

          <p className="text-sm text-white/90 mb-4">
            {t("chefLaunchEligibility.requirements")}
          </p>
          <PartnerEarningsCalculator program="chef" />

          <button
            type="button"
            onClick={() => setLocation(
              (businessEntry
                ? "/business-center/creator-studio/start"
                : "/creator/start") + "?program=launch"
            )}
            className="w-full rounded-xl bg-orange-600 p-3 text-white text-sm font-semibold"
          >
            {t("chefLaunchApplication.apply")}
          </button>


          {/* Brand Beverage Studio */}
          <div data-walkthrough-target="creator-studio-beverage" className="rounded-2xl border border-white/15 bg-white/5 backdrop-blur p-5">
            <div className="flex items-center gap-3 mb-3">
              <div className="p-2 rounded-lg bg-blue-500/20 flex-shrink-0">
                <Droplets className="h-5 w-5 text-blue-400" />
              </div>
              <div>
                <h2 className="text-white font-semibold text-base">{t("creatorStudioPage.beverageTitle")}</h2>
                <p className="text-blue-300/70 text-xs">{t("creatorStudioPage.beverageSubtitle")}</p>
              </div>
            </div>
            <p className="text-white/90 text-sm leading-relaxed mb-4">
              {t("creatorStudioPage.beverageDescription")}
            </p>
            <div className="space-y-1.5 mb-5">
              {[
                t("creatorStudioPage.beverageRecipes"),
                t("creatorStudioPage.supplements"),
                t("creatorStudioPage.labels"),
                t("creatorStudioPage.fastSetup"),
              ].map((item, i) => (
                <div key={i} className="flex items-start gap-2">
                  <CheckCircle className="h-3.5 w-3.5 text-blue-400 mt-0.5 flex-shrink-0" />
                  <span className="text-white/90 text-xs">{item}</span>
                </div>
              ))}
            </div>
            <div className="border-t border-white/10 pt-4 mb-4">
              <p className="text-white/90 text-sm">{t("creatorStudioPage.customPricing")}</p>
              <p className="text-white/90 text-xs mt-0.5">{t("creatorStudioPage.quote")}</p>
            </div>
            <button
              onClick={() => window.open("https://forms.gle/5Nd1MBYTrWaRKRQk6", "_blank", "noopener,noreferrer")}
              className="w-full flex items-center justify-center gap-2 py-3 px-5 rounded-xl bg-white/10 hover:bg-white/15 active:bg-white/20 text-white font-semibold text-sm transition-colors border border-white/20"
            >
              {t("creatorStudioPage.contact")}
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div data-walkthrough-target="creator-studio-review" className="text-center">
          <p className="text-white/90 text-xs leading-relaxed">
            {t("creatorStudioPage.review")}
          </p>
        </div>

      </div>
    </motion.div>
  );
}
