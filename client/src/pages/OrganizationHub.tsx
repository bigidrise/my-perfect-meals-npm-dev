import { useConsumerCopy as useHeadingCopy } from "@/i18n/useConsumerCopy";
import { useEffect, useState } from "react";
import { useLocation } from "wouter";
import { Archive, Building2, ChevronDown, ChevronRight, CircleHelp, Loader2, MapPin, MoreVertical, Plus, ShieldCheck } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Card, CardContent } from "@/components/ui/card";
import { OrganizationAccessCard } from "@/components/OrganizationAccessCard";
import { useAuth } from "@/contexts/AuthContext";
import { useOrganizationQuickStart } from "@/hooks/useOrganizationQuickStart";
import { getAuthHeaders } from "@/lib/auth";
import {
  noteWorkspaceSelected,
  prefetchBusinessDashboard,
  preloadBusinessDashboardChunk,
  readOrganizationHubSnapshot,
  writeOrganizationHubSnapshot,
} from "@/lib/businessDashboardCache";
import { OrganizationQuickStartModal } from "@/components/business/OrganizationQuickStartModal";
import {
  clearOrganizationQuickStartJourney,
  readOrganizationQuickStartJourney,
} from "@/hooks/useOrganizationQuickStart";

type WorkspaceLocation = {
  id: string;
  name: string;
  role: string;
  isDefault: boolean;
};

type WorkspaceOrganization = {
  id: string;
  name: string;
  role: string;
  locations: WorkspaceLocation[];
};
type PendingPilot = { authorizationId: string; organizationName: string; action: "setup" };

