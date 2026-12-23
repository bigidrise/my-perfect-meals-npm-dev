/**
 * Saved copy of the Organization Dashboard for instant display while fresh data
 * loads. Entries are separate per user, organization and location. It is a
 * display copy only: the server still authorizes every request.
 */
const PREFIX = "mpm.businessDashboard.";
const TTL_MS = 10 * 60 * 1000;

type Snapshot = {
  userId: string;
  savedAt: number;
  activeWorkspace: { organizationId: string; locationId: string } | null;
  viewMode: string | null;
  [key: string]: any;
};

const memory = new Map<string, string>();
// Bumped on selection change and sign-out so a late background load cannot write.
let generation = 0;

type InFlightPrefetch = {
  userId: string;
  workspaceKey: string;
  generation: number;
  promise: Promise<Snapshot | null>;
};

let inFlightPrefetch: InFlightPrefetch | null = null;
let dashboardChunkPromise: Promise<unknown> | null = null;

/** Preloads the BusinessDashboard page chunk once so navigation never waits on it. */
export function preloadBusinessDashboardChunk(): void {
  if (!dashboardChunkPromise) {
    dashboardChunkPromise = import("@/pages/BusinessDashboard").catch(() => {
      dashboardChunkPromise = null;
    });
  }
}

const pointerKey = (userId: string) => `${PREFIX}current.${userId}`;
const entryPrefix = (userId: string) => `${PREFIX}snapshot.${userId}.`;
const hubKey = (userId: string) => `${PREFIX}hub.${userId}`;
const pilotGuidanceKey = (userId: string) => `${PREFIX}pilotGuidance.${userId}`;
const workspaceKey = (organizationId: string, locationId: string) => `${organizationId}:${locationId}`;

function get(key: string): string | null {
  if (memory.has(key)) return memory.get(key)!;
  try { return window.sessionStorage.getItem(key); } catch { return null; }
}
function set(key: string, value: string): void {
  memory.set(key, value);
  try { window.sessionStorage.setItem(key, value); } catch { /* memory copy still applies */ }
}
function removeByPrefix(prefix: string): void {
  for (const key of [...memory.keys()]) if (key.startsWith(prefix)) memory.delete(key);
  try {
    for (const key of Object.keys(window.sessionStorage)) {
      if (key.startsWith(prefix)) window.sessionStorage.removeItem(key);
    }
  } catch { /* storage unavailable */ }
}

