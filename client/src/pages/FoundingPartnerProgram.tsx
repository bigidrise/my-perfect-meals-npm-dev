import { useLocation } from "wouter";
import { useTranslation } from "react-i18next";
import {
  ArrowLeft,
  Users,
  Building2,
  Handshake,
  Star,
  CheckCircle2,
  ArrowRight,
  GraduationCap,
} from "lucide-react";

const APPLICATION_URL = "https://forms.gle/7wAMmDA1vz1wCzzKA";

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
      price: "standardPrice",
      description: "standardDescription",
      commission: "standardCommission",
    },
    {
      icon: Star,
      title: "affiliateTitle",
      price: "affiliateStatus",
      description: "affiliateDescription",
    },
    {
      icon: Building2,
      title: "businessTitle",
      price: "businessPrice",
      description: "businessDescription",
      commission: "businessCommission",
      requirement: "approval",
    },
    {
      icon: Handshake,
      title: "whiteLabelTitle",
      price: "customPrice",
      description: "whiteLabelDescription",
    },
  ];

  return (
    <main className="min-h-screen bg-gradient-to-b from-black via-orange-950/30 to-black text-white">
      <div className="mx-auto max-w-5xl px-4 py-6 pb-24 space-y-10">

        <button
          type="button"
          onClick={() => setLocation(backPath)}
          className="flex items-center gap-2 text-orange-300 hover:text-orange-200 min-h-11"
        >
          <ArrowLeft className="w-5 h-5" />
          {tr("back")}
        </button>

        <header className="text-center space-y-4 py-6">
          <Handshake className="w-12 h-12 text-orange-400 mx-auto" />
          <h1 className="text-3xl md:text-5xl font-bold">
            {tr("title")}
          </h1>
          <p className="text-xl font-semibold text-orange-300">
            {tr("subtitle")}
          </p>
          <p className="text-base text-white/80 max-w-2xl mx-auto">
            {tr("intro")}
          </p>
        </header>

        <section className="space-y-5">
          <h2 className="text-2xl font-bold">
            {tr("choose")}
          </h2>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {partnerships.map((partner) => (
              <article
                key={partner.title}
                className="rounded-2xl border border-orange-500/30 bg-black/40 p-5 space-y-4"
              >
                <partner.icon className="w-8 h-8 text-orange-400" />

                <h3 className="text-xl font-bold">
                  {tr(partner.title)}
                </h3>

                <p className="text-2xl font-bold text-orange-300">
                  {tr(partner.price)}
                </p>

                <p className="text-white/80 leading-relaxed">
                  {tr(partner.description)}
                </p>

                {partner.commission && (
                  <p className="rounded-xl bg-orange-500/10 border border-orange-500/20 p-3 font-semibold text-orange-200">
                    {tr(partner.commission)}
                  </p>
                )}

                {partner.requirement && (
                  <p className="text-sm text-white/80">
                    {tr(partner.requirement)}
                  </p>
                )}
              </article>
            ))}
          </div>
        </section>

        <section className="rounded-2xl border border-white/15 bg-white/5 p-5 space-y-5">
          <h2 className="text-2xl font-bold">
            {tr("benefitsTitle")}
          </h2>

          {["benefit1", "benefit2", "benefit3", "benefit4"].map((key) => (
            <div key={key} className="flex items-start gap-3">
              <CheckCircle2 className="w-5 h-5 text-orange-400 shrink-0 mt-0.5" />
              <p className="text-white/85">{tr(key)}</p>
            </div>
          ))}
        </section>

        <section className="space-y-5">
          <h2 className="text-2xl font-bold">
            {tr("startTitle")}
          </h2>

          {["step1", "step2", "step3", "step4"].map((key, index) => (
            <div key={key} className="flex items-center gap-4">
              <span className="w-10 h-10 rounded-full bg-orange-600 flex items-center justify-center font-bold shrink-0">
                {index + 1}
              </span>
              <p className="text-white/85">{tr(key)}</p>
            </div>
          ))}
        </section>

        <section className="rounded-2xl border border-orange-500/30 bg-orange-500/10 p-6 space-y-4 text-center">
          <a
            href={APPLICATION_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center justify-center gap-2 bg-orange-600 hover:bg-orange-500 rounded-xl px-5 py-4 font-bold text-white"
          >
            {tr("apply")}
            <ArrowRight className="w-5 h-5 shrink-0" />
          </a>

          {!isPublic && (
            <button
              type="button"
              onClick={() => setLocation("/business-center/academy")}
              className="flex items-center justify-center gap-2 w-full rounded-xl border border-orange-500/40 px-5 py-4 text-orange-200 font-semibold"
            >
              <GraduationCap className="w-5 h-5 shrink-0" />
              {tr("academy")}
            </button>
          )}

          <p className="text-sm text-white/70 leading-relaxed">
            {tr("disclosure")}
          </p>
        </section>

      </div>
    </main>
  );
}
