import { Compass, RotateCcw } from "lucide-react";
import { PillButton } from "@/components/ui/pill-button";
import { useTranslation } from "react-i18next";
import { useWalkthrough } from "@/contexts/WalkthroughContext";

export function WalkthroughPageButton() {
  const walkthrough = useWalkthrough();
  const { t } = useTranslation("walkthrough");

  if (!walkthrough?.pageAvailable) return null;

  return (
    <button
      type="button"
      data-testid="button-page-walkthrough"
      onClick={walkthrough.startPage}
      className={`inline-flex items-center gap-2 rounded-full border border-orange-500/40 bg-black/60 px-3 py-2 text-xs font-medium text-white hover:bg-orange-900/40 ${
        walkthrough.enabled ? "mpm-walkthrough-attention" : ""
      }`}
    >
      <Compass className="h-4 w-4 text-orange-400" aria-hidden="true" />
      {t("pageTour")}
    </button>
  );
}

export function WalkthroughSettings() {
  const walkthrough = useWalkthrough();
  const { t } = useTranslation("walkthrough");

  if (!walkthrough) return null;

  return (
    <div className="mt-4 rounded-xl border border-white/10 bg-black/30 p-4 text-white backdrop-blur-sm">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm font-medium text-white">{t("automatic")}</p>
          <p className="mt-1 text-xs leading-relaxed text-white/75">
            {t("automaticDescription")}
          </p>
        </div>

        <PillButton
          type="button"
          active
          variant={walkthrough.enabled ? "emerald" : "rose"}
          aria-label={t("automatic")}
          aria-pressed={walkthrough.enabled}
          data-testid="switch-automatic-walkthroughs"
          onClick={() => walkthrough.setEnabled(!walkthrough.enabled)}
          data-walkthrough-enabled={walkthrough.enabled}
          className="mpm-walkthrough-state-pill shrink-0"
        >
          {t(walkthrough.enabled ? "on" : "off")}
        </PillButton>
      </div>

      <button
        type="button"
        data-testid="button-restart-walkthroughs"
        onClick={walkthrough.restartAll}
        className="mt-4 flex w-full items-center gap-2 border-t border-white/10 pt-3 text-left text-sm text-orange-300"
      >
        <RotateCcw className="h-4 w-4" aria-hidden="true" />
        {t("restart")}
      </button>
    </div>
  );
}
