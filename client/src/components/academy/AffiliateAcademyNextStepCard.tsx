import { useTranslation } from "react-i18next";
import { Award, ChevronRight, Sparkles, GraduationCap, ExternalLink } from "lucide-react";

export interface PersonalAffiliateSummary {
  scope?: "personal" | "organization";
  affiliateTrack?: string | null;
  isActive?: boolean;
  activatedAt?: string | null;
  hasLinkedRewardful?: boolean;
}

interface Props {
  affiliateAccount: PersonalAffiliateSummary | null;
  scope?: "personal" | "organization";
  phase1Complete: boolean;
  phase2Complete: boolean;
  coreComplete: boolean;
  nextLessonRoute: string;
  onNavigate: (route: string) => void;
}

/**
 * Account-aware next-step card shown inside Academy pages for users enrolled
 * in the Affiliate & Creator Program or managing an Organization Partner account.
 * Never auto-activates an affiliate account.
 */
export function AffiliateAcademyNextStepCard({
  affiliateAccount,
  scope,
  phase1Complete,
  phase2Complete,
  coreComplete,
  nextLessonRoute,
  onNavigate,
}: Props) {
  const { t } = useTranslation();

  const resolvedScope = scope ?? affiliateAccount?.scope ?? "personal";
  const isOrganization = resolvedScope === "organization";

  if (!affiliateAccount) return null;
  if (!isOrganization && !affiliateAccount.affiliateTrack) return null;

  const isActive = Boolean(
    affiliateAccount.isActive ||
      affiliateAccount.activatedAt ||
      affiliateAccount.hasLinkedRewardful,
  );

  let title: string;
  let description: string;
  let ctaLabel: string;
  let targetRoute: string;
  let accent: "emerald" | "orange" = "orange";

  if (isActive) {
    title = isOrganization
      ? t("academyAffiliateHandoff.orgActiveTitle")
      : t("academyAffiliateHandoff.activeTitle");
    description = isOrganization
      ? t("academyAffiliateHandoff.orgActiveDescription")
      : t("academyAffiliateHandoff.activeDescription");
    ctaLabel = isOrganization
      ? t("academyAffiliateHandoff.orgActiveCta")
      : t("academyAffiliateHandoff.activeCta");
    targetRoute = isOrganization
      ? "/business-center/affiliate/dashboard?scope=organization&from=business"
      : "/business-center/affiliate/dashboard?scope=personal&from=affiliate";
    accent = "emerald";
  } else if (coreComplete || (phase1Complete && phase2Complete)) {
    title = isOrganization
      ? t("academyAffiliateHandoff.orgReadyTitle")
      : t("academyAffiliateHandoff.readyTitle");
    description = isOrganization
      ? t("academyAffiliateHandoff.orgReadyDescription")
      : t("academyAffiliateHandoff.readyDescription");
    ctaLabel = isOrganization
      ? t("academyAffiliateHandoff.orgReadyCta")
      : t("academyAffiliateHandoff.readyCta");
    targetRoute = isOrganization
      ? "/business-center/affiliate/dashboard?scope=organization&from=business"
      : "/business-center/affiliate";
    accent = "emerald";
  } else if (phase1Complete && !phase2Complete) {
    title = t("academyAffiliateHandoff.phase2Title");
    description = t("academyAffiliateHandoff.phase2Description");
    ctaLabel = t("academyAffiliateHandoff.phase2Cta");
    targetRoute = "/business-center/affiliate/marketing/certification";
  } else {
    title = t("academyAffiliateHandoff.phase1Title");
    description = t("academyAffiliateHandoff.phase1Description");
    ctaLabel = t("academyAffiliateHandoff.phase1Cta");
    targetRoute = nextLessonRoute;
  }

  return (
    <div
      data-testid={isOrganization ? "academy-organization-handoff" : "academy-affiliate-handoff"}
      className={`rounded-2xl border p-4 space-y-3 ${
        accent === "emerald"
          ? "bg-emerald-500/10 border-emerald-500/30"
          : "bg-orange-500/12 border-orange-500/35"
      }`}
    >
      <div className="flex items-start gap-2.5">
        <div
          className={`p-2 rounded-lg shrink-0 ${
            accent === "emerald"
              ? "bg-emerald-500/20 text-emerald-300"
              : "bg-orange-500/20 text-orange-400"
          }`}
        >
          {isActive ? (
            <ExternalLink className="h-4 w-4" />
          ) : coreComplete ? (
            <Sparkles className="h-4 w-4" />
          ) : phase1Complete ? (
            <Award className="h-4 w-4" />
          ) : (
            <GraduationCap className="h-4 w-4" />
          )}
        </div>
        <div className="space-y-1 min-w-0">
          <p className="text-[11px] font-bold uppercase tracking-widest text-orange-400">
            {isOrganization
              ? t("academyAffiliateHandoff.orgEyebrow")
              : t("academyAffiliateHandoff.eyebrow")}
          </p>
          <p className="text-sm font-bold text-white leading-snug">{title}</p>
          <p className="text-xs text-gray-200 leading-relaxed">{description}</p>
        </div>
      </div>

      <button
        type="button"
        onClick={() => onNavigate(targetRoute)}
        className="w-full py-3 px-4 rounded-xl bg-orange-600 text-white font-semibold text-sm flex items-center justify-between active:scale-[0.98] transition-transform"
      >
        <span>{ctaLabel}</span>
        <ChevronRight className="h-4 w-4 shrink-0" />
      </button>

      <p className="text-xs text-gray-300 leading-relaxed">
        {isOrganization
          ? t("academyAffiliateHandoff.orgIndependentNote")
          : t("academyAffiliateHandoff.independentNote")}
      </p>
    </div>
  );
}
