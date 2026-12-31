import { useLocation } from "wouter";
import { useTranslation } from "react-i18next";
import {
  Star,
  ChefHat,
  Briefcase,
  Handshake,
  Stethoscope,
  Building2,
  GraduationCap,
  PlayCircle,
  ChevronRight,
  ExternalLink,
  HelpCircle,
  Shield,
} from "lucide-react";
import { OFFICIAL_YOUTUBE_CHANNEL_URL } from "@/lib/tutorialVideoRegistry";
import { buildAuthUrl } from "@/lib/safeReturnTo";

const CONSULTATION_FORM_URL = "https://forms.gle/7wAMmDA1vz1wCzzKA";

export interface PartnershipsLandingViewProps {
  mode: "public" | "authenticated";
  isAdmin?: boolean;
}

export function PartnershipsLandingView({
  mode,
  isAdmin = false,
}: PartnershipsLandingViewProps) {
  const [, setLocation] = useLocation();
  const { t } = useTranslation();

  const isAuth = mode === "authenticated";

  const routes = {
    affiliate: isAuth
      ? "/business-center/affiliate"
      : buildAuthUrl({ mode: "signup", returnTo: "/business-center/affiliate" }),
    creatorStudio: isAuth ? "/business-center/creator-studio" : "/creator-studio",
    business: "/business/start",
    founding: isAuth ? "/business-center/founding-partner" : "/partners/founding",
    healthcare: isAuth ? "/business-center/healthcare" : "/partners/healthcare",
    industry: isAuth ? "/business-center/industry" : "/partners/industry",
    whiteLabel: isAuth ? "/business-center/white-label" : "/partners/white-label",
    academy: isAuth ? "/business-center/academy" : "/academy",
    howItWorks: "/business-center/how-partnerships-work",
    partnerManagement: "/business-center/partners/manage",
    signIn: "/auth?mode=login",
  } as const;

  const additionalLinks = [
    {
      id: "healthcare",
      label: t("partnershipsLanding.additional.healthcare"),
      icon: Stethoscope,
      route: routes.healthcare,
    },
    {
      id: "industry",
      label: t("partnershipsLanding.additional.industry"),
      icon: Handshake,
      route: routes.industry,
    },
    {
      id: "white-label",
      label: t("partnershipsLanding.additional.whiteLabel"),
      icon: Building2,
      route: routes.whiteLabel,
    },
    ...(isAuth
      ? [
          {
            id: "how-it-works",
            label: t("partnershipsLanding.additional.howItWorks"),
            icon: HelpCircle,
            route: routes.howItWorks,
          },
        ]
      : []),
  ];

  return (
    <div className="w-full max-w-2xl mx-auto px-4 space-y-6 hyphens-none">
      {/* Hero */}
      <header className="text-center pt-2 pb-1 space-y-2.5">
        <p className="text-orange-400 text-xs font-bold uppercase tracking-widest">
          {t("partnershipsLanding.eyebrow")}
        </p>
        <h1 className="text-3xl sm:text-4xl font-black text-white leading-tight tracking-tight">
          {t("partnershipsLanding.heading")}
        </h1>
        <p className="text-gray-200 text-sm sm:text-base leading-relaxed max-w-lg mx-auto">
          {t("partnershipsLanding.subtitle")}
        </p>
      </header>

      {/* Three Primary Opportunities */}
      <section aria-label={t("partnershipsLanding.heading")} className="space-y-4">
        {/* 1. Affiliate & Creator Program */}
        <article data-walkthrough-target="business-affiliate" className="rounded-2xl bg-black/65 border border-orange-500/40 p-5 space-y-3">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="p-2.5 rounded-xl bg-orange-500/20 text-orange-400 shrink-0">
                <Star className="h-5 w-5" />
              </div>
              <h2 className="text-lg font-bold text-white leading-snug">
                {t("partnershipsLanding.affiliate.title")}
              </h2>
            </div>
            <span className="shrink-0 rounded-full bg-orange-500/20 border border-orange-500/40 px-2.5 py-1 text-xs font-bold text-orange-300">
              {t("partnershipsLanding.affiliate.badge")}
            </span>
          </div>

          <p className="text-white font-semibold text-sm leading-relaxed">
            {t("partnershipsLanding.affiliate.commission")}
          </p>
          <p className="text-gray-200 text-sm leading-relaxed">
            {t("partnershipsLanding.affiliate.description")}
          </p>
          <div className="rounded-xl bg-white/5 border border-white/10 px-3.5 py-2.5 space-y-1">
            <p className="text-gray-200 text-xs leading-relaxed">
              {t("partnershipsLanding.affiliate.requirements")}
            </p>
            <p className="text-orange-300 text-xs font-medium leading-relaxed">
              {t("partnershipsLanding.affiliate.note")}
            </p>
          </div>

          <button
            type="button"
            onClick={() => setLocation(routes.affiliate)}
            className="w-full py-3 px-4 rounded-xl bg-orange-600 text-white font-semibold text-sm flex items-center justify-center gap-2 active:scale-[0.98] transition-transform"
          >
            <span>{t("partnershipsLanding.affiliate.cta")}</span>
            <ChevronRight className="h-4 w-4" />
          </button>
        </article>

        {/* Creator & Brand Studio */}
        <article
          data-walkthrough-target="business-creator-studio"
          className="rounded-2xl bg-black/65 border border-orange-500/35 p-5 space-y-3"
        >
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-xl bg-orange-500/20 text-orange-400 shrink-0">
              <ChefHat className="h-5 w-5" />
            </div>
            <h2 className="text-lg font-bold text-white leading-snug">
              {t("partnershipsLanding.creatorStudio.title")}
            </h2>
          </div>
          <p className="text-orange-300 text-xs font-semibold">
            {t("partnershipsLanding.creatorStudio.badge")}
          </p>
          <p className="text-gray-200 text-sm leading-relaxed">
            {t("partnershipsLanding.creatorStudio.description")}
          </p>
          <button
            type="button"
            onClick={() => setLocation(routes.creatorStudio)}
            className="w-full py-3 px-4 rounded-xl bg-orange-600 text-white font-semibold text-sm flex items-center justify-center gap-2 whitespace-normal"
          >
            <span>{t("partnershipsLanding.creatorStudio.cta")}</span>
            <ChevronRight className="h-4 w-4 shrink-0" />
          </button>
        </article>

        {/* 2. Business & Professional */}
        <article data-walkthrough-target="business-professional" className="rounded-2xl bg-black/65 border border-orange-500/35 p-5 space-y-3">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="p-2.5 rounded-xl bg-orange-500/20 text-orange-400 shrink-0">
                <Briefcase className="h-5 w-5" />
              </div>
              <h2 className="text-lg font-bold text-white leading-snug">
                {t("partnershipsLanding.business.title")}
              </h2>
            </div>
            <span className="shrink-0 rounded-full bg-white/10 border border-white/20 px-2.5 py-1 text-xs font-semibold text-white">
              {t("partnershipsLanding.business.badge")}
            </span>
          </div>

          <p className="text-white font-semibold text-sm leading-relaxed">
            {t("partnershipsLanding.business.price")}
          </p>
          <p className="text-gray-200 text-sm leading-relaxed">
            {t("partnershipsLanding.business.description")}
          </p>

          <button
            type="button"
            onClick={() => setLocation(routes.business)}
            className="w-full py-3 px-4 rounded-xl bg-orange-600 text-white font-semibold text-sm flex items-center justify-center gap-2 active:scale-[0.98] transition-transform"
          >
            <span>{t("partnershipsLanding.business.cta")}</span>
            <ChevronRight className="h-4 w-4" />
          </button>
        </article>

        {/* 3. Founding Business Partners */}
        <article data-walkthrough-target="business-founding" className="rounded-2xl bg-black/65 border border-white/15 p-5 space-y-3">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="p-2.5 rounded-xl bg-orange-500/15 text-orange-400 shrink-0">
                <Handshake className="h-5 w-5" />
              </div>
              <h2 className="text-lg font-bold text-white leading-snug">
                {t("partnershipsLanding.founding.title")}
              </h2>
            </div>
            <span className="shrink-0 rounded-full bg-white/10 border border-white/20 px-2.5 py-1 text-xs font-semibold text-gray-200">
              {t("partnershipsLanding.founding.badge")}
            </span>
          </div>

          <p className="text-gray-200 text-sm leading-relaxed">
            {t("partnershipsLanding.founding.description")}
          </p>

          <button
            type="button"
            onClick={() => setLocation(routes.founding)}
            className="w-full py-3 px-4 rounded-xl bg-orange-600 text-white font-semibold text-sm flex items-center justify-center gap-2 active:scale-[0.98] transition-transform"
          >
            <span>{t("partnershipsLanding.founding.cta")}</span>
            <ChevronRight className="h-4 w-4" />
          </button>
        </article>


      </section>

      {/* Additional Opportunities */}
      <section data-walkthrough-target="business-additional" className="space-y-2.5">
        <h2 className="text-xs font-bold uppercase tracking-widest text-orange-400 px-1">
          {t("partnershipsLanding.additionalHeading")}
        </h2>
        <div className="space-y-2">
          {additionalLinks.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setLocation(item.route)}
                className="w-full text-left px-4 py-3.5 rounded-xl bg-black/60 border border-white/15 flex items-center gap-3 active:scale-[0.98] transition-transform"
              >
                <Icon className="h-4 w-4 text-orange-400 shrink-0" />
                <span className="flex-1 text-sm font-semibold text-white">
                  {item.label}
                </span>
                <ChevronRight className="h-4 w-4 text-gray-300 shrink-0" />
              </button>
            );
          })}

          {isAuth && isAdmin && (
            <button
              type="button"
              onClick={() => setLocation(routes.partnerManagement)}
              className="w-full text-left px-4 py-3.5 rounded-xl bg-black/60 border border-orange-500/40 flex items-center gap-3 active:scale-[0.98] transition-transform"
            >
              <Shield className="h-4 w-4 text-orange-400 shrink-0" />
              <span className="flex-1 text-sm font-semibold text-white flex items-center gap-2">
                <span>{t("partnershipsLanding.additional.partnerManagement")}</span>
                <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-orange-600/30 border border-orange-500/40 text-orange-300 font-bold uppercase">
                  {t("partnershipsLanding.additional.adminBadge")}
                </span>
              </span>
              <ChevronRight className="h-4 w-4 text-gray-300 shrink-0" />
            </button>
          )}
        </div>
      </section>

      {/* Education & Video Resources */}
      <section data-walkthrough-target="business-education" className="space-y-3">
        <h2 className="text-xs font-bold uppercase tracking-widest text-orange-400 px-1">
          {t("partnershipsLanding.educationHeading")}
        </h2>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {/* My Perfect Meals Academy */}
          <div className="rounded-2xl bg-black/65 border border-orange-500/30 p-4 flex flex-col justify-between gap-3">
            <div className="space-y-1.5">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-lg bg-orange-500/20 text-orange-400 shrink-0">
                  <GraduationCap className="h-4 w-4" />
                </div>
                <h3 className="text-sm font-bold text-white">
                  {t("partnershipsLanding.academy.title")}
                </h3>
              </div>
              <p className="text-orange-300 text-xs font-semibold">
                {t("partnershipsLanding.academy.tagline")}
              </p>
              <p className="text-gray-200 text-xs leading-relaxed">
                {t("partnershipsLanding.academy.description")}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setLocation(routes.academy)}
              className="w-full py-2.5 px-3 rounded-xl bg-white/15 text-white font-semibold text-xs flex items-center justify-center gap-1.5 active:scale-[0.98] transition-transform"
            >
              <span>{t("partnershipsLanding.academy.cta")}</span>
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>

          {/* Video Tutorials */}
          <div className="rounded-2xl bg-black/65 border border-white/15 p-4 flex flex-col justify-between gap-3">
            <div className="space-y-1.5">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-lg bg-orange-500/20 text-orange-400 shrink-0">
                  <PlayCircle className="h-4 w-4" />
                </div>
                <h3 className="text-sm font-bold text-white">
                  {t("partnershipsLanding.videos.title")}
                </h3>
              </div>
              <p className="text-gray-200 text-xs leading-relaxed">
                {t("partnershipsLanding.videos.description")}
              </p>
            </div>
            <a
              href={OFFICIAL_YOUTUBE_CHANNEL_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="w-full py-2.5 px-3 rounded-xl bg-white/15 text-white font-semibold text-xs flex items-center justify-center gap-1.5 active:scale-[0.98] transition-transform"
            >
              <span>{t("partnershipsLanding.videos.cta")}</span>
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
          </div>
        </div>
      </section>

      {/* Consultation & Disclosures */}
      <footer data-walkthrough-target="business-consultation" className="rounded-2xl bg-orange-500/10 border border-orange-500/25 p-5 text-center space-y-3">
        <p className="text-white text-sm font-semibold">
          {t("partnershipsLanding.consultation.prompt")}
        </p>
        <a
          href={CONSULTATION_FORM_URL}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center justify-center gap-2 bg-orange-600 text-white rounded-xl px-5 py-2.5 font-semibold text-sm active:scale-[0.97] transition-transform"
        >
          <span>{t("partnershipsLanding.consultation.cta")}</span>
          <ExternalLink className="h-3.5 w-3.5" />
        </a>
        <p className="text-gray-300 text-xs leading-relaxed max-w-md mx-auto">
          {t("partnershipsLanding.consultation.disclosure")}
        </p>

        {!isAuth && (
          <div className="pt-2 border-t border-white/10">
            <button
              type="button"
              onClick={() => setLocation(routes.signIn)}
              className="text-orange-300 text-xs font-medium underline underline-offset-2"
            >
              {t("partnershipsLanding.footer.signIn")}
            </button>
          </div>
        )}
      </footer>
    </div>
  );
}
