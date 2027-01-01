/**
 * The one "go back or stay" prompt: same look and same place (top right, just
 * under the header) for every feature, on mobile and desktop.
 */
export function ReturnPromptCard({ label, status, returnLabel, stayLabel, onReturn, onStay, testId }: {
  label: string;
  status?: string;
  returnLabel: string;
  stayLabel: string;
  onReturn: () => void;
  onStay: () => void;
  testId: string;
}) {
  return (
    <div
      className="pointer-events-none fixed left-3 right-3 z-[90] flex justify-end sm:left-auto sm:right-4"
      style={{ top: "calc(env(safe-area-inset-top, 0px) + 72px)" }}
    >
      <section
        aria-label={label}
        className="pointer-events-auto w-fit max-w-full rounded-xl border border-white/20 bg-black/95 p-2 text-white shadow-xl backdrop-blur-xl"
        data-testid={testId}
      >
        {status && <p role="status" className="mb-2 px-1 text-sm font-semibold text-white">{status}</p>}
        <div className="flex flex-wrap items-stretch justify-end gap-2">
          <button type="button" onClick={onReturn}
            className="min-h-11 rounded-md border border-white/80 bg-black px-3 py-2 text-sm font-semibold text-green-400">
            {returnLabel}
          </button>
          <button type="button" onClick={onStay}
            className="min-h-11 rounded-md border border-white/80 bg-black px-3 py-2 text-sm font-semibold text-red-400">
            {stayLabel}
          </button>
        </div>
      </section>
    </div>
  );
}
