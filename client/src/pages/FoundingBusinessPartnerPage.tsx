import { useLocation } from "wouter";
import { useTranslation } from "react-i18next";
import { ArrowLeft, ArrowRight, CheckCircle2, GraduationCap } from "lucide-react";
import { PartnerEarningsCalculator } from "@/components/business/PartnerEarningsCalculator";
import { APPLICATION_URL } from "@/lib/partnershipApplication";

export default function FoundingBusinessPartnerPage() {
  const [location, setLocation] = useLocation();
  const { t } = useTranslation();
  const isPublic = location.startsWith("/partners");
  const tr = (key: string) => t(`foundingBusinessOverview.${key}`);

  return (
    <main className="min-h-screen bg-gradient-to-b from-black via-orange-950/30 to-black text-white">
      <div className="mx-auto max-w-2xl px-4 py-6 pb-24 space-y-6">
        <button
          type="button"
          onClick={() => setLocation(isPublic ? "/partners/founding" : "/business-center/founding-partner")}
          className="flex min-h-11 items-center gap-2 text-sm font-semibold text-orange-300"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          {t("foundingPartnerProgram.back")}
        </button>

        <header className="text-center space-y-3 py-3">
          <h1 className="text-3xl font-bold">
            {tr("title")}
          </h1>
          <p className="text-base text-white leading-relaxed">
            {tr("intro")}
          </p>
        </header>

        <section className="rounded-2xl bg-black/55 border border-orange-500/30 p-5 space-y-4">
          <h2 className="text-lg font-bold">{tr("commissionTitle")}</h2>

          <div className="grid grid-cols-2 gap-3">
            <div className="rounded-xl bg-orange-600/30 border border-orange-500/40 p-4 text-center">
              <p className="text-3xl font-bold text-orange-300">50%</p>
              <p className="text-sm">{tr("youEarn")}</p>
            </div>
            <div className="rounded-xl bg-white/10 border border-white/15 p-4 text-center">
              <p className="text-3xl font-bold">50%</p>
              <p className="text-sm">My Perfect Meals</p>
            </div>
          </div>

          <p className="font-semibold text-orange-300">
            {t("foundingPartnerProgram.businessCommission")}
          </p>
          <p className="text-sm text-white leading-relaxed">
            {tr("commissionNote")}
          </p>
        </section>

        <PartnerEarningsCalculator program="founding" />

        <section className="rounded-2xl bg-black/55 border border-white/15 p-5 space-y-3">
          <h2 className="text-lg font-bold">{tr("included")}</h2>
          {["benefit1", "benefit2", "benefit3", "benefit4"].map(key => (
            <div key={key} className="flex items-start gap-3">
              <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
              <p className="text-sm text-white">{tr(key)}</p>
            </div>
          ))}
        </section>

        <section className="rounded-2xl bg-black/55 border border-white/15 p-5 space-y-3">
          <h2 className="text-lg font-bold">{tr("stepsTitle")}</h2>
          {["step1", "step2", "step3", "step4"].map((key, index) => (
            <div key={key} className="flex items-start gap-3">
              <span className="w-7 h-7 rounded-full bg-orange-600 flex items-center justify-center font-bold shrink-0">
                {index + 1}
              </span>
              <p className="text-sm text-white pt-1">{tr(key)}</p>
            </div>
          ))}
        </section>

        <section className="rounded-2xl border border-orange-500/30 bg-black/55 p-5 space-y-4">
          <h2 className="text-xl font-bold">{tr("subscription")}</h2>
          <p className="text-3xl font-bold text-orange-300">
            {t("foundingPartnerProgram.businessPrice")}
          </p>
          <p className="text-sm leading-relaxed">{tr("subscriptionNote")}</p>

          <button
            type="button"
            onClick={() => setLocation("/business/start")}
            className="flex w-full justify-center items-center gap-2 rounded-xl bg-orange-600 hover:bg-orange-500 px-4 py-4 font-bold"
          >
            {tr("startBusiness")}
            <ArrowRight className="h-5 w-5 shrink-0" />
          </button>

          <a
            href={APPLICATION_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="flex w-full justify-center items-center gap-2 rounded-xl border border-orange-500/40 px-4 py-4 font-semibold text-orange-200"
          >
            {t("foundingPartnerProgram.apply")}
            <ArrowRight className="h-5 w-5 shrink-0" />
          </a>

          <button
            type="button"
            onClick={() => setLocation(isPublic ? "/academy" : "/business-center/academy")}
            className="flex w-full justify-center items-center gap-2 py-3 text-orange-200 text-sm font-semibold"
          >
            <GraduationCap className="h-5 w-5 shrink-0" />
            {t("foundingPartnerProgram.academy")}
          </button>

          <p className="text-sm leading-relaxed text-white">
            {t("foundingPartnerProgram.disclosure")}
          </p>
        </section>
      </div>
    </main>
  );
}
