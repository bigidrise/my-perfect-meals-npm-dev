import type { ReactNode } from "react";
import { useLocation } from "wouter";
import { ArrowLeft } from "lucide-react";
import { useTranslation } from "react-i18next";
import { BackNavigationLabel } from "@/components/navigation/BackNavigationLabel";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useQuickTour } from "@/hooks/useQuickTour";
import { QuickTourModal, TourStep } from "@/components/guided/QuickTourModal";
import { QuickTourButton } from "@/components/guided/QuickTourButton";
import MobileHeaderGuard from "@/components/layout/MobileHeaderGuard";

export interface StudioPortalProps {
  workspace?: "trainer" | "clinician";
  studioHome?: boolean;
  syntheticContent?: ReactNode;
}

export default function StudioPortal({
  workspace = "trainer",
  studioHome = false,
  syntheticContent,
}: StudioPortalProps = {}) {
  const [, setLocation] = useLocation();
  const quickTour = useQuickTour("pro-portal");
  const isClinician = workspace === "clinician";
  const { t: tTrainer } = useTranslation("proPortal");
  const { t: tPro } = useTranslation("pro");

  const title = isClinician
    ? studioHome
      ? "Physician Studio"
      : tPro("physicianPortal.title")
    : tTrainer("title");

  const comingSoonText = isClinician
    ? tPro("physicianPortal.comingSoon")
    : tTrainer("comingSoon");

  const viewClientsLabel = isClinician
    ? tPro("physicianPortal.viewClients")
    : tTrainer("viewClients");

  const tourTitle = isClinician
    ? tPro("physicianPortal.tourTitle")
    : tTrainer("tourTitle");

  const rosterPath = isClinician ? "/pro/physician-clients" : "/pro/clients";
  const careTeamPath = isClinician ? "/care-team/physician" : "/care-team/trainer";

  const tourSteps: TourStep[] = isClinician
    ? [
        {
          icon: "1",
          title: tPro("physicianPortal.tour.step1Title"),
          description: tPro("physicianPortal.tour.step1Desc"),
        },
        {
          icon: "2",
          title: tPro("physicianPortal.tour.step2Title"),
          description: tPro("physicianPortal.tour.step2Desc"),
        },
        {
          icon: "3",
          title: tPro("physicianPortal.tour.step3Title"),
          description: tPro("physicianPortal.tour.step3Desc"),
        },
        {
          icon: "4",
          title: tPro("physicianPortal.tour.step4Title"),
          description: tPro("physicianPortal.tour.step4Desc"),
        },
      ]
    : [
        { icon: "1", title: tTrainer("tour1Title"), description: tTrainer("tour1Desc") },
        { icon: "2", title: tTrainer("tour2Title"), description: tTrainer("tour2Desc") },
        { icon: "3", title: tTrainer("tour3Title"), description: tTrainer("tour3Desc") },
        { icon: "4", title: tTrainer("tour4Title"), description: tTrainer("tour4Desc") },
      ];

  return (
    <div className="min-h-screen text-white bg-gradient-to-br from-black/60 via-orange-600 to-black/80 pb-safe-nav">
      <MobileHeaderGuard>
        <div
          className="fixed top-0 left-0 right-0 z-50 bg-black/30 backdrop-blur-lg border-b border-white/10"
          style={{ paddingTop: "env(safe-area-inset-top, 0px)" }}
        >
          <div className="px-4 sm:px-8 py-3 flex items-center gap-3">
            <button
              onClick={() => setLocation("/dashboard")}
              className="flex items-center gap-1 text-white hover:bg-white/10 transition-all duration-200 p-2 rounded-lg"
            >
              <ArrowLeft className="h-5 w-5" />
              <span className="sr-only"><BackNavigationLabel /></span>
            </button>

            <h1 className="text-lg font-bold text-white truncate">{title}</h1>

            <div className="flex-grow" />

            <QuickTourButton onClick={quickTour.openTour} />
          </div>
        </div>
      </MobileHeaderGuard>

      <div
        className="max-w-6xl mx-auto px-4 sm:px-6 space-y-6 pb-8"
        style={{ paddingTop: "calc(env(safe-area-inset-top, 0px) + 6rem)" }}
      >
        {syntheticContent}

        <Card className="bg-black/30 backdrop-blur-lg border-white/20">
          <CardHeader>
            <CardTitle className="text-2xl text-white">{title}</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="space-y-4">
              <p className="text-white/80">
                {syntheticContent !== undefined
                  ? "Open your Care Team or select a synthetic patient to review their dashboard. Patient records and invitations stay inside this test workspace."
                  : comingSoonText}
              </p>
              <Button
                onClick={() => setLocation(rosterPath)}
                className="w-full bg-orange-600 hover:bg-orange-700 text-white"
              >
                {viewClientsLabel}
              </Button>
              {syntheticContent !== undefined && (
                <Button
                  onClick={() => setLocation(careTeamPath)}
                  className="w-full bg-white/10 border border-white/20 text-white hover:bg-white/20"
                >
                  Open Care Team
                </Button>
              )}
            </div>
          </CardContent>
        </Card>
      </div>

      <QuickTourModal
        isOpen={quickTour.shouldShow}
        onClose={quickTour.closeTour}
        title={tourTitle}
        steps={tourSteps}
        onDisableAllTours={() => quickTour.setGlobalDisabled(true)}
      />
    </div>
  );
}
