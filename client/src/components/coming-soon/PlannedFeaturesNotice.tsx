import { Link } from "wouter";
import { useConsumerCopy } from "@/i18n/useConsumerCopy";
import { PREGNANCY_PAGE_VISIBLE } from "@shared/familyFeatureVisibility";
import { developmentComingSoonEnabled } from "@/lib/developmentComingSoon";

/** Separate from paid benefits: no tier assignment, purchase CTA or entitlement. */
export default function PlannedFeaturesNotice() {
  const { t } = useConsumerCopy();
  if (!developmentComingSoonEnabled) return null;
  return (
    <section
      aria-labelledby="planned-features-heading"
      data-testid="planned-features-notice"
      className="mb-6 rounded-xl border border-white/15 bg-black/30 p-4 text-white"
    >
      <h2 id="planned-features-heading" className="text-base lg:text-sm font-semibold">{t("Planned features — not available yet")}</h2>
      <ul className="mt-3 space-y-2 text-sm text-white">
        {!PREGNANCY_PAGE_VISIBLE && (
          <li>{t("routeTitles.pregnancy")} — {t("editProfile.comingSoonClinical")}</li>
        )}
        <li>
          <Link className="text-orange-300 underline" href="/lifestyle/ai-pairing-advisor?from=pricing">
            {t("AI Pairing Advisor — Coming Soon")}
          </Link>
        </li>
      </ul>
      <p className="mt-3 text-sm lg:text-xs text-white">
        {t("These planned features are not currently available subscription benefits.")}{" "}
        {t("The existing Drink Pairing feature remains available on its current plan.")}
      </p>
    </section>
  );
}
