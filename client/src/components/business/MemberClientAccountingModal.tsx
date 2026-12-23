import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { localizeBusinessApiError } from "@/lib/businessApiErrors";
import { X, Users, ShieldCheck, ShieldAlert, HelpCircle, Building2, Loader2 } from "lucide-react";
import { getAuthHeaders } from "@/lib/auth";
import { apiUrl } from "@/lib/resolveApiBase";

interface MemberClientData {
  member: {
    id: string;
    name: string;
    email: string;
    role: string;
    seatStatus: string;
  };
  policy: "org_only" | "allowed_with_disclosure" | "allowed";
  organizationClients: {
    count: number;
    clients: { name: string; assignmentStatus: string; relationshipStatus: string }[];
  };
  personalClients: {
    count: number;
    identitiesVisible: boolean;
  };
  unknownClientCount: number;
  compliance: "compliant" | "unknown" | "violation";
}

const POLICY_KEYS: Readonly<Record<string, string>> = {
  org_only: "orgOnly",
  allowed_with_disclosure: "withDisclosure",
  allowed: "free",
};

const ROLE_KEYS = [
  "coach", "trainer", "physician", "staff", "admin",
  "owner", "nurse", "provider", "member", "billing_admin",
];

const STATUS_KEYS = [
  "active", "inactive", "pending", "expired", "accepted", "cancelled",
];

const ASSIGNMENT_KEYS = [
  "assigned", "unassigned", "active", "inactive", "pending",
];

interface Props {
  memberId: string;
  onClose: () => void;
}

