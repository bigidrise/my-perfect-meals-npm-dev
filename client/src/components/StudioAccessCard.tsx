import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import { localizeBusinessApiError } from "@/lib/businessApiErrors";
import { useEffect, useState } from "react";
import { BriefcaseBusiness } from "lucide-react";
import type { StudioAccessStatus } from "@shared/studioAccess";
import { GlassCard, GlassCardContent } from "@/components/glass/GlassCard";
import { getAuthHeaders } from "@/lib/auth";
import { apiUrl } from "@/lib/resolveApiBase";
import { formatPaidThrough } from "./OrganizationAccessCard";
import { ConfirmationModal } from "@/components/ui/universal-modal";
import { Button } from "@/components/ui/button";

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

function statusCopy(
  access: StudioAccessStatus,
  t: TFunction,
  locale: string,
): { label: string; description: string } {
  switch (access.state) {
    case "inactive":
      if (access.canReconnectAddon) {
        return {
          label: t("studioAccess.disconnected"),
          description: t("studioAccess.disconnectedDescription"),
        };
      }
      if (access.billing?.state === "expired") {
        return {
          label: t("workspaceAccess.inactive"),
          description: t("studioAccess.expiredDescription"),
        };
      }
      if (access.billing?.state === "needs_review") {
        return {
          label: t("workspaceAccess.needsReview"),
          description: t("studioAccess.billingIdentityReview"),
        };
      }
      return {
        label: t("workspaceAccess.notActive"),
        description: t("studioAccess.notActiveDescription"),
      };
    case "setup_available":
      return {
        label: t("studioAccess.setupReady"),
        description: t("studioAccess.setupDescription"),
      };
    case "managed_access":
      return {
        label: t("workspaceAccess.managedAccess"),
        description: access.sources.includes("studio") && access.billing
          ? t("studioAccess.managedBilling")
          : access.studioReady
            ? t("studioAccess.managedReady")
            : t("studioAccess.managedSetup"),
      };
    case "needs_review":
      return {
        label: t("workspaceAccess.needsReview"),
        description: t("studioAccess.reviewDescription"),
      };
    case "active":
      if (access.billing?.state === "ending" && access.billing.paidThrough) {
        const date = formatPaidThrough(access.billing.paidThrough, locale, t);
        return access.sources.length === 1
          ? {
              label: t("workspaceAccess.ending", { date }),
              description: access.studioReady
                ? t("studioAccess.endingReady", { date })
                : t("studioAccess.endingSetup", { date }),
            }
          : {
              label: t("workspaceAccess.active"),
              description: t("studioAccess.endingMultiple", { date }),
            };
      }
      if (access.billing?.state === "expired") {
        return access.sources.length === 1
          ? {
              label: t("workspaceAccess.needsReview"),
              description: t("studioAccess.expiredReview"),
            }
          : {
              label: t("workspaceAccess.active"),
              description: t("studioAccess.expiredMultiple"),
            };
      }
      if (!access.studioReady) {
        return {
          label: t("workspaceAccess.active"),
          description: access.billing?.state === "needs_review"
            ? t("studioAccess.trainingBillingReview")
            : t("studioAccess.trainingRequired"),
        };
      }
      if (access.sources.length > 1) {
        return {
          label: t("workspaceAccess.active"),
          description: access.billing?.state === "needs_review"
            ? t("studioAccess.multipleBillingReview")
            : t("studioAccess.multipleSources"),
        };
      }
      if (access.sources.includes("sponsored")) {
        return {
          label: t("workspaceAccess.active"),
          description: t("studioAccess.sponsored"),
        };
      }
      if (access.sources.includes("pilot")) {
        return {
          label: t("workspaceAccess.active"),
          description: t("studioAccess.pilot"),
        };
      }
      if (access.billing?.state === "needs_review") {
        return {
          label: t("workspaceAccess.active"),
          description: t("studioAccess.billingReview"),
        };
      }
      return {
        label: t("workspaceAccess.active"),
        description: access.sources.includes("studio")
          ? t("studioAccess.independentSubscription")
          : t("studioAccess.legacySubscription"),
      };
  }
}

