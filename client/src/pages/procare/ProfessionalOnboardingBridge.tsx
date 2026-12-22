import { useEffect, useState } from "react";
import { useLocation } from "wouter";
import { useAuth } from "@/contexts/AuthContext";
import { apiRequest } from "@/lib/queryClient";
import { ArrowRight, CheckCircle2, User, GraduationCap, Loader2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useProfessionalOnboarding } from "@/hooks/useProfessionalOnboarding";
import { professionalRequestsEnabled } from "@/lib/professionalOnboarding";
import { isAwaitingLicense } from "@shared/professionalOnboarding";

interface CertStatus {
  phase1Complete: boolean;
  phase2Complete: boolean;
  loading: boolean;
}

export default function ProfessionalOnboardingBridge() {
  const [, setLocation] = useLocation();
  const { user } = useAuth();
  const [certStatus, setCertStatus] = useState<CertStatus>({
    phase1Complete: false,
    phase2Complete: false,
    loading: true,
  });

  const status = useProfessionalOnboarding(user?.id);
  const awaitingLicense = !!user && !user.professionalRole &&
    isAwaitingLicense(status.data?.request, status.data?.currentAuthorizedRole);
  const checkingRequest = !!user && !user.professionalRole && professionalRequestsEnabled && status.isLoading;

  useEffect(() => {
    if (!user || checkingRequest) return;

    if (!user.professionalRole && !awaitingLicense) {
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

        if (phase1Complete && phase2Complete && user.professionalRole) {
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
  }, [user, awaitingLicense, checkingRequest]);

  if (certStatus.loading) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-black/60 via-orange-600 to-black/80 flex items-center justify-center">
        <Loader2 className="w-8 h-8 text-orange-400 animate-spin" />
      </div>
    );
  }

  const personalDone = !!user?.onboardingCompletedAt;
  const phase1Done = certStatus.phase1Complete;

  if (!personalDone) {
    return <PersonalOnboardingStep onStart={() => setLocation("/onboarding")} />;
  }

  if (!phase1Done) {
    return <CertPhase1Step onStart={() => setLocation("/academy/platform-mastery")} />;
  }

  // No role until the license is supplied, so no professional workspace yet.
  if (awaitingLicense) return <AddLicenseStep onStart={() => setLocation("/procare-identity")} onAcademy={() => setLocation("/academy")} />;

  return <CertPhase2Step onStart={() => setLocation("/certifications/procare_certification")} />;
}

function AddLicenseStep({ onStart, onAcademy }: { onStart: () => void; onAcademy: () => void }) {
  const { t } = useTranslation();
  return (
    <div className="min-h-screen bg-black text-white px-4 pt-16 pb-24">
      <div className="max-w-lg mx-auto space-y-4">
        <h1 className="text-2xl font-black">{t("procareOnboarding.status.awaitingLicense.title")}</h1>
        <p className="text-white/80">{t("procareOnboarding.status.awaitingLicense.body")}</p>
        <button onClick={onStart} className="w-full h-14 font-bold rounded-2xl bg-orange-600 text-white active:scale-[0.98]">{t("procareOnboarding.addLicense")}</button>
        <button onClick={onAcademy} className="w-full h-14 font-bold rounded-2xl bg-white/10 text-white active:scale-[0.98]">{t("procareOnboarding.openAcademy")}</button>
      </div>
    </div>
  );
}

function PersonalOnboardingStep({ onStart }: { onStart: () => void }) {
  const { t } = useTranslation();
  return (
    <div className="min-h-screen bg-gradient-to-br from-black/60 via-orange-600 to-black/80 text-white flex flex-col">
      <div className="flex-1 px-4 pt-16 pb-32 max-w-lg mx-auto w-full">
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

      <div className="fixed bottom-0 left-0 right-0 p-4 bg-gradient-to-t from-black via-black/95 to-transparent">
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
    <div className="min-h-screen bg-gradient-to-br from-black/60 via-orange-600 to-black/80 text-white flex flex-col">
      <div className="flex-1 px-4 pt-16 pb-32 max-w-lg mx-auto w-full">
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
          <p className="text-orange-300 text-sm font-semibold mb-2">{t("procare.bridge.step2Excellent")}</p>
          <h1 className="text-2xl font-black leading-tight mb-3">
            {t("procare.bridge.experienceCompleteTitle")}
          </h1>
          <p className="text-white/60 text-sm leading-relaxed max-w-xs">
            {t("procare.bridge.experienceCompleteDesc")}
          </p>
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

      <div className="fixed bottom-0 left-0 right-0 p-4 bg-gradient-to-t from-black via-black/95 to-transparent">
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
    <div className="min-h-screen bg-gradient-to-br from-black/60 via-orange-600 to-black/80 text-white flex flex-col">
      <div className="flex-1 px-4 pt-16 pb-32 max-w-lg mx-auto w-full">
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

      <div className="fixed bottom-0 left-0 right-0 p-4 bg-gradient-to-t from-black via-black/95 to-transparent">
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
