import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { PartnershipsLandingView } from "@/components/partnerships/PartnershipsLandingView";

export default function PublicPartnersHub() {
  const { t } = useTranslation();

  useEffect(() => {
    document.title = `${t("partnershipsLanding.pageTitle")} | My Perfect Meals`;
    return () => {
      document.title = "My Perfect Meals";
    };
  }, [t]);

  return (
    <div className="min-h-screen bg-gradient-to-br from-black via-orange-950/25 to-black pt-8 pb-24">
      <PartnershipsLandingView mode="public" />
    </div>
  );
}