export default function MemberClientAccountingModal({ memberId, onClose }: Props) {
  const { t } = useTranslation();

  const localizedRole = (role: string) =>
    t(`businessDashboard.roles.${ROLE_KEYS.includes(role) ? role : "unknown"}`);

  const localizedStatus = (status: string) =>
    t(`businessDashboard.statuses.${STATUS_KEYS.includes(status) ? status : "unknown"}`);

  const localizedAssignment = (status: string) =>
    t(`memberClientAccounting.assignmentStatuses.${ASSIGNMENT_KEYS.includes(status) ? status : "unknown"}`);

  const [result, setResult] = useState<{
    memberId: string;
    data: MemberClientData | null;
    error: { payload: unknown } | null;
    loading: boolean;
  } | null>(null);

  const currentResult = result?.memberId === memberId ? result : null;
  const data = currentResult?.data ?? null;
  const error = currentResult?.error ?? null;
  const loading = currentResult?.loading ?? true;

  useEffect(() => {
    const controller = new AbortController();
    let active = true;

    setResult({
      memberId,
      data: null,
      error: null,
      loading: true,
    });

    const load = async () => {
      try {
        const res = await fetch(apiUrl(`/api/business/members/${memberId}/clients`), {
          headers: getAuthHeaders(),
          credentials: "include",
          signal: controller.signal,
        });

        if (!res.ok) {
          const j = await res.json().catch(() => ({}));
          throw j;
        }

        const payload: MemberClientData = await res.json();

        if (!active || controller.signal.aborted) return;

        if (payload?.member?.id !== memberId) {
          throw {};
        }

        setResult({
          memberId,
          data: payload,
          error: null,
          loading: false,
        });
      } catch (e: unknown) {
        if (!active || controller.signal.aborted) return;

        setResult({
          memberId,
          data: null,
          error: { payload: e },
          loading: false,
        });
      }
    };

    void load();

    return () => {
      active = false;
      controller.abort();
    };
  }, [memberId]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center"
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div className="absolute inset-0 bg-black/70 backdrop-blur-sm" onClick={onClose} />
      <div className="relative w-full sm:max-w-md mx-auto bg-gradient-to-b from-zinc-900 to-black border border-white/10 rounded-t-2xl sm:rounded-2xl shadow-2xl max-h-[90vh] overflow-y-auto">

        {/* Header */}
        <div className="sticky top-0 z-10 bg-zinc-900/95 backdrop-blur-sm border-b border-white/10 px-4 py-4 flex items-center justify-between rounded-t-2xl sm:rounded-t-2xl">
          <div className="flex items-center gap-2">
            <Users className="w-4 h-4 text-orange-400" />
            <span className="text-white font-semibold text-sm">{t("memberClientAccounting.title")}</span>
          </div>
          <button
            type="button"
            aria-label={t("common.close")}
            onClick={onClose}
            className="p-1.5 rounded-lg bg-white/10 text-white/85 hover:text-white transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-4">

          {loading && (
            <div role="status" aria-label={t("common.loading")} className="flex items-center justify-center py-12">
              <Loader2 className="w-6 h-6 text-orange-400 animate-spin" />
            </div>
          )}

          {error && (
            <div role="alert" className="bg-red-900/30 border border-red-500/40 rounded-xl p-4 text-red-300 text-sm text-center">
              {localizeBusinessApiError(error.payload, t, "memberAccounting")}
            </div>
          )}

          {!loading && !error && data && (
            <>
              {/* Member identity */}
              <div className="bg-white/5 border border-white/10 rounded-xl p-4">
                <p className="text-white font-semibold text-base">{data.member.name}</p>
                <p className="text-white/85 text-xs mt-0.5">{data.member.email}</p>
                <div className="flex flex-wrap items-center gap-2 mt-2">
                  <span className="text-xs px-2 py-0.5 bg-blue-600/30 text-blue-300 border border-blue-500/30 rounded-full capitalize">
                    {localizedRole(data.member.role)}
                  </span>
                  <span className="text-xs px-2 py-0.5 bg-emerald-600/30 text-emerald-300 border border-emerald-500/30 rounded-full capitalize">
                    {localizedStatus(data.member.seatStatus)}
                  </span>
                </div>
              </div>

              {/* Policy */}
              <div className="bg-white/5 border border-white/10 rounded-xl p-4">
                <p className="text-white/85 text-xs uppercase tracking-wide font-semibold mb-1">{t("memberClientAccounting.policyTitle")}</p>
                <p className="text-orange-300 text-sm font-medium">{Object.prototype.hasOwnProperty.call(POLICY_KEYS, data.policy)
                    ? t(`businessDashboard.policies.${POLICY_KEYS[data.policy]}`)
                    : t("memberClientAccounting.unknownPolicy")}</p>
                <p className="text-white/85 text-xs mt-1 leading-relaxed">{Object.prototype.hasOwnProperty.call(POLICY_KEYS, data.policy)
                    ? t(`businessDashboard.policies.${POLICY_KEYS[data.policy]}Desc`)
                    : t("memberClientAccounting.unknownPolicyDescription")}</p>
              </div>

              {/* Client counts — ownership stamping not yet implemented */}
              <div className="bg-white/5 border border-white/10 rounded-xl p-4">
                <div className="flex items-center gap-2 mb-1.5">
                  <Users className="w-4 h-4 text-white/75" />
                  <p className="text-white/85 text-xs uppercase tracking-wide font-semibold">{t("memberClientAccounting.clientCount")}</p>
                </div>
                <p className="text-white/85 text-sm leading-relaxed">
                  {t("memberClientAccounting.classificationNotice")}
                </p>
                {data.unknownClientCount > 0 && (
                  <p className="text-white/80 text-xs mt-2 leading-relaxed">
                    {t("memberClientAccounting.unclassified", { count: data.unknownClientCount })}
                    <span className="block mt-1">{t("memberClientAccounting.countNotice")}</span>
                  </p>
                )}
              </div>

              {/* Compliance */}
              <div className={`flex items-start gap-3 rounded-xl p-3 border ${
                data.compliance === "compliant"
                  ? "bg-emerald-900/20 border-emerald-500/30"
                  : data.compliance === "violation"
                  ? "bg-red-900/20 border-red-500/30"
                  : "bg-zinc-800/60 border-zinc-700/50"
              }`}>
                {data.compliance === "compliant" ? (
                  <ShieldCheck className="w-4 h-4 text-emerald-400 flex-shrink-0 mt-0.5" />
                ) : data.compliance === "violation" ? (
                  <ShieldAlert className="w-4 h-4 text-red-400 flex-shrink-0 mt-0.5" />
                ) : (
                  <HelpCircle className="w-4 h-4 text-zinc-400 flex-shrink-0 mt-0.5" />
                )}
                <div>
                  <p className={`text-sm font-medium ${
                    data.compliance === "compliant" ? "text-emerald-300"
                    : data.compliance === "violation" ? "text-red-300"
                    : "text-zinc-300"
                  }`}>
                    {t(`memberClientAccounting.compliance.${
                      data.compliance === "compliant" ? "compliant"
                        : data.compliance === "violation" ? "violation" : "unknown"
                    }`)}
                  </p>
                  <p className="text-white/80 text-xs mt-0.5 leading-relaxed">
                    {t(`memberClientAccounting.compliance.${
                      data.compliance === "compliant" ? "compliantDescription"
                        : data.compliance === "violation" ? "violationDescription" : "unknownDescription"
                    }`)}
                  </p>
                </div>
              </div>

              {/* Org clients section */}
              <div>
                <p className="text-white/85 text-xs uppercase tracking-wide font-semibold mb-2 px-1">
                  {t("memberClientAccounting.organizationClients.title")}
                </p>
                {data.organizationClients.clients.length > 0 ? (
                  <div className="space-y-2">
                    {data.organizationClients.clients.map((c, i) => (
                      <div key={i} className="bg-white/5 border border-white/10 rounded-xl p-3 flex items-center justify-between">
                        <p className="text-white text-sm">{c.name}</p>
                        <span className="text-xs px-2 py-0.5 bg-orange-600/20 text-orange-300 border border-orange-500/20 rounded-full capitalize">
                          {localizedAssignment(c.assignmentStatus)}
                        </span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="bg-white/5 border border-white/10 rounded-xl p-5 text-center">
                    <Building2 className="w-6 h-6 text-white/50 mx-auto mb-2" />
                    <p className="text-white/85 text-sm">{t("memberClientAccounting.organizationClients.empty")}</p>
                    <p className="text-white/75 text-xs mt-1 leading-relaxed">
                      {t("memberClientAccounting.organizationClients.description")}
                    </p>
                  </div>
                )}
              </div>

              {/* Personal clients section */}
              {(data.policy === "allowed_with_disclosure" ||
                  data.policy === "allowed") && (
                <div>
                  <p className="text-white/85 text-xs uppercase tracking-wide font-semibold mb-2 px-1">
                    {t("memberClientAccounting.personalClients.title")}
                  </p>
                  <div className="bg-white/5 border border-white/10 rounded-xl p-4">
                    {data.policy === "allowed_with_disclosure" ? (
                      <>
                        <p className="text-white text-sm font-medium">
                          {data.personalClients.count > 0
                            ? t("memberClientAccounting.personalClients.count", { count: data.personalClients.count })
                            : t("memberClientAccounting.personalClients.countUnavailable")}
                        </p>
                        <p className="text-white/80 text-xs mt-1 leading-relaxed">
                          {t("memberClientAccounting.personalClients.disclosure")}
                        </p>
                      </>
                    ) : (
                      <>
                        <p className="text-white/85 text-sm">
                          {t("memberClientAccounting.personalClients.allowed")}
                        </p>
                      </>
                    )}
                  </div>
                </div>
              )}

              {data.policy === "org_only" && (
                <div>
                  <p className="text-white/85 text-xs uppercase tracking-wide font-semibold mb-2 px-1">
                    {t("memberClientAccounting.personalClients.title")}
                  </p>
                  <div className="bg-zinc-900/60 border border-zinc-700 rounded-xl p-4">
                    <p className="text-white/85 text-sm">
                      {t("memberClientAccounting.personalClients.restricted")}
                    </p>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
