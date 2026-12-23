import { BackNavigationLabel } from "@/components/navigation/BackNavigationLabel";
import { Link } from "wouter";
import { useTranslation } from "react-i18next";
import MobileHeaderGuard from "@/components/layout/MobileHeaderGuard";

type ComingSoonPresentationProps = {
  title: string;
  description: string;
  headerLabel: string;
  headerAriaLabel?: string;
  backHref: string;
  backLabel: string;
  testId: string;
  tone?: "pink" | "orange";
};

export default function ComingSoonPresentation({
  title,
  description,
  headerLabel,
  headerAriaLabel,
  backHref,
  backLabel,
  testId,
  tone = "pink",
}: ComingSoonPresentationProps) {
  const { t } = useTranslation();
  const toneStyles =
    tone === "orange"
      ? {
          divider: "border-orange-500/20",
          badge: "text-orange-300",
        }
      : {
          divider: "border-pink-500/20",
          badge: "text-pink-300",
        };

  return (
    <section
      className="text-white"
      data-testid={testId}
      style={{ paddingTop: "env(safe-area-inset-top, 0px)" }}
    >
      <MobileHeaderGuard>
        <div
          aria-label={headerAriaLabel || headerLabel}
          className={`border-b ${toneStyles.divider} bg-black/80 px-4 py-3`}
        >
          <span className="text-sm font-semibold">My Perfect Meals</span>
          <span className="ml-2 text-sm lg:text-xs text-white">{headerLabel}</span>
          <span className={`ml-2 text-sm lg:text-xs ${toneStyles.badge}`}>{t("common.comingSoon")}</span>
        </div>
      </MobileHeaderGuard>
      <div className="mx-auto max-w-xl p-6">
        <h1 className="text-2xl font-semibold">{title}</h1>
        <p className="mt-4">{description}</p>
        <Link className="mt-6 inline-block underline" href={backHref}>
          <BackNavigationLabel label={backLabel} />
        </Link>
      </div>
    </section>
  );
}
