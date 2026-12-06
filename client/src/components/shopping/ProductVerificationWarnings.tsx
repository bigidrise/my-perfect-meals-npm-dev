import { useTranslation } from "react-i18next";
import { useConsumerCopy } from "@/i18n/useConsumerCopy";
import { translateProductVerificationWarning } from "@/i18n/productVerificationCopy";

export function ProductVerificationWarnings({
  warnings,
}: {
  warnings: readonly string[];
}) {
  const { i18n } = useTranslation();
  const { t } = useConsumerCopy();
  const language = i18n?.resolvedLanguage ?? i18n?.language ?? "en";

  if (!warnings.length) return null;

  return (
    <div className="space-y-1 text-xs leading-relaxed text-amber-100/90">
      {warnings.map((warning, index) => (
        <p key={`${index}-${warning}`}>
          {t("Unresolved:")} {translateProductVerificationWarning(warning, language)}
        </p>
      ))}
    </div>
  );
}
