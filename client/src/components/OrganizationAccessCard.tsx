import type { TFunction } from "i18next";
import { localizeBusinessApiError } from "@/lib/businessApiErrors";
import { useTranslation } from "react-i18next";
import { useEffect, useState } from "react";
import { Building2 } from "lucide-react";
import { useLocation } from "wouter";
import type { OrganizationAccessEntry, OrganizationAccessStatus } from "@shared/serviceBilling";
import { GlassCard, GlassCardContent } from "@/components/glass/GlassCard";
import { getAuthHeaders } from "@/lib/auth";
import { apiUrl } from "@/lib/resolveApiBase";
import { Button } from "@/components/ui/button";
import { ConfirmationModal } from "@/components/ui/universal-modal";

export function formatPaidThrough(
  value: string,
  locale?: string,
  t?: TFunction,
): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return t ? t("workspaceAccess.unverifiedDate") : "an unverified date";
  }
  return new Intl.DateTimeFormat(locale, {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "short",
  }).format(date);
}

function getWorkspaceErrorPayload(error: unknown): unknown {
  if (
    typeof error === "object" &&
    error !== null &&
    "workspaceApiError" in error &&
    error.workspaceApiError === true &&
    "payload" in error
  ) {
    return error.payload;
  }

  return null;
}

function organizationCopy(
  entry: OrganizationAccessEntry,
  t: TFunction,
  locale: string,
): string {
  switch (entry.state) {
    case "active":
      return t("organizationAccess.activePaid");
    case "ending":
      return entry.paidThrough &&
        Number.isFinite(new Date(entry.paidThrough).getTime())
        ? t("organizationAccess.ending", {
            date: formatPaidThrough(entry.paidThrough, locale, t),
          })
        : t("organizationAccess.billingDateReview");
    case "expired":
      return t("organizationAccess.expired");
    case "managed_access":
      return entry.accessSource === "pilot"
        ? t("organizationAccess.managedPilot")
        : entry.accessSource === "arrangement"
          ? t("organizationAccess.managedArrangement")
          : t("organizationAccess.managedOrganization");
    case "not_active":
      return t("workspaceAccess.notActive");
    default:
      return t("organizationAccess.billingReview");
  }
}

