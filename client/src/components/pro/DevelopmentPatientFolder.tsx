import { useEffect, useMemo, useRef, useState } from "react";
import { IsolatedClientReaderContext } from "@/lib/isolatedClientReader";
import { createDevelopmentFolderReader } from "@/lib/developmentStudioAdapters";
import ProClientFolderModal from "./ProClientFolderModal";
import { getDemoMessages, getDemoPatient } from "@/lib/demoProfessional";
import { readDevelopmentDashboard, writeDevelopmentDashboard, type DevelopmentDashboardResult } from "@/lib/developmentPhysicianStudio";
import type { DemoPatient } from "@shared/demoProfessional";

export default function DevelopmentPatientFolder({ workspaceId, patient, onClose, navigate }: {
  workspaceId: string; patient: Pick<DemoPatient, "id" | "label" | "scenario">;
  onClose(): void; navigate(path: string): void;
}) {
  const [result, setResult] = useState<DevelopmentDashboardResult | null>(null);
  const [messages, setMessages] = useState<DemoPatient["messages"]>([]);
  const [error, setError] = useState("");
  const [glucose, setGlucose] = useState<DemoPatient["glucose"]>([]);
  const mounted = useRef(true);
  const inFlight = useRef(false);
  useEffect(() => {
    let active = true; mounted.current = true;
    Promise.all([readDevelopmentDashboard(workspaceId, patient.id), getDemoMessages(workspaceId, patient.id), getDemoPatient(workspaceId, patient.id)])
      .then(([dashboard, conversation, detail]) => { if (active) { setResult(dashboard); setMessages(conversation.messages); setGlucose(detail.glucose); } })
      .catch(e => { if (active) setError(e instanceof Error ? e.message : "Could not open the test folder."); });
    return () => { active = false; mounted.current = false; };
  }, [workspaceId, patient.id]);
  const targets = result?.dashboard.targets;
  const reader = useMemo(() => targets ? createDevelopmentFolderReader(targets, glucose) : null, [targets, glucose]);
  if (!result) return <div className="rounded-xl border border-orange-300/30 bg-black/50 p-4 text-white">
    <p role={error ? "alert" : "status"}>{error || "Opening authorized test folder…"}</p><button onClick={onClose}>Close folder</button>
  </div>;
  return <IsolatedClientReaderContext.Provider value={reader}><ProClientFolderModal
    client={{ id: patient.id, name: patient.label, role: "doctor", workspace: "clinician", assignedBuilder: result.dashboard.assignedBuilder }}
    open onOpenChange={open => { if (!open) onClose(); }} onNavigate={navigate} isPhysician
    syntheticSource={{
      messages, targets: result.dashboard.targets, note: result.dashboard.context.coachNote ?? "",
      onSaveNote: async body => {
        if (inFlight.current) throw new Error("A test note is already saving.");
        inFlight.current = true;
        try {
          const existing = result.dashboard.context.coachNote;
          const next = await writeDevelopmentDashboard(workspaceId, patient.id, result.revision, {
            ...result.dashboard, context: { ...result.dashboard.context, coachNote: existing ? `${existing}\n\n${body}` : body },
          });
          if (mounted.current) setResult(next);
        } finally { inFlight.current = false; }
      },
    }}
  /></IsolatedClientReaderContext.Provider>;
}
