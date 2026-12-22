import { WalkthroughPageButton } from "@/components/walkthrough/WalkthroughControls";
import { lazy, Suspense, useState, useEffect, useRef, useCallback } from "react";
import type { ReactNode } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { useLocation } from "wouter";
import { useTranslation } from "react-i18next";
import { getAuthHeaders } from "@/lib/auth";
import { apiUrl } from "@/lib/resolveApiBase";
import { apiRequest } from "@/lib/apiRequest";
import { useIsMobile } from "@/hooks/use-mobile";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import type { ClientProfile, ProRole, WorkspaceType, BuilderType } from "@/lib/proData";
import {
  ArrowLeft,
  Archive,
  LinkIcon,
  FolderOpen,
  MessageSquare,
  Bell,
  ChevronDown,
  ChevronUp,
  X,
  Link2Off,
} from "lucide-react";
import TrashButton from "@/components/ui/TrashButton";
const PendingActivationQueue = lazy(() => import("@/components/pro/PendingActivationQueue"));
const ProClientFolderModal = lazy(() => import("@/components/pro/ProClientFolderModal"));
const CheckInAlertPreferences = lazy(() => import("@/components/pro/CheckInAlertPreferences"));
const CheckInOverviewPanel = lazy(() => import("@/components/pro/CheckInOverviewPanel"));
const InformationModal = lazy(() => import("@/components/ui/universal-modal").then(module => ({ default: module.InformationModal })));
import MobileHeaderGuard from "@/components/layout/MobileHeaderGuard";
import { resolveClinicalProtocolLabel } from "@shared/clinical/clinicalModeResolver";
import type { ProfessionalGlucoseClientSummary } from "@shared/professionalGlucose";
import type { StudioRosterAdapter } from "@/lib/studioAdapters";

interface UnreadClient {
  clientUserId: string;
  unreadCount: number;
  lastMessageAt: string;
  lastMessageBody: string;
}

interface AggregatedMessage {
  id: string;
  body: string;
  clientUserId: string;
  clientName: string;
  createdAt: string;
  isUnread: boolean;
  contentType?: string;
}

interface ProClientsProps {
  workspace?: WorkspaceType;
  /** Replaces data and actions only; the roster renders identically with or without it. */
  adapter?: StudioRosterAdapter;
  notice?: ReactNode;
}

