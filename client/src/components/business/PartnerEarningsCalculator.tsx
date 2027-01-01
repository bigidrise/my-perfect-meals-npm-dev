import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Calculator } from "lucide-react";

export function PartnerEarningsCalculator({
  program = "standard",
}: {
  program?: "standard" | "founding" | "chef";
}) {
  const commissionRate = program === "standard" ? 0.30 : 0.50;
  const commissionMonths = program === "standard" ? 24 : 48;
  const { t, i18n } = useTranslation();
  const [referrals, setReferrals] = useState(program === "chef" ? 5 : 50);
  const [subValue, setSubValue] = useState(program === "chef" ? 19.99 : 29.99);

  const monthly = referrals * subValue * commissionRate;

  const money = (value: number) =>
    new Intl.NumberFormat(i18n.resolvedLanguage || i18n.language || "en-US", {
      style: "currency",
      currency: "USD",
    }).format(value);

  const plans = [
    { name: "Essential", price: 19.99 },
    { name: "Pro", price: 29.99 },
    { name: "Clinical", price: 44.99 },
  ];

  return (
    <section className="rounded-2xl bg-black/55 border border-orange-500/30 p-5 space-y-4">
      <h2 className="text-lg font-bold text-white flex items-center gap-2">
        <Calculator className="h-5 w-5 text-orange-400" />
        {t("affiliateOverview.calculator")}
      </h2>

      <div className="space-y-2">
        <label htmlFor="affiliate-plan" className="text-sm font-semibold text-white">
          {t("affiliateOverview.customerPlan")}
        </label>
        <select
          id="affiliate-plan"
          value={subValue}
          onChange={(e) => setSubValue(Number(e.target.value))}
          className="w-full rounded-xl bg-neutral-900 border border-white/20 px-3 py-3 text-white text-sm"
        >
          {plans.map((plan) => (
            <option key={plan.name} value={plan.price}>
              {plan.name} — {t("affiliateOverview.monthlyPrice", { price: money(plan.price) })}
            </option>
          ))}
        </select>
      </div>

      <div className="space-y-2">
        <div className="flex items-center justify-between gap-3">
          <label htmlFor="affiliate-referrals" className="text-sm font-semibold text-white">
            {t("affiliateOverview.customers")}
          </label>
          <output htmlFor="affiliate-referrals" className="text-2xl font-bold text-orange-400 tabular-nums">
            {referrals}
          </output>
        </div>
        <input
          id="affiliate-referrals"
          type="range"
          min={0}
          max={500}
          step={1}
          value={referrals}
          onChange={(e) => setReferrals(Number(e.target.value))}
          className="w-full h-8 accent-orange-500 cursor-pointer"
        />
        <div className="flex justify-between text-sm text-white">
          <span>0</span>
          <span>500</span>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {[
          { label: "monthly", value: monthly },
          { label: "annual", value: monthly * 12 },
          {
            label: program === "standard" ? "fullTerm" : "foundingFullTerm",
            value: monthly * commissionMonths,
          },
        ].map((item, index) => (
          <div
            key={item.label}
            className={`rounded-xl border border-emerald-500/25 bg-emerald-950/30 p-4 ${index === 2 ? "sm:col-span-2" : ""}`}
          >
            <p className="text-sm text-white">
              {t(`affiliateOverview.${item.label}`)}
            </p>
            <p className="text-2xl font-bold text-emerald-300 tabular-nums break-words">
              {money(item.value)}
            </p>
          </div>
        ))}
      </div>


      {program === "chef" && (
        <div className="rounded-xl border border-orange-500/30 bg-orange-500/10 p-4 space-y-3">
          <div className="flex items-center justify-between gap-3">
            <span className="text-sm text-white">
              {t("chefLaunchOffer.membership")}
            </span>
            <span className="font-bold text-white">{money(44.99)}</span>
          </div>

          <div>
            <p className="text-sm text-white">
              {t("chefLaunchOffer.afterMembership")}
            </p>
            <p className={`text-2xl font-bold tabular-nums ${
              monthly >= 44.99 ? "text-emerald-300" : "text-orange-300"
            }`}>
              {money(monthly - 44.99)}
            </p>
          </div>

          <p className="text-xs text-white/90 leading-relaxed">
            {t("chefLaunchOffer.fiveExample")}
          </p>
        </div>
      )}

      <p className="text-sm text-white leading-relaxed">
        {t("affiliateOverview.estimateNote")}
      </p>
    </section>
  );
}

