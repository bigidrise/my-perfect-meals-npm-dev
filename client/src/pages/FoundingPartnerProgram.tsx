import { WalkthroughPageButton } from "@/components/walkthrough/WalkthroughControls";
import { useLocation } from "wouter";
import { buildAuthUrl } from "@/lib/safeReturnTo";
import { useTranslation } from "react-i18next";
import {
  ArrowLeft,
  Users,
  Building2,
  Handshake,
  CheckCircle2,
  ArrowRight,
  GraduationCap,
} from "lucide-react";

import { APPLICATION_URL } from "@/lib/partnershipApplication";

export default function FoundingPartnerProgram() {
  const [location, setLocation] = useLocation();
  const { t } = useTranslation();
  const isPublic = location.startsWith("/partners");
  const backPath = isPublic
    ? "/partners"
    : "/business-center/partners";

  const tr = (key: string) => t(`foundingPartnerProgram.${key}`);

  const partnerships = [
    {
      icon: Users,
      title: "standardTitle",
      walkthroughTarget: "founding-standard",
      price: "standardPrice",
      description: "standardDescription",
      commission: "standardCommission",
      actionLabel: "standardCta",
      route: isPublic
        ? buildAuthUrl({ mode: "signup", returnTo: "/business-center/affiliate" })
        : "/business-center/affiliate",
    },
    {
      icon: Building2,
      title: "businessTitle",
      walkthroughTarget: "founding-business",
      price: "businessPrice",
      description: "businessDescription",
      commission: "businessCommission",
      requirement: "approval",
      actionLabel: "businessCta",
      route: isPublic
        ? "/partners/founding-business"
        : "/business-center/founding-business",
      application: true,
    },
    {
      icon: Handshake,
      title: "whiteLabelTitle",
      walkthroughTarget: "founding-white-label",
      price: "customPrice",
      description: "whiteLabelDescription",
      actionLabel: "whiteLabelCta",
      route: isPublic ? "/partners/white-label" : "/business-center/white-label",
    },
  ];

  return (
    <main className="min-h-screen bg-gradient-to-b from-black via-orange-950/30 to-black text-white">
      <div className="mx-auto max-w-5xl px-4 py-6 pb-24 space-y-10">

        <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => setLocation(backPath)}
          className="flex items-center gap-2 text-orange-300 hover:text-orange-200 min-h-11"
        >
          <ArrowLeft className="w-5 h-5" />
          {tr("back")}
        </button>
          {!isPublic && <WalkthroughPageButton />}
        </div>

        <header className="text-center space-y-4 py-6">
          <Handshake className="w-12 h-12 text-orange-400 mx-auto" />
          <h1 className="text-3xl md:text-5xl font-bold">
            {tr("title")}
          </h1>
          <p className="text-xl font-semibold text-orange-300">
            {tr("subtitle")}
          </p>
          <p className="text-base text-white max-w-2xl mx-auto">
            {tr("intro")}
          </p>
        </header>

        <section className="space-y-5">
          <h2 className="text-2xl font-bold">
            {tr("choose")}
          </h2>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            {partnerships.map((partner) => (
              <article
                key={partner.title}
                data-walkthrough-target={partner.walkthroughTarget}
                className="rounded-2xl border border-orange-500/30 bg-black/40 p-5 flex flex-col gap-4"
              >
                <partner.icon className="w-8 h-8 text-orange-400" />

                <h3 className="text-xl font-bold">
                  {tr(partner.title)}
                </h3>

                <p className="text-2xl font-bold text-orange-300">
                  {tr(partner.price)}
                </p>

                <p className="text-white leading-relaxed">
                  {tr(partner.description)}
                </p>

                {partner.commission && (
                  <p className="rounded-xl bg-orange-500/10 border border-orange-500/20 p-3 font-semibold text-orange-200">
                    {tr(partner.commission)}
                  </p>
                )}

                {partner.requirement && (
                  <p className="text-sm text-white">
                    {tr(partner.requirement)}
                  </p>
                )}

                <div className="mt-auto pt-2 space-y-2">
                  {partner.route && (
                    <button
                      type="button"
                      onClick={() => setLocation(partner.route!)}
                      className="w-full flex items-center justify-center gap-2 bg-orange-600 hover:bg-orange-500 rounded-xl px-4 py-3.5 font-semibold text-white text-sm"
                    >
                      {tr(partner.actionLabel)}
                      <ArrowRight className="w-4 h-4 shrink-0" />
                    </button>
                  )}

                  {partner.application && (
                    <a
                      href={APPLICATION_URL}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={`w-full flex items-center justify-center gap-2 rounded-xl px-4 py-3.5 font-semibold text-sm ${
                        partner.route
                          ? "border border-orange-500/40 text-orange-200"
                          : "bg-orange-600 text-white"
                      }`}
                    >
                      {tr("apply")}
                      <ArrowRight className="w-4 h-4 shrink-0" />
                    </a>
                  )}
                </div>
              </article>
            ))}
          </div>
        </section>

        <section data-walkthrough-target="founding-benefits" className="rounded-2xl border border-white/15 bg-white/5 p-5 space-y-5">
          <h2 className="text-2xl font-bold">
            {tr("benefitsTitle")}
          </h2>

          {["benefit1", "benefit2", "benefit3", "benefit4"].map((key) => (
            <div key={key} className="flex items-start gap-3">
              <CheckCircle2 className="w-5 h-5 text-orange-400 shrink-0 mt-0.5" />
              <p className="text-white">{tr(key)}</p>
            </div>
          ))}
        </section>

        <section className="rounded-2xl border border-white/15 bg-white/5 p-5">
          <details>
            <summary className="text-lg font-bold cursor-pointer text-white">
              {tr("startTitle")}
            </summary>
            <div className="pt-4 space-y-4">
              <p className="text-sm text-white leading-relaxed">
                {tr("applicationNote")}
              </p>
          {["step1", "step2", "step3", "step4"].map((key, index) => (
            <div key={key} className="flex items-center gap-4">
              <span className="w-10 h-10 rounded-full bg-orange-600 flex items-center justify-center font-bold shrink-0">
                {index + 1}
              </span>
              <p className="text-white">{tr(key)}</p>
            </div>
          ))}
            </div>
          </details>
        </section>

        <section className="rounded-2xl border border-orange-500/30 bg-orange-500/10 p-5 space-y-4 text-center">
            <button
              type="button"
              onClick={() => setLocation(isPublic ? "/academy" : "/business-center/academy")}
              className="flex items-center justify-center gap-2 w-full rounded-xl border border-orange-500/40 px-5 py-4 text-orange-200 font-semibold"
            >
              <GraduationCap className="w-5 h-5 shrink-0" />
              {tr("academy")}
            </button>

          <p className="text-sm text-white leading-relaxed">
            {tr("disclosure")}
          </p>
        </section>

      </div>
    </main>
  );
}
