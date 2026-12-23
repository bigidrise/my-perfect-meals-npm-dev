/** @jest-environment jsdom */
import {
  awaitInFlightBusinessDashboardPrefetch,
  clearAllDashboardSnapshots, clearDashboardSnapshot, noteWorkspaceSelected,
  prefetchBusinessDashboard, readDashboardSnapshot, readOrganizationHubSnapshot,
  readPilotGuidanceSnapshot, writeDashboardSnapshot, writeOrganizationHubSnapshot,
  writePilotGuidanceSnapshot,
} from "../businessDashboardCache";

const workspace = (organizationId: string, locationId: string) => ({ organizationId, locationId });
const snapshot = (userId: string, organizationId: string, locationId: string) => ({
  userId, savedAt: Date.now(), activeWorkspace: workspace(organizationId, locationId),
  viewMode: "admin", ownerData: { name: `${userId}-${organizationId}-${locationId}` },
});
const reply = (status: number, body: unknown) => ({ ok: status === 200, status, json: async () => body });
const prefetch = () => prefetchBusinessDashboard({
  userId: "a", workspaceOptions: [], activeWorkspace: workspace("o1", "l1"), headers: {},
});
beforeEach(() => { clearAllDashboardSnapshots(); (global as any).fetch = jest.fn(); });

test("copies are separate per user, organization and location", () => {
  writeDashboardSnapshot(snapshot("a", "o1", "l1"));
  expect(readDashboardSnapshot("b")).toBeNull();
  noteWorkspaceSelected("a", "o1", "l2");
  expect(readDashboardSnapshot("a")).toBeNull();
  noteWorkspaceSelected("a", "o2", "l1");
  expect(readDashboardSnapshot("a")).toBeNull();
  noteWorkspaceSelected("a", "o1", "l1");
  expect(readDashboardSnapshot<any>("a")?.ownerData.name).toBe("a-o1-l1");
});

test("expires after ten minutes and is removed on clear or sign-out", () => {
  writeDashboardSnapshot({ ...snapshot("a", "o1", "l1"), savedAt: Date.now() - 10 * 60 * 1000 });
  expect(readDashboardSnapshot("a")).toBeNull();
  writeDashboardSnapshot(snapshot("a", "o1", "l1"));
  clearDashboardSnapshot("a");
  expect(readDashboardSnapshot("a")).toBeNull();
  writeDashboardSnapshot(snapshot("a", "o1", "l1"));
  clearAllDashboardSnapshots();
  expect(readDashboardSnapshot("a")).toBeNull();
  expect(Object.keys(sessionStorage).filter(key => key.startsWith("mpm.businessDashboard."))).toEqual([]);
});

test("prefetch saves only data that belongs to the active location", async () => {
  (fetch as jest.Mock).mockResolvedValueOnce(reply(200, { callerRole: "admin", workspace: workspace("o2", "l1") }));
  await prefetch();
  expect(readDashboardSnapshot("a")).toBeNull();
  (fetch as jest.Mock)
    .mockResolvedValueOnce(reply(200, { callerRole: "admin", workspace: workspace("o1", "l1") }))
    .mockResolvedValueOnce(reply(200, { canManage: true }));
  await prefetch();
  expect(readDashboardSnapshot<any>("a")).toMatchObject({ viewMode: "admin", affiliateSummary: { canManage: true } });
});

test("a late prefetch cannot write after sign-out or a new selection", async () => {
  for (const change of [clearAllDashboardSnapshots, () => noteWorkspaceSelected("a", "o2", "l1")]) {
    let release!: (value: unknown) => void;
    (fetch as jest.Mock).mockReturnValueOnce(new Promise(resolve => { release = resolve; }));
    const pending = prefetch();
    change();
    release(reply(200, { callerRole: "admin", workspace: workspace("o1", "l1") }));
    await pending;
    noteWorkspaceSelected("a", "o1", "l1");
    expect(readDashboardSnapshot("a")).toBeNull();
  }
});

test.each([403, 404])("lost access (%s) removes the saved owner view", async status => {
  writeDashboardSnapshot(snapshot("a", "o1", "l1"));
  (fetch as jest.Mock).mockResolvedValueOnce(reply(status, {}));
  await prefetch();
  expect(readDashboardSnapshot("a")).toBeNull();
});

test("re-selecting the same active workspace reuses an in-flight prefetch without duplicate fetch", async () => {
  let releaseMine!: (value: unknown) => void;
  (fetch as jest.Mock)
    .mockReturnValueOnce(new Promise(resolve => { releaseMine = resolve; }))
    .mockResolvedValueOnce(reply(200, { canManage: true }));
  noteWorkspaceSelected("a", "o1", "l1");
  const pending = prefetch();
  // Clicking the already-selected workspace must not cancel the in-flight prefetch.
  noteWorkspaceSelected("a", "o1", "l1");
  const awaited = awaitInFlightBusinessDashboardPrefetch<any>("a");
  releaseMine(reply(200, {
    callerRole: "owner",
    workspace: { organizationId: "o1", organizationName: "Org 1", locationId: "l1", locationName: "Main" },
    workspaceOptions: [{ id: "o1", name: "Org 1", role: "owner", locations: [] }],
  }));
  const reused = await awaited;
  await pending;
  expect(reused?.viewMode).toBe("owner");
  expect(reused?.activeWorkspace?.organizationName).toBe("Org 1");
  expect(fetch).toHaveBeenCalledTimes(2); // 1x /mine + 1x /affiliate
});

test("switching to a different workspace ignores an in-flight prefetch for the old one", async () => {
  let releaseMine!: (value: unknown) => void;
  (fetch as jest.Mock).mockReturnValueOnce(new Promise(resolve => { releaseMine = resolve; }));
  noteWorkspaceSelected("a", "o1", "l1");
  const pending = prefetch();
  noteWorkspaceSelected("a", "o2", "l2");
  const reused = await awaitInFlightBusinessDashboardPrefetch<any>("a");
  expect(reused).toBeNull();
  releaseMine(reply(200, { callerRole: "owner", workspace: workspace("o1", "l1") }));
  await pending;
});

test("OrganizationHub and GuidedBusinessPilot caches are user-isolated and cleared on sign-out", () => {
  writeOrganizationHubSnapshot({ userId: "a", savedAt: Date.now(), organizations: [{ id: "o1" }] });
  writePilotGuidanceSnapshot("a", { active: true, organizationId: "o1" });
  expect(readOrganizationHubSnapshot<any>("a")?.organizations).toHaveLength(1);
  expect(readOrganizationHubSnapshot("b")).toBeNull();
  expect(readPilotGuidanceSnapshot<any>("a", "o1")?.active).toBe(true);
  expect(readPilotGuidanceSnapshot<any>("a", "o2")).toBeNull();
  expect(readPilotGuidanceSnapshot("b")).toBeNull();
  clearAllDashboardSnapshots();
  expect(readOrganizationHubSnapshot("a")).toBeNull();
  expect(readPilotGuidanceSnapshot("a")).toBeNull();
});
