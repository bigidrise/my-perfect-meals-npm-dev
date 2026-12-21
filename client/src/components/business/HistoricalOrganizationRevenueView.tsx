import React, { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useLocation } from "wouter";
import { motion } from "framer-motion";
import {
  ArrowLeft,
  AlertTriangle,
  DollarSign,
  FileText,
  Mail,
  Shield,
  Clock,
} from "lucide-react";
import { BC_GRADIENT, BC_HEADER } from "@/components/BusinessCenterShell";
import MobileHeaderGuard from "@/components/layout/MobileHeaderGuard";
import { BackNavigationLabel } from "@/components/navigation/BackNavigationLabel";
import { apiRequest } from "@/lib/queryClient";
import { usePageTitle } from "@/contexts/PageTitleContext";

interface HistoricalCommission {
  id: string;
  amountCents: number;
  currency: string;
  state: string;
  createdAt: string | null;
  paidAt: string | null;
  dueAt: string | null;
}

interface HistoricalPayout {
  id: string;
  amountCents: number;
  currency: string;
  state: string;
  createdAt: string | null;
  paidAt: string | null;
}

interface HistoricalRevenueData {
  businessId: string;
  organizationId: string;
  organizationName: string;
  businessStatus: string;
  commercialEligible: boolean;
  commercialStatusReason: string;
  referralToolsAllowed: false;
  rewardfulAccountLinked: boolean;
  rewardfulState: string | null;
  accountRevoked: boolean;
  agreement: {
    acceptedAt: string | null;
    commissionRate: number | null;
    commissionMonths: number | null;
    campaignName: string | null;
    status: string | null;
  };
  ledger:
    | {
        available: true;
        currency: string;
        totals: {
          earnedCents: number;
          pendingCents: number;
          dueCents: number;
          paidCents: number;
          totalPaidOutCents: number;
        };
        commissions: HistoricalCommission[];
        payouts: HistoricalPayout[];
      }
    | {
        available: false;
        code: string;
        reason: string;
      };
  supportContact: {
    email: string;
    collectsBankingInApp: false;
  };
}

function formatMoney(cents: number, currency: string, locale: string) {
  try {
    return new Intl.NumberFormat(locale, {
      style: "currency",
      currency: currency || "USD",
    }).format(cents / 100);
  } catch {
    return `$${(cents / 100).toFixed(2)}`;
  }
}

function formatDate(iso: string | null, locale: string) {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString(locale, { month: "short", day: "numeric", year: "numeric" });
}

