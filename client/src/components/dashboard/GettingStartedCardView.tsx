import type { ReactNode } from "react";
import type { GettingStartedCardModel } from "../../lib/guidedJourney/dashboardModel";

interface GettingStartedCardViewProps {
  model: GettingStartedCardModel;
  onContinue: () => void;
  onRetry: () => void;
  onPauseResume: () => void;
  onToggleAutomatic: () => void;
  onRestart: () => void;
  onExplain?: () => void;
  canExplain?: boolean;
  presentationNotice?: string | null;
  collapsed?: boolean;
  onToggleCollapsed?: () => void;
  /** Shown once setup is complete. Every destination keeps its own access check. */
  onOpen?: (route: string) => void;
  showAskChef?: boolean;
  howItWorks?: ReactNode;
}

const stateLabels: Record<string, string> = {
  complete: "Completed",
  incomplete: "Remaining",
  unknown: "Needs check",
  not_applicable: "Not applicable",
};

import { useConsumerCopy } from "@/i18n/useConsumerCopy";

export function GettingStartedCardView({
  model,
  onContinue,
  onRetry,
  onPauseResume,
  onToggleAutomatic,
  onRestart,
  onExplain,
  canExplain = false,
  presentationNotice,
  collapsed = false,
  onToggleCollapsed,
  onOpen,
  showAskChef = false,
  howItWorks,
}: GettingStartedCardViewProps) {
  const { t } = useConsumerCopy();
  const toggle = onToggleCollapsed && (
    <button type="button" data-testid="guided-journey-collapse" onClick={onToggleCollapsed}
      aria-expanded={!collapsed}
      className="min-h-11 shrink-0 rounded-xl border border-white/15 px-4 py-2 text-sm font-semibold text-zinc-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-300">
      {collapsed ? t("Show Setup Steps") : t("Hide for Now")}
    </button>
  );
  if (collapsed) {
    return (
      <section data-testid="guided-journey-card" aria-label={t("Getting Started")}
        className="flex items-center justify-between gap-3 rounded-2xl border border-white/10 bg-zinc-950 px-5 py-2 text-white">
        <span className="text-sm font-semibold">{t("Getting Started")}</span>
        {toggle}
      </section>
    );
  }
  return (
    <section
      data-testid="guided-journey-card"
      aria-labelledby="getting-started-title"
      className="overflow-hidden rounded-2xl border border-white/10 bg-zinc-950 text-white shadow-lg shadow-black/20"
    >
      <div className="flex items-start justify-between gap-3 border-b border-white/10 bg-gradient-to-r from-orange-500/10 via-transparent to-transparent px-5 py-4 sm:px-6">
        <div className="min-w-0">
        <p className="mb-1 text-[11px] font-semibold uppercase tracking-[0.18em] text-orange-300">
          {t("Your next steps")}
        </p>
        <h2 id="getting-started-title" className="text-lg font-bold tracking-tight">
          {t("Getting Started")}
        </h2>
        <p className="mt-0.5 text-sm text-zinc-300">{t("Your My Perfect Meals Journey.")}</p>
        </div>
        {toggle}
      </div>

      <div className="space-y-4 px-5 py-4 sm:px-6">
        <p role="status" aria-live="polite" className="text-sm leading-relaxed text-zinc-300">
          {t(model.statusText)}
        </p>

        {model.replayRequested && (
          <p className="rounded-lg border border-orange-300/20 bg-orange-300/5 px-3 py-2 text-sm leading-relaxed text-orange-100">
            {t("Replay requested. Open an explanation to review your journey; your saved work is unchanged.")}
          </p>
        )}

        {model.paused && (
          <p className="rounded-lg border border-white/10 bg-white/[0.04] px-3 py-2 text-sm text-zinc-300">
            {t("Guidance is paused. You may continue setup manually.")}
          </p>
        )}
        {model.automaticDisabled && (
          <p className="rounded-lg border border-white/10 bg-white/[0.04] px-3 py-2 text-sm text-zinc-300">
            {t("Automatic guidance is off. Manual setup is still available.")}
          </p>
        )}
        {model.preferenceNotice && (
          <p className="rounded-lg border border-amber-300/25 bg-amber-300/5 px-3 py-2 text-sm leading-relaxed text-amber-100">
            {t(model.preferenceNotice)}
          </p>
        )}
        {presentationNotice && (
          <p role="status" className="text-sm leading-relaxed text-amber-200">{t(presentationNotice)}</p>
        )}

        {model.stages.length > 0 && (
          <ol className="space-y-2" aria-label={t("Setup stages")}>
            {model.stages.map((stage) => {
              const stateLabel = t(stateLabels[stage.state] ?? "Needs check");
              return (
                <li
                  key={stage.id}
                  className={`flex min-w-0 items-start gap-3 rounded-xl border px-3 py-2.5 ${
                    stage.current
                      ? "border-orange-400/40 bg-orange-500/[0.08]"
                      : "border-white/[0.07] bg-white/[0.025]"
                  }`}
                >
                  <span
                    aria-hidden="true"
                    className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${
                      stage.state === "complete"
                        ? "bg-emerald-400"
                        : stage.current
                          ? "bg-orange-400"
                          : stage.state === "unknown"
                            ? "bg-amber-300"
                            : "bg-zinc-600"
                    }`}
                  />
                  <span className="min-w-0 flex-1 text-sm font-medium leading-5 text-zinc-100">
                    {t(stage.label)}
                    {stage.current && (
                      <span className="ml-2 inline-block rounded-full bg-orange-400/15 px-2 py-0.5 align-middle text-[10px] font-semibold uppercase tracking-wide text-orange-200">
                        {t("Current")}
                      </span>
                    )}
                  </span>
                  <span className="shrink-0 pt-0.5 text-xs text-zinc-400">{stateLabel}</span>
                </li>
              );
            })}
          </ol>
        )}

        {model.complete && onOpen && (
          <div data-testid="guided-journey-optional" className="space-y-2">
            <p className="text-sm font-semibold text-zinc-100">{t("What you can do next (optional)")}</p>
            <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
              {[["/builders", "Create Meals or Meal Plans"], ...(showAskChef ? [["/coach-corner/home", "Open Ask Chef"]] : []),
                ["/learn", "Explore App Library"]].map(([route, label]) => (
                <button key={route} type="button" onClick={() => onOpen(route)}
                  className="min-h-11 rounded-xl border border-white/15 px-4 py-2 text-sm font-semibold text-zinc-100 hover:bg-white/[0.06] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-300">
                  {t(label)}
                </button>
              ))}
              {howItWorks}
            </div>
            <p className="text-sm leading-relaxed text-zinc-300">
              {t("Quick Start, Page Walkthrough and How It Works explain the app whenever you want them.")}
            </p>
          </div>
        )}

        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          {onExplain && (
            <button type="button" data-testid="guided-journey-explain" onClick={onExplain}
              disabled={!canExplain}
              className="inline-flex min-h-11 items-center justify-center rounded-xl border border-orange-300/40 px-4 py-2.5 text-sm font-semibold text-orange-200 hover:bg-orange-500/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-300 disabled:cursor-not-allowed disabled:opacity-45">
              {t("Show Explanation")}
            </button>
          )}
          {!model.complete && <button
            type="button"
            data-testid="guided-journey-continue"
            onClick={onContinue}
            disabled={!model.canContinue}
            className="inline-flex min-h-11 items-center justify-center rounded-xl bg-orange-500 px-4 py-2.5 text-sm font-bold text-zinc-950 transition-colors hover:bg-orange-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-300 focus-visible:ring-offset-2 focus-visible:ring-offset-zinc-950 disabled:cursor-not-allowed disabled:bg-zinc-800 disabled:text-zinc-500"
          >
            {t("Continue Setup")}
          </button>}
          {model.canRetry && (
            <button
              type="button"
              onClick={onRetry}
              disabled={model.loading || model.busy}
              className="inline-flex min-h-11 items-center justify-center rounded-xl border border-white/15 px-4 py-2.5 text-sm font-semibold text-zinc-200 transition-colors hover:border-orange-300/40 hover:bg-white/[0.06] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-300 focus-visible:ring-offset-2 focus-visible:ring-offset-zinc-950 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {t("Retry")}
            </button>
          )}
        </div>

        <details className="group border-t border-white/10 pt-3">
          <summary className="flex min-h-10 cursor-pointer list-none items-center justify-between gap-3 rounded-lg text-sm font-semibold text-zinc-300 outline-none hover:text-white focus-visible:ring-2 focus-visible:ring-orange-300 [&::-webkit-details-marker]:hidden">
            <span>{t("Guidance controls")}</span>
            <span aria-hidden="true" className="text-zinc-500 transition-transform group-open:rotate-180">
              ▾
            </span>
          </summary>
          <div className="grid gap-2 pt-2 sm:grid-cols-2">
            <button
              type="button"
              onClick={onPauseResume}
              disabled={!model.controlsReady}
              className="min-h-10 rounded-lg border border-white/10 px-3 py-2 text-left text-sm font-medium text-zinc-200 hover:border-orange-300/30 hover:bg-white/[0.04] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-300 disabled:cursor-not-allowed disabled:opacity-45"
            >
              {model.paused ? t("Resume Guidance") : t("Pause Guidance")}
            </button>
            <button
              type="button"
              onClick={onToggleAutomatic}
              disabled={!model.controlsReady}
              className="min-h-10 rounded-lg border border-white/10 px-3 py-2 text-left text-sm font-medium text-zinc-200 hover:border-orange-300/30 hover:bg-white/[0.04] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-300 disabled:cursor-not-allowed disabled:opacity-45"
            >
              {model.automaticDisabled ? t("Enable Automatic Guidance") : t("Disable Automatic Guidance")}
            </button>
            <button
              type="button"
              onClick={onRestart}
              disabled={!model.controlsReady}
              className="min-h-10 rounded-lg border border-white/10 px-3 py-2 text-left text-sm font-medium text-zinc-200 hover:border-orange-300/30 hover:bg-white/[0.04] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-300 disabled:cursor-not-allowed disabled:opacity-45 sm:col-span-2"
            >
              {t("Restart Guidance")}
            </button>
          </div>
        </details>
      </div>
    </section>
  );
}

export default GettingStartedCardView;
