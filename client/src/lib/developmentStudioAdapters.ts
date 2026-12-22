import { apiRequest } from "./queryClient";
import { getDemoMessages, getDemoPatient } from "./demoProfessional";
import { readDevelopmentDashboard, writeDevelopmentDashboard } from "./developmentPhysicianStudio";
import type { IsolatedClientReader } from "./isolatedClientReader";
import type { StudioCareTeamAdapter, StudioRosterAdapter, StudioRosterMessage } from "./studioAdapters";
import type { DemoCareInvitation, DemoPatient } from "@shared/demoProfessional";
import type { DevelopmentDashboard } from "@shared/developmentStudio";
import type { ProfessionalGlucoseHistoryResponse, ProfessionalGlucosePeriod, ProfessionalGlucoseReading } from "@shared/professionalGlucose";

/** Synthetic-workspace adapters. Every request here stays under /api/demo-professional. */
type Patient = Pick<DemoPatient, "id" | "label" | "scenario">;

export const syntheticPatientEmail = (index: number) => `test-patient-${index + 1}@synthetic.invalid`;

const invitationPath = (workspaceId: string, patientId: string) =>
  `/api/demo-professional/workspaces/${encodeURIComponent(workspaceId)}/patients/${encodeURIComponent(patientId)}/invitation`;

const unavailable = (what: string) => async (): Promise<never> => {
  throw new Error(`${what} is not available in the Development test workspace. Nothing was changed.`);
};

export function createDevelopmentCareTeamAdapter(workspaceId: string, patients: Patient[]): StudioCareTeamAdapter {
  return {
    emailPlaceholder: syntheticPatientEmail(0),
    async invite({ email }) {
      const index = patients.findIndex((_, i) => syntheticPatientEmail(i) === email.trim().toLowerCase());
      if (index < 0) {
        const allowed = patients.map((p, i) => `${syntheticPatientEmail(i)} (${p.label})`).join(", ");
        throw new Error(`Nothing was sent. This test workspace only accepts its own test addresses: ${allowed || "no test patients are loaded"}.`);
      }
      const path = invitationPath(workspaceId, patients[index].id);
      const { invitation } = await apiRequest<{ invitation: DemoCareInvitation }>(path, { method: "POST", body: JSON.stringify({}) });
      if (invitation.state !== "accepted") {
        await apiRequest(`${path}/accept`, { method: "POST", body: JSON.stringify({ key: invitation.code }) });
      }
      return `Test connection ready for ${patients[index].label}. Client acceptance was simulated. No email was sent, and the selected role is not stored in this test workspace.`;
    },
    saveAvailability: unavailable("Saving availability"),
  };
}

export function createDevelopmentRosterAdapter(options: {
  workspaceId: string;
  patients: Patient[];
  /** Saved test dashboards exist only for the Development founder grant. */
  dashboards: boolean;
  messages: boolean;
  openClient?: StudioRosterAdapter["openClient"];
  renderFolder?: StudioRosterAdapter["renderFolder"];
}): StudioRosterAdapter {
  const { workspaceId, patients, dashboards, messages } = options;
  const flags: Record<string, Record<string, boolean | undefined> | undefined> = {};
  const seenKey = `mpm.demo.seenMessages.${workspaceId}`;
  const seen = (): string[] => {
    try { return JSON.parse(globalThis.sessionStorage?.getItem(seenKey) ?? "[]"); } catch { return []; }
  };
  const patientMessages = async (patient: Patient): Promise<StudioRosterMessage[]> => {
    if (!messages) return [];
    const read = seen();
    const result = await getDemoMessages(workspaceId, patient.id);
    return result.messages.map(message => ({
      id: message.id, body: message.text, clientUserId: patient.id, clientName: patient.label,
      createdAt: "", isUnread: !read.includes(patient.id),
    }));
  };
  const dashboard = async (patientId: string) =>
    dashboards ? readDevelopmentDashboard(workspaceId, patientId) : null;
  const update = async (patientId: string, change: (current: DevelopmentDashboard) => DevelopmentDashboard) => {
    if (!dashboards) await unavailable("Saving this change")();
    const current = await readDevelopmentDashboard(workspaceId, patientId);
    await writeDevelopmentDashboard(workspaceId, patientId, current.revision, change(current.dashboard));
  };
  return {
    async load() {
      const rows = await Promise.all(patients.map(async patient => {
        const saved = await dashboard(patient.id);
        // Archived means disconnected: read nothing else about this patient.
        if (saved?.dashboard.archived) return { patient, saved, invitation: null, inbox: [], latest: undefined };
        const [invitation, inbox, detail] = await Promise.all([
          apiRequest<{ invitation: DemoCareInvitation | null }>(invitationPath(workspaceId, patient.id)),
          patientMessages(patient),
          getDemoPatient(workspaceId, patient.id),
        ]);
        flags[patient.id] = saved?.dashboard.targets.flags;
        const latest = [...detail.glucose].sort((a, b) => b.recordedAt.localeCompare(a.recordedAt))[0];
        return { patient, saved, invitation: invitation.invitation, inbox, latest };
      }));
      return {
        clients: rows.map(({ patient, saved, invitation }) => ({
          id: patient.id, clientUserId: patient.id, name: patient.label, notes: patient.scenario,
          role: "doctor" as const, workspace: "clinician" as const,
          assignedBuilder: saved?.dashboard.assignedBuilder,
          archived: saved?.dashboard.archived ?? false,
          dbBacked: invitation?.state === "accepted",
        })),
        unread: Object.fromEntries(rows.map(row => [row.patient.id, row.inbox.filter(m => m.isUnread).length])
          .filter(([, count]) => count)),
        glucose: Object.fromEntries(rows.filter(row => row.latest).map(row => [row.patient.id, {
          clientUserId: row.patient.id, latestReading: syntheticReading(row.latest!),
        }])),
      };
    },
    inbox: async () => (await Promise.all(patients.map(async patient =>
      (await dashboard(patient.id))?.dashboard.archived ? [] : patientMessages(patient)))).flat(),
    markRead(patientId) {
      globalThis.sessionStorage?.setItem(seenKey, JSON.stringify([...new Set([...seen(), patientId])]));
    },
    archive: id => update(id, current => ({ ...current, archived: true })),
    remove: unavailable("Permanently deleting a test patient"),
    protocolFlags: id => flags[id],
    checkIns: {
      async load() {
        const all = await Promise.all(patients.map(async patient => {
          const saved = await dashboard(patient.id);
          if (saved?.dashboard.archived) return [];
          return (saved?.dashboard.followups ?? []).filter(row => !row.done).map(row => ({
            id: row.id, clientUserId: patient.id, clientName: patient.label, dueAt: row.dueAt, note: row.note, done: row.done,
          }));
        }));
        return all.flat().sort((a, b) => a.dueAt.localeCompare(b.dueAt));
      },
      async markDone(checkInId) {
        for (const patient of patients) {
          const saved = await dashboard(patient.id);
          if (!saved?.dashboard.followups.some(row => row.id === checkInId)) continue;
          await update(patient.id, current => ({
            ...current, followups: current.followups.map(row => row.id === checkInId ? { ...row, done: true } : row),
          }));
          return;
        }
        throw new Error("That test check-in no longer exists.");
      },
    },
    alerts: { load: async () => null, save: unavailable("Saving alert preferences") },
    activation: { load: async () => [], activate: unavailable("Client activation") },
    openClient: options.openClient,
    renderFolder: options.renderFolder,
  };
}

