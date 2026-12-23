import {
  createContext, useContext, useEffect, useRef, useState,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { useLocation } from "wouter";
import { useTranslation } from "react-i18next";
import { useAuth } from "@/contexts/AuthContext";
import {
  guidanceInteractionBlocked,
  observeGuidanceInteractions,
} from "@/lib/guidedJourney/presentation";
import {
  createWalkthroughStore,
  shouldOfferWalkthrough,
  walkthroughStorageKey,
  type WalkthroughPreferences,
} from "@/lib/walkthrough/walkthroughStorage";
import {
  getPageWalkthrough,
  type PageWalkthrough,
  type WalkthroughStep,
} from "@/lib/walkthrough/pageWalkthroughRegistry";
import { WalkthroughSpotlightOverlay } from "@/components/walkthrough/WalkthroughSpotlightOverlay";

type Store = ReturnType<typeof createWalkthroughStore>;

interface Session {
  accountId: string;
  store: Store;
  preferences: WalkthroughPreferences;
}

interface ResolvedStep {
  step: WalkthroughStep;
  target: HTMLElement;
}

interface ActiveTour {
  accountId: string;
  pageId: string;
  steps: ResolvedStep[];
  index: number;
}

interface WalkthroughControls {
  accountId: string;
  shouldOfferTour: (id: string, version: number) => boolean;
  markTour: (id: string, status: "completed" | "skipped", version: number) => void;
  enabled: boolean;
  pageAvailable: boolean;
  startPage: () => void;
  setEnabled: (enabled: boolean) => void;
  restartAll: () => void;
}

const WalkthroughContext = createContext<WalkthroughControls | null>(null);

export const useWalkthrough = () => useContext(WalkthroughContext);

export function resolveWalkthroughSteps(
  page: PageWalkthrough,
  doc: Document = document,
): ResolvedStep[] {
  return page.steps.flatMap(step => {
    const candidates = Array.from(
      doc.querySelectorAll<HTMLElement>(step.target)
    );

    const target = candidates.find(element => {
      const rect = element.getBoundingClientRect();
      const style = doc.defaultView?.getComputedStyle(element);

      return element.isConnected
        && !element.closest("[hidden]")
        && element.getClientRects().length > 0
        && rect.width > 0 && rect.height > 0
        && style?.visibility !== "hidden"
        && style?.display !== "none";
    });

    return target ? [{ step, target }] : [];
  });
}

export function WalkthroughProvider({ children }: { children: ReactNode }) {
  const { user, loading, initializationError } = useAuth();
  const [location] = useLocation();
  const { t } = useTranslation("walkthrough");
  const accountId = !loading && !initializationError && user?.id
    ? String(user.id) : null;

  const path = location.split("?")[0];
  const [partnerRevenueVariant, setPartnerRevenueVariant] = useState<string | null>(null);

  useEffect(() => {
    if (path !== "/business-center/affiliate/dashboard") {
      setPartnerRevenueVariant(null);
      return;
    }

    const inspect = () => {
      const variant = document.querySelector("[data-partner-revenue-tour]")
        ?.getAttribute("data-partner-revenue-tour") ?? null;
      setPartnerRevenueVariant(variant);
    };

    const observer = new MutationObserver(inspect);
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["data-partner-revenue-tour"],
    });
    inspect();
    return () => observer.disconnect();
  }, [path]);

  const page = getPageWalkthrough(path, partnerRevenueVariant);

  const [session, setSession] = useState<Session | null>(null);
  const [run, setRun] = useState<ActiveTour | null>(null);
  const [ready, setReady] = useState(false);
  const [blocked, setBlocked] = useState(true);
  const [hasTargets, setHasTargets] = useState(false);
  const previousFocus = useRef<HTMLElement | null>(null);

  const activeSession = session?.accountId === accountId ? session : null;

  const activeTour = run &&
    run.accountId === accountId &&
    run.pageId === page?.id ? run : null;

  useEffect(() => {
    setSession(null);
    setRun(null);

    if (!accountId) return;

    let store: Store;
    try {
      store = createWalkthroughStore(accountId);
    } catch {
      return;
    }

    setSession({
      accountId,
      store,
      preferences: store.read(),
    });

    const synchronize = (event: StorageEvent) => {
      if (event.key !== walkthroughStorageKey(accountId)) return;
      const preferences = store.read();

      setSession(previous => previous?.store === store
        ? { ...previous, preferences } : previous);

      if (!preferences.enabled) setRun(null);
    };

    window.addEventListener("storage", synchronize);

    return () => {
      window.removeEventListener("storage", synchronize);
      store.dispose();
    };
  }, [accountId]);

  useEffect(() => {
    setRun(null);
    setReady(false);
    setBlocked(true);
    setHasTargets(false);
    previousFocus.current = null;

    if (!page || !accountId) return;

    const timer = window.setTimeout(() => setReady(true), 850);

    return () => window.clearTimeout(timer);
  }, [page, accountId]);

  const needsObservation = Boolean(
    activeSession && page && (
      activeTour || shouldOfferWalkthrough(
        activeSession.preferences, page.id, page.version
      )
    )
  );

  useEffect(() => {
    if (!needsObservation || !page) return;

    const inspect = () => {
      setBlocked(guidanceInteractionBlocked());
      setHasTargets(resolveWalkthroughSteps(page).length > 0);
    };

    inspect();

    const stopObserving = observeGuidanceInteractions(() => setBlocked(true));

    // Also notice when an existing dialog or interaction has finished.
    const timer = window.setInterval(inspect, 350);

    return () => {
      window.clearInterval(timer);
      stopObserving();
    };
  }, [needsObservation, page]);

  useEffect(() => {
    if (!activeTour || !page) return;

    const timer = window.setInterval(() => {
      const available = resolveWalkthroughSteps(page);

      setRun(previous => {
        if (!previous || previous.pageId !== page.id) return previous;

        const currentId = previous.steps[previous.index]?.step.id;
        const byId = new Map(available.map(item => [item.step.id, item]));

        const surviving = previous.steps.flatMap(item => {
          const found = byId.get(item.step.id);
          return found ? [found] : [];
        });

        if (!surviving.length) return null;

        const currentIndex = surviving.findIndex(
          item => item.step.id === currentId
        );

        const index = currentIndex >= 0
          ? currentIndex
          : Math.min(previous.index, surviving.length - 1);

        if (index === previous.index
          && surviving.length === previous.steps.length
          && surviving.every((item, i) =>
            item.target === previous.steps[i].target)) return previous;

        return { ...previous, steps: surviving, index };
      });
    }, 500);

    return () => window.clearInterval(timer);
  }, [Boolean(activeTour), page]);

  function updatePreferences(preferences: WalkthroughPreferences) {
    setSession(previous => previous?.accountId === accountId
      ? { ...previous, preferences } : previous);
  }

  function restoreFocus() {
    const element = previousFocus.current;
    previousFocus.current = null;

    window.requestAnimationFrame(() => {
      if (element?.isConnected && !guidanceInteractionBlocked()) {
        element.focus({ preventScroll: true });
      }
    });
  }

  function startPage() {
    if (!activeSession || !page || guidanceInteractionBlocked()) return;

    const steps = resolveWalkthroughSteps(page);
    if (!steps.length) return;

    previousFocus.current = document.activeElement instanceof HTMLElement
      ? document.activeElement : null;

    setBlocked(false);

    setRun({
      accountId: activeSession.accountId,
      pageId: page.id,
      steps,
      index: 0,
    });
  }

  function finish(status: "completed" | "skipped") {
    if (activeSession && page) {
      updatePreferences(activeSession.store.markPage(
        page.id, status, page.version
      ));
    }

    setRun(null);
    restoreFocus();
  }

  function setEnabled(enabled: boolean) {
    if (!activeSession) return;

    updatePreferences(activeSession.store.setEnabled(enabled));

    if (!enabled) {
      setRun(null);
      restoreFocus();
    }
  }

  function restartAll() {
    if (!activeSession) return;

    updatePreferences(activeSession.store.resetAll());
    setRun(null);
  }

  const currentStep = activeTour?.steps[activeTour.index];

  const showOffer = activeSession && page && ready && hasTargets && !blocked
    && !activeTour
    && shouldOfferWalkthrough(
      activeSession.preferences, page.id, page.version
    );

  return (
    <WalkthroughContext.Provider value={activeSession ? {
      accountId: activeSession.accountId,
      shouldOfferTour: (id, version) => shouldOfferWalkthrough(activeSession.preferences, id, version),
      markTour: (id, status, version) => {
        updatePreferences(activeSession.store.markPage(id, status, version));
      },
      enabled: activeSession.preferences.enabled,
      pageAvailable: Boolean(page),
      startPage,
      setEnabled,
      restartAll,
    } : null}>
      {children}

      {showOffer && createPortal(
        <aside
          aria-label={t("pageTour")}
          data-walkthrough-offer=""
          className="fixed bottom-24 right-3 left-3 z-[85] rounded-2xl border border-orange-500/40 bg-zinc-950/95 p-4 text-white shadow-2xl backdrop-blur-xl md:bottom-6 md:left-auto md:right-6 md:w-80"
        >
          <h2 className="text-base font-semibold text-white">{t(page.id === "dashboard" ? "offerTitle" : "offerPageTitle")}</h2>
          <p className="mt-1 text-sm leading-relaxed text-white/85">
            {t("offerBody")}
          </p>

          <div className="mt-3 flex items-center gap-2">
            <button
              type="button"
              className="flex-1 rounded-lg bg-orange-600 px-3 py-2 text-sm font-semibold text-white"
              onClick={startPage}
            >
              {t("start")}
            </button>

            <button
              type="button"
              className="rounded-lg border border-white/15 px-3 py-2 text-sm text-white"
              onClick={() => finish("skipped")}
            >
              {t("skip")}
            </button>
          </div>

          <button
            type="button"
            className="mt-3 text-xs text-white/70 hover:text-orange-300"
            onClick={() => setEnabled(false)}
          >
            {t("disable")}
          </button>
        </aside>,
        document.body
      )}

      {activeTour && currentStep && !blocked && (
        <WalkthroughSpotlightOverlay
          target={currentStep.target}
          step={currentStep.step}
          index={activeTour.index}
          total={activeTour.steps.length}
          onBack={() => setRun(previous => previous
            ? { ...previous, index: Math.max(0, previous.index - 1) }
            : previous)}
          onNext={() => {
            if (activeTour.index >= activeTour.steps.length - 1) {
              finish("completed");
            } else {
              setRun(previous => previous
                ? { ...previous, index: previous.index + 1 } : previous);
            }
          }}
          onSkip={() => finish("skipped")}
          onDisable={() => setEnabled(false)}
        />
      )}
    </WalkthroughContext.Provider>
  );
}
