/**
 * Shared release notice for the floating banner and personal Hub.
 * Deferring hides only the floating banner, never the pending release.
 */

import { useState } from "react";
import { acknowledgeRelease, deferRelease } from "@/lib/releaseVersion";

interface UpdateBannerProps {
  show: boolean;
  releaseNotes?: string[];
  /** Customer-facing release ID — used as the stable dismiss key. */
  releaseId?: string;
  accountId?: string;
  inline?: boolean;
}

import { useConsumerCopy } from "@/i18n/useConsumerCopy";

export function UpdateBanner({
  show,
  releaseNotes = [],
  releaseId = "",
  accountId,
  inline = false,
}: UpdateBannerProps) {
  const { t } = useConsumerCopy();
  const [deferredReleaseId, setDeferredReleaseId] = useState("");

  if (
    !show ||
    !releaseId ||
    releaseNotes.length === 0 ||
    (!inline && deferredReleaseId === releaseId)
  ) return null;

  return (
    <div data-release-update-banner className={inline
      ? "mt-3"
      : "fixed bottom-20 left-0 right-0 z-[9999] flex justify-center px-4 pointer-events-none"}>
      <div className="pointer-events-auto w-full max-w-sm bg-black/95 border border-orange-500/50 backdrop-blur-lg rounded-2xl px-5 py-4 shadow-lg shadow-orange-500/20">
        <p className="text-sm font-semibold text-white mb-2">{t("What's new")}</p>

        <ul className="mb-4 space-y-1">
          {releaseNotes.slice(0, 4).map((note, i) => (
            <li key={i} className="flex items-start gap-2 text-xs text-white/75 leading-relaxed">
              <span className="mt-0.5 w-1.5 h-1.5 rounded-full bg-orange-400 flex-shrink-0" />
              {note}
            </li>
          ))}
        </ul>

        <div className="flex items-center gap-3">
          <button
            onClick={() => {
              acknowledgeRelease(releaseId, accountId);
            }}
            className="flex-1 text-sm font-semibold text-center bg-orange-600 text-white rounded-full py-2 active:scale-[0.98] transition-transform"
          >
            {t("Got it")}
          </button>
          {!inline && (
            <button
              onClick={() => {
                deferRelease(releaseId, accountId);
                setDeferredReleaseId(releaseId);
              }}
              className="text-sm font-semibold text-white/70 active:scale-[0.98] transition-transform"
            >
              {t("Later")}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
