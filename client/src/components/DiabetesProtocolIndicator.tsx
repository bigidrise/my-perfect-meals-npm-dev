import { useConsumerCopy } from "@/i18n/useConsumerCopy";
import { useTranslation } from "react-i18next";
import { getPersistedDiabeticMemory } from "@/lib/diabeticMemory";

/** Same meal-owned display contract for boards, creators, refinements and Favorites. */
export default function DiabetesProtocolIndicator({
  memory,
  compact = false,
}: {
  memory?: unknown;
  compact?: boolean;
}) {
  const { t } = useTranslation("mealCard");
  const { t: consumerT } = useConsumerCopy();
  const snapshot = getPersistedDiabeticMemory(memory);
  if (!snapshot) return null;
  const historicalLabelKeys: Record<string, string> = {
    "Hypoglycemia Support Protocol": "diabeticHub.historyHypoglycemia",
    "Glucose Balance Protocol": "diabeticHub.historyBalance",
    "Elevated Glucose Support": "diabeticHub.historyElevated",
    "High BGL Management Protocol": "diabeticHub.historyHigh",
    "Diabetic Protocol — Current Glucose Unavailable": "diabeticHub.historyUnavailable",
    "Below 70 mg/dL": "diabeticHub.historyBelow70",
    "Above 120 mg/dL": "diabeticHub.historyAbove120",
    "Above 140 mg/dL": "diabeticHub.historyAbove140",
    "Above 200 mg/dL": "diabeticHub.historyAbove200",
    "No current reading used": "diabeticHub.historyNoReading",
  };
  const localizeHistoricalLabel = (value: string) =>
    Object.prototype.hasOwnProperty.call(historicalLabelKeys, value)
      ? consumerT(historicalLabelKeys[value]) : value;
  return (
    <div
      role="note"
      aria-label={t("diabetesProtocol")}
      data-testid="diabetes-protocol-indicator"
      className={compact
        ? "mt-1 text-xs text-lime-400"
        : "mt-2 rounded-lg bg-lime-950/60 border border-lime-700/40 px-3 py-2 text-xs space-y-0.5"}
    >
      <div className="text-lime-400 font-semibold tracking-wide uppercase text-xs">
        {t("diabetesProtocol")}
      </div>
      {snapshot.generatedBglMgdl !== null ? (
        <div className={compact ? "text-lime-300" : "text-white"}>
          {t("generatedForBGL")}{" "}
          <span className="font-medium">{snapshot.generatedBglMgdl} mg/dL</span>
        </div>
      ) : (
        <div className={compact ? "text-lime-300" : "text-white"}>
          {snapshot.version === 2 && snapshot.glucoseState === "STALE"
            ? consumerT("diabeticHub.historyNoCurrentGlucose")
            : consumerT("diabeticHub.historyNoGlucoseAvailable")}
        </div>
      )}
      {!compact && (
        <>
          <div className="text-white">{localizeHistoricalLabel(snapshot.protocolTypeLabel)}</div>
          {snapshot.recommendedBglRange && (
            <div className="text-white text-xs">
              {t("relevantRange")} {localizeHistoricalLabel(snapshot.recommendedBglRange)}
            </div>
          )}
        </>
      )}
    </div>
  );
}