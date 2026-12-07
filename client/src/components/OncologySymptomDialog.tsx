import { ProtocolProfileRenderer } from "./healthProtocols/ProtocolProfileRenderer";
import { oncologyProfileSections } from "./healthProtocols/oncologyProfileDefinition";
import type {
  ProtocolProfileValues,
  ProtocolProfileFieldValue,
} from "./healthProtocols/protocolProfileTypes";
import { FormModal } from "./ui/universal-modal";
import { useConsumerCopy } from "@/i18n/useConsumerCopy";

type OncologySymptomDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  profileValues: ProtocolProfileValues;
  onFieldChange: (
    fieldId: string,
    value: ProtocolProfileFieldValue,
  ) => void;
  readOnly?: boolean;
  error?: string | null;
  saveHint: string;
};

export function OncologySymptomDialog({
  open,
  onOpenChange,
  profileValues,
  onFieldChange,
  readOnly = false,
  error = null,
  saveHint,
}: OncologySymptomDialogProps) {
  const { t } = useConsumerCopy();
  return (
    <FormModal
      open={open}
      onOpenChange={onOpenChange}
      title={t("Cancer Support Profile")}
      description={t("Review your cancer support information.")}
      className="w-[calc(100vw-2rem)] max-w-lg max-h-[calc(100dvh-env(safe-area-inset-top,0px)-env(safe-area-inset-bottom,0px)-1.5rem)] rounded-2xl border border-rose-200/20 bg-[#251c25] text-rose-50 shadow-[0_24px_80px_rgba(16,8,18,0.48)]"
      footer={
        <div className="flex w-full flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0 space-y-1 text-xs leading-relaxed text-rose-100/65">
            {saveHint && <p>{saveHint}</p>}
          </div>
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className="inline-flex min-h-11 shrink-0 items-center justify-center rounded-xl bg-rose-100 px-5 text-sm font-semibold text-[#382633] transition-colors hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-200 focus-visible:ring-offset-2 focus-visible:ring-offset-[#251c25]"
          >
            {t("Done")}
          </button>
        </div>
      }
    >
      <div className="space-y-4 pb-2 pt-1">
        {readOnly && (
          <p className="rounded-lg border border-rose-200/20 p-3 text-sm text-rose-100">
            {t(error || "Managed by your care team. Contact them to change these selections.")}
          </p>
        )}

        <ProtocolProfileRenderer
          sections={oncologyProfileSections}
          values={profileValues}
          readOnly={readOnly}
          translate={key => t(key)}
          onFieldChange={(fieldId, value) => {
            if (!readOnly) onFieldChange(fieldId, value);
          }}
        />

        {error && !readOnly && (
          <p
            role="alert"
            className="rounded-lg border border-rose-300/30 bg-rose-400/10 px-3.5 py-3 text-sm leading-relaxed text-rose-100"
          >
            {t(error)}
          </p>
        )}
      </div>
    </FormModal>
  );
}

export function OncologySymptomSummary({ profileValues, onReview, readOnly = false, error }: {
  profileValues: ProtocolProfileValues;
  onReview: () => void;
  readOnly?: boolean;
  error?: string | null;
}) {
  const { t } = useConsumerCopy();
  const fields = oncologyProfileSections.flatMap(
    section => [...section.fields],
  );

  const answeredCount = fields.filter(
    field => profileValues[field.id] !== undefined,
  ).length;

  const summary = error
    ? t("Saved selections could not be verified.")
    : answeredCount === 0
      ? t("Assessment not yet completed")
      : t("{{answered}} of {{total}} assessment fields answered", {
          answered: answeredCount,
          total: fields.length,
        });

  return (
    <div className="mt-3 rounded-xl border border-rose-400/40 bg-rose-950/20 p-3">
      <p className="text-sm font-semibold text-white">{t("Cancer Support Profile")}</p>
      <p className="mt-1 break-words text-sm text-white/80" aria-live="polite">{summary}</p>
      <button type="button" onClick={onReview}
        className="mt-3 inline-flex min-h-11 items-center justify-center rounded-lg border border-rose-300/50 bg-rose-500/15 px-4 text-sm font-semibold text-rose-100 hover:bg-rose-500/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-300"
        aria-haspopup="dialog">
        {t(readOnly ? "View assessment" : "Review assessment")}
      </button>
    </div>
  );
}
