import { useEffect, useState } from "react";
import { useLocation } from "wouter";
import { useAuth } from "@/contexts/AuthContext";
import { apiRequest } from "@/lib/queryClient";
import { ArrowRight, CheckCircle2, User, GraduationCap, Loader2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useProfessionalOnboarding } from "@/hooks/useProfessionalOnboarding";
import { professionalRequestsEnabled } from "@/lib/professionalOnboarding";
import { isMissingLicense } from "@shared/professionalOnboarding";

interface CertStatus {
  phase1Complete: boolean;
  phase2Complete: boolean;
  loading: boolean;
}

export default function ProfessionalOnboardingBridge() {
  const [, setLocation] = useLocation();
  const { user } = useAuth();
  const { t } = useTranslation();
  const [certStatus, setCertStatus] = useState<CertStatus>({
    phase1Complete: false,
    phase2Complete: false,
    loading: true,
  });

  const status = useProfessionalOnboarding(user?.id);
  const request = status.data?.request;
  const missingLicense = request?.state === "approved" &&
    isMissingLicense(user?.professionalRole, request.credentialNumber);

  useEffect(() => {
    if (!user) return;

    if (!user.professionalRole) {
      setLocation("/dashboard");
      return;
    }

    // Admins bypass all certification gates — send straight to the pro portal
    if (user.isAdmin) {
      setLocation(user.professionalRole === "physician" ? "/pro/physician-clients" : "/pro/clients");
      return;
    }

    (async () => {
      try {
        const [p1Res, p2Res] = await Promise.allSettled([
          apiRequest("/api/certifications/phase1-status"),
          apiRequest("/api/certifications/procare_certification/progress"),
        ]);

        const phase1Complete =
          p1Res.status === "fulfilled" &&
          (p1Res.value as any)?.phase1Complete === true;

        const phase2Complete =
          p2Res.status === "fulfilled" &&
          (p2Res.value as any)?.certification?.status === "completed" &&
          !!(p2Res.value as any)?.certification?.completedAt;

        if (phase1Complete && phase2Complete) {
          const route =
            user.professionalRole === "physician"
              ? "/pro/physician-clients"
              : "/pro/clients";
          setLocation(route);
          return;
        }

        setCertStatus({ phase1Complete, phase2Complete, loading: false });
      } catch {
        setCertStatus({ phase1Complete: false, phase2Complete: false, loading: false });
      }
    })();
  }, [user]);

  if (certStatus.loading) {
    return (
      <div className="min-h-screen lg:min-h-0 bg-gradient-to-br from-black/60 via-orange-600 to-black/80 flex items-center justify-center">
        <Loader2 className="w-8 h-8 text-orange-400 animate-spin" />
      </div>
    );
  }

  const personalDone = !!user?.onboardingCompletedAt;
  const phase1Done = certStatus.phase1Complete;

  const step = !personalDone
    ? <PersonalOnboardingStep onStart={() => setLocation("/onboarding")} />
    : !phase1Done
      ? <CertPhase1Step onStart={() => setLocation("/academy/platform-mastery")} />
      : <CertPhase2Step onStart={() => setLocation("/certifications/procare_certification")} />;

  return <>
    {missingLicense && <button type="button" onClick={() => setLocation("/procare-identity")}
      className="fixed right-3 top-3 z-20 rounded-full bg-white/15 px-4 py-2 text-xs font-semibold text-white">
      {t("procareOnboarding.addLicense")}
    </button>}
    {step}
  </>;
}

