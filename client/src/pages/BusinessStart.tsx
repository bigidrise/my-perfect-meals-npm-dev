import { BackNavigationLabel } from "@/components/navigation/BackNavigationLabel";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useLocation, useSearch } from "wouter";
import {
  ArrowLeft,
  ArrowRight,
  Building2,
  CheckCircle2,
  ShieldCheck,
  UserPlus,
  Users,
} from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { usePageTitle } from "@/contexts/PageTitleContext";
import MobileHeaderGuard from "@/components/layout/MobileHeaderGuard";
import { getAuthHeaders } from "@/lib/auth";
import { buildAuthUrl } from "@/lib/safeReturnTo";

type OrganizationState = {
  exists: boolean;
  status: string | null;
  name: string | null;
  callerRole?: string;
};

const journey = [
  { id: "setup", icon: Building2 },
  { id: "pilot", icon: CheckCircle2 },
  { id: "invite", icon: UserPlus },
  { id: "existing", icon: Users },
  { id: "new", icon: ShieldCheck },
  { id: "connected", icon: CheckCircle2 },
] as const;

export default function BusinessStart() {
  const { t } = useTranslation();
  const headerTitle = t("routeTitles.businessPilot", { defaultValue: "Business Pilot" });
  usePageTitle(headerTitle);
  const [, setLocation] = useLocation();
  const search = useSearch();
  const { user, loading } = useAuth();
  const userId = user?.id;
  const [statusResult, setStatusResult] = useState<{
    userId: string;
    organization: OrganizationState | null;
    failed: boolean;
  } | null>(null);
  const [attempt, setAttempt] = useState(0);

  const currentResult =
    userId && statusResult?.userId === userId
      ? statusResult
      : null;

  const organization = currentResult?.organization ?? null;
  const checking = Boolean(userId && !currentResult);
  const statusFailed = currentResult?.failed === true;

  useEffect(() => {
    setStatusResult(null);
    if (!userId) return;

    let cancelled = false;
    const controller = new AbortController();

    fetch("/api/business/check-status", {
      headers: getAuthHeaders() as HeadersInit,
      credentials: "include",
      cache: "no-store",
      signal: controller.signal,
    })
      .then(async response => {
        if (!response.ok) throw new Error("STATUS_UNAVAILABLE");

        const data = await response.json();

        if (
          !data ||
          typeof data.exists !== "boolean" ||
          !(data.status === null || typeof data.status === "string") ||
          !(data.name === null || typeof data.name === "string") ||
          (data.exists && !data.status)
        ) {
          throw new Error("STATUS_UNAVAILABLE");
        }

        return data as OrganizationState;
      })
      .then(data => {
        if (!cancelled && !controller.signal.aborted) {
          setStatusResult({
            userId,
            organization: data,
            failed: false,
          });
        }
      })
      .catch(() => {
        if (!cancelled && !controller.signal.aborted) {
          setStatusResult({
            userId,
            organization: null,
            failed: true,
          });
        }
      });

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [userId, attempt]);

  function retryStatus() {
    setStatusResult(null);
    setAttempt(value => value + 1);
  }

  const params = new URLSearchParams(search);
  const source = params.get("source") || params.get("ref") || null;
  const isActive = organization?.exists && organization.status === "active";
  const isIncomplete = organization?.exists && !isActive;

  function handlePrimaryAction() {
    if (loading || checking || statusFailed) return;
    if (user && !organization) return;

    if (isActive) {
      setLocation("/business-dashboard");
      return;
    }
    if (user) {
      setLocation("/business/setup");
      return;
    }

    const target = new URLSearchParams({ role: "business", mode: "signup" });
    if (source) target.set("source", source);
    setLocation(`/auth?${target.toString()}`);
  }

  const actionLabel = isActive
    ? t("businessStart.openDashboard")
    : isIncomplete
      ? t("businessStart.completeSetup")
      : user
        ? t("businessStart.startOrganization")
        : t("businessSuiteGate.createAccount");

  return (
    <div className="min-h-screen bg-gradient-to-br from-neutral-950 via-black to-blue-950/30 text-white">
      <header
        className="flex items-center justify-between gap-3 px-4 sm:px-6 py-4 border-b border-white/10"
        style={{ paddingTop: "calc(env(safe-area-inset-top, 0px) + 1rem)" }}
      >
        <div className="flex min-w-0 items-center gap-3">
          <button
            type="button"
            disabled={loading}
            onClick={() => setLocation(user ? "/business-center/partners" : "/")}
            className="inline-flex shrink-0 items-center gap-2 rounded-xl border border-white/15 bg-transparent px-4 py-2.5 text-sm font-semibold text-white active:scale-[0.98] disabled:opacity-60"
          >
            <ArrowLeft className="w-4 h-4" aria-hidden="true" />
            {user ? t("businessNavigation.suite") : <BackNavigationLabel />}
          </button>
          <MobileHeaderGuard>
            <span className="truncate text-base font-bold text-white">{headerTitle}</span>
          </MobileHeaderGuard>
        </div>
        {!loading && !user && (
          <button
            onClick={() => setLocation(buildAuthUrl({ mode: "login", returnTo: "/business/setup" }))}
            className="text-sm text-white/70 hover:text-white"
          >
            {t("businessSuiteGate.signIn")}
          </button>
        )}
      </header>

      <main className="max-w-3xl mx-auto px-4 sm:px-6 py-10 sm:py-14">
        <section className="text-center">
          <p className="text-sm font-semibold uppercase tracking-[0.18em] text-blue-300 mb-3">
            {t("businessStart.eyebrow")}
          </p>
          <h1 className="text-4xl sm:text-5xl font-extrabold tracking-tight">{t("businessStart.title")}</h1>
          <p className="mt-5 text-base sm:text-lg leading-relaxed text-white max-w-2xl mx-auto">
            {t("businessStart.description")}
          </p>
          {organization?.name && (
            <p className="mt-4 text-sm text-blue-200">
              {isActive ? t("businessStart.organizationActive") : t("businessStart.setupIncomplete")}: <strong>{organization.name}</strong>
            </p>
          )}
        </section>

        <section className="mt-10 rounded-2xl border border-white/10 bg-white/[0.04] p-5 sm:p-7">
          <h2 className="text-sm font-semibold uppercase tracking-[0.16em] text-white/80">{t("businessStart.howItWorks")}</h2>
          <div className="mt-5 grid gap-4 sm:grid-cols-2">
            {journey.map((item, index) => {
              const Icon = item.icon;
              return (
                <div key={item.id} className="flex gap-3 rounded-xl border border-white/10 bg-black/20 p-4">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-blue-500/15 text-blue-300">
                    <Icon aria-hidden="true" className="h-4 w-4" />
                  </div>
                  <div className="min-w-0 break-words">
                    <p className="font-semibold text-sm">{index + 1}. {t(`businessStart.journey.${item.id}.title`)}</p>
                    <p className="mt-1 text-sm leading-relaxed text-white">{t(`businessStart.journey.${item.id}.description`)}</p>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        <div className="mt-8 text-center">
          {statusFailed && (
            <div
              role="alert"
              className="mb-4 rounded-xl border border-orange-500/40 bg-orange-950/30 p-4 text-sm leading-relaxed text-orange-100"
            >
              <p>{t("businessStart.statusUnavailable")}</p>
              <button
                type="button"
                onClick={retryStatus}
                className="mt-3 rounded-lg border border-orange-400/60 px-4 py-2 font-semibold text-orange-100 hover:bg-orange-500/20"
              >
                {t("common.tryAgain")}
              </button>
            </div>
          )}
          <button
            onClick={handlePrimaryAction}
            disabled={loading || checking || statusFailed || Boolean(user && !organization)}
            className="inline-flex w-full sm:w-auto items-center justify-center gap-2 rounded-xl bg-blue-600 px-7 py-4 font-bold hover:bg-blue-500 disabled:cursor-wait disabled:opacity-60"
            data-testid="business-suite-primary-action"
          >
            {loading || checking
              ? t("businessStart.checkingStatus")
              : actionLabel}
            {!loading && !checking && !statusFailed && <ArrowRight aria-hidden="true" className="h-5 w-5 shrink-0" />}
          </button>
          <p className="mt-3 text-sm text-white">
            {t("businessStart.footer")}
          </p>
        </div>
      </main>
    </div>
  );
}