export function StudioAccessCard({ userId }: { userId: string | undefined }) {
  const { t, i18n } = useTranslation();
  const locale = (i18n.resolvedLanguage || i18n.language || "en")
    .toLowerCase().startsWith("es") ? "es-US" : "en-US";
  const [access, setAccess] = useState<StudioAccessStatus | null>(null);
  const [error, setError] = useState(false);
  const [actionError, setActionError] = useState<{
    context: "studioRenewal" | "studioCheckout" | "studioAttachment";
    payload: unknown;
  } | null>(null);
  const [confirmEnd, setConfirmEnd] = useState(false);
  const [confirmDisconnect, setConfirmDisconnect] = useState(false);
  const [busy, setBusy] = useState(false);

  async function loadAccess(): Promise<StudioAccessStatus> {
    const response = await fetch(apiUrl("/api/business/workspace/studio-access"), {
      credentials: "include",
      cache: "no-store",
      headers: getAuthHeaders(),
    });
    if (!response.ok) throw new Error("Studio access unavailable");
    const payload = await response.json();
    if (!payload.studioAccess || !Array.isArray(payload.studioAccess.sources) ||
        !["inactive", "setup_available", "active", "managed_access", "needs_review"].includes(payload.studioAccess.state)) {
      throw new Error("Invalid Studio access response");
    }
    return payload.studioAccess;
  }

  useEffect(() => {
    let cancelled = false;
    setAccess(null);
    setError(false);
    setActionError(null);
    setConfirmEnd(false);
    setConfirmDisconnect(false);
    if (!userId) return () => { cancelled = true; };

    void (async () => {
      try {
        const fresh = await loadAccess();
        if (!cancelled) setAccess(fresh);
      } catch {
        if (!cancelled) setError(true);
      }
    })();
    return () => { cancelled = true; };
  }, [userId]);

  async function changeRenewal(action: "end" | "keep") {
    if (busy || !userId || !access?.canManageRenewal) return;
    setBusy(true);
    setActionError(null);
    setConfirmEnd(false);
    try {
      const response = await fetch(apiUrl(`/api/business/workspace/studio-access/${action}`), {
        method: "POST",
        credentials: "include",
        cache: "no-store",
        headers: getAuthHeaders(),
      });
      if (!response.ok) {
        const body = await response.json().catch(() => ({}));
        throw { workspaceApiError: true, payload: body };
      }
      // The server's verified status is authoritative; never optimistically
      // flip the button or show a paid-through date from local state.
      setAccess(await loadAccess());
      setError(false);
    } catch (err) {
      setActionError({
        context: "studioRenewal",
        payload: getWorkspaceErrorPayload(err),
      });
      try { setAccess(await loadAccess()); } catch { setError(true); }
    } finally {
      setBusy(false);
    }
  }

  async function openStudioCheckout() {
    if (busy || (!access?.canReconnect && !access?.canStartStudioCheckout)) return;
    setBusy(true);
    setActionError(null);
    try {
      const response = await fetch(apiUrl("/api/stripe/studio/checkout"), {
        method: "POST",
        credentials: "include",
        cache: "no-store",
        headers: { ...getAuthHeaders(), "Content-Type": "application/json" },
        body: JSON.stringify(access.studioId ? { studioId: access.studioId } : {}),
      });
      const body = await response.json();
      if (!response.ok) {
        throw { workspaceApiError: true, payload: body };
      }
      if (typeof body?.url !== "string" ||
          !body.url.startsWith("https://checkout.stripe.com/")) {
        throw new Error("Unverified checkout destination");
      }
      window.location.assign(body.url);
    } catch (err) {
      setActionError({
        context: "studioCheckout",
        payload: getWorkspaceErrorPayload(err),
      });
      setBusy(false);
    }
  }

  async function changeAddon(action: "disconnect" | "reconnect") {
    if (busy || !userId || (action === "disconnect" ? !access?.canDisconnectAddon : !access?.canReconnectAddon)) return;
    setBusy(true);
    setActionError(null);
    setConfirmDisconnect(false);
    try {
      const response = await fetch(apiUrl(`/api/business/workspace/studio-access/addon/${action}`), {
        method: "POST",
        credentials: "include",
        cache: "no-store",
        headers: getAuthHeaders(),
      });
      if (!response.ok) {
        const body = await response.json().catch(() => ({}));
        throw { workspaceApiError: true, payload: body };
      }
      await loadAccess();
      // Navigation and workspace choosers may have cached availability. Reload
      // the current More page so every surface reads the new server status.
      window.location.reload();
    } catch (err) {
      setActionError({
        context: "studioAttachment",
        payload: getWorkspaceErrorPayload(err),
      });
      try { setAccess(await loadAccess()); } catch { setError(true); }
      setBusy(false);
    }
  }

  const copy = access ? statusCopy(access, t, locale) : null;
  const billing = access?.billing;
  const canEnd = access?.canManageRenewal === true && access.state === "active" &&
    billing?.state === "active" && !!billing.paidThrough;
  const canKeep = access?.canManageRenewal === true && access.state === "active" &&
    billing?.state === "ending" && !!billing.paidThrough;
  if (access?.showStudioManagement !== true) {
    return null;
  }

  if (!error && !actionError && access?.state === "inactive" &&
      !access.canManageRenewal && !access.canReconnect &&
      !access.canStartStudioCheckout && !access.canDisconnectAddon &&
      !access.canReconnectAddon) {
    return null;
  }

  return (
    <>
    <GlassCard className="border border-orange-400/30" data-testid="studio-access-card">
      <GlassCardContent className="space-y-2 p-5">
        <details>
          <summary data-walkthrough-target="more-studio-access" className="flex cursor-pointer items-center gap-2 font-semibold text-white">
            <BriefcaseBusiness className="h-5 w-5 text-orange-400" aria-hidden="true" />
            {t("studioAccess.title")}
            <span aria-hidden="true" className="ml-auto text-orange-300">⌄</span>
          </summary>
          <div className="space-y-2 pt-4">
        <p className={`w-fit rounded-full px-3 py-1 text-sm font-semibold ${
          !error && access?.canReconnectAddon
            ? "bg-red-800 text-white"
            : !error && (access?.canDisconnectAddon || access?.state === "active")
              ? "bg-green-800 text-white"
              : "text-orange-200"
        }`} role="status">
          {error ? t("studioAccess.unavailable") : copy?.label ?? t("studioAccess.checkingAccess")}
        </p>
        <p className="text-sm text-white/70">
          {error
            ? t("studioAccess.unavailableDescription")
            : copy?.description ?? t("studioAccess.checkingDescription")}
        </p>
        {canEnd && (
          <Button type="button" disabled={busy}
            className="h-11 w-full border border-red-500 bg-red-700 px-5 font-semibold text-white hover:bg-red-800 active:bg-red-900 focus-visible:ring-red-400 sm:w-auto"
            onClick={() => setConfirmEnd(true)} data-testid="end-studio-access">
            {t("studioAccess.end")}
          </Button>
        )}
        {access?.canDisconnectAddon && (
          <Button type="button" disabled={busy}
            className="h-11 w-full border border-white/70 bg-black px-5 font-semibold text-white hover:bg-zinc-900 focus-visible:ring-white sm:w-auto"
            onClick={() => setConfirmDisconnect(true)} data-testid="disconnect-studio-addon">
            {t("studioAccess.disconnect")}
          </Button>
        )}
        {access?.canReconnectAddon && (
          <Button type="button" disabled={busy}
            className="h-11 w-full border border-white/70 bg-black px-5 font-semibold text-white hover:bg-zinc-900 focus-visible:ring-white sm:w-auto"
            onClick={() => void changeAddon("reconnect")} data-testid="reconnect-studio-addon">
            {busy ? t("workspaceAccess.checking") : t("studioAccess.reconnect")}
          </Button>
        )}
        {canKeep && (
          <Button type="button" disabled={busy}
            className="h-11 w-full border border-green-500 bg-green-700 px-5 font-semibold text-white hover:bg-green-800 active:bg-green-900 focus-visible:ring-green-400 sm:w-auto"
            onClick={() => void changeRenewal("keep")} data-testid="keep-studio">
            {busy ? t("workspaceAccess.checking") : t("studioAccess.keep")}
          </Button>
        )}
        {access?.canReconnect && (
          <Button type="button" disabled={busy}
            className="h-11 w-full border border-orange-500 bg-orange-600 px-5 font-semibold text-white hover:bg-orange-700 active:bg-orange-800 focus-visible:ring-orange-400 sm:w-auto"
            onClick={() => void openStudioCheckout()} data-testid="reconnect-studio">
            {busy ? t("workspaceAccess.checking") : t("studioAccess.reconnect")}
          </Button>
        )}
        {access?.canStartStudioCheckout && !access.canReconnect && (
          <Button type="button" disabled={busy}
            className="h-11 w-full border border-orange-500 bg-orange-600 px-5 font-semibold text-white hover:bg-orange-700 active:bg-orange-800 focus-visible:ring-orange-400 sm:w-auto"
            onClick={() => void openStudioCheckout()} data-testid="start-studio">
            {busy ? t("workspaceAccess.checking") : t("studioAccess.start")}
          </Button>
        )}
        {actionError && (
          <p role="alert" className="text-sm text-red-300">
            {localizeBusinessApiError(actionError.payload, t, actionError.context)}
          </p>
        )}
        {access?.ownsOrganization && access.state !== "inactive" && (
          <p className="text-xs text-white/80">{t("studioAccess.organizationResponsibilities")}</p>
        )}
        <p className="text-xs text-white/80">{t("studioAccess.personalSeparate")}</p>
          </div>
        </details>
      </GlassCardContent>
    </GlassCard>
    <ConfirmationModal
      open={confirmDisconnect}
      onOpenChange={(open) => { if (!busy) setConfirmDisconnect(open); }}
      title={t("studioAccess.disconnectTitle")}
      description={t("studioAccess.disconnectDescription")}
      footer={
        <>
          <Button type="button" disabled={busy}
            className="h-11 w-full border border-green-500 bg-green-700 px-4 font-semibold text-white hover:bg-green-800 sm:w-auto"
            onClick={() => setConfirmDisconnect(false)}>
            {t("studioAccess.keep")}
          </Button>
          <Button type="button" disabled={busy} onClick={() => void changeAddon("disconnect")}
            className="h-11 w-full border border-red-500 bg-red-700 px-4 font-semibold text-white hover:bg-red-800 focus-visible:ring-red-400 sm:w-auto"
            data-testid="confirm-disconnect-studio">
            {busy ? t("workspaceAccess.checking") : t("studioAccess.disconnect")}
          </Button>
        </>
      }
    >
      <p className="text-sm text-white/80">
        {t("studioAccess.disconnectDetails")}
      </p>
    </ConfirmationModal>
    <ConfirmationModal
      open={confirmEnd}
      onOpenChange={(open) => { if (!busy) setConfirmEnd(open); }}
      title={t("studioAccess.endTitle")}
      description={t("studioAccess.endDescription")}
      footer={
        <>
          <Button type="button" disabled={busy}
            className="h-11 w-full border border-green-500 bg-green-700 px-4 font-semibold text-white hover:bg-green-800 sm:w-auto"
            onClick={() => setConfirmEnd(false)}>
            {t("studioAccess.keep")}
          </Button>
          <Button type="button" disabled={busy}
            className="h-11 w-full border border-red-500 bg-red-700 px-4 font-semibold text-white hover:bg-red-800 focus-visible:ring-red-400 sm:w-auto"
            onClick={() => void changeRenewal("end")}
            data-testid="confirm-end-studio">
            {busy ? t("workspaceAccess.checking") : t("studioAccess.confirmEnd")}
          </Button>
        </>
      }
    >
      <ul className="list-disc space-y-2 pl-5 text-sm text-white/80">
        <li>{t("studioAccess.endRenewal")}</li>
        <li>{t("studioAccess.endPaidThrough", {
          date: billing?.paidThrough
            ? formatPaidThrough(billing.paidThrough, locale, t)
            : t("workspaceAccess.verifiedPaidThroughDate"),
        })}</li>
        <li>{t("studioAccess.endPersonal")}</li>
        <li>{t("studioAccess.endHistory")}</li>
      </ul>
    </ConfirmationModal>
    </>
  );
}