export default function OrganizationHub() {
  const { t: translateHeading } = useHeadingCopy();
  const tr = (key: string, options?: Record<string, unknown>) =>
    translateHeading(`organizationHub.${key}`, options);
  const localizedRole = (role: string) => {
    const supportedRoles = [
      "owner", "admin", "billing_admin", "member",
      "coach", "trainer", "physician", "nurse", "staff",
    ];
    return tr(`roles.${supportedRoles.includes(role) ? role : "unknown"}`);
  };
  const { user } = useAuth();
  const [, setLocation] = useLocation();
  const cachedHub = readOrganizationHubSnapshot<{
    userId: string;
    savedAt: number;
    organizations: WorkspaceOrganization[];
    pendingPilots: PendingPilot[];
    activeOrganizationId: string | null;
    selectedKey: string | null;
    archivedIds?: string[] | null;
  }>(user?.id);
  const [organizations, setOrganizations] = useState<WorkspaceOrganization[]>(
    cachedHub?.organizations ?? [],
  );
  const [pendingPilots, setPendingPilots] = useState<PendingPilot[]>(
    cachedHub?.pendingPilots ?? [],
  );
  // null: archiving is unavailable, so no archive controls are offered.
  const [archivedIds, setArchivedIds] = useState<string[] | null>(cachedHub?.archivedIds ?? null);
  const [archivingId, setArchivingId] = useState<string | null>(null);
  const [archiveError, setArchiveError] = useState(false);
  const [loading, setLoading] = useState(!cachedHub);
  const [openingKey, setOpeningKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [activeOrganizationId, setActiveOrganizationId] = useState<string | null>(
    cachedHub?.activeOrganizationId ?? null,
  );
  const quickStart = useOrganizationQuickStart(user?.id);
  // What the server currently has selected, so an unchanged choice is not saved again.
  const [selectedKey, setSelectedKey] = useState<string | null>(
    cachedHub?.selectedKey ?? null,
  );

  useEffect(() => {
    let active = true;
    // Start loading the dashboard page code right away in parallel with Hub data.
    preloadBusinessDashboardChunk();
    Promise.all([
      fetch("/api/business/workspace/options", { credentials: "include" }),
      fetch("/api/business/workspaces", { credentials: "include" }),
      fetch("/api/business/workspace/active", { credentials: "include", cache: "no-store" }),
      // Optional: a failure here must never stop the organization list loading.
      fetch("/api/business/workspace/archived", { credentials: "include", cache: "no-store" })
        .then((response) => (response.ok ? response.json() : null))
        .catch(() => null),
    ])
      .then(async ([workspaceResponse, pilotResponse, activeResponse, archiveData]) => {
        if (!workspaceResponse.ok) throw new Error("Could not load your organizations.");
        return {
          workspaceData: await workspaceResponse.json(),
          pilotData: pilotResponse.ok ? await pilotResponse.json() : { workspaces: [] },
          activeData: activeResponse.ok ? await activeResponse.json() : null,
          archiveData,
        };
      })
      .then(({ workspaceData, pilotData, activeData, archiveData }) => {
        if (!active) return;
        const resolvedOrganizations: WorkspaceOrganization[] = Array.isArray(workspaceData?.organizations)
          ? workspaceData.organizations
          : [];
        const resolvedPendingPilots: PendingPilot[] = Array.isArray(pilotData?.workspaces)
          ? pilotData.workspaces.filter((item: any) => item.action === "setup")
          : [];
        const current = activeData?.workspace;
        const resolvedActiveOrgId = current?.organizationId ?? null;
        const resolvedSelectedKey = current ? `${current.organizationId}:${current.locationId}` : null;
        setOrganizations(resolvedOrganizations);
        setActiveOrganizationId(resolvedActiveOrgId);
        setSelectedKey(resolvedSelectedKey);
        setPendingPilots(resolvedPendingPilots);
        const resolvedArchivedIds: string[] | null = archiveData?.available === true
          && Array.isArray(archiveData.organizationIds)
          ? archiveData.organizationIds
          : null;
        setArchivedIds(resolvedArchivedIds);
        if (user?.id) {
          writeOrganizationHubSnapshot({
            userId: user.id,
            savedAt: Date.now(),
            organizations: resolvedOrganizations,
            pendingPilots: resolvedPendingPilots,
            activeOrganizationId: resolvedActiveOrgId,
            selectedKey: resolvedSelectedKey,
            archivedIds: resolvedArchivedIds,
          });
        }
        if (current && user?.id) {
          // Record the active workspace first so clicking it reuses the in-flight prefetch.
          noteWorkspaceSelected(user.id, current.organizationId, current.locationId);
          void prefetchBusinessDashboard({
            userId: user.id,
            workspaceOptions: resolvedOrganizations,
            activeWorkspace: current,
            headers: { ...getAuthHeaders() },
          });
        }
      })
      .catch((requestError) => {
        if (active) setError(requestError instanceof Error ? requestError.message : "Could not load your organizations.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!user?.id) return;
    const params = new URLSearchParams(window.location.search);
    const returningOrganizationId = params.get("organizationQuickStartReturn");
    if (!returningOrganizationId) return;
    const journey = readOrganizationQuickStartJourney(
      sessionStorage,
      user.id,
      returningOrganizationId,
    );
    window.history.replaceState({}, "", "/business-organizations");
    if (journey) {
      setActiveOrganizationId(returningOrganizationId);
      quickStart.open(journey.continuationStep);
    }
  }, [user?.id, quickStart.open]);

  // Another tab may have changed the selection while this one was in the background.
  useEffect(() => {
    const recheck = () => {
      setSelectedKey(null);
      fetch("/api/business/workspace/active", { credentials: "include", cache: "no-store" })
        .then((response) => (response.ok ? response.json() : null))
        .then((data) => {
          const current = data?.workspace;
          setSelectedKey(current ? `${current.organizationId}:${current.locationId}` : null);
        })
        .catch(() => {});
    };
    window.addEventListener("focus", recheck);
    return () => window.removeEventListener("focus", recheck);
  }, []);

  async function setArchived(organizationId: string, archived: boolean) {
    setArchivingId(organizationId);
    setArchiveError(false);
    try {
      const response = await fetch(
        `/api/business/workspace/organizations/${organizationId}/${archived ? "archive" : "restore"}`,
        { method: "POST", credentials: "include" },
      );
      if (!response.ok) throw new Error("archive failed");
      const next = (archivedIds ?? []).filter((id) => id !== organizationId);
      if (archived) next.push(organizationId);
      setArchivedIds(next);
      if (user?.id) {
        const snapshot = readOrganizationHubSnapshot<any>(user.id);
        if (snapshot) writeOrganizationHubSnapshot({ ...snapshot, archivedIds: next });
      }
    } catch {
      setArchiveError(true);
    } finally {
      setArchivingId(null);
    }
  }

  const activeList = organizations.filter((organization) => !archivedIds?.includes(organization.id));
  const archivedList = organizations.filter((organization) => archivedIds?.includes(organization.id));

  async function openOrganization(organizationId: string, locationId: string) {
    const key = `${organizationId}:${locationId}`;
    setOpeningKey(key);
    setError(null);
    if (selectedKey === key) {
      noteWorkspaceSelected(user?.id, organizationId, locationId);
      setLocation("/business-dashboard");
      return;
    }
    try {
      const response = await fetch("/api/business/workspace/select", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ organizationId, locationId }),
      });
      if (!response.ok) {
        const payload = await response.json().catch(() => ({}));
        throw new Error(
          typeof payload?.code === "string"
            ? payload.code
            : "Could not open this organization."
        );
      }
      noteWorkspaceSelected(user?.id, organizationId, locationId);
      setLocation("/business-dashboard");
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Could not open this organization.");
      setOpeningKey(null);
    }
  }

  return (
    <div className="min-h-screen bg-black text-white pb-24">
      <main className="mx-auto max-w-3xl space-y-4 px-4 py-6">
        <div className="flex justify-end">
          <button
            type="button"
            onClick={() => quickStart.open()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-blue-400/25 bg-blue-500/10 px-3 py-2 text-xs font-semibold text-blue-200 hover:bg-blue-500/20"
            aria-label={translateHeading("organizationQuickStart.openLabel")}
            data-testid="organization-quick-start-open"
          >
            <CircleHelp className="h-4 w-4" />
            {translateHeading("organizationQuickStart.title")}
          </button>
        </div>
        <div className="rounded-2xl border border-blue-500/25 bg-gradient-to-br from-blue-950/45 via-white/[0.04] to-black p-5">
          <div className="flex items-start gap-3">
            <div className="rounded-xl border border-blue-400/25 bg-blue-500/15 p-2.5">
              <Building2 className="h-5 w-5 text-blue-300" />
            </div>
            <div>
              <h2 className="font-semibold">{tr("title")}</h2>
              <p className="mt-1 text-sm leading-relaxed text-white/60">
                {tr("description")}
              </p>
            </div>
          </div>
        </div>

        {loading && (
          <div className="flex items-center justify-center gap-2 py-16 text-sm text-white/60">
            <Loader2 className="h-4 w-4 animate-spin" />
            {tr("loading")}
          </div>
        )}

        {error && (
          <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-200">{tr(`errors.${
                [
                  "NO_AUTHORIZED_WORKSPACE",
                  "WORKSPACE_SELECTION_REQUIRED",
                  "INVALID_WORKSPACE_SELECTION",
                ].includes(error)
                  ? error
                  : error === "Could not load your organizations."
                    ? "load"
                    : "open"
              }`)}</div>
        )}

        {!loading && organizations.length === 0 && pendingPilots.length === 0 && !error && (
          <Card className="border-white/10 bg-white/5 text-white">
            <CardContent className="p-6 text-center">
              <Building2 className="mx-auto h-8 w-8 text-white/25" />
              <h2 className="mt-3 font-semibold">{tr("emptyTitle")}</h2>
              <p className="mt-1 text-sm text-white/50">{tr("emptyDescription")}</p>
              <button
                type="button"
                onClick={() => setLocation("/business/setup?createNew=1")}
                className="mt-5 rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-semibold hover:bg-blue-500"
              >
                <span className="inline-flex items-center gap-2"><Plus className="h-4 w-4" /> {tr("startOrganization")}</span>
              </button>
            </CardContent>
          </Card>
        )}

        {pendingPilots.map((pilot) => (
          <Card key={pilot.authorizationId} className="border-amber-400/25 bg-amber-500/10 text-white">
            <CardContent className="flex items-center justify-between gap-4 p-5">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-amber-200">{tr("pilotTitle")}</p>
                <h2 className="mt-1 font-bold">{pilot.organizationName}</h2>
                <p className="mt-1 text-xs text-white/50">{tr("pilotStatus")}</p>
              </div>
              <button
                type="button"
                onClick={() => setLocation(`/business/setup?pilotCreate=1&pilotAuthorization=${encodeURIComponent(pilot.authorizationId)}`)}
                className="rounded-xl bg-amber-400 px-4 py-2.5 text-sm font-bold text-black hover:bg-amber-300"
              >
                {tr("addOrganization")}
              </button>
            </CardContent>
          </Card>
        ))}

        {archiveError && (
          <div role="alert" className="rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-200">
            {translateHeading("organizationHub.archiveFailed")}
          </div>
        )}

        {activeList.map((organization) => (
          <Card key={organization.id} className="overflow-hidden border-white/10 bg-white/[0.05] text-white">
            <CardContent className="p-0">
              <div className="border-b border-white/10 p-5">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h2 className="text-base font-bold">{organization.name}</h2>
                    <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
                      <span className="inline-flex items-center gap-1 rounded-full border border-green-500/25 bg-green-500/10 px-2.5 py-1 text-green-300">
                        <ShieldCheck className="h-3 w-3" />
                        {tr("active")}
                      </span>
                      <span className="rounded-full border border-white/10 bg-white/5 px-2.5 py-1 text-white/60">
                        {localizedRole(organization.role)}
                      </span>
                      <span className="text-white/40">
                        {tr("location", { count: organization.locations.length })}
                      </span>
                    </div>
                  </div>
                  {archivedIds && (
                    <DropdownMenu>
                      <DropdownMenuTrigger
                        disabled={archivingId !== null}
                        aria-label={translateHeading("organizationHub.actions", { name: organization.name })}
                        className="flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-lg bg-white/10 text-white disabled:opacity-50"
                      >
                        {archivingId === organization.id
                          ? <Loader2 className="h-4 w-4 animate-spin" />
                          : <MoreVertical className="h-5 w-5" />}
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end" className="max-w-[16rem] border-white/20 bg-zinc-950 text-white">
                        <DropdownMenuItem className="min-h-11 gap-2" onSelect={() => void setArchived(organization.id, true)}>
                          <Archive className="h-4 w-4" /> {translateHeading("organizationHub.archive")}
                        </DropdownMenuItem>
                        <p className="px-2 pb-1.5 text-xs text-gray-300">{translateHeading("organizationHub.archiveNote")}</p>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  )}
                </div>
              </div>

              <div className="divide-y divide-white/10">
                {organization.locations.map((location) => {
                  const key = `${organization.id}:${location.id}`;
                  return (
                    <button
                      key={location.id}
                      type="button"
                      disabled={openingKey !== null}
                      onClick={() => openOrganization(organization.id, location.id)}
                      className="flex w-full items-center gap-3 p-4 text-left transition-colors hover:bg-white/[0.06] disabled:opacity-50"
                    >
                      <MapPin className="h-4 w-4 flex-shrink-0 text-blue-300" />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-semibold">{location.name}</p>
                        <p className="text-xs text-white/45">{localizedRole(location.role)}</p>
                      </div>
                      {openingKey === key ? (
                        <Loader2 className="h-4 w-4 animate-spin text-blue-300" />
                      ) : (
                        <span className="flex items-center gap-1 text-xs font-semibold text-blue-300">
                          {tr("openOrganization")}
                          <ChevronRight className="h-4 w-4" />
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </CardContent>
          </Card>
        ))}

        {!loading && !error && organizations.length > 0 && (
          <button
            type="button"
            onClick={() => setLocation("/business/setup?createNew=1")}
            className="flex w-full items-center justify-center gap-2 rounded-xl border border-blue-400/30 bg-blue-500/10 px-5 py-3 text-sm font-semibold text-blue-200 hover:bg-blue-500/20"
          >
            <Plus className="h-4 w-4" /> {tr("addOrganization")}
          </button>
        )}
        {archivedList.length > 0 && (
          <details className="rounded-2xl border border-white/10 bg-white/[0.05] p-4">
            <summary className="flex min-h-11 cursor-pointer items-center gap-2 text-sm font-semibold">
              <Archive className="h-4 w-4 text-blue-300" />
              {translateHeading("organizationHub.archivedTitle", { total: archivedList.length })}
              <ChevronDown className="ml-auto h-4 w-4" />
            </summary>
            <p className="mt-1 text-xs text-gray-300">{translateHeading("organizationHub.archiveNote")}</p>
            <ul className="mt-3 space-y-2">
              {archivedList.map((organization) => (
                <li key={organization.id} className="flex items-center justify-between gap-3 rounded-xl border border-white/10 bg-black/30 p-3">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold">{organization.name}</p>
                    <p className="text-xs text-gray-300">{localizedRole(organization.role)}</p>
                  </div>
                  <button
                    type="button"
                    disabled={archivingId !== null}
                    onClick={() => void setArchived(organization.id, false)}
                    className="h-11 flex-shrink-0 rounded-xl bg-blue-600 px-4 text-sm font-semibold text-white disabled:opacity-50"
                  >
                    {translateHeading("organizationHub.restore")}
                  </button>
                </li>
              ))}
            </ul>
          </details>
        )}
        {!loading && user?.id && (
          <OrganizationAccessCard
            key={user.id}
            userId={user.id}
            excludedOrganizationIds={organizations
              .filter((organization) => organization.locations.length > 0)
              .map((organization) => organization.id)}
            hideWhenEmpty
          />
        )}
      </main>
      <OrganizationQuickStartModal
        open={quickStart.isOpen}
        userId={user?.id ?? null}
        organizationId={activeOrganizationId}
        continuationStep={quickStart.continuationStep}
        onClose={(disableFutureAutoOpen) => {
          if (user?.id && activeOrganizationId) {
            clearOrganizationQuickStartJourney(sessionStorage, user.id, activeOrganizationId);
          }
          quickStart.close(disableFutureAutoOpen);
        }}
      />
    </div>
  );
}