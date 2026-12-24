import { useState } from "react";
import { useLocation } from "wouter";
import { useAuth } from "@/contexts/AuthContext";
import { useHousehold } from "@/contexts/HouseholdContext";
import { COACHES_CORNER_ENABLED } from "@/features/coachCornerFlag";
import { HowThisWorksLink } from "@/components/ui/HowThisWorksLink";
import { GUIDED_SETUP_ENABLED } from "@/lib/guidedJourney/rollout";
import { useGuidedJourneyDashboard } from "@/hooks/useGuidedJourneyDashboard";
import {
  isPersonalJourneyDashboard, journeyDashboardContextKey,
} from "@/lib/guidedJourney/dashboardScope";
import { GettingStartedCardView } from "./GettingStartedCardView";
import { GuidedJourneyExplanation } from "@/components/guided/GuidedJourneyExplanation";

const collapsedKey = (accountId: string) => `mpm.dismiss.gettingStarted.${accountId}`;
function readCollapsed(accountId: string): boolean {
  try { return localStorage.getItem(collapsedKey(accountId)) === "1"; } catch { return false; }
}

function currentWorkspace(): string | null {
  try { return localStorage.getItem("mpm_active_space"); } catch { return "unknown"; }
}

/** Development preview and published Development only. This component never mounts a walkthrough. */
export function GettingStartedCard() {
  const { user, loading, refreshUser } = useAuth();
  const { activeProfileId } = useHousehold();
  const [path, navigate] = useLocation();
  const context = {
    development: GUIDED_SETUP_ENABLED, path, workspace: currentWorkspace(), householdProfileId: activeProfileId,
  };
  const eligible = !loading && isPersonalJourneyDashboard(user, context);
  const journey = useGuidedJourneyDashboard({
    account: user, eligible, contextKey: journeyDashboardContextKey(user, context),
    refreshAccount: refreshUser, navigate,
    isCurrentContextPersonal: () => !loading && isPersonalJourneyDashboard(user, {
      ...context, workspace: currentWorkspace(), path: window.location.pathname,
    }),
  });
  // Hiding the card is remembered per account on this device. It changes no progress.
  const accountId = user?.id ?? "";
  const [choice, setChoice] = useState<{ accountId: string; collapsed: boolean } | null>(null);
  const collapsed = choice?.accountId === accountId ? choice.collapsed : readCollapsed(accountId);
  function setCollapsed(next: boolean) {
    try {
      if (next) localStorage.setItem(collapsedKey(accountId), "1");
      else localStorage.removeItem(collapsedKey(accountId));
    } catch { /* Still collapses for this visit. */ }
    setChoice({ accountId, collapsed: next });
  }
  if (!journey.visible) return null;
  return (
    <div className="mb-4">
      <GettingStartedCardView model={journey.model}
        onContinue={() => { void journey.continueSetup(); }}
        onRetry={journey.retry}
        onPauseResume={() => { if (!journey.model.paused) setCollapsed(true); journey.pauseResume(); }}
        onToggleAutomatic={() => { if (!journey.model.automaticDisabled) setCollapsed(true); journey.toggleAutomatic(); }}
        onRestart={journey.restart}
        onOpen={navigate} showAskChef={COACHES_CORNER_ENABLED}
        howItWorks={<HowThisWorksLink featureKey="dashboard" labelKey="tutorialControl.howItWorks" />}
        collapsed={collapsed} onToggleCollapsed={() => setCollapsed(!collapsed)}
        onExplain={() => { void journey.openExplanation(); }} canExplain={journey.canExplain}
        presentationNotice={journey.presentationNotice} />
      {!collapsed && journey.handoff?.destination === "explanation" && (
        <button type="button" onClick={() => { void journey.nextStep(); }}
          className="mt-2 min-h-11 rounded-xl border border-orange-300/40 bg-zinc-950 px-4 py-2 font-semibold text-orange-200">
          Next Step
        </button>
      )}
      {journey.explanation && (
        <GuidedJourneyExplanation open model={journey.explanation} busy={journey.model.busy}
          onPrimary={() => { void journey.explanationPrimary(); }}
          onSecondary={journey.explanationSecondary} onClose={journey.dismissExplanation}
          onRestoreFocus={journey.restoreExplanationFocus} />
      )}
    </div>
  );
}
