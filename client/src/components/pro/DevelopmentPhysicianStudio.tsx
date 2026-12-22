import { useTranslation } from "react-i18next";
import { useEffect, useMemo, useRef, useState } from "react";
import { useLocation } from "wouter";
import { useAuth } from "@/contexts/AuthContext";
import StudioPortal from "./StudioPortal";
import StudioCareTeam from "./StudioCareTeam";
import ProClients from "@/pages/pro/ProClients";
import ClinicianClientDashboard from "@/pages/pro/ClinicianClientDashboard";
import DevelopmentPatientFolder from "./DevelopmentPatientFolder";
import { createDevelopmentCareTeamAdapter, createDevelopmentRosterAdapter } from "@/lib/developmentStudioAdapters";
import { StudioLoadingPanel } from "./StudioLoadingPanel";
import { acknowledgeDemoOnly, getDemoContext, getDemoPatients } from "@/lib/demoProfessional";
import { authorizedDevelopmentStudio, readDevelopmentDashboard, writeDevelopmentDashboard, type DevelopmentDashboardResult } from "@/lib/developmentPhysicianStudio";
import type { DemoContext, DemoPatient } from "@shared/demoProfessional";
import type { DevelopmentDashboard } from "@shared/developmentStudio";

/** Data adapter only: renders the unified Studio components, never a replacement Studio. */
export default function DevelopmentPhysicianStudio() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const [location, navigate] = useLocation();
  const [context, setContext] = useState<DemoContext | null>(null);
  const [patients, setPatients] = useState<Pick<DemoPatient, "id" | "label" | "scenario">[]>([]);
  const [result, setResult] = useState<DevelopmentDashboardResult | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [retry, setRetry] = useState(0);
  const saveInFlight = useRef(false);
  const patientId = /^\/pro\/clients\/([^/]+)\/clinician$/.exec(location)?.[1];
  const current = useRef(true);
  const saved = useRef<DevelopmentDashboardResult | null>(null);

  useEffect(() => {
    current.current = true;
    let active = true;
    setLoading(true);
    setError("");
    setContext(null);
    setResult(null);
    saved.current = null;
    setPatients([]);
    (async () => {
      const ctx = await getDemoContext();
      if (!user?.id || !authorizedDevelopmentStudio(ctx, user.id)) {
        throw new Error("The existing Development physician authorization could not be verified. Live access remains blocked.");
      }
      if (!active) return;
      setContext(ctx);
      if (ctx.acknowledgmentRequired) return;
      const list = await getDemoPatients(ctx.workspace.id);
      if (!active) return;
      setPatients(list.patients);
      if (patientId) {
        if (!list.patients.some((p) => p.id === patientId)) {
          throw new Error("This patient is not part of your authorized synthetic workspace.");
        }
        const dashboard = await readDevelopmentDashboard(ctx.workspace.id, patientId);
        if (!active) return;
        saved.current = dashboard;
        setResult(dashboard);
      }
    })()
      .catch((e) => {
        if (active) setError(e instanceof Error ? e.message : "Unable to verify the Development workspace.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
      current.current = false;
    };
  }, [user?.id, location, retry]);

  const save = async (patch: Partial<DevelopmentDashboard>) => {
    if (!context || !patientId || !saved.current || saveInFlight.current) {
      throw new Error("A save is pending, or the test folder must be reopened.");
    }
    saveInFlight.current = true;
    try {
      const next = await writeDevelopmentDashboard(
        context.workspace.id,
        patientId,
        saved.current.revision,
        { ...saved.current.dashboard, ...patch },
      );
      if (!current.current) return;
      saved.current = next;
      setResult(next);
    } finally {
      saveInFlight.current = false;
    }
  };

  const refresh = () => setRetry((n) => n + 1);

  const workspaceId = context?.workspace.id ?? "";
  const careTeamAdapter = useMemo(
    () => createDevelopmentCareTeamAdapter(workspaceId, patients),
    [workspaceId, patients],
  );
  const canReadMessages = !!context?.grant.capabilities.includes("messages.read");
  const rosterAdapter = useMemo(
    () => createDevelopmentRosterAdapter({
      workspaceId,
      patients,
      dashboards: true,
      messages: canReadMessages,
      renderFolder: ({ client, onClose }) => {
        const patient = patients.find((p) => p.id === client.id);
        return patient ? (
          <DevelopmentPatientFolder key={patient.id} workspaceId={workspaceId} patient={patient} onClose={onClose} navigate={navigate} />
        ) : null;
      },
    }),
    [workspaceId, patients, canReadMessages, navigate],
  );

  if (loading) {
    return (
      <StudioLoadingPanel
        title="Opening your Physician Studio"
        detail="Verifying Development authorization and isolated patient data…"
      />
    );
  }
  if (error || !context) {
    return (
      <div className="p-6 text-white">
        <p role="alert">{error || "Development authorization is unavailable."}</p>
        <button onClick={refresh}>Retry access check</button>
      </div>
    );
  }

  const notice = (
    <section
      role="status"
      className="rounded-xl border border-orange-300/40 bg-black/30 px-4 py-3 text-white flex flex-wrap items-center justify-between gap-3"
    >
      <div className="min-w-0">
        <p className="text-sm font-semibold">
          {context.clinic?.name} · {t("studioConnectionCopy.syntheticOnly")}
        </p>
        <p className="text-xs text-white/75">
          {t("studioConnectionCopy.isolationNotice")}
        </p>
      </div>
      {context.acknowledgmentRequired && (
        <button
          onClick={async () => {
            try {
              await acknowledgeDemoOnly();
              refresh();
            } catch (e) {
              setError(e instanceof Error ? e.message : "Acknowledgment failed.");
            }
          }}
          className="shrink-0 rounded-lg bg-orange-600 hover:bg-orange-700 px-3 py-2 text-xs font-semibold text-white"
        >
          Acknowledge synthetic-only use
        </button>
      )}
    </section>
  );

  if (patientId && result) {
    const patient = patients.find((p) => p.id === patientId)!;
    return (
      <ClinicianClientDashboard
        syntheticSource={{
          client: {
            id: patientId,
            name: patient.label,
            workspace: "clinician",
            role: "doctor",
            assignedBuilder: result.dashboard.assignedBuilder,
          },
          dashboard: result.dashboard,
          save,
          notice,
        }}
      />
    );
  }

  if (["/pro-portal", "/pro/physician"].includes(location) || context.acknowledgmentRequired) {
    return <StudioPortal workspace="clinician" notice={notice} />;
  }

  if (location.startsWith("/care-team")) {
    return <StudioCareTeam workspace="clinician" adapter={careTeamAdapter} notice={notice} />;
  }

  return <ProClients workspace="clinician" adapter={rosterAdapter} notice={notice} />;
}
