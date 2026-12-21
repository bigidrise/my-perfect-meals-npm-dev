import {
  useEffect, useId, useLayoutEffect, useRef, useState,
} from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import type { WalkthroughStep } from "@/lib/walkthrough/pageWalkthroughRegistry";

interface Props {
  target: HTMLElement;
  step: WalkthroughStep;
  index: number;
  total: number;
  onBack: () => void;
  onNext: () => void;
  onSkip: () => void;
  onDisable: () => void;
}

interface Geometry {
  left: number;
  top: number;
  width: number;
  height: number;
  viewportWidth: number;
  viewportHeight: number;
}

const clamp = (value: number, min: number, max: number) =>
  Math.max(min, Math.min(value, Math.max(min, max)));

const secondaryButton =
  "rounded-lg border border-white/15 bg-white/5 px-3 py-2 text-sm text-white hover:bg-white/10 disabled:opacity-35";

const primaryButton =
  "rounded-lg bg-orange-600 px-4 py-2 text-sm font-semibold text-white hover:bg-orange-500";

export function WalkthroughSpotlightOverlay({
  target, step, index, total, onBack, onNext, onSkip, onDisable,
}: Props) {
  const { t } = useTranslation("walkthrough");
  const titleId = useId();
  const descriptionId = useId();
  const cardRef = useRef<HTMLElement>(null);
  const safeAreaProbeRef = useRef<HTMLDivElement>(null);
  const [geometry, setGeometry] = useState<Geometry | null>(null);
  const [cardHeight, setCardHeight] = useState(230);
  const [safeInsets, setSafeInsets] = useState({ top: 0, bottom: 0 });

  useLayoutEffect(() => {
    const readSafeInsets = () => {
      const probe = safeAreaProbeRef.current;
      if (!probe) return;
      const styles = window.getComputedStyle(probe);
      const top = Number.parseFloat(styles.paddingTop) || 0;
      const bottom = Number.parseFloat(styles.paddingBottom) || 0;
      setSafeInsets(prev =>
        prev.top === top && prev.bottom === bottom ? prev : { top, bottom }
      );
    };

    readSafeInsets();
    window.addEventListener("resize", readSafeInsets);
    return () => window.removeEventListener("resize", readSafeInsets);
  }, [!!geometry]);

  useLayoutEffect(() => {
    if (!target.isConnected) return;

    const reducedMotion = window.matchMedia(
      "(prefers-reduced-motion: reduce)"
    ).matches;

    if (step.id !== "quick-start") {
      target.scrollIntoView({
        behavior: reducedMotion ? "auto" : "smooth",
        block: "center",
        inline: "nearest",
      });
    }

    let frame = 0;
    const started = performance.now();

    const measure = () => {
      const rect = target.getBoundingClientRect();
      const width = window.innerWidth;
      const height = window.innerHeight;
      const left = clamp(rect.left - 5, 3, width - 3);
      const right = clamp(rect.right + 5, 3, width - 3);
      const top = clamp(rect.top - 5, 3, height - 3);
      const bottom = clamp(rect.bottom + 5, 3, height - 3);

      setGeometry({
        left, top,
        width: Math.max(0, right - left),
        height: Math.max(0, bottom - top),
        viewportWidth: width,
        viewportHeight: height,
      });
    };

    const animate = () => {
      measure();
      if (performance.now() - started < 950) {
        frame = requestAnimationFrame(animate);
      }
    };

    animate();

    window.addEventListener("scroll", measure, true);
    window.addEventListener("resize", measure);

    const observer = typeof ResizeObserver !== "undefined"
      ? new ResizeObserver(measure) : null;

    observer?.observe(target);

    return () => {
      cancelAnimationFrame(frame);
      observer?.disconnect();
      window.removeEventListener("scroll", measure, true);
      window.removeEventListener("resize", measure);
    };
  }, [target, step.id]);

  useLayoutEffect(() => {
    const card = cardRef.current;
    if (!card) return;

    const measure = () => setCardHeight(card.getBoundingClientRect().height);
    measure();

    const observer = typeof ResizeObserver !== "undefined"
      ? new ResizeObserver(measure) : null;

    observer?.observe(card);
    return () => observer?.disconnect();
  }, [step.id, !!geometry]);

  useEffect(() => {
    if (geometry) cardRef.current?.focus({ preventScroll: true });
  }, [step.id, !!geometry]);

  if (!geometry) return null;

  const {
    left, top, width, height, viewportWidth, viewportHeight,
  } = geometry;

  const compact = viewportWidth < 768;
  const topClearance = Math.max(12, safeInsets.top + 12);
  const bottomClearance = safeInsets.bottom + (compact ? 76 : 16);
  const cardWidth = Math.min(360, viewportWidth - 24);
  const centerX = left + width / 2;
  const targetBottom = top + height;
  const roomBelow = viewportHeight - bottomClearance - targetBottom;
  const roomAbove = top - topClearance - 4;
  const placeBelow = roomBelow >= cardHeight + 16 || roomBelow >= roomAbove;

  const cardLeft = clamp(centerX - cardWidth / 2, 12, viewportWidth - cardWidth - 12);
  const cardTop = clamp(
    placeBelow ? targetBottom + 15 : top - cardHeight - 15,
    topClearance,
    viewportHeight - cardHeight - bottomClearance,
  );

  const pointerX = clamp(centerX - cardLeft, 20, cardWidth - 20);
  const showPointer = placeBelow
    ? cardTop >= targetBottom
    : cardTop + cardHeight <= top;

  return createPortal(
    <div
      data-walkthrough-overlay=""
      style={{ position: "fixed", inset: 0, zIndex: 90, touchAction: "none" }}
    >
      <div
        ref={safeAreaProbeRef}
        aria-hidden="true"
        style={{
          position: "fixed",
          top: 0,
          left: 0,
          width: 0,
          height: 0,
          visibility: "hidden",
          pointerEvents: "none",
          paddingTop: "env(safe-area-inset-top, 0px)",
          paddingBottom: "env(safe-area-inset-bottom, 0px)",
        }}
      />
      <div
        aria-hidden="true"
        style={{
          position: "absolute",
          left, top, width, height,
          borderRadius: 13,
          border: "2px solid #fb923c",
          boxShadow: "0 0 0 9999px rgba(0,0,0,0.72), 0 0 24px rgba(249,115,22,0.85)",
          pointerEvents: "none",
        }}
      />

      <section
        ref={cardRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
        tabIndex={-1}
        style={{
          position: "absolute",
          top: cardTop,
          left: cardLeft,
          width: cardWidth,
          maxHeight: Math.max(160, viewportHeight - topClearance - bottomClearance),
          touchAction: "pan-y",
        }}
        className="rounded-2xl border border-orange-500/50 bg-zinc-950/95 p-4 text-white shadow-2xl backdrop-blur-xl outline-none overflow-y-auto"
        onKeyDown={event => {
          if (event.key === "Escape") {
            event.stopPropagation();
            onSkip();
          }

          if (event.key === "Tab") {
            const buttons = Array.from(
              event.currentTarget.querySelectorAll<HTMLButtonElement>(
                "button:not([disabled])"
              )
            );

            const first = buttons[0];
            const last = buttons[buttons.length - 1];

            if (!first || !last) return;

            if (event.shiftKey &&
                (document.activeElement === first ||
                 document.activeElement === event.currentTarget)) {
              event.preventDefault();
              last.focus();
            } else if (!event.shiftKey && document.activeElement === last) {
              event.preventDefault();
              first.focus();
            }
          }
        }}
      >
        <div data-guided-journey-explanation="" />

        <div className="flex items-center justify-between gap-3">
          <h2 id={titleId} className="text-base font-semibold text-white">
            {t(step.titleKey)}
          </h2>
          <span className="shrink-0 text-xs text-orange-300">
            {t("progress", { current: index + 1, total })}
          </span>
        </div>

        <p id={descriptionId} className="mt-2 text-sm leading-relaxed text-white/90">
          {t(step.descriptionKey)}
        </p>

        <div className="mt-4 h-1 overflow-hidden rounded-full bg-white/10">
          <div
            className="h-full rounded-full bg-orange-500"
            style={{ width: `${((index + 1) / total) * 100}%` }}
          />
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
          <button type="button" className={secondaryButton}
            disabled={index === 0} onClick={onBack}>
            {t("back")}
          </button>

          <button type="button" className="px-1 py-2 text-sm text-white/75"
            onClick={onSkip}>
            {t("skip")}
          </button>

          <button type="button" className={primaryButton} onClick={onNext}>
            {t(index === total - 1 ? "finish" : "next")}
          </button>
        </div>

        <button
          type="button"
          onClick={onDisable}
          className="mt-3 w-full border-t border-white/10 pt-3 text-left text-xs text-white/70 hover:text-orange-300"
        >
          {t("disable")}
        </button>
      </section>

      {showPointer && (
        <div
          aria-hidden="true"
          style={{
            position: "absolute",
            left: cardLeft + pointerX - 8,
            top: placeBelow ? cardTop - 8 : cardTop + cardHeight - 8,
            width: 16,
            height: 16,
            background: "#09090b",
            border: "1px solid #fb923c",
            transform: "rotate(45deg)",
            pointerEvents: "none",
          }}
        />
      )}
    </div>,
    document.body,
  );
}