function syntheticReading(reading: DemoPatient["glucose"][number]): ProfessionalGlucoseReading {
  const [date, time] = reading.recordedAt.split("T");
  return {
    value: reading.value, unit: reading.unit, recordedAt: reading.recordedAt, context: reading.context,
    patientLocalDate: date, patientLocalTime: time.slice(0, 5), patientTimeZone: "UTC",
    note: null, targetRange: null, rangeStatus: "unavailable",
  };
}

function glucoseHistory(readings: DemoPatient["glucose"], periodDays: ProfessionalGlucosePeriod): ProfessionalGlucoseHistoryResponse {
  const since = Date.now() - periodDays * 86_400_000;
  const rows = readings.filter(r => Date.parse(r.recordedAt) >= since)
    .sort((a, b) => a.recordedAt.localeCompare(b.recordedAt)).map(syntheticReading);
  const latest = rows[rows.length - 1] ?? null;
  const ageHours = latest ? Math.round((Date.now() - Date.parse(latest.recordedAt)) / 3_600_000) : null;
  return {
    periodDays, unit: "mg/dL", patientTimeZone: "UTC", readings: rows, latestReading: latest, readingCount: rows.length,
    averagesByContext: [...new Set(rows.map(r => r.context))].map(context => {
      const matching = rows.filter(r => r.context === context);
      return { context, readingCount: matching.length,
        averageMgdl: Math.round(matching.reduce((sum, r) => sum + r.value, 0) / matching.length) };
    }),
    rangeCounts: { inRange: 0, aboveRange: 0, belowRange: 0, unavailable: rows.length },
    targetRanges: {}, targetStatus: "unavailable",
    freshness: { status: !latest ? "no_data" : ageHours! > 72 ? "stale" : "current", ageHours, staleAfterHours: 72 },
    dataStatus: rows.length ? "available" : "no_data",
  };
}

/** Feeds the folder's real panels. Missing records stay empty; nothing is invented. */
export function createDevelopmentFolderReader(
  targets: DevelopmentDashboard["targets"],
  glucose: DemoPatient["glucose"],
): IsolatedClientReader {
  return async path => {
    const [route, query] = path.split("?");
    if (route.endsWith("/macros")) return { kcal: 0, protein: 0, carbs: 0, starchyCarbs: 0, fibrousCarbs: 0, fat: 0 };
    if (route.endsWith("/macro-targets")) {
      const carbs = targets.starchyCarbs + targets.fibrousCarbs;
      return {
        calories: 4 * (targets.protein + carbs) + 9 * targets.fat, protein_g: targets.protein, carbs_g: carbs,
        starchyCarbs_g: targets.starchyCarbs, fibrousCarbs_g: targets.fibrousCarbs, fat_g: targets.fat,
        hasTargets: targets.protein + carbs + targets.fat > 0,
      };
    }
    if (route.endsWith("/body-composition/latest")) return { entry: null };
    if (route.endsWith("/program-history") || route.endsWith("/biometrics/weight")) return { history: [] };
    if (route.startsWith("/api/biometrics/labs/")) return { labs: null };
    if (route.endsWith("/nutrition-strategy")) return { hasData: false };
    if (route.endsWith("/glucose-history")) {
      return glucoseHistory(glucose, Number(new URLSearchParams(query).get("period")) as ProfessionalGlucosePeriod);
    }
    throw new Error("Not available in the Development test workspace");
  };
}
