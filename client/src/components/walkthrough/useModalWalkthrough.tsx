import { useEffect, useRef, useState } from "react";
import { Compass } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useWalkthrough } from "@/contexts/WalkthroughContext";
import type { PageWalkthrough } from "@/lib/walkthrough/pageWalkthroughRegistry";

export function useModalWalkthrough(tour: PageWalkthrough, open: boolean, available: boolean) {
  const walkthrough = useWalkthrough();
  const { t } = useTranslation("walkthrough");
  const [index, setIndex] = useState<number | null>(null);
  const offeredAccount = useRef<string | null>(null);
  const accountId = walkthrough?.accountId ?? null;
  const shouldOffer = walkthrough?.shouldOfferTour(tour.id, tour.version) ?? false;

  useEffect(() => {
    if (!open || !accountId) {
      offeredAccount.current = null;
      setIndex(null);
      return;
    }
    if (!available) {
      setIndex(null);
      return;
    }
    if (offeredAccount.current !== accountId) {
      offeredAccount.current = accountId;
      setIndex(shouldOffer ? 0 : null);
    }
  }, [open, available, accountId, shouldOffer]);

  const step = open && available && accountId && index !== null
    ? tour.steps[index] : undefined;

  function finish(status: "completed" | "skipped") {
    walkthrough?.markTour(tour.id, status, tour.version);
    setIndex(null);
  }

  const button = open && available && walkthrough ? (
    <button type="button" data-testid="button-modal-walkthrough"
      // Opens the tour; pressed again while it is showing, it closes it.
      onClick={() => index === null ? setIndex(0) : finish("skipped")}
      aria-expanded={index !== null}
      className="inline-flex items-center gap-2 rounded-full border border-orange-500/40 px-3 py-2 text-xs font-medium text-white">
      <Compass className="h-4 w-4 text-orange-400" aria-hidden="true" />
      {t("pageTour")}
    </button>
  ) : null;

  const panel = step && index !== null ? (
    <section data-testid="modal-walkthrough-panel"
      aria-label={t("pageTour")}
      className="mb-4 rounded-xl border border-orange-500/50 bg-zinc-950/95 p-4 text-white">
      <div aria-live="polite">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-semibold">{t(step.titleKey)}</h2>
          <span className="text-xs text-orange-300">
            {t("progress", { current: index + 1, total: tour.steps.length })}
          </span>
        </div>
        <p className="mt-2 text-sm leading-relaxed">{t(step.descriptionKey)}</p>
      </div>
      <div className="mt-4 flex flex-wrap justify-between gap-2">
        <button type="button" disabled={index === 0}
          onClick={() => setIndex(Math.max(0, index - 1))}
          className="rounded-lg border border-white/20 px-3 py-2 text-sm disabled:opacity-40">{t("back")}</button>
        <button type="button" onClick={() => finish("skipped")}
          className="px-3 py-2 text-sm">{t("skip")}</button>
        <button type="button"
          onClick={() => index === tour.steps.length - 1 ? finish("completed") : setIndex(index + 1)}
          className="rounded-lg bg-orange-600 px-4 py-2 text-sm font-semibold">
          {t(index === tour.steps.length - 1 ? "finish" : "next")}
        </button>
      </div>
      <button type="button" onClick={() => {
        walkthrough?.setEnabled(false);
        setIndex(null);
      }} className="mt-3 text-xs text-white/80">{t("disable")}</button>
    </section>
  ) : null;

  return { button, panel, activeTarget: step?.id ?? null };
}
