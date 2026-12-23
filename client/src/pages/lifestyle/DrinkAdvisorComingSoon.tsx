import { useEffect } from "react";
import { useConsumerCopy } from "@/i18n/useConsumerCopy";
import ComingSoonPresentation from "@/components/coming-soon/ComingSoonPresentation";

export default function DrinkAdvisorComingSoon() {
  const { t, i18n } = useConsumerCopy();

  useEffect(() => {
    document.title = `${t("AI Pairing Advisor — Coming Soon")} | My Perfect Meals`;
  }, [t, i18n.resolvedLanguage, i18n.language]);
  const fromPricing = new URLSearchParams(window.location.search).get("from") === "pricing";
  return (
    <ComingSoonPresentation
      title={t("AI Pairing Advisor — Coming Soon.")}
      description={t("A more conversational way to explore drink pairings, preferences, and food combinations is on the way.")}
      headerLabel={t("AI Pairing Advisor")}
      headerAriaLabel={t("AI Pairing Advisor page header")}
      backHref={fromPricing ? "/pricing" : "/lifestyle/pairings-hub"}
      backLabel={fromPricing ? t("Back to Subscription") : t("Back to Drink Intelligence")}
      testId="ai-pairing-advisor-coming-soon"
      tone="orange"
    />
  );
}