export function OrganizationAccessCard({
  userId,
  organizationId,
  excludedOrganizationIds,
  hideWhenEmpty = false,
}: {
  userId: string | undefined;
  organizationId?: string;
  excludedOrganizationIds?: readonly string[];
  hideWhenEmpty?: boolean;
}) {
  const { t, i18n } = useTranslation();
  const [, setLocation] = useLocation();
  const locale = (i18n.resolvedLanguage || i18n.language || "en")
    .toLowerCase().startsWith("es") ? "es-US" : "en-US";
  const [status, setStatus] = useState<OrganizationAccessStatus | null>(null);
  const [error, setError] = useState(false);
  const [actionError, setActionError] = useState<{
    context: "organizationRenewal" | "organizationCheckout" | "organizationAttachment";
    payload: unknown;
  } | null>(null);
  const [busyBusinessId, setBusyBusinessId] = useState<string | null>(null);
  const [confirmEnd, setConfirmEnd] = useState<OrganizationAccessEntry | null>(null);
  const [confirmDisconnect, setConfirmDisconnect] = useState<OrganizationAccessEntry | null>(null);
  const [proConsentChecked, setProConsentChecked] = useState(false);
  const [selectedContinuationPlan, setSelectedContinuationPlan] = useState<"mpm_premium" | "mpm_basic" | "free">("mpm_premium");

  function openEndDialog(organization: OrganizationAccessEntry) {
    let initialPlan: "mpm_premium" | "mpm_basic" | "free" = "mpm_premium";
    if (
      organization.proTransitionStatus?.status === "authorized_scheduled" ||
      organization.proTransitionStatus?.status === "pending_authorization"
    ) {
      initialPlan = organization.proTransitionStatus.targetPlanKey === "mpm_basic" ? "mpm_basic" : "mpm_premium";
    }
    setSelectedContinuationPlan(initialPlan);
    setProConsentChecked(false);
    setConfirmEnd(organization);
  }

  async function scheduleProContinuation(
    organization: OrganizationAccessEntry,
    targetPlanKey: "mpm_premium" | "mpm_basic" = selectedContinuationPlan === "mpm_basic" ? "mpm_basic" : "mpm_premium",
  ) {
    if (!organization.businessId || !organization.paidThrough) return;
    const acknowledgedPriceUsd = targetPlanKey === "mpm_basic" ? 19.99 : 29.99;
    setBusyBusinessId(organization.businessId);
    setActionError(null);
    try {
      const response = await fetch(
        apiUrl(`/api/business/workspace/organization-access/${encodeURIComponent(organization.businessId)}/pro-continuation`),
        {
          method: "POST",
          credentials: "include",
          headers: {
            "Content-Type": "application/json",
            ...getAuthHeaders(),
          },
          body: JSON.stringify({
            targetPlanKey,
            explicitConsent: true,
            acknowledgedPriceUsd,
            acknowledgedEffectiveAt: organization.paidThrough,
          }),
        },
      );
      const body = await response.json().catch(() => null);
      if (!response.ok) {
        throw { workspaceApiError: true, payload: body };
      }
      if (body?.transition?.checkoutUrl && typeof body.transition.checkoutUrl === "string") {
        window.location.assign(body.transition.checkoutUrl);
        return;
      }
      const next = await loadStatus();
      setStatus(next);
      setConfirmEnd(null);
      setProConsentChecked(false);
    } catch (err) {
      setActionError({ context: "organizationCheckout", payload: getWorkspaceErrorPayload(err) });
    } finally {
      setBusyBusinessId(null);
    }
  }

  async function withdrawContinuation(organization: OrganizationAccessEntry) {
    if (!organization.businessId) return;
    setBusyBusinessId(organization.businessId);
    setActionError(null);
    try {
      const response = await fetch(
        apiUrl(`/api/business/workspace/organization-access/${encodeURIComponent(organization.businessId)}/continuation/withdraw`),
        {
          method: "POST",
          credentials: "include",
          headers: getAuthHeaders(),
        },
      );
      if (!response.ok) {
        const body = await response.json().catch(() => null);
        throw { workspaceApiError: true, payload: body };
      }
      setStatus(await loadStatus());
    } catch (err) {
      setActionError({ context: "organizationRenewal", payload: getWorkspaceErrorPayload(err) });
    } finally {
      setBusyBusinessId(null);
    }
  }

  async function loadStatus(): Promise<OrganizationAccessStatus> {
    const response = await fetch(apiUrl("/api/business/workspace/organization-access"), {
      credentials: "include",
      cache: "no-store",
      headers: getAuthHeaders(),
    });
    if (!response.ok) throw new Error("Organization access unavailable");
    const body = await response.json();
    if (!Array.isArray(body?.organizationAccess?.organizations)) {
      throw new Error("Invalid Organization access response");
    }
    return body.organizationAccess;
  }

  useEffect(() => {
    let cancelled = false;
    setStatus(null);
    setError(false);
    if (!userId) return () => { cancelled = true; };
    void (async () => {
      try {
        const params = new URLSearchParams(window.location.search);
        const proStatus = params.get("proContinuation");
        const transitionId = params.get("transitionId");
        const sessionId = params.get("session_id");
        if (proStatus === "authorized" && transitionId) {
          await fetch(apiUrl("/api/business/workspace/organization-pro-continuation/reconcile"), {
            method: "POST",
            credentials: "include",
            cache: "no-store",
            headers: { ...getAuthHeaders(), "Content-Type": "application/json" },
            body: JSON.stringify({ transitionId, sessionId }),
          }).catch(() => {});
          params.delete("proContinuation");
          params.delete("transitionId");
          params.delete("session_id");
          const nextSearch = params.toString();
          window.history.replaceState({}, "", `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ""}`);
        }
        const fresh = await loadStatus();
        if (!cancelled) setStatus(fresh);
      } catch {
        if (!cancelled) setError(true);
      }
    })();
    return () => { cancelled = true; };
  }, [userId]);

  async function changeRenewal(entry: OrganizationAccessEntry, action: "end" | "keep") {
    if (busyBusinessId || !entry.businessId || !entry.canManageRenewal) return;
    setBusyBusinessId(entry.businessId);
    setActionError(null);
    setConfirmEnd(null);
    try {
      const response = await fetch(apiUrl(
        `/api/business/workspace/organization-access/${encodeURIComponent(entry.businessId)}/${action}`,
      ), {
        method: "POST",
        credentials: "include",
        cache: "no-store",
        headers: getAuthHeaders(),
      });
      if (!response.ok) {
        const body = await response.json().catch(() => ({}));
        throw { workspaceApiError: true, payload: body };
      }
      setStatus(await loadStatus());
    } catch (err) {
      setActionError({
        context: "organizationRenewal",
        payload: getWorkspaceErrorPayload(err),
      });
      try { setStatus(await loadStatus()); } catch { setError(true); }
    } finally {
      setBusyBusinessId(null);
    }
  }

  async function reconnect(entry: OrganizationAccessEntry) {
    if (busyBusinessId || !entry.businessId || !entry.canReconnect) return;
    setBusyBusinessId(entry.businessId);
    setActionError(null);
    try {
      const response = await fetch(apiUrl("/api/stripe/checkout/business"), {
        method: "POST",
        credentials: "include",
        cache: "no-store",
        headers: { ...getAuthHeaders(), "Content-Type": "application/json" },
        body: JSON.stringify({ businessId: entry.businessId, seats: 1 }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw { workspaceApiError: true, payload: body };
      }
      if (typeof body?.url !== "string") {
        throw new Error("Unverified checkout destination");
      }
      window.location.assign(body.url);
    } catch (err) {
      setActionError({
        context: "organizationCheckout",
        payload: getWorkspaceErrorPayload(err),
      });
      setBusyBusinessId(null);
    }
  }

  async function changeAttachment(entry: OrganizationAccessEntry, action: "disconnect" | "reconnect") {
    if (busyBusinessId || !entry.addonBusinessId ||
        (action === "disconnect" ? !entry.canDisconnectAddon : !entry.canReconnectAddon)) return;
    setBusyBusinessId(entry.addonBusinessId);
    setActionError(null);
    setConfirmDisconnect(null);
    try {
      const response = await fetch(apiUrl(
        `/api/business/workspace/organization-access/${encodeURIComponent(entry.addonBusinessId)}/addon/${action}`,
      ), {
        method: "POST",
        credentials: "include",
        cache: "no-store",
        headers: getAuthHeaders(),
      });
      if (!response.ok) {
        const body = await response.json().catch(() => ({}));
        throw { workspaceApiError: true, payload: body };
      }
      await loadStatus();
      // Re-read the workspace chooser and all location selections from the server.
      window.location.reload();
    } catch (err) {
      setActionError({
        context: "organizationAttachment",
        payload: getWorkspaceErrorPayload(err),
      });
      try { setStatus(await loadStatus()); } catch { setError(true); }
      setBusyBusinessId(null);
    }
  }

  const visibleOrganizations = (status?.organizations ?? []).filter((entry) =>
    (organizationId === undefined || entry.organizationId === organizationId) &&
    (!entry.organizationId || !excludedOrganizationIds?.includes(entry.organizationId)),
  );

  if (hideWhenEmpty && status && !error && visibleOrganizations.length === 0) {
    return null;
  }

  return (
    <>
    <GlassCard className="border border-blue-400/30" data-testid="organization-access-card">
      <GlassCardContent className="space-y-3 p-5">
        {!organizationId && (
          <div className="flex items-center gap-2">
            <Building2 className="h-5 w-5 text-blue-400" aria-hidden="true" />
            <h2 data-walkthrough-target="more-organization-access" className="text-lg font-bold text-white">{t("organizationAccess.title")}</h2>
          </div>
        )}
        {error ? (
          <p className="text-sm text-white/70" role="status">{t("organizationAccess.unavailable")}</p>
        ) : !status ? (
          <p className="text-sm text-white/70" role="status">{t("organizationAccess.checking")}</p>
        ) : visibleOrganizations.length === 0 ? (
          <p className="text-sm text-white/70" role="status">{t("organizationAccess.empty")}</p>
        ) : (
          <ul className="space-y-2">
            {visibleOrganizations.map((organization, index) => (
              <li key={`${organization.name}-${index}`} className="space-y-2 rounded-lg border border-white/10 bg-white/5 p-3">
                <p className="text-sm font-semibold text-white">{organization.name}</p>
                <p className={`text-xs ${organization.canReconnectAddon ? "text-red-200" : "text-white/70"}`}>
                  {organization.canReconnectAddon
                    ? t("organizationAccess.disconnected", {
                        status: organizationCopy(organization, t, locale),
                      })
                    : organizationCopy(organization, t, locale)}
                </p>
                {(organization.canDisconnectAddon || organization.canReconnectAddon) && (
                  <p className="text-xs font-semibold text-white/80">{t("organizationAccess.workspaceConnection")}</p>
                )}
                {organization.canDisconnectAddon && organization.addonBusinessId && (
                  <Button type="button" disabled={busyBusinessId !== null}
                    className="h-11 w-full border border-white/70 bg-black px-5 font-semibold text-white hover:bg-zinc-900 focus-visible:ring-white sm:w-auto"
                    onClick={() => setConfirmDisconnect(organization)}
                    data-testid="disconnect-organization-addon">
                    {t("organizationAccess.disconnect")}
                  </Button>
                )}
                {organization.canReconnectAddon && organization.addonBusinessId && (
                  <Button type="button" disabled={busyBusinessId !== null}
                    className="h-11 w-full border border-white/70 bg-black px-5 font-semibold text-white hover:bg-zinc-900 focus-visible:ring-white sm:w-auto"
                    onClick={() => void changeAttachment(organization, "reconnect")}
                    data-testid="reconnect-organization-addon">
                    {busyBusinessId === organization.addonBusinessId ? t("workspaceAccess.checking") : t("organizationAccess.reconnect")}
                  </Button>
                )}
                {(organization.canManageRenewal || organization.canReconnect) && (
                  <p className="text-xs font-semibold text-white/80">{t("organizationAccess.subscriptionRenewal")}</p>
                )}
                {(organization.state === "active" || organization.state === "ending") && organization.paidThrough && (
                  <div className="rounded-lg border border-white/10 bg-black/30 p-2.5 space-y-1 text-xs" data-testid="organization-billing-status-summary">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-gray-300">{t("organizationAccess.accessStatusLabel")}</span>
                      <span className="font-semibold text-emerald-300">{t("organizationAccess.activePaid")}</span>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-gray-300">{t("organizationAccess.renewalStatusLabel")}</span>
                      <span className={`font-semibold ${organization.state === "ending" ? "text-amber-300" : "text-white"}`}>
                        {organization.state === "ending"
                          ? t("organizationAccess.renewalStatusEnding", {
                              date: formatPaidThrough(organization.paidThrough, locale, t),
                            })
                          : t("organizationAccess.renewalStatusActive")}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-gray-300">{t("organizationAccess.paidThroughLabel")}</span>
                      <span className="font-semibold text-white">
                        {formatPaidThrough(organization.paidThrough, locale, t)}
                      </span>
                    </div>
                    {organization.proTransitionStatus?.status === "authorized_scheduled" && (
                      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/10 pt-1">
                        <span className="text-gray-300">{t("organizationAccess.continuingMembershipLabel")}</span>
                        <span className="font-semibold text-emerald-200">
                          {organization.proTransitionStatus.targetPlanKey === "mpm_basic"
                            ? `${t("organizationAccess.planEssential")} (${t("organizationAccess.planEssentialPrice")})`
                            : `${t("organizationAccess.planPro")} (${t("organizationAccess.planProPrice")})`}
                        </span>
                      </div>
                    )}
                  </div>
                )}
                {organization.canManageRenewal && organization.businessId &&
                  organization.state === "active" && organization.paidThrough && (
                  <Button type="button" disabled={busyBusinessId !== null}
                    className="h-11 w-full border border-red-500 bg-red-700 px-5 font-semibold text-white hover:bg-red-800 active:bg-red-900 focus-visible:ring-red-400 sm:w-auto"
                    onClick={() => openEndDialog(organization)}
                    data-testid="end-organization-access">
                    {t("organizationAccess.end")}
                  </Button>
                )}
                {organization.canManageRenewal && organization.businessId &&
                  organization.state === "ending" && organization.paidThrough && (
                  <Button type="button" disabled={busyBusinessId !== null}
                    className="h-11 w-full border border-green-500 bg-green-700 px-5 font-semibold text-white hover:bg-green-800 active:bg-green-900 focus-visible:ring-green-400 sm:w-auto"
                    onClick={() => void changeRenewal(organization, "keep")}
                    data-testid="keep-organization">
                    {busyBusinessId === organization.businessId ? t("workspaceAccess.checking") : t("organizationAccess.keep")}
                  </Button>
                )}
                {organization.canReconnect && organization.businessId && organization.state === "expired" && (
                  <Button type="button" disabled={busyBusinessId !== null}
                    className="h-11 w-full border border-orange-500 bg-orange-600 px-5 font-semibold text-white hover:bg-orange-700 active:bg-orange-800 focus-visible:ring-orange-400 sm:w-auto"
                    onClick={() => void reconnect(organization)}
                    data-testid="reconnect-organization">
                    {busyBusinessId === organization.businessId ? t("workspaceAccess.checking") : t("organizationAccess.restartSubscription")}
                  </Button>
                )}
                {organization.proTransitionStatus?.status === "pending_authorization" && (
                  <div className="rounded-lg border border-amber-400/35 bg-amber-500/10 p-3 space-y-2" data-testid="pro-transition-pending-banner">
                    <p className="text-xs text-amber-200">
                      {t("organizationAccess.pendingAuthorizationBanner", {
                        plan: organization.proTransitionStatus.targetPlanKey === "mpm_basic"
                          ? t("organizationAccess.planEssential")
                          : t("organizationAccess.planPro"),
                        price: organization.proTransitionStatus.targetPlanKey === "mpm_basic"
                          ? t("organizationAccess.planEssentialPrice")
                          : t("organizationAccess.planProPrice"),
                      })}
                    </p>
                    <div className="flex flex-wrap gap-2">
                      <Button
                        type="button"
                        disabled={busyBusinessId !== null}
                        className="h-9 bg-orange-600 px-3 text-xs font-semibold text-white hover:bg-orange-500"
                        onClick={() => openEndDialog(organization)}
                        data-testid="complete-personal-payment-setup"
                      >
                        {t("organizationAccess.completePersonalSetupButton")}
                      </Button>
                      <Button
                        type="button"
                        disabled={busyBusinessId !== null}
                        className="h-9 border border-white/30 bg-black/70 px-3 text-xs font-semibold text-white hover:bg-zinc-900"
                        onClick={() => void withdrawContinuation(organization)}
                        data-testid="withdraw-pending-continuation-button"
                      >
                        {t("organizationAccess.switchToFreeButton")}
                      </Button>
                    </div>
                  </div>
                )}
                {organization.proTransitionStatus?.status === "authorized_scheduled" && (
                  <div className="rounded-lg border border-emerald-400/30 bg-emerald-500/10 p-3 space-y-2" data-testid="pro-transition-scheduled-banner">
                    <p className="text-xs text-emerald-200">
                      {t("organizationAccess.scheduledTransitionBanner", {
                        plan: organization.proTransitionStatus.targetPlanKey === "mpm_basic"
                          ? t("organizationAccess.planEssential")
                          : t("organizationAccess.planPro"),
                        price: organization.proTransitionStatus.targetPlanKey === "mpm_basic"
                          ? t("organizationAccess.planEssentialPrice")
                          : t("organizationAccess.planProPrice"),
                        date: formatPaidThrough(organization.proTransitionStatus.effectiveAt, locale, t),
                      })}
                    </p>
                    <div className="flex flex-wrap gap-2">
                      <Button
                        type="button"
                        disabled={busyBusinessId !== null}
                        className="h-9 bg-orange-600 px-3 text-xs font-semibold text-white hover:bg-orange-500"
                        onClick={() => openEndDialog(organization)}
                        data-testid="change-continuation-selection"
                      >
                        {t("organizationAccess.changeContinuationButton")}
                      </Button>
                      <Button
                        type="button"
                        disabled={busyBusinessId !== null}
                        className="h-9 border border-white/30 bg-black/70 px-3 text-xs font-semibold text-white hover:bg-zinc-900"
                        onClick={() => void withdrawContinuation(organization)}
                        data-testid="withdraw-continuation-button"
                      >
                        {t("organizationAccess.switchToFreeButton")}
                      </Button>
                    </div>
                  </div>
                )}
                {organization.proTransitionStatus?.status === "payment_failed" && (
                  <div className="rounded-lg border border-red-400/40 bg-red-950/50 p-3 space-y-2" role="alert" data-testid="pro-transition-payment-failed-banner">
                    <p className="text-xs font-semibold text-red-200">
                      {t("organizationAccess.proPaymentFailedTitle")}
                    </p>
                    <p className="text-xs text-gray-200">
                      {t("organizationAccess.proPaymentFailedBody")}
                    </p>
                    <Button
                      type="button"
                      className="h-9 bg-orange-600 px-3 text-xs font-semibold text-white hover:bg-orange-500"
                      onClick={() => setLocation("/pricing")}
                      data-testid="pro-payment-failed-action"
                    >
                      {t("organizationAccess.proPaymentFailedAction")}
                    </Button>
                  </div>
                )}
                {organization.historicalRevenueBusinessId && (
                  <Button
                    type="button"
                    disabled={busyBusinessId !== null}
                    className="h-11 w-full border border-white/25 bg-white/10 px-4 font-semibold text-white hover:bg-white/20 focus-visible:ring-white sm:w-auto"
                    onClick={() =>
                      setLocation(
                        `/business-center/affiliate/dashboard?scope=organization&historicalBusinessId=${encodeURIComponent(organization.historicalRevenueBusinessId!)}&from=more`,
                      )
                    }
                    data-testid="view-historical-organization-revenue"
                  >
                    {t("organizationAccess.viewHistoricalRevenue")}
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
        {actionError && (
          <p role="alert" className="text-sm text-red-300">
            {localizeBusinessApiError(actionError.payload, t, actionError.context)}
          </p>
        )}
        <p className="text-xs text-white/80">{t("organizationAccess.personalSeparate")}</p>
      </GlassCardContent>
    </GlassCard>
    <ConfirmationModal
      open={confirmDisconnect !== null}
      onOpenChange={(open) => { if (!busyBusinessId && !open) setConfirmDisconnect(null); }}
      className="border border-white/25 bg-black/90 text-white shadow-2xl backdrop-blur-xl"
      title={t("organizationAccess.disconnectTitle")}
      description={<span className="text-white/85">{t("organizationAccess.disconnectDescription")}</span>}
      footer={
        <>
          <Button type="button" disabled={busyBusinessId !== null}
            className="h-11 w-full border border-green-500 bg-green-700 px-4 font-semibold text-white hover:bg-green-800 hover:text-white focus-visible:ring-green-400 sm:w-auto"
            onClick={() => setConfirmDisconnect(null)}>{t("organizationAccess.keepConnected")}</Button>
          <Button type="button" disabled={busyBusinessId !== null}
            className="h-11 w-full border border-red-500 bg-red-700 px-4 font-semibold text-white hover:bg-red-800 hover:text-white focus-visible:ring-red-400 sm:w-auto"
            onClick={() => confirmDisconnect && void changeAttachment(confirmDisconnect, "disconnect")}
            data-testid="confirm-disconnect-organization">{t("organizationAccess.disconnect")}</Button>
        </>
      }
    >
      <p className="text-sm text-white/80">
        {t("organizationAccess.disconnectDetails")}
      </p>
    </ConfirmationModal>
    <ConfirmationModal
      open={confirmEnd !== null}
      onOpenChange={(open) => { if (!busyBusinessId && !open) setConfirmEnd(null); }}
      className="border border-white/25 bg-black/95 text-white shadow-2xl backdrop-blur-xl"
      title={t("organizationAccess.endTitle")}
      description={<span className="text-gray-200">{t("organizationAccess.endDescription")}</span>}
      footer={
        <>
          <Button
            type="button"
            disabled={busyBusinessId !== null}
            className="h-11 w-full border border-green-500 bg-green-700 px-4 font-semibold text-white hover:bg-green-800 sm:w-auto"
            onClick={() => setConfirmEnd(null)}
          >
            {t("organizationAccess.keep")}
          </Button>
          <Button
            type="button"
            disabled={busyBusinessId !== null || !confirmEnd}
            className="h-11 w-full border border-red-500 bg-red-700 px-4 font-semibold text-white hover:bg-red-800 sm:w-auto"
            onClick={() => confirmEnd && void changeRenewal(confirmEnd, "end")}
            data-testid="confirm-end-organization"
          >
            {busyBusinessId ? t("workspaceAccess.checking") : t("organizationAccess.confirmEnd")}
          </Button>
        </>
      }
    >
      <div className="space-y-3 text-sm text-gray-200">
        {confirmEnd?.cancellationPreview && (
          <div className="rounded-xl border border-white/15 bg-white/5 p-3 space-y-2" data-testid="cancellation-membership-summary">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="text-gray-300">{t("organizationAccess.currentMembershipLabel")}</span>
              <span className="font-semibold text-white">{t("organizationAccess.currentOrgPlan")}</span>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="text-gray-300">{t("organizationAccess.paidThroughLabel")}</span>
              <span className="font-semibold text-white">
                {confirmEnd.paidThrough && Number.isFinite(new Date(confirmEnd.paidThrough).getTime())
                  ? formatPaidThrough(confirmEnd.paidThrough, locale, t)
                  : t("organizationAccess.billingDateReview")}
              </span>
            </div>
            {confirmEnd.cancellationPreview.daysRemaining !== null && (
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="text-gray-300">{t("organizationAccess.remainingAccessLabel")}</span>
                <span className="font-semibold text-orange-300">
                  {t("organizationAccess.daysRemainingValue", { count: confirmEnd.cancellationPreview.daysRemaining })}
                </span>
              </div>
            )}
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs border-t border-white/10 pt-2">
              <span className="text-gray-300">{t("organizationAccess.resultingMembershipLabel")}</span>
              <span className="font-semibold text-white">
                {confirmEnd.cancellationPreview.resultingOutcome === "preserved_by_other_organization"
                  ? t("organizationAccess.resultingOtherOrg")
                  : confirmEnd.cancellationPreview.resultingOutcome === "preserved_by_independent_studio"
                    ? t("organizationAccess.resultingStudio")
                    : confirmEnd.cancellationPreview.resultingOutcome === "preserved_by_personal_subscription"
                      ? t("organizationAccess.resultingPersonalPaid")
                      : confirmEnd.cancellationPreview.existingPersonalTier === "basic"
                        ? t("organizationAccess.resultingEssential")
                        : t("organizationAccess.resultingFree")}
              </span>
            </div>
          </div>
        )}

        {confirmEnd?.cancellationPreview?.proContinuationOffer && (() => {
          const effectiveDateStr =
            confirmEnd.paidThrough && Number.isFinite(new Date(confirmEnd.paidThrough).getTime())
              ? formatPaidThrough(confirmEnd.paidThrough, locale, t)
              : t("organizationAccess.billingDateReview");
          const alreadyAuthorized =
            confirmEnd.proTransitionStatus?.status === "authorized_scheduled" &&
            Boolean(confirmEnd.proTransitionStatus.hasAuthorizedPaymentMethod);
          const selectedPlanLabel =
            selectedContinuationPlan === "mpm_premium"
              ? t("organizationAccess.planPro")
              : selectedContinuationPlan === "mpm_basic"
                ? t("organizationAccess.planEssential")
                : t("organizationAccess.planFree");
          const selectedPlanPrice =
            selectedContinuationPlan === "mpm_premium"
              ? t("organizationAccess.planProPrice")
              : selectedContinuationPlan === "mpm_basic"
                ? t("organizationAccess.planEssentialPrice")
                : t("organizationAccess.planFreePrice");
          return (
            <div className="rounded-xl border border-orange-400/35 bg-orange-500/10 p-3 space-y-2.5" data-testid="pro-continuation-offer-box">
              <p className="text-xs font-bold uppercase tracking-wider text-orange-300">
                {t("organizationAccess.chooseContinuingTitle")}
              </p>
              <p className="text-xs text-gray-200 leading-relaxed">
                {t("organizationAccess.chooseContinuingSubtitle")}
              </p>
              <div className="flex flex-wrap gap-2" data-testid="continuing-membership-pills">
                {(
                  [
                    { key: "mpm_premium", label: t("organizationAccess.planPro"), price: t("organizationAccess.planProPrice"), rec: true },
                    { key: "mpm_basic", label: t("organizationAccess.planEssential"), price: t("organizationAccess.planEssentialPrice"), rec: false },
                    { key: "free", label: t("organizationAccess.planFree"), price: t("organizationAccess.planFreePrice"), rec: false },
                  ] as const
                ).map((opt) => {
                  const active = selectedContinuationPlan === opt.key;
                  return (
                    <button
                      key={opt.key}
                      type="button"
                      disabled={busyBusinessId !== null}
                      onClick={() => {
                        setSelectedContinuationPlan(opt.key);
                        setProConsentChecked(false);
                      }}
                      data-testid={`choose-continuation-${opt.key}`}
                      aria-pressed={active}
                      className={`rounded-full px-3 py-1.5 text-xs font-semibold transition-colors ${
                        active
                          ? "bg-orange-600 text-white border border-orange-400"
                          : "bg-black/60 text-white/90 border border-white/25 hover:bg-white/15"
                      }`}
                    >
                      {opt.label} · {opt.price}
                      {opt.rec ? ` (${t("organizationAccess.planRecommended")})` : ""}
                    </button>
                  );
                })}
              </div>

              <div className="rounded-lg border border-white/15 bg-black/40 p-2.5 space-y-1 text-xs" data-testid="continuing-membership-summary">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-gray-300">{t("organizationAccess.resultingMembershipLabel")}</span>
                  <span className="font-semibold text-white">{selectedPlanLabel}</span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-gray-300">{t("organizationAccess.effectiveDateLabel")}</span>
                  <span className="font-semibold text-white">{effectiveDateStr}</span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-gray-300">{t("organizationAccess.recurringPriceLabel")}</span>
                  <span className="font-semibold text-white">{selectedPlanPrice}</span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-gray-300">{t("organizationAccess.amountDueTodayLabel")}</span>
                  <span className="font-semibold text-emerald-300">{t("organizationAccess.amountDueTodayZero")}</span>
                </div>
              </div>

              {alreadyAuthorized && selectedContinuationPlan !== "free" && (
                <p className="text-xs text-emerald-200" data-testid="already-authorized-note">
                  {t("organizationAccess.alreadyAuthorizedNote")}
                </p>
              )}

              {selectedContinuationPlan === "free" ? (
                <div className="space-y-2">
                  <p className="text-xs text-gray-200">{t("organizationAccess.freeFallbackSummary")}</p>
                  {confirmEnd.proTransitionStatus?.status === "authorized_scheduled" && (
                    <Button
                      type="button"
                      disabled={busyBusinessId !== null}
                      className="h-9 w-full border border-white/30 bg-black/70 px-3 text-xs font-semibold text-white hover:bg-zinc-900"
                      onClick={() => void withdrawContinuation(confirmEnd)}
                      data-testid="modal-switch-to-free-button"
                    >
                      {t("organizationAccess.switchToFreeButton")}
                    </Button>
                  )}
                </div>
              ) : (
                <>
                  <label className="flex items-start gap-2.5 cursor-pointer pt-1">
                    <input
                      type="checkbox"
                      checked={proConsentChecked}
                      onChange={(e) => setProConsentChecked(e.target.checked)}
                      className="mt-0.5 h-4 w-4 rounded border-white/40 bg-black accent-orange-500"
                      data-testid="pro-continuation-consent-checkbox"
                    />
                    <span className="text-xs text-white leading-snug">
                      {t("organizationAccess.continuationConsentLabel", {
                        plan: selectedPlanLabel,
                        price: selectedPlanPrice,
                        date: effectiveDateStr,
                      })}
                    </span>
                  </label>
                  <Button
                    type="button"
                    disabled={!proConsentChecked || busyBusinessId !== null}
                    className="h-10 w-full bg-orange-600 px-4 text-xs font-semibold text-white hover:bg-orange-500 disabled:opacity-50"
                    onClick={() =>
                      confirmEnd &&
                      void scheduleProContinuation(
                        confirmEnd,
                        selectedContinuationPlan === "mpm_basic" ? "mpm_basic" : "mpm_premium",
                      )
                    }
                    data-testid="authorize-pro-continuation-button"
                  >
                    {busyBusinessId
                      ? t("workspaceAccess.checking")
                      : alreadyAuthorized
                        ? t("organizationAccess.updateContinuationButton", { plan: selectedPlanLabel, price: selectedPlanPrice })
                        : t("organizationAccess.authorizeContinuationButton", { plan: selectedPlanLabel, price: selectedPlanPrice })}
                  </Button>
                </>
              )}
            </div>
          );
        })()}

        <ul className="list-disc space-y-1.5 pl-5 text-xs text-gray-200">
          <li>{t("organizationAccess.endRenewal")}</li>
          <li>{confirmEnd?.paidThrough &&
              Number.isFinite(new Date(confirmEnd.paidThrough).getTime())
              ? t("organizationAccess.endPaidThrough", {
                  date: formatPaidThrough(confirmEnd.paidThrough, locale, t),
                })
              : t("organizationAccess.billingDateReview")}</li>
          <li>{t("organizationAccess.endPersonal")}</li>
          <li>{t("organizationAccess.endHistory")}</li>
          <li>{t("organizationAccess.endReversible")}</li>
        </ul>
      </div>
    </ConfirmationModal>
    </>
  );
}