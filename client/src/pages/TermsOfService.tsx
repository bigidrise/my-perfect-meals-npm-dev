import { BackNavigationLabel } from "@/components/navigation/BackNavigationLabel";
import { ArrowLeft } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useLocation } from "wouter";
import { motion } from "framer-motion";
import { useTranslation } from "react-i18next";
import MobileHeaderGuard from "@/components/layout/MobileHeaderGuard";

export default function TermsOfService() {
  const [, setLocation] = useLocation();
  const { t } = useTranslation();

  const handleBack = () => {
    setLocation("/dashboard");
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.6 }}
      className="min-h-screen bg-gradient-to-br from-black/60 via-orange-900 to-black/80 pb-safe-nav"
    >
      <MobileHeaderGuard>
      <div
        className="fixed top-0 left-0 right-0 z-50 bg-black/10 backdrop-blur-none border-b border-white/10"
        style={{ paddingTop: "env(safe-area-inset-top, 0px)" }}
      >
        <div className="px-4 py-3 flex items-center gap-3">
          <Button
            onClick={handleBack}
            className="bg-black/10 hover:bg-black/50 text-white rounded-xl border border-white/10 backdrop-blur-none flex items-center gap-1.5 px-2.5 h-9 flex-shrink-0"
          >
            <ArrowLeft className="h-4 w-4" />
            <span className="text-xs font-medium"><BackNavigationLabel /></span>
          </Button>
          <h1 className="text-lg font-bold text-white">{t("termsPage.title")}</h1>
        </div>
      </div>
      </MobileHeaderGuard>

      <div
        className="max-w-3xl mx-auto px-4 text-white"
        style={{ paddingTop: "calc(env(safe-area-inset-top, 0px) + 5rem)" }}
      >
        <div className="bg-black/40 backdrop-blur-lg rounded-xl border border-white/10 p-6 space-y-6">
          <div className="text-center border-b border-white/10 pb-4">
            <h2 className="text-2xl font-bold">{t("termsPage.title")}</h2>
            <p className="text-white/60 text-sm mt-1">My Perfect Meals</p>
            <p className="text-white/50 text-xs mt-2">{t("termsPage.lastUpdated")}</p>
          </div>

          <p className="text-white/80 text-sm leading-relaxed">
            {t("termsPage.intro")}
          </p>

          <section className="space-y-3">
            <h3 className="text-lg font-semibold text-white">{t("termsPage.useTitle")}</h3>
            <p className="text-white/70 text-sm">{t("termsPage.useIntro")}</p>
            <ul className="text-white/70 text-sm list-disc list-inside space-y-1">
              <li>{t("termsPage.useRepurpose")}</li>
              <li>{t("termsPage.useMisuseAi")}</li>
              <li>{t("termsPage.useReverse")}</li>
              <li>{t("termsPage.useShare")}</li>
              <li>{t("termsPage.usePaywallApp")}</li>
            </ul>
          </section>

          <section className="space-y-3">
            <h3 className="text-lg font-semibold text-white">{t("termsPage.medicalTitle")}</h3>
            <p className="text-white/70 text-sm">{t("termsPage.medicalGuidance")}</p>
            <p className="text-white/70 text-sm">{t("termsPage.medicalNot")}</p>
            <ul className="text-white/70 text-sm list-disc list-inside space-y-1">
              <li>{t("termsPage.medicalDiagnose")}</li>
              <li>{t("termsPage.medicalPrescribe")}</li>
              <li>{t("termsPage.medicalReplace")}</li>
            </ul>
            <p className="text-white/80 text-sm font-medium mt-2">{t("termsPage.medicalConsult")}</p>
          </section>

          <section className="space-y-3">
            <h3 className="text-lg font-semibold text-white">{t("termsPage.accountTitle")}</h3>
            <ul className="text-white/70 text-sm list-disc list-inside space-y-1">
              <li>{t("termsPage.accountAccurate")}</li>
              <li>{t("termsPage.accountCredentials")}</li>
              <li>{t("termsPage.accountSuspend")}</li>
            </ul>
          </section>

          <section className="space-y-3">
            <h3 className="text-lg font-semibold text-white">{t("termsPage.billingTitle")}</h3>
            
            <h4 className="text-md font-medium text-white/90">{t("termsPage.tiersTitle")}</h4>
            <p className="text-white/70 text-sm">{t("termsPage.tiersApp")}</p>

            <h4 className="text-md font-medium text-white/90 mt-3">{t("termsPage.paymentsTitle")}</h4>
            <ul className="text-white/70 text-sm list-disc list-inside space-y-1">
              <li>{t("termsPage.paymentsApple")}</li>
              <li>{t("termsPage.paymentsStripe")}</li>
              <li>{t("termsPage.paymentsStoreApp")}</li>
            </ul>

            <h4 className="text-md font-medium text-white/90 mt-3">{t("termsPage.trialsTitle")}</h4>
            <p className="text-white/70 text-sm">{t("termsPage.trials")}</p>

            <h4 className="text-md font-medium text-white/90 mt-3">{t("termsPage.refundsTitle")}</h4>
            <p className="text-white/70 text-sm">{t("termsPage.refunds")}</p>
          </section>

          <section className="space-y-3">
            <h3 className="text-lg font-semibold text-white">{t("termsPage.coachTitle")}</h3>
            <p className="text-white/70 text-sm">{t("termsPage.coachIntro")}</p>
            <ul className="text-white/70 text-sm list-disc list-inside space-y-1">
              <li>{t("termsPage.coachShare")}</li>
              <li>{t("termsPage.coachAssign")}</li>
              <li>{t("termsPage.coachDisconnect")}</li>
            </ul>
            <p className="text-white/70 text-sm mt-2">{t("termsPage.coachContractors")}</p>
          </section>

          <section className="space-y-3">
            <h3 className="text-lg font-semibold text-white">{t("termsPage.affiliateTitle")}</h3>
            <p className="text-white/70 text-sm">{t("termsPage.affiliate")}</p>
          </section>

          <section className="space-y-3">
            <h3 className="text-lg font-semibold text-white">{t("termsPage.aiTitle")}</h3>
            <p className="text-white/70 text-sm">{t("termsPage.ai")}</p>
          </section>

          <section className="space-y-3">
            <h3 className="text-lg font-semibold text-white">{t("termsPage.terminationTitle")}</h3>
            <p className="text-white/70 text-sm">{t("termsPage.termination")}</p>
          </section>

          <section className="space-y-3">
            <h3 className="text-lg font-semibold text-white">{t("termsPage.liabilityTitle")}</h3>
            <p className="text-white/70 text-sm">{t("termsPage.liabilityIntro")}</p>
            <ul className="text-white/70 text-sm list-disc list-inside space-y-1">
              <li>{t("termsPage.liabilityMedical")}</li>
              <li>{t("termsPage.liabilityReliance")}</li>
              <li>{t("termsPage.liabilityDamages")}</li>
            </ul>
            <p className="text-white/70 text-sm mt-2">{t("termsPage.liabilityDiscretion")}</p>
          </section>

          <section className="space-y-3">
            <h3 className="text-lg font-semibold text-white">{t("termsPage.lawTitle")}</h3>
            <p className="text-white/70 text-sm">{t("termsPage.law")}</p>
          </section>

          <section className="space-y-3 border-t border-white/10 pt-4">
            <h3 className="text-lg font-semibold text-white">{t("termsPage.contactTitle")}</h3>
            <p className="text-white/70 text-sm">My Perfect Meals</p>
            <p className="text-white/70 text-sm">{t("termsPage.supportEmail")} <a href="mailto:support@myperfectmeals.ai" className="text-orange-400 underline">support@myperfectmeals.ai</a></p>
          </section>
        </div>

        <div className="h-20" />
      </div>
    </motion.div>
  );
}
