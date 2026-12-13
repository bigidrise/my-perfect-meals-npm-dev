import { BackNavigationLabel } from "@/components/navigation/BackNavigationLabel";
import { useEffect } from "react";
import { useLocation } from "wouter";
import { useTranslation } from "react-i18next";
import { ArrowLeft } from "lucide-react";
import { useIsDesktop } from "@/hooks/useIsDesktop";
import { BC_GRADIENT, BC_HEADER } from "@/components/BusinessCenterShell";
import { useAuth } from "@/contexts/AuthContext";
import { PartnershipsLandingView } from "@/components/partnerships/PartnershipsLandingView";

export default function PartnerProgramsHub() {
  const [, setLocation] = useLocation();
  const { user } = useAuth();
  const isDesktop = useIsDesktop();
  const { t } = useTranslation();

  useEffect(() => {
    document.title = `${t("partnershipsLanding.pageTitle")} | My Perfect Meals`;
    return () => {
      document.title = "My Perfect Meals";
    };
  }, [t]);

  return (
    <div className={`min-h-screen bg-gradient-to-br ${BC_GRADIENT} pb-28`}>
      {/* Header — mobile only; desktop uses DesktopLayout shell header */}
      {!isDesktop && (
        <div
          className={`fixed top-0 left-0 right-0 z-50 ${BC_HEADER}`}
          style={{ paddingTop: "env(safe-area-inset-top, 0px)" }}
        >
          <div className="px-4 py-3 flex items-center gap-3 max-w-2xl mx-auto">
            <button
              type="button"
              onClick={() => setLocation("/business-center")}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/10 text-white text-xs font-medium active:scale-[0.95] transition-transform"
            >
              <ArrowLeft className="h-4 w-4" />
              <BackNavigationLabel label={t("partnershipsLanding.backToBusinessCenter")} />
            </button>
            <h1 className="text-lg font-bold text-white">
              {t("partnershipsLanding.pageTitle")}
            </h1>
          </div>
        </div>
      )}

      <div
        className="max-w-2xl mx-auto"
        style={{
          paddingTop: isDesktop
            ? "1rem"
            : "calc(env(safe-area-inset-top, 0px) + 5rem)",
        }}
      >
        <div className="px-4 mb-2">
          <button
            type="button"
            onClick={() => setLocation("/business-center")}
            className="flex items-center gap-1.5 text-orange-400 text-sm font-medium"
          >
            <ArrowLeft className="h-4 w-4" />
            <BackNavigationLabel label={t("partnershipsLanding.backToBusinessCenter")} />
          </button>
        </div>

        <PartnershipsLandingView
          mode="authenticated"
          isAdmin={Boolean(user?.isAdmin)}
        />
      </div>
    </div>
  );
}