function PersonalOnboardingStep({ onStart }: { onStart: () => void }) {
  const { t } = useTranslation();
  return (
    <div className="min-h-screen lg:min-h-0 bg-gradient-to-br from-black/60 via-orange-600 to-black/80 text-white flex flex-col">
      <div className="flex-1 px-4 pt-16 pb-32 lg:pb-6 max-w-lg mx-auto w-full">
        <div className="flex flex-col items-center text-center mb-8">
          <div className="w-16 h-16 rounded-full bg-orange-500/20 border border-orange-500/30 flex items-center justify-center mb-4">
            <User className="w-8 h-8 text-orange-400" />
          </div>
          <div className="inline-flex items-center gap-2 px-3 py-1 bg-orange-500/20 rounded-full border border-orange-500/30 mb-4">
            <span className="text-xs font-semibold text-orange-300">{t("procare.bridge.step1Badge")}</span>
          </div>
          <h1 className="text-2xl font-black leading-tight mb-3">
            {t("procare.bridge.step1Title")}
          </h1>
          <p className="text-white/60 text-sm leading-relaxed max-w-xs">
            {t("procare.bridge.step1Desc")}
          </p>
        </div>

        <div className="space-y-3 mb-8">
          {[
            t("procare.bridge.personalProfileStep"),
            t("procare.bridge.defineGoals"),
            t("procare.bridge.firstMealPlan"),
            t("procare.bridge.exploreTools"),
            t("procare.bridge.experienceAsClient"),
          ].map((item, i) => (
            <div key={i} className="flex items-start gap-3 p-3 rounded-xl bg-black/30 border border-white/10">
              <CheckCircle2 className="w-4 h-4 text-orange-400 mt-0.5 shrink-0" />
              <p className="text-sm text-white/80">{item}</p>
            </div>
          ))}
        </div>

        <div className="p-4 rounded-2xl bg-black/20 border border-white/5">
          <p className="text-xs text-white/50 italic text-center leading-relaxed">
            {t("procare.bridge.personalExperienceQuote")}
          </p>
        </div>
      </div>

      <div className="fixed bottom-0 left-0 right-0 p-4 bg-gradient-to-t from-black via-black/95 to-transparent lg:static lg:mx-auto lg:w-full lg:max-w-lg lg:mt-2 lg:bg-none">
        <button
          onClick={onStart}
          className="w-full h-14 font-bold rounded-2xl bg-orange-600 text-white flex items-center justify-center gap-2 active:scale-[0.98] transition-transform"
        >
          {t("procare.bridge.step1Button")}
          <ArrowRight className="w-5 h-5" />
        </button>
      </div>
    </div>
  );
}