export function readDashboardSnapshot<T extends Snapshot>(userId?: string): T | null {
  if (!userId) return null;
  const current = get(pointerKey(userId));
  if (!current) return null;
  try {
    const parsed = JSON.parse(get(entryPrefix(userId) + current) ?? "null") as T | null;
    const workspace = parsed?.activeWorkspace;
    if (
      !parsed || parsed.userId !== userId || !workspace ||
      workspaceKey(workspace.organizationId, workspace.locationId) !== current ||
      !parsed.viewMode || parsed.viewMode === "none" ||
      Date.now() - parsed.savedAt >= TTL_MS
    ) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function writeDashboardSnapshot(snapshot: Snapshot): void {
  const workspace = snapshot.activeWorkspace;
  if (!snapshot.userId || !workspace) return;
  const current = workspaceKey(workspace.organizationId, workspace.locationId);
  set(entryPrefix(snapshot.userId) + current, JSON.stringify(snapshot));
  set(pointerKey(snapshot.userId), current);
}

export function readOrganizationHubSnapshot<T extends { userId: string; savedAt: number }>(
  userId?: string,
): T | null {
  if (!userId) return null;
  try {
    const parsed = JSON.parse(get(hubKey(userId)) ?? "null") as T | null;
    if (!parsed || parsed.userId !== userId || Date.now() - parsed.savedAt >= TTL_MS) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function writeOrganizationHubSnapshot<T extends { userId: string; savedAt: number }>(
  snapshot: T,
): void {
  if (!snapshot.userId) return;
  set(hubKey(snapshot.userId), JSON.stringify(snapshot));
}

export function readPilotGuidanceSnapshot<T extends { organizationId?: string }>(
  userId?: string,
  organizationId?: string | null,
): T | null {
  if (!userId) return null;
  try {
    const parsed = JSON.parse(get(pilotGuidanceKey(userId)) ?? "null") as {
      userId: string;
      savedAt: number;
      data: T;
    } | null;
    if (!parsed || parsed.userId !== userId || Date.now() - parsed.savedAt >= TTL_MS) return null;
    if (organizationId && parsed.data?.organizationId && parsed.data.organizationId !== organizationId) {
      return null;
    }
    return parsed.data;
  } catch {
    return null;
  }
}

export function writePilotGuidanceSnapshot<T>(userId: string | undefined, data: T): void {
  if (!userId) return;
  set(pilotGuidanceKey(userId), JSON.stringify({ userId, savedAt: Date.now(), data }));
}

export function clearDashboardSnapshot(userId?: string): void {
  if (!userId) return;
  generation += 1;
  if (inFlightPrefetch?.userId === userId) inFlightPrefetch = null;
  removeByPrefix(entryPrefix(userId));
  removeByPrefix(pointerKey(userId));
  removeByPrefix(hubKey(userId));
  removeByPrefix(pilotGuidanceKey(userId));
}

export function clearAllDashboardSnapshots(): void {
  generation += 1;
  inFlightPrefetch = null;
  removeByPrefix(PREFIX);
}

/** Call after the server accepts a new organization/location selection. */
export function noteWorkspaceSelected(userId: string | undefined, organizationId: string, locationId: string): void {
  if (!userId) return;
  const next = workspaceKey(organizationId, locationId);
  if (get(pointerKey(userId)) === next) return;
  generation += 1;
  if (inFlightPrefetch?.userId === userId && inFlightPrefetch.workspaceKey !== next) {
    inFlightPrefetch = null;
  }
  set(pointerKey(userId), next);
}

/**
 * If a prefetch for this user's active workspace is already running, wait for
 * its primary dashboard snapshot instead of firing a duplicate /api/business/mine.
 */
export async function awaitInFlightBusinessDashboardPrefetch<T extends Snapshot>(
  userId?: string,
): Promise<T | null> {
  if (!userId || !inFlightPrefetch) return null;
  const active = inFlightPrefetch;
  const currentPointer = get(pointerKey(userId));
  if (
    active.userId !== userId ||
    active.generation !== generation ||
    (currentPointer && currentPointer !== active.workspaceKey)
  ) {
    return null;
  }
  const result = await active.promise;
  if (!result || active.generation !== generation) return null;
  return result as T;
}

/** Loads the owner/admin dashboard for the already-active workspace ahead of time. */
export async function prefetchBusinessDashboard({ userId, workspaceOptions, activeWorkspace, headers }: {
  userId: string;
  workspaceOptions: unknown[];
  activeWorkspace: { organizationId: string; locationId: string };
  headers: Record<string, string>;
}): Promise<void> {
  const targetKey = workspaceKey(activeWorkspace.organizationId, activeWorkspace.locationId);
  if (
    inFlightPrefetch &&
    inFlightPrefetch.userId === userId &&
    inFlightPrefetch.workspaceKey === targetKey &&
    inFlightPrefetch.generation === generation
  ) {
    await inFlightPrefetch.promise;
    return;
  }
  const started = generation;
  const request = { headers, credentials: "include" as const, cache: "no-store" as const };
  const matches = (workspace?: { organizationId?: string; locationId?: string }) =>
    workspace?.organizationId === activeWorkspace.organizationId &&
    workspace?.locationId === activeWorkspace.locationId;

  const primaryPromise = (async (): Promise<Snapshot | null> => {
    try {
      const response = await fetch("/api/business/mine", request);
      if (started !== generation) return null;
      if (!response.ok) {
        // Owner/admin access is gone: do not keep showing the saved owner view.
        const saved = readDashboardSnapshot(userId);
        if ((response.status === 403 || response.status === 404) &&
          (saved?.viewMode === "owner" || saved?.viewMode === "admin")) clearDashboardSnapshot(userId);
        return null;
      }
      const ownerData = await response.json();
      if (started !== generation || !matches(ownerData.workspace)) return null;
      const previous = readDashboardSnapshot(userId);
      const resolvedWorkspace = {
        ...activeWorkspace,
        ...(ownerData.workspace ?? {}),
      };
      const resolvedOptions = Array.isArray(ownerData.workspaceOptions)
        ? ownerData.workspaceOptions
        : workspaceOptions;
      const snapshot: Snapshot = {
        userId,
        savedAt: Date.now(),
        workspaceOptions: resolvedOptions,
        activeWorkspace: resolvedWorkspace,
        ownerData,
        memberData: null,
        viewMode: ownerData.callerRole === "admin" ? "admin" : "owner",
        affiliateSummary: previous && matches(previous.activeWorkspace ?? undefined) ? previous.affiliateSummary : null,
      };
      writeDashboardSnapshot(snapshot);
      return snapshot;
    } catch {
      return null;
    }
  })();

  const entry: InFlightPrefetch = {
    userId,
    workspaceKey: targetKey,
    generation: started,
    promise: primaryPromise,
  };
  inFlightPrefetch = entry;

  const snapshot = await primaryPromise;
  if (inFlightPrefetch === entry) inFlightPrefetch = null;
  if (!snapshot || started !== generation) return;

  try {
    const affiliate = await fetch("/api/affiliate/dashboard", request);
    if (!affiliate.ok || started !== generation) return;
    const affiliateSummary = await affiliate.json();
    if (started !== generation) return;
    writeDashboardSnapshot({ ...snapshot, affiliateSummary });
  } catch {
    // Prefetch is optional; the dashboard loads normally without it.
  }
}
