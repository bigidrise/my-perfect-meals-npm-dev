import { useTranslation } from "react-i18next";
import { useState } from "react";
import { useLocation } from "wouter";
import { Capacitor } from "@capacitor/core";
import {
  BookOpen,
  Building2,
  DollarSign,
  MapPin,
  Rocket,
  Users,
  UserRoundCheck,
} from "lucide-react";
import { UniversalDialog } from "@/components/ui/universal-modal";
import { Button } from "@/components/ui/button";
import { PillButton } from "@/components/ui/pill-button";
import { startOrganizationQuickStartJourney } from "@/hooks/useOrganizationQuickStart";

type OrganizationQuickStartModalProps = {
  open: boolean;
  userId: string | null;
  organizationId: string | null;
  continuationStep: number;
  onClose: (disableFutureAutoOpen: boolean) => void;
};

const MOBILE_SAFARI_DIALOG_GEOMETRY =
  "top-[calc(env(safe-area-inset-top,0px)+(100dvh-env(safe-area-inset-top,0px)-env(safe-area-inset-bottom,0px))/2)] max-h-[calc(100dvh-env(safe-area-inset-top,0px)-env(safe-area-inset-bottom,0px)-2rem)] lg:top-[50%] lg:max-h-[90vh]";

const steps = [
  {
    icon: Building2,
    title: "steps.completeOrganization.title",
    description: "steps.completeOrganization.description",
    action: "steps.completeOrganization.action",
    route: "/business-dashboard",
    needsOrganization: true,
  },
  {
    icon: MapPin,
    title: "steps.addLocations.title",
    description: "steps.addLocations.description",
    action: "steps.addLocations.action",
    route: "/business-dashboard",
    needsOrganization: true,
  },
  {
    icon: Users,
    title: "steps.managePeople.title",
    description: "steps.managePeople.description",
    action: "steps.managePeople.action",
    route: "/business-dashboard",
    needsOrganization: true,
  },
  {
    icon: BookOpen,
    title: "steps.academy.title",
    description: "steps.academy.description",
    action: "steps.academy.action",
    route: "/business-center/academy",
    needsOrganization: false,
  },
  {
    icon: Rocket,
    title: "steps.pilot.title",
    description: "steps.pilot.description",
  },
  {
    icon: DollarSign,
    title: "steps.partnerRevenue.title",
    description: "steps.partnerRevenue.description",
    action: "steps.partnerRevenue.action",
    route: "/business-center/affiliate/dashboard",
    needsOrganization: true,
  },
  {
    icon: UserRoundCheck,
    title: "steps.invitePeople.title",
    description: "steps.invitePeople.description",
    action: "steps.invitePeople.action",
    route: "/care-team",
    needsOrganization: false,
  },
] as const;

export function OrganizationQuickStartModal({
  open,
  userId,
  organizationId,
  continuationStep,
  onClose,
}: OrganizationQuickStartModalProps) {
  const [, navigate] = useLocation();
  const { t } = useTranslation();
  const tr = (key: string, options?: Record<string, unknown>) =>
    t(`organizationQuickStart.${key}`, options);
  const [disableFutureAutoOpen, setDisableFutureAutoOpen] = useState(false);
  const isNative = Capacitor.isNativePlatform();

  function goTo(route: string, originStep: number) {
    if (!userId || !organizationId) return;
    startOrganizationQuickStartJourney(sessionStorage, {
      userId,
      organizationId,
      originStep,
      continuationStep: Math.min(originStep + 1, steps.length - 1),
      destinationPath: route,
    });
    const separator = route.includes("?") ? "&" : "?";
    navigate(`${route}${separator}organizationQuickStart=${encodeURIComponent(organizationId)}`);
  }

  return (
    <UniversalDialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) onClose(disableFutureAutoOpen);
      }}
      title={tr("title")}
      description={tr("description")}
      className={`border-blue-400/20 bg-zinc-950 text-white lg:max-w-xl ${
        isNative ? "" : MOBILE_SAFARI_DIALOG_GEOMETRY
      }`}
      footer={
        <div className="flex w-full flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <PillButton
            active={disableFutureAutoOpen}
            onClick={() => setDisableFutureAutoOpen((current) => !current)}
            data-testid="organization-quick-start-disable-auto"
          >
            {tr("disableAutoOpen")}
          </PillButton>
          <Button
            type="button"
            onClick={() => onClose(disableFutureAutoOpen)}
            className="rounded-xl bg-blue-600 font-semibold text-white hover:bg-blue-500"
          >
            {tr("closeGuide")}
          </Button>
        </div>
      }
    >
      <div className="space-y-3 pr-1">
        {steps.map((step, index) => {
          const Icon = step.icon;
          const canNavigate = "route" in step && Boolean(userId && organizationId);
          const isContinuation = index === continuationStep;
          return (
            <section
              key={step.title}
              className={`rounded-xl border p-4 ${
                isContinuation
                  ? "border-blue-400/50 bg-blue-500/10"
                  : "border-white/10 bg-white/[0.04]"
              }`}
              data-quick-start-step={index}
            >
              <div className="flex items-start gap-3">
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-blue-400/30 bg-blue-500/15 text-blue-200">
                  <Icon className="h-4 w-4" />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-semibold uppercase tracking-wide text-blue-300">
                    {tr("step", { number: index + 1 })}{isContinuation ? ` · ${tr("continueHere")}` : ""}
                  </p>
                  <h3 className="mt-0.5 text-sm font-bold text-white">{tr(step.title)}</h3>
                  <p className="mt-1 text-xs leading-relaxed text-white/65">{tr(step.description)}</p>
                  {canNavigate && "route" in step && "action" in step && (
                    <button
                      type="button"
                      onClick={() => goTo(step.route, index)}
                      className="mt-3 text-xs font-semibold text-blue-300 underline-offset-4 hover:text-blue-200 hover:underline"
                    >
                      {tr(step.action)}
                    </button>
                  )}
                  {"route" in step && !canNavigate && (
                    <p className="mt-3 text-xs text-amber-200">
                      {tr("organizationRequired")}
                    </p>
                  )}
                </div>
              </div>
            </section>
          );
        })}
      </div>
    </UniversalDialog>
  );
}