function CertPhase1Step({ onStart }: { onStart: () => void }) {
  const { t } = useTranslation();
  return (
    <div className="min-h-screen lg:min-h-0 bg-gradient-to-br from-black/60 via-orange-600 to-black/80 text-white flex flex-col">
      <div className="flex-1 px-4 pt-16 pb-32 lg:pb-6 max-w-lg mx-auto w-full">
        <div className="flex flex-col items-center text-center mb-8">
          <div className="w-16 h-16 rounded-full bg-orange-500/20 border border-orange-500/30 flex items-center justify-center mb-4">
            <GraduationCap className="w-8 h-8 text-orange-400" />
          </div>
          <div className="flex items-center gap-2 mb-4">
            <div className="flex items-center gap-1.5 px-3 py-1 bg-emerald-500/20 rounded-full border border-emerald-500/30">
              <CheckCircle2 className="w-3 h-3 text-emerald-400" />
              <span className="text-xs font-semibold text-emerald-300">{t("procare.bridge.step2Title")}</span>
            </div>
          </div>
          <h1 className="text-2xl font-black leading-tight mb-3">
            {t("procare.bridge.experienceCompleteTitle")}
          </h1>
        </div>

        <div className="p-4 rounded-2xl bg-black/30 border border-orange-500/20 mb-6">
          <div className="flex items-center gap-2 mb-3">
            <div className="inline-flex items-center gap-2 px-3 py-1 bg-orange-500/20 rounded-full border border-orange-500/30">
              <span className="text-xs font-semibold text-orange-300">{t("procare.bridge.step2Badge")}</span>
            </div>
          </div>
          <p className="text-sm font-bold text-white mb-2">{t("procare.bridge.step2Phase1Title")}</p>
          <p className="text-xs text-white/60 leading-relaxed mb-3">
            {t("procare.bridge.step2Phase1Desc")}
          </p>
          <div className="space-y-2">
            {[
              t("procare.bridge.majorFeatures"),
              t("procare.bridge.clientPersonalization"),
              t("procare.bridge.responsibleAI"),
              t("procare.bridge.clientSetup"),
              t("procare.bridge.mealBoardsTracking"),
            ].map((item, i) => (
              <div key={i} className="flex items-start gap-2">
                <CheckCircle2 className="w-3.5 h-3.5 text-orange-400 mt-0.5 shrink-0" />
                <p className="text-xs text-white/70">{item}</p>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="fixed bottom-0 left-0 right-0 p-4 bg-gradient-to-t from-black via-black/95 to-transparent lg:static lg:mx-auto lg:w-full lg:max-w-lg lg:mt-2 lg:bg-none">
        <button
          onClick={onStart}
          className="w-full h-14 font-bold rounded-2xl bg-orange-600 text-white flex items-center justify-center gap-2 active:scale-[0.98] transition-transform"
        >
          {t("procare.bridge.step2Button")}
          <ArrowRight className="w-5 h-5" />
        </button>
      </div>
    </div>
  );
}

function CertPhase2Step({ onStart }: { onStart: () => void }) {
  const { t } = useTranslation();
  return (
    <div className="min-h-screen lg:min-h-0 bg-gradient-to-br from-black/60 via-orange-600 to-black/80 text-white flex flex-col">
      <div className="flex-1 px-4 pt-16 pb-32 lg:pb-6 max-w-lg mx-auto w-full">
        <div className="flex flex-col items-center text-center mb-8">
          <div className="flex flex-wrap justify-center gap-2 mb-4">
            <div className="flex items-center gap-1.5 px-3 py-1 bg-emerald-500/20 rounded-full border border-emerald-500/30">
              <CheckCircle2 className="w-3 h-3 text-emerald-400" />
              <span className="text-xs font-semibold text-emerald-300">{t("procare.bridge.personalProfileComplete")}</span>
            </div>
            <div className="flex items-center gap-1.5 px-3 py-1 bg-emerald-500/20 rounded-full border border-emerald-500/30">
              <CheckCircle2 className="w-3 h-3 text-emerald-400" />
              <span className="text-xs font-semibold text-emerald-300">{t("procare.bridge.phase1Complete")}</span>
            </div>
          </div>
          <h1 className="text-2xl font-black leading-tight mb-3">
            {t("procare.bridge.step3Title")}
          </h1>
          <p className="text-white/60 text-sm leading-relaxed max-w-xs">
            {t("procare.bridge.step3Desc")}
          </p>
        </div>

        <div className="p-4 rounded-2xl bg-black/30 border border-orange-500/20 mb-6">
          <div className="flex items-center gap-2 mb-3">
            <div className="inline-flex items-center gap-2 px-3 py-1 bg-orange-500/20 rounded-full border border-orange-500/30">
              <span className="text-xs font-semibold text-orange-300">{t("procare.bridge.step3Badge")}</span>
            </div>
          </div>
          <p className="text-sm font-bold text-white mb-2">{t("procare.bridge.step3Phase2Title")}</p>
          <p className="text-xs text-white/60 leading-relaxed mb-3">
            {t("procare.bridge.step3Phase2Desc")}
          </p>
          <div className="space-y-2">
            {[
              t("procare.bridge.learningItems.clientMgmt"),
              t("procare.bridge.learningItems.questionnaires"),
              t("procare.bridge.learningItems.communication"),
              t("procare.bridge.learningItems.revenue"),
              t("procare.bridge.affiliateBusinessSuite"),
              t("procare.bridge.clientRetention"),
            ].map((item, i) => (
              <div key={i} className="flex items-start gap-2">
                <CheckCircle2 className="w-3.5 h-3.5 text-orange-400 mt-0.5 shrink-0" />
                <p className="text-xs text-white/70">{item}</p>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="fixed bottom-0 left-0 right-0 p-4 bg-gradient-to-t from-black via-black/95 to-transparent lg:static lg:mx-auto lg:w-full lg:max-w-lg lg:mt-2 lg:bg-none">
        <button
          onClick={onStart}
          className="w-full h-14 font-bold rounded-2xl bg-orange-600 text-white flex items-center justify-center gap-2 active:scale-[0.98] transition-transform"
        >
          {t("procare.bridge.step3Button")}
          <ArrowRight className="w-5 h-5" />
        </button>
      </div>
    </div>
  );
}
