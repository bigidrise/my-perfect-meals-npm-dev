import { useTranslation } from "react-i18next";
import MonthlyMarketing from "@/components/partner-center/MonthlyMarketing";
import { Megaphone, ExternalLink } from "lucide-react";

function getMarketingPartnerUrl(): string | null {
  const configured =
    import.meta.env.VITE_BMI_STUDIO_URL?.trim();

  if (!configured) return null;

  try {
    const url = new URL(configured);

    if (
      url.protocol !== "https:" ||
      url.username ||
      url.password
    ) return null;

    return url.href;
  } catch {
    return null;
  }
}

export default function StudioMarketingCenter() {
  const { t } = useTranslation();
  const partnerUrl = getMarketingPartnerUrl();

  return (
    <section
      data-testid="studio-marketing-center"
      data-walkthrough-target="studio-marketing-center"
      className="rounded-xl border border-orange-500/30 bg-black/60 p-4 mb-4 space-y-4"
    >
      <div className="flex items-center gap-2">
        <Megaphone className="h-5 w-5 text-orange-400 shrink-0" />
        <h2 className="text-lg font-semibold text-white">
          {t("studioMarketing.heading")}
        </h2>
      </div>

      <div className="rounded-xl border border-white/15 bg-white/5 p-4 space-y-2">
        <h3 className="font-semibold text-white">
          {t("studioMarketing.monthly")}
        </h3>
        <p className="text-sm text-white">
          {t("studioMarketing.monthlyDescription")}
        </p>
        <MonthlyMarketing scope="chef" />
      </div>

      <div className="rounded-xl border border-orange-500/25 bg-white/5 p-4 space-y-3">
        <h3 className="text-lg font-semibold text-orange-300">
          {t("studioMarketing.partnerName")}
        </h3>

        <p className="text-sm font-semibold text-white">
          {t("studioMarketing.partner")}
        </p>

        <p className="text-sm text-white leading-relaxed">
          {t("studioMarketing.personalized")}
        </p>

        {partnerUrl ? (
          <a
            href={partnerUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="w-full flex items-center justify-center gap-2 rounded-xl bg-orange-600 p-3 text-sm font-semibold text-white text-center whitespace-normal"
          >
            {t("studioMarketing.explore")}
            <ExternalLink className="h-4 w-4 shrink-0" />
          </a>
        ) : (
          <>
            <button
              type="button"
              disabled
              className="w-full rounded-xl border border-orange-500/30 bg-orange-500/10 p-3 text-sm font-semibold text-orange-300/70 whitespace-normal"
            >
              {t("studioMarketing.explore")}
            </button>

            <p className="text-center text-sm text-white">
              {t("studioMarketing.comingSoon")}
            </p>
          </>
        )}
      </div>
    </section>
  );
}