export default function HistoricalOrganizationRevenueView({
  businessId,
  backPath = "/more",
}: {
  businessId: string;
  backPath?: string;
}) {
  const { t, i18n } = useTranslation();
  const locale = i18n.resolvedLanguage || i18n.language || "en";
  const [, setLocation] = useLocation();
  const [data, setData] = useState<HistoricalRevenueData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  usePageTitle(t("historicalRevenue.pageTitle"));

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    apiRequest(
      `/api/affiliate/historical-organizations/${encodeURIComponent(businessId)}/revenue`,
    )
      .then((res: HistoricalRevenueData) => {
        if (!cancelled) setData(res);
      })
      .catch((err: any) => {
        if (!cancelled) {
          setError(
            typeof err?.message === "string" && err.message.trim()
              ? err.message
              : t("historicalRevenue.loadError"),
          );
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [businessId, t]);

  return (
    <div
      className={`min-h-screen ${BC_GRADIENT} text-white pb-24`}
      data-testid="historical-organization-revenue-view"
    >
      <MobileHeaderGuard>
        <header className={BC_HEADER}>
          <div className="max-w-3xl mx-auto flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => setLocation(backPath)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-white/10 border border-white/15 px-3 py-2 text-xs font-semibold text-white hover:bg-white/20 transition"
              data-testid="historical-revenue-back"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              <BackNavigationLabel label={t("historicalRevenue.back")} />
            </button>
            <span className="text-xs font-semibold text-orange-300 uppercase tracking-wider truncate">
              {t("historicalRevenue.badge")}
            </span>
          </div>
        </header>
      </MobileHeaderGuard>

      <main className="max-w-3xl mx-auto px-4 pt-6 space-y-5">
        {loading ? (
          <div className="p-6 rounded-2xl bg-white/5 border border-white/10 text-sm text-gray-200">
            {t("historicalRevenue.loading")}
          </div>
        ) : error || !data ? (
          <div
            className="p-6 rounded-2xl bg-red-950/40 border border-red-500/30 space-y-2"
            role="alert"
            data-testid="historical-revenue-error"
          >
            <div className="flex items-center gap-2 text-red-200 font-semibold text-sm">
              <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{t("historicalRevenue.unavailableTitle")}</span>
            </div>
            <p className="text-sm text-gray-200">{error || t("historicalRevenue.loadError")}</p>
          </div>
        ) : (
          <>
            <motion.section
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              className="p-5 rounded-2xl bg-white/5 border border-white/10 space-y-2"
            >
              <p className="text-[10px] font-bold text-orange-400 uppercase tracking-widest">
                {t("historicalRevenue.sectionLabel")}
              </p>
              <h1 className="text-xl font-bold text-white break-words">
                {data.organizationName}
              </h1>
              <p className="text-sm text-gray-200 leading-relaxed">
                {t("historicalRevenue.readOnlyNotice")}
              </p>
              {data.accountRevoked && (
                <div className="mt-2 rounded-xl bg-amber-500/15 border border-amber-400/30 p-3 text-xs text-amber-100">
                  {t("historicalRevenue.revokedNotice")}
                </div>
              )}
            </motion.section>

            {/* Preserved Agreement Terms */}
            <section
              className="p-5 rounded-2xl bg-white/5 border border-white/10 space-y-3"
              data-testid="historical-agreement-card"
            >
              <div className="flex items-center gap-2">
                <FileText className="h-4 w-4 text-orange-400" aria-hidden="true" />
                <p className="text-[10px] font-bold text-orange-400 uppercase tracking-widest">
                  {t("historicalRevenue.agreementTitle")}
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-sm">
                <div className="rounded-xl bg-black/30 border border-white/10 p-3">
                  <p className="text-xs text-gray-300">{t("historicalRevenue.commissionRate")}</p>
                  <p className="text-base font-bold text-white mt-0.5">
                    {data.agreement.commissionRate != null
                      ? `${data.agreement.commissionRate}%`
                      : t("historicalRevenue.notRecorded")}
                  </p>
                </div>
                <div className="rounded-xl bg-black/30 border border-white/10 p-3">
                  <p className="text-xs text-gray-300">{t("historicalRevenue.commissionDuration")}</p>
                  <p className="text-base font-bold text-white mt-0.5">
                    {data.agreement.commissionMonths != null
                      ? t("historicalRevenue.monthsValue", { count: data.agreement.commissionMonths })
                      : t("historicalRevenue.notRecorded")}
                  </p>
                </div>
                <div className="rounded-xl bg-black/30 border border-white/10 p-3">
                  <p className="text-xs text-gray-300">{t("historicalRevenue.acceptedDate")}</p>
                  <p className="text-base font-bold text-white mt-0.5">
                    {formatDate(data.agreement.acceptedAt, locale)}
                  </p>
                </div>
              </div>
            </section>

            {/* Historical Commissions & Payouts */}
            <section
              className="p-5 rounded-2xl bg-white/5 border border-white/10 space-y-4"
              data-testid="historical-ledger-card"
            >
              <div className="flex items-center gap-2">
                <DollarSign className="h-4 w-4 text-orange-400" aria-hidden="true" />
                <p className="text-[10px] font-bold text-orange-400 uppercase tracking-widest">
                  {t("historicalRevenue.ledgerTitle")}
                </p>
              </div>

              {!data.ledger.available ? (
                <div
                  className="rounded-xl bg-amber-500/15 border border-amber-400/30 p-4 space-y-1.5"
                  role="status"
                  data-testid="historical-ledger-unavailable"
                >
                  <div className="flex items-center gap-2 text-amber-200 font-semibold text-sm">
                    <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>{t("historicalRevenue.ledgerUnavailableTitle")}</span>
                  </div>
                  <p className="text-sm text-gray-200">{data.ledger.reason}</p>
                </div>
              ) : (
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="rounded-xl bg-black/30 border border-white/10 p-3">
                      <p className="text-xs text-gray-300">{t("historicalRevenue.totalEarned")}</p>
                      <p className="text-lg font-bold text-white mt-0.5">
                        {formatMoney(data.ledger.totals.earnedCents, data.ledger.currency, locale)}
                      </p>
                    </div>
                    <div className="rounded-xl bg-black/30 border border-white/10 p-3">
                      <p className="text-xs text-gray-300">{t("historicalRevenue.pendingAndDue")}</p>
                      <p className="text-lg font-bold text-amber-300 mt-0.5">
                        {formatMoney(
                          data.ledger.totals.pendingCents + data.ledger.totals.dueCents,
                          data.ledger.currency,
                          locale,
                        )}
                      </p>
                    </div>
                    <div className="rounded-xl bg-black/30 border border-white/10 p-3">
                      <p className="text-xs text-gray-300">{t("historicalRevenue.totalPaidOut")}</p>
                      <p className="text-lg font-bold text-emerald-300 mt-0.5">
                        {formatMoney(data.ledger.totals.totalPaidOutCents, data.ledger.currency, locale)}
                      </p>
                    </div>
                  </div>

                  {/* Payout History */}
                  <div className="space-y-2">
                    <h2 className="text-xs font-bold text-gray-200 uppercase tracking-wider flex items-center gap-1.5">
                      <Clock className="h-3.5 w-3.5 text-orange-400" aria-hidden="true" />
                      {t("historicalRevenue.payoutHistory")}
                    </h2>
                    {data.ledger.payouts.length === 0 ? (
                      <p className="text-sm text-gray-300">{t("historicalRevenue.noPayouts")}</p>
                    ) : (
                      <ul className="space-y-2">
                        {data.ledger.payouts.map((payout) => (
                          <li
                            key={payout.id}
                            className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-black/30 border border-white/10 px-3.5 py-2.5 text-sm"
                          >
                            <div>
                              <p className="font-semibold text-white">
                                {formatMoney(payout.amountCents, payout.currency, locale)}
                              </p>
                              <p className="text-xs text-gray-300">
                                {formatDate(payout.paidAt || payout.createdAt, locale)}
                              </p>
                            </div>
                            <span className="rounded-full bg-white/10 border border-white/15 px-2.5 py-0.5 text-xs font-semibold text-white uppercase">
                              {payout.state}
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>

                  {/* Commission History */}
                  <div className="space-y-2">
                    <h2 className="text-xs font-bold text-gray-200 uppercase tracking-wider">
                      {t("historicalRevenue.commissionHistory")}
                    </h2>
                    {data.ledger.commissions.length === 0 ? (
                      <p className="text-sm text-gray-300">{t("historicalRevenue.noCommissions")}</p>
                    ) : (
                      <ul className="space-y-2">
                        {data.ledger.commissions.map((commission) => (
                          <li
                            key={commission.id}
                            className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-black/30 border border-white/10 px-3.5 py-2.5 text-sm"
                          >
                            <div>
                              <p className="font-semibold text-white">
                                {formatMoney(commission.amountCents, commission.currency, locale)}
                              </p>
                              <p className="text-xs text-gray-300">
                                {formatDate(commission.createdAt, locale)}
                              </p>
                            </div>
                            <span className="rounded-full bg-white/10 border border-white/15 px-2.5 py-0.5 text-xs font-semibold text-white uppercase">
                              {commission.state}
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </>
              )}
            </section>

            {/* Verified Support Contact for Payout Updates */}
            <section
              className="p-5 rounded-2xl bg-white/5 border border-white/10 space-y-2.5"
              data-testid="historical-support-card"
            >
              <div className="flex items-center gap-2">
                <Shield className="h-4 w-4 text-orange-400" aria-hidden="true" />
                <p className="text-[10px] font-bold text-orange-400 uppercase tracking-widest">
                  {t("historicalRevenue.supportTitle")}
                </p>
              </div>
              <p className="text-sm text-gray-200 leading-relaxed">
                {t("historicalRevenue.supportBody")}
              </p>
              <p className="text-xs text-gray-300">
                {t("historicalRevenue.noBankingInApp")}
              </p>
              <a
                href={`mailto:${data.supportContact.email}?subject=${encodeURIComponent(`Payout Method Support — ${data.organizationName}`)}`}
                className="inline-flex items-center gap-2 rounded-xl bg-orange-600 hover:bg-orange-500 px-4 py-2.5 text-sm font-semibold text-white transition"
                data-testid="historical-support-email-link"
              >
                <Mail className="h-4 w-4" aria-hidden="true" />
                <span>{data.supportContact.email}</span>
              </a>
            </section>
          </>
        )}
      </main>
    </div>
  );
}
