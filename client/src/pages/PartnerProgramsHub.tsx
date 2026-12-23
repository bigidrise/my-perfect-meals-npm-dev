import { WalkthroughPageButton } from "@/components/walkthrough/WalkthroughControls";
import { BackNavigationLabel } from "@/components/navigation/BackNavigationLabel";
import { useEffect } from "react";
import { useLocation } from "wouter";
import { useTranslation } from "react-i18next";
import { ArrowLeft } from "lucide-react";
import { useIsDesktop } from "@/hooks/useIsDesktop";
import { BC_GRADIENT } from "@/components/BusinessCenterShell";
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
      <div
        className="max-w-2xl mx-auto"
        style={{ paddingTop: "1rem" }}
      >
        <div className="flex items-center justify-between gap-3 px-4 pb-2">
          {!isDesktop ? (
            <button
              type="button"
              onClick={() => setLocation("/more")}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/10 text-white text-xs font-medium active:scale-[0.95] transition-transform"
            >
              <ArrowLeft className="h-4 w-4" />
              <BackNavigationLabel />
            </button>
          ) : (
            <span />
          )}
          <WalkthroughPageButton />
        </div>
        <PartnershipsLandingView
          mode="authenticated"
          isAdmin={Boolean(user?.isAdmin)}
        />
      </div>
    </div>
  );
}