export default function ProClients({ workspace, adapter, notice }: ProClientsProps = {}) {
  const { t } = useTranslation("pro");
  const resolvedWorkspace = workspace || "trainer";
  const isPhysician = resolvedWorkspace === "clinician";

  const [, setLocation] = useLocation();
  const [clients, setClients] = useState<ClientProfile[]>(() =>
    [],
  );
  const proStoreRef = useRef<(typeof import("@/lib/proData"))["proStore"] | null>(null);
  const [showArchived, setShowArchived] = useState(false);
  const [dbSynced, setDbSynced] = useState(false);
  // Server history of ended engagements. Never cached locally, never openable.
  const [engagements, setEngagements] = useState<ClientProfile[]>([]);
  const [engagementsFailed, setEngagementsFailed] = useState(false);
  const studioIdRef = useRef<string | null>(null);
  const archivingRef = useRef(new Set<string>());
  const [folderClient, setFolderClient] = useState<ClientProfile | null>(null);
  const [folderOpen, setFolderOpen] = useState(false);
  const [archivePendingClient, setArchivePendingClient] = useState<ClientProfile | null>(null);
  const [glucoseSummaries, setGlucoseSummaries] = useState<
    Record<string, ProfessionalGlucoseClientSummary>
  >({});

  const [unreadMap, setUnreadMap] = useState<Record<string, number>>({});
  const [totalUnread, setTotalUnread] = useState(0);
  const [showInbox, setShowInbox] = useState(false);
  const [inboxMessages, setInboxMessages] = useState<AggregatedMessage[]>([]);
  const [inboxLoading, setInboxLoading] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const prevTotalUnread = useRef(0);
  const [loadError, setLoadError] = useState("");
  // Set only by the server's own answer, so it clears once a license is on file.
  const [needsLicense, setNeedsLicense] = useState(false);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const isMobile = useIsMobile();
  const [mobileGateOpen, setMobileGateOpen] = useState(false);
  const defaultRole: ProRole = isPhysician ? "doctor" : "trainer";

  const showToast = useCallback((msg: string) => {
    if (toastTimer.current) clearTimeout(toastTimer.current);
    setToast(msg);
    toastTimer.current = setTimeout(() => setToast(null), 5000);
  }, []);

  const loadFromAdapter = useCallback(async () => {
    if (!adapter) return;
    try {
      const snapshot = await adapter.load();
      setClients(snapshot.clients);
      setUnreadMap(snapshot.unread);
      setTotalUnread(Object.values(snapshot.unread).reduce((sum, n) => sum + n, 0));
      setGlucoseSummaries(snapshot.glucose);
      setLoadError("");
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : "The client list could not be loaded.");
    }
  }, [adapter]);

  const fetchUnreadSummary = useCallback(async () => {
    if (adapter) return loadFromAdapter();
    try {
      const headers: Record<string, string> = { ...getAuthHeaders() };
      const res = await fetch(apiUrl("/api/pro/tablet/unread-summary"), { headers });
      if (!res.ok) return;
      const data = await res.json();
      const map: Record<string, number> = {};
      for (const c of (data.clients as UnreadClient[])) {
        if (c.unreadCount > 0) map[c.clientUserId] = c.unreadCount;
      }
      setUnreadMap(map);
      const total = data.totalUnread as number;
      setTotalUnread(total);

      if (prevTotalUnread.current > 0 && total > prevTotalUnread.current) {
        const diff = total - prevTotalUnread.current;
        showToast(`${diff} new client message${diff > 1 ? "s" : ""} received`);
      }
      prevTotalUnread.current = total;
    } catch {
    }
  }, [showToast, adapter, loadFromAdapter]);

  const fetchInboxMessages = useCallback(async () => {
    setInboxLoading(true);
    try {
      if (adapter) {
        setInboxMessages(await adapter.inbox());
        return;
      }
      const headers: Record<string, string> = { ...getAuthHeaders() };
      const res = await fetch(apiUrl("/api/pro/tablet/all-messages"), { headers });
      if (!res.ok) return;
      const data = await res.json();
      setInboxMessages(data.messages || []);
    } catch {
    } finally {
      setInboxLoading(false);
    }
  }, [adapter]);

  useEffect(() => {
    if (adapter) {
      void loadFromAdapter();
      return;
    }
    let active = true;
    void import("@/lib/proData").then(({ proStore }) => {
      if (!active) return;
      proStoreRef.current = proStore;
      setClients([...proStore.listClients(resolvedWorkspace)]);
      void syncDbClients();
    });
    fetchUnreadSummary();
    const interval = setInterval(fetchUnreadSummary, 30000);
    return () => { active = false; clearInterval(interval); };
  }, [fetchUnreadSummary, adapter, loadFromAdapter, resolvedWorkspace]);

  useEffect(() => {
    if (showInbox) {
      fetchInboxMessages();
    }
  }, [showInbox, fetchInboxMessages]);

  async function syncDbClients() {
    try {
      const { proStore } = await import("@/lib/proData");
      proStoreRef.current = proStore;
      const headers: Record<string, string> = { ...getAuthHeaders() };

      const studioRes = await fetch(apiUrl("/api/studios/my-studio"), { headers });
      if (!studioRes.ok) {
        console.warn(`[ProClients] my-studio fetch failed: ${studioRes.status}`);
        return;
      }
      const { studio } = await studioRes.json();
      if (!studio) {
        console.warn("[ProClients] my-studio returned null studio");
        return;
      }

      studioIdRef.current = studio.id;
      await loadEngagements(studio.id);

      const clientsRes = await fetch(
        apiUrl(`/api/studios/${studio.id}/clients?workspace=${resolvedWorkspace}`),
        { headers },
      );
      if (!clientsRes.ok) {
        console.warn(`[ProClients] clients fetch failed: ${clientsRes.status}`);
        const failure = clientsRes.status === 403 ? await clientsRes.json().catch(() => null) : null;
        setNeedsLicense(failure?.code === "LICENSE_REQUIRED");
        return;
      }
      setNeedsLicense(false);
      const { clients: dbClients } = await clientsRes.json();
      if (!dbClients) {
        console.warn("[ProClients] DB returned invalid response for workspace:", resolvedWorkspace);
        return;
      }
      console.log(`[ProClients] DB returned ${dbClients.length} active client(s) for workspace: ${resolvedWorkspace}`);

      if (isPhysician) {
        const summaryRes = await fetch(
          apiUrl("/api/pro/glucose/client-summaries"),
          { headers, credentials: "include" },
        );
        if (summaryRes.ok) {
          const body = await summaryRes.json();
          const nextSummaries: Record<string, ProfessionalGlucoseClientSummary> = {};
          for (const summary of body.summaries ?? []) {
            nextSummaries[summary.clientUserId] = summary;
          }
          setGlucoseSummaries(nextSummaries);
        } else {
          setGlucoseSummaries({});
        }
      } else {
        setGlucoseSummaries({});
      }

      const localClients = proStore.listClients(resolvedWorkspace);

      for (const dbClient of dbClients) {
        const builderMap: Record<string, BuilderType> = {
          weekly: "weekly",
          diabetic: "diabetic",
          glp1: "glp1",
          anti_inflammatory: "anti_inflammatory",
          beach_body: "beach_body",
          general_nutrition: "general_nutrition",
          performance_competition: "performance_competition",
        };

        const dbEmail = dbClient.email?.toLowerCase();
        const existing = localClients.find(
          (lc) =>
            (lc.clientUserId && lc.clientUserId === dbClient.clientUserId) ||
            (lc.email && dbEmail && lc.email.toLowerCase() === dbEmail),
        );

        const resolvedBuilder: BuilderType | undefined =
          dbClient.assignedBuilder
            ? builderMap[dbClient.assignedBuilder]
            : existing?.assignedBuilder;

        const profile: ClientProfile = {
          id: existing?.id || dbClient.id,
          name:
            (existing?.name && existing.name !== "Client"
              ? existing.name
              : null) ||
            dbClient.name ||
            existing?.name ||
            `Client`,
          email: dbClient.email || existing?.email,
          role: existing?.role || defaultRole,
          workspace: resolvedWorkspace,
          userId: dbClient.clientUserId,
          clientUserId: dbClient.clientUserId,
          studioId: studio.id,
          ...(resolvedBuilder ? { assignedBuilder: resolvedBuilder } : {}),
          activeBoardId: dbClient.activeBoardId || existing?.activeBoardId,
          dbBacked: true,
          archived: dbClient.isArchived ?? existing?.archived ?? false,
          builderSource: (dbClient.builderSource as "clinical" | "trainer" | "manual") ?? existing?.builderSource ?? "manual",
          notes: existing?.notes,
        };

        proStore.upsertClient(profile);
      }

      // Prune: server is the authority for dbBacked ProCare clients in this workspace.
      // Any dbBacked client absent from the server response has left the studio
      // (disconnected, revoked, or archived). Remove them from the local cache now
      // so stale folders never persist across refreshes.
      //
      // Scope: only clients in resolvedWorkspace are evaluated. Clients from other
      // workspaces (trainer vs clinician) and local-only (non-dbBacked) clients
      // are always preserved.
      const serverClientIds = new Set<string>(
        (dbClients as Array<{ clientUserId?: string }>)
          .map((c) => c.clientUserId)
          .filter((id): id is string => Boolean(id))
      );
      const allLocal = proStore.listClients();
      const afterPrune = allLocal.filter((c) => {
        if ((c.workspace || "trainer") !== resolvedWorkspace) return true;
        if (!c.dbBacked) return true;
        if (!c.clientUserId) return true;
        return serverClientIds.has(c.clientUserId);
      });
      if (afterPrune.length !== allLocal.length) {
        proStore.saveClients(afterPrune);
        console.log(
          `[ProClients] Pruned ${allLocal.length - afterPrune.length} stale client(s) from local cache (workspace: ${resolvedWorkspace})`
        );
      }

      const wsClients = proStore.listClients(resolvedWorkspace);
      const deduped: ClientProfile[] = [];
      const seenByClientUserId = new Map<string, number>();

      for (const c of wsClients) {
        if (!c.clientUserId) {
          deduped.push(c);
          continue;
        }
        const existingIdx = seenByClientUserId.get(c.clientUserId);
        if (existingIdx === undefined) {
          seenByClientUserId.set(c.clientUserId, deduped.length);
          deduped.push(c);
        } else if (c.archived && !deduped[existingIdx].archived) {
          deduped[existingIdx] = { ...deduped[existingIdx], ...c, archived: true };
        }
      }

      if (deduped.length < wsClients.length) {
        const otherClients = proStore.listClients().filter(
          (c) => (c.workspace || "trainer") !== resolvedWorkspace
        );
        proStore.saveClients([...otherClients, ...deduped]);
      }

      setClients([...proStore.listClients(resolvedWorkspace)]);
      setDbSynced(true);
    } catch (err) {
      console.warn("Could not sync DB clients:", err);
    }
  }

  async function loadEngagements(studioId: string) {
    try {
      const data = await apiRequest(`/api/studios/${studioId}/clients/archived?workspace=${resolvedWorkspace}`);
      setEngagements((data.engagements ?? []).map((e: any): ClientProfile => ({
        id: `engagement-${e.id}`,
        name: e.clientName,
        workspace: resolvedWorkspace,
        archived: true,
        dbBacked: true,
        ...(e.assignedBuilder ? { assignedBuilder: e.assignedBuilder } : {}),
      })));
      setEngagementsFailed(false);
    } catch {
      setEngagementsFailed(true);
    }
  }

  // Nothing changes on screen until the server confirms the disconnection.
  const archiveClient = async (id: string) => {
    if (archivingRef.current.has(id)) return;
    archivingRef.current.add(id);
    try {
      if (adapter) {
        await adapter.archive(id);
        await loadFromAdapter();
      } else {
        const { proStore } = await import("@/lib/proData");
        const client = proStore.getClient(id);
        const userId = client?.clientUserId ?? client?.userId;
        if (userId) {
          const studioId = client?.studioId ?? studioIdRef.current;
          if (!studioId) throw new Error("Studio unavailable");
          await apiRequest(`/api/studios/${studioId}/clients/${userId}/archive`, { method: "PATCH" });
          // Removed without a tombstone so a later re-invitation can reappear.
          proStore.saveClients(proStore.listClients().filter((c) => c.id !== id));
          setClients([...proStore.listClients(resolvedWorkspace)]);
          await loadEngagements(studioId);
        } else {
          proStore.archiveClient(id);
          setClients([...proStore.listClients(resolvedWorkspace)]);
        }
      }
      showToast(t("clients.archiveSuccess"));
    } catch {
      showToast(t("clients.archiveFailed"));
    } finally {
      archivingRef.current.delete(id);
    }
  };

  /** Local-only records that never had a server relationship. */
  const deleteClient = async (id: string, _name: string) => {
    const { proStore } = await import("@/lib/proData");
    proStore.deleteClient(id);
    setClients([...proStore.listClients(resolvedWorkspace)]);
  };

  const go = (id: string) => {
    setLocation(`/pro/clients/${id}/${resolvedWorkspace}`);
  };

  const openFolder = async (c: ClientProfile) => {
    if (isMobile) {
      setMobileGateOpen(true);
      return;
    }
    adapter?.markRead(c.id);
    if (adapter?.openClient) {
      adapter.openClient(c.id);
      return;
    }
    if (!c.clientUserId && !c.userId && c.email) {
      try {
        const headers: Record<string, string> = { ...getAuthHeaders() };
        const studioRes = await fetch(apiUrl("/api/studios/my-studio"), { headers });
        if (studioRes.ok) {
          const { studio } = await studioRes.json();
          if (studio) {
            const clientsRes = await fetch(
              apiUrl(`/api/studios/${studio.id}/clients?workspace=${resolvedWorkspace}`),
              { headers },
            );
            if (clientsRes.ok) {
              const { clients: dbClients } = await clientsRes.json();
              const match = dbClients?.find((dc: any) => dc.email === c.email);
              if (match?.clientUserId) {
                c = {
                  ...c,
                  clientUserId: match.clientUserId,
                  userId: match.clientUserId,
                  studioId: studio.id,
                  dbBacked: true,
                };
                const { proStore } = await import("@/lib/proData");
                proStoreRef.current = proStore;
                proStore.upsertClient(c);
                setClients([...proStore.listClients(resolvedWorkspace)]);
              }
            }
          }
        }
      } catch {}
    }
    setFolderClient(c);
    setFolderOpen(true);
    if (c.clientUserId && unreadMap[c.clientUserId]) {
      setUnreadMap(prev => {
        const next = { ...prev };
        delete next[c.clientUserId!];
        return next;
      });
      setTotalUnread(prev => Math.max(0, prev - (unreadMap[c.clientUserId!] || 0)));
    }
  };

  const BUILDER_LABELS: Record<string, string> = {
    general: "General Nutrition",
    general_nutrition: "General Nutrition",
    performance: "Performance & Competition",
    performance_competition: "Performance & Competition",
    diabetic: "Diabetic",
    glp1: "Metabolic Med",
    "anti-inflammatory": "Anti-Inflammatory",
    anti_inflammatory: "Anti-Inflammatory",
    weekly: "Weekly",
  };

  const getBuilderBadge = (c: ClientProfile): string | null => {
    const raw = c.assignedBuilder || c.activeBoardId;
    if (!raw) return null;
    const isAntiInflammatory = raw === 'anti_inflammatory' || raw === 'anti-inflammatory';
    if (isAntiInflammatory) {
      const flags = adapter ? adapter.protocolFlags(c.id) : proStoreRef.current?.getTargets(c.id)?.flags;
      return resolveClinicalProtocolLabel(flags);
    }
    return (
      BUILDER_LABELS[raw] ||
      raw.replace(/[-_]/g, " ").replace(/\b\w/g, (ch) => ch.toUpperCase())
    );
  };

  function formatRelativeTime(dateStr: string): string {
    const date = new Date(dateStr);
    const now = new Date();
    const diffMs = now.getTime() - date.getTime();
    const diffMins = Math.floor(diffMs / 60000);
    if (diffMins < 1) return "just now";
    if (diffMins < 60) return `${diffMins}m ago`;
    const diffHrs = Math.floor(diffMins / 60);
    if (diffHrs < 24) return `${diffHrs}h ago`;
    const diffDays = Math.floor(diffHrs / 24);
    return `${diffDays}d ago`;
  }

  function formatGlucoseContext(context: string): string {
    const labels: Record<string, string> = {
      FASTED: "Fasting",
      PRE_MEAL: "Pre-meal",
      POST_MEAL_1H: "1-hour post-meal",
      POST_MEAL_2H: "2-hour post-meal",
      RANDOM: "Other",
    };
    return labels[context] ?? "Recorded";
  }

  const visibleClients = showArchived
    ? [...engagements, ...clients.filter((c) => c.archived && (adapter || !(c.clientUserId ?? c.userId)))]
    : clients.filter((c) => !c.archived);

  const backPath = isPhysician ? "/care-team/physician" : "/care-team/trainer";
  const portalTitle = isPhysician
    ? t("clients.physicianPortalTitle")
    : t("clients.trainerPortalTitle");

  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.6 }}
      className="min-h-screen text-white bg-gradient-to-br from-black/60 via-orange-600 to-black/80 pb-safe-nav-generous"
    >
      <MobileHeaderGuard>
      <div
        className="fixed top-0 left-0 right-0 z-50 bg-black/30 backdrop-blur-lg border-b border-white/10"
        style={{ paddingTop: "env(safe-area-inset-top, 0px)" }}
      >
        <div className="px-8 py-3 flex items-center gap-3">
          <button
            onClick={() => setLocation(backPath)}
            className="flex items-center gap-2 text-white transition-all duration-200 p-2 rounded-lg active:scale-[0.98]"
            data-testid="button-back"
          >
            <ArrowLeft className="h-5 w-5" />
            <span className="text-sm font-medium">{t("clients.back")}</span>
          </button>
          <h1 className="text-lg font-bold text-white flex-1 truncate min-w-0">{portalTitle}</h1>
          <div className="flex-shrink-0 flex items-center gap-2">
            <Suspense fallback={null}><CheckInAlertPreferences source={adapter?.alerts} /></Suspense>
          </div>
        </div>
      </div>
      </MobileHeaderGuard>

      <div
        className="max-w-6xl mx-auto px-6 space-y-6"
        style={{ paddingTop: "calc(env(safe-area-inset-top, 0px) + 6rem)" }}
      >
        <div className="flex justify-end">
          <WalkthroughPageButton />
        </div>
        {notice}
        {needsLicense && (
          <div className="rounded-xl border border-white/15 bg-black/40 px-4 py-3 flex flex-col sm:flex-row sm:items-center gap-3">
            <div className="flex-1">
              <p className="text-sm font-semibold text-white">{t("clients.licenseTitle")}</p>
              <p className="text-sm text-white/80">{t("clients.licenseBody")}</p>
            </div>
            <button
              type="button"
              onClick={() => setLocation("/procare-identity")}
              className="shrink-0 rounded-xl bg-orange-600 px-4 py-2 text-sm font-semibold text-white active:scale-[0.98]"
            >
              {t("clients.licenseAction")}
            </button>
          </div>
        )}
        {loadError && <p role="alert" className="text-sm text-orange-100">{loadError}</p>}
        <Suspense fallback={null}><PendingActivationQueue source={adapter?.activation} onActivated={() => { if (!adapter) syncDbClients(); }} /></Suspense>

        <div data-walkthrough-target="studio-portal-checkins" className="empty:hidden">
          <Suspense fallback={null}><CheckInOverviewPanel source={adapter?.checkIns} /></Suspense>
        </div>

        {totalUnread > 0 && (
          <motion.div
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            className="rounded-xl bg-orange-500/15 border border-orange-500/40 px-4 py-3 flex items-center gap-3 cursor-pointer active:scale-[0.98]"
            data-walkthrough-target="studio-portal-inbox"
            onClick={() => setShowInbox(!showInbox)}
          >
            <div className="relative">
              <Bell className="h-5 w-5 text-orange-400" />
              <span className="absolute -top-1 -right-1 w-2 h-2 rounded-full bg-orange-500 animate-pulse" />
            </div>
            <div className="flex-1">
              <p className="text-sm font-semibold text-orange-300">
                {t(totalUnread === 1 ? "clients.unreadMessage" : "clients.unreadMessages", { count: totalUnread })}
              </p>
              <p className="text-xs text-white/50">{t("clients.tapInbox")}</p>
            </div>
            {showInbox ? (
              <ChevronUp className="h-4 w-4 text-white/40" />
            ) : (
              <ChevronDown className="h-4 w-4 text-white/40" />
            )}
          </motion.div>
        )}

        <AnimatePresence>
          {showInbox && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: "auto" }}
              exit={{ opacity: 0, height: 0 }}
              className="overflow-hidden"
            >
              <div className="bg-black/40 backdrop-blur-lg border border-white/10 rounded-xl overflow-hidden">
                <div className="px-4 py-3 border-b border-white/10 flex items-center gap-2">
                  <MessageSquare className="h-4 w-4 text-purple-400" />
                  <h2 className="text-sm font-bold text-white">{t("clients.inboxTitle")}</h2>
                  <span className="ml-auto text-xs text-white/40">{t("clients.inboxSubtitle")}</span>
                </div>

                {inboxLoading ? (
                  <div className="px-4 py-6 text-center text-white/40 text-sm">{t("clients.inboxLoading")}</div>
                ) : inboxMessages.length === 0 ? (
                  <div className="px-4 py-6 text-center text-white/40 text-sm">{t("clients.inboxEmpty")}</div>
                ) : (
                  <div className="divide-y divide-white/5 max-h-80 overflow-y-auto">
                    {inboxMessages.map((msg) => {
                      const clientProfile = clients.find(c => c.clientUserId === msg.clientUserId);
                      const displayName = clientProfile?.name || msg.clientName;
                      return (
                        <div
                          key={msg.id}
                          className={`px-4 py-3 flex gap-3 cursor-pointer hover:bg-white/5 active:scale-[0.99] transition-all ${msg.isUnread ? "bg-orange-500/5" : ""}`}
                          onClick={() => {
                            if (clientProfile) {
                              openFolder(clientProfile);
                              setShowInbox(false);
                            }
                          }}
                        >
                          <div className="flex-shrink-0 w-8 h-8 rounded-full bg-purple-500/30 flex items-center justify-center text-xs font-bold text-purple-300">
                            {displayName.charAt(0).toUpperCase()}
                          </div>
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="text-sm font-semibold text-white">{displayName}</span>
                              {msg.isUnread && (
                                <span className="w-1.5 h-1.5 rounded-full bg-orange-500 flex-shrink-0" />
                              )}
                              <span className="ml-auto text-xs text-white/40 flex-shrink-0">
                                {msg.createdAt ? formatRelativeTime(msg.createdAt) : ""}
                              </span>
                            </div>
                            <p className="text-xs text-white/60 truncate mt-0.5">
                              {msg.contentType === "voice" ? t("clients.voiceMessage") : msg.body}
                            </p>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        <div className="flex justify-end mb-2">
          <Button
            data-walkthrough-target="studio-portal-archived"
            onClick={() => setShowArchived(!showArchived)}
            variant="outline"
            size="sm"
            className="bg-white/5 border-white/20 text-white"
          >
            {showArchived ? t("clients.hideArchived") : t("clients.showArchived")}
          </Button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {showArchived && engagementsFailed && (
            <p role="alert" className="text-sm text-orange-100">{t("clients.archivedLoadFailed")}</p>
          )}
          {visibleClients.length === 0 ? (
            <div data-walkthrough-target="studio-portal-client-list" className="text-white">
              {showArchived
                ? t(isPhysician ? "clients.noArchivedPatients" : "clients.noArchivedClients")
                : t(isPhysician ? "clients.noActivePatients" : "clients.noActiveClients")}
            </div>
          ) : (
            visibleClients
              .map((c) => {
                const clientUnread = !c.archived && c.clientUserId ? (unreadMap[c.clientUserId] || 0) : 0;
                return (
                  <Card
                    key={c.id}
                    className={`bg-white/5 border transition-all ${clientUnread > 0 ? "border-orange-500/50 bg-orange-500/5" : "border-white/20"}`}
                    data-walkthrough-target="studio-portal-client-list"
                    data-testid="pro-client-row"
                  >
                    <CardContent className="p-4 flex flex-col gap-3">
                      <div className="flex items-start justify-between gap-2">
                        <div className="text-white font-bold text-base leading-tight">
                          {c.name}
                        </div>
                        {clientUnread > 0 && (
                          <div className="flex items-center gap-1.5 bg-orange-500/20 border border-orange-500/40 rounded-full px-2 py-0.5 flex-shrink-0">
                            <span className="w-1.5 h-1.5 rounded-full bg-orange-500 animate-pulse" />
                            <span className="text-xs font-semibold text-orange-300">
                              {clientUnread} new
                            </span>
                          </div>
                        )}
                      </div>

                        {isPhysician && !c.archived && c.clientUserId && glucoseSummaries[c.clientUserId] && (
                         <div className="rounded-lg border border-orange-500/25 bg-orange-500/10 px-3 py-2">
                           <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                             <span className="text-sm font-bold text-white">
                               Latest: {glucoseSummaries[c.clientUserId].latestReading.value}{" "}
                               {glucoseSummaries[c.clientUserId].latestReading.unit}
                             </span>
                             <span className="text-xs text-gray-200">
                               {formatGlucoseContext(glucoseSummaries[c.clientUserId].latestReading.context)}
                             </span>
                             <span className="text-xs text-gray-300">
                               {formatRelativeTime(glucoseSummaries[c.clientUserId].latestReading.recordedAt)}
                             </span>
                           </div>
                           {["above_range", "below_range"].includes(
                             glucoseSummaries[c.clientUserId].latestReading.rangeStatus,
                           ) && (
                             <p className="mt-1 text-[10px] font-semibold text-orange-200">
                               Outside configured patient range
                             </p>
                           )}
                         </div>
                       )}

                      <div className="flex items-center gap-2">
                        {c.archived ? (
                          adapter || c.dbBacked || c.clientUserId ? (
                            <p className="text-sm text-gray-300">{t("clients.archivedRecord")}</p>
                          ) : (
                            <TrashButton
                              onClick={() => deleteClient(c.id, c.name)}
                              size="sm"
                              confirm
                              confirmMessage={t("clients.permanentDeleteConfirm", { name: c.name })}
                              ariaLabel={t("clients.permanentDeleteLabel", { name: c.name })}
                              data-testid={`button-delete-client-${c.id}`}
                            />
                          )
                        ) : (
                          <>
                            <Button
                              data-walkthrough-target="studio-portal-archive"
                              onClick={() => setArchivePendingClient(c)}
                              variant="outline"
                              size="sm"
                              className="bg-orange-600/20 border-orange-500/30 text-orange-300"
                              data-testid={`button-archive-client-${c.id}`}
                            >
                              <Archive className="h-4 w-4 mr-1" />
                              {t("clients.archive")}
                            </Button>
                            <Button
                              data-walkthrough-target="studio-portal-open"
                              onClick={() => openFolder(c)}
                              size="sm"
                              className={`text-white active:scale-[0.98] ${clientUnread > 0 ? "bg-orange-500 hover:bg-orange-600" : "bg-purple-600"}`}
                              data-testid="button-open-client"
                            >
                              <FolderOpen className="h-4 w-4 mr-1" />
                              {t("clients.open")}{clientUnread > 0 ? ` (${clientUnread})` : ""}
                            </Button>
                          </>
                        )}
                      </div>

                      {(c.dbBacked || c.role || getBuilderBadge(c)) && (
                        <div data-walkthrough-target="studio-portal-status" className="flex gap-2 flex-wrap">
                          {c.dbBacked && !c.archived && (
                            <div className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium bg-green-500/30 text-green-200 border border-green-400/30">
                              <LinkIcon className="h-3 w-3" />
                              {t("clients.linked")}
                            </div>
                          )}
                          {c.role && (
                            <div className="inline-block px-2 py-0.5 rounded-full text-xs font-medium bg-purple-500/30 text-purple-200 border border-purple-400/30">
                              {c.role === "doctor"
                                ? "Doctor"
                                : c.role === "np"
                                  ? "NP"
                                  : c.role === "rn"
                                    ? "RN"
                                    : c.role === "pa"
                                      ? "PA"
                                      : c.role === "nutritionist"
                                        ? "Nutritionist"
                                        : c.role === "dietitian"
                                          ? "Dietitian"
                                          : "Trainer"}
                            </div>
                          )}
                          {getBuilderBadge(c) && (
                            <div className="inline-block px-2 py-0.5 rounded-full text-xs font-medium bg-orange-500/30 text-orange-200 border border-orange-400/30">
                              {getBuilderBadge(c)}
                            </div>
                          )}
                        </div>
                      )}
                    </CardContent>
                  </Card>
                );
              })
          )}
        </div>
      </div>

      <AnimatePresence>
        {toast && (
          <motion.div
            initial={{ opacity: 0, y: 40, scale: 0.95 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 40, scale: 0.95 }}
            className="fixed bottom-24 z-50 flex items-center gap-3 bg-black/90 border border-orange-500/40 rounded-full px-4 py-3 shadow-2xl"
            style={{ left: "50%", transform: "translateX(-50%)", maxWidth: "calc(100vw - 32px)" }}
          >
            <div className="relative shrink-0">
              <MessageSquare className="h-4 w-4 text-orange-400" />
              <span className="absolute -top-1 -right-1 w-2 h-2 rounded-full bg-orange-500 animate-pulse" />
            </div>
            <span className="text-sm text-white font-medium whitespace-nowrap">{toast}</span>
            <button onClick={() => setToast(null)} className="text-white/40 active:text-white ml-1 shrink-0">
              <X className="h-3.5 w-3.5" />
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      <Suspense fallback={null}><InformationModal
        open={mobileGateOpen}
        onOpenChange={setMobileGateOpen}
        title={t("clients.desktopRequired")}
        description={t("clients.desktopRequiredDescription")}
        children={null}
      /></Suspense>

      {adapter ? (folderOpen && folderClient && adapter.renderFolder?.({
        client: folderClient,
        onClose: () => { setFolderOpen(false); void loadFromAdapter(); },
      })) : <Suspense fallback={null}><ProClientFolderModal
        client={folderClient}
        open={folderOpen}
        onOpenChange={(open) => {
          setFolderOpen(open);
          if (!open) {
            fetchUnreadSummary();
          }
        }}
        onNavigate={setLocation}
        isPhysician={isPhysician}
      /></Suspense>}

      {archivePendingClient && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 px-4">
          <div className="bg-zinc-900 border border-white/10 rounded-2xl p-6 max-w-sm w-full flex flex-col gap-4 shadow-2xl">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-full bg-orange-500/20 border border-orange-500/40 flex items-center justify-center flex-shrink-0">
                <Link2Off className="h-5 w-5 text-orange-400" />
              </div>
              <div>
                <div className="text-white font-bold text-base">{t("clients.archiveTitle", { name: archivePendingClient.name })}</div>
                <div className="text-white/50 text-xs mt-0.5">{t("clients.archiveSubtitle")}</div>
              </div>
            </div>
            <p className="text-white/70 text-sm leading-relaxed">
              {t("clients.archiveBody", { name: archivePendingClient.name })}
            </p>
            <div className="flex gap-3">
              <Button
                className="flex-1 bg-white/10 border border-white/20 text-white hover:bg-white/20"
                onClick={() => setArchivePendingClient(null)}
              >
                {t("clients.cancel")}
              </Button>
              <Button
                className="flex-1 bg-orange-600 hover:bg-orange-700 text-white"
                onClick={() => {
                  archiveClient(archivePendingClient.id);
                  setArchivePendingClient(null);
                }}
              >
                {t("clients.archiveConfirm")}
              </Button>
            </div>
          </div>
        </div>
      )}
    </motion.div>
  );
}
