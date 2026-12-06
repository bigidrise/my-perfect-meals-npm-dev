import { useConsumerCopy } from "@/i18n/useConsumerCopy";

/** Shared wording only; callers retain their existing actions and styling. */
export function LogMacrosLabel() {
  const { t } = useConsumerCopy();
  return <>{t("Log Macros")}</>;
}
