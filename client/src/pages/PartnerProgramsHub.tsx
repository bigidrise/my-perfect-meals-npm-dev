import { WalkthroughPageButton } from "@/components/walkthrough/WalkthroughControls";
import { BackNavigationLabel } from "@/components/navigation/BackNavigationLabel";
import { useEffect } from "react";
import { useLocation } from "wouter";
import { useTranslation } from "react-i18next";
import { ArrowLeft, Megaphone, ChevronRight } from "lucide-react";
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
        {user?.isAdmin === true && (
          <div className="px-4 mb-4">
            <button
              type="button"
              data-testid="admin-campaign-manager-entry"
              onClick={() => setLocation("/admin/campaigns")}
              className="w-full flex items-center gap-3 rounded-2xl border border-teal-300/50 p-4 text-left text-white transition-all hover:brightness-110"
              style={{
                backgroundImage:
                  "radial-gradient(ellipse at center, rgba(255,255,255,0.20), transparent 70%), linear-gradient(100deg, #064e3b, #0f766e, #064e3b)",
                boxShadow: "0 0 16px rgba(45,212,191,0.25)",
              }}
            >
              <Megaphone className="h-7 w-7 shrink-0" />
              <div className="flex-1 min-w-0">
                <p className="text-base font-bold">
                  {t("marketingLibrary.adminTitle")}
                </p>
                <p className="text-sm text-white mt-1">
                  {t("marketingLibrary.adminDescription")}
                </p>
              </div>
              <ChevronRight className="h-5 w-5 shrink-0" />
            </button>
          </div>
        )}

        <PartnershipsLandingView
          mode="authenticated"
          isAdmin={Boolean(user?.isAdmin)}
        />
      </div>
    </div>
  );
}
