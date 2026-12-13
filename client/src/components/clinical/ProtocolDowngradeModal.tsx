import { useState } from "react";
import { useConsumerCopy } from "@/i18n/useConsumerCopy";
import { UniversalDialog } from "@/components/ui/universal-modal";
import { DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Loader2, CheckCircle2, BookOpen, TrendingUp } from "lucide-react";
import { apiUrl } from "@/lib/resolveApiBase";
import { getAuthHeaders } from "@/lib/auth";
import type { LabDowngradeSignal } from "@shared/clinical/protocolDecision";
import { refreshClinicalProtocols } from "@/hooks/useEffectiveClinicalProtocols";

const CITATIONS: Record<string, string> = {
  "thyroid-support": "ATA / AACE / Endocrine Society Guidelines",
  "heart-failure":   "ACC / AHA Heart Failure Guidelines",
  "kidney-disease":  "KDIGO / NKF Clinical Practice Guidelines",
  "liver-disease":   "AASLD / EASL Liver Disease Guidelines",
  "liver-support":   "AASLD / NIH Nutritional Support Guidelines",
};

function labelNormalField(field: string): string {
  const map: Record<string, string> = {
    tsh:                      "TSH",
    free_t4:                  "Free T4",
    free_t3:                  "Free T3",
    reverse_t3:               "Reverse T3",
    tpo_antibodies:           "TPO Antibodies",
    thyroglobulin_antibodies: "Thyroglobulin Antibodies",
    ldl:                      "LDL Cholesterol",
    blood_pressure_systolic:  "Systolic Blood Pressure",
    ejection_fraction:        "Ejection Fraction",
    creatinine:               "Creatinine",
    bun:                      "BUN",
    alt:                      "ALT (liver enzyme)",
    ast:                      "AST (liver enzyme)",
    bilirubin:                "Bilirubin",
    albumin:                  "Albumin",
  };
  return map[field] ?? field;
}

interface ProtocolDowngradeModalProps {
  open: boolean;
  onClose: () => void;
  signal: LabDowngradeSignal;
  labId: number | null;
  onRemoved: () => void;
  physicianLocked?: boolean;
}

export default function ProtocolDowngradeModal({
  open,
  onClose,
  signal,
  labId,
  onRemoved,
  physicianLocked = false,
}: ProtocolDowngradeModalProps) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const { t: displayT } = useConsumerCopy();
  const citation = CITATIONS[signal.protocol];

  async function postDecision(status: "removed" | "advisory") {
    setBusy(true);
    setError("");
    try {
      const res = await fetch(apiUrl("/api/biometrics/labs/recommendation"), {
        method: "POST",
        headers: { "Content-Type": "application/json", ...getAuthHeaders() },
        credentials: "include",
        body: JSON.stringify({
          protocol: signal.protocol,
          status,
          labId:    labId ?? null,
          reason:   signal.reason,
        }),
      });
      if (!res.ok) throw new Error("Request failed");
      refreshClinicalProtocols();
      if (status === "removed") onRemoved();
      else onClose();
    } catch {
      setError("This decision was not saved. Your protocol was not changed. Refresh or contact your care team for review.");
    } finally {
      setBusy(false);
    }

  }

  return (
    <UniversalDialog rawLayout open={open} onOpenChange={(o) => { if (!o && !busy) onClose(); }} className="bg-[#0a1a0e] border-emerald-500/25 text-white max-w-md rounded-2xl p-0 overflow-hidden shadow-2xl">

        {/* Header band */}
        <div className="bg-gradient-to-r from-emerald-900/60 to-teal-900/40 px-6 pt-6 pb-4 border-b border-emerald-500/20">
          <DialogHeader>
            <div className="flex items-center gap-2 mb-2">
              <TrendingUp className="w-5 h-5 text-emerald-400 shrink-0" />
              <span className="text-[10px] font-semibold tracking-widest text-emerald-400/80 uppercase">
                {displayT("Review your nutrition guidance")}
              </span>
            </div>
            <DialogTitle className="text-white text-xl font-bold leading-snug">
              {displayT("Review the measurements you entered.")}
            </DialogTitle>
            <DialogDescription className="text-emerald-300/70 text-sm mt-1">
              {displayT(signal.protocolLabel)} {displayT("— this entry does not establish that a medical condition has resolved")}
            </DialogDescription>
          </DialogHeader>
        </div>

        {/* Body */}
        <div className="px-6 py-4 space-y-4">

          {/* Plain language explanation */}
          <p className="text-sm text-white/80 leading-relaxed">
            {displayT("Your recent lab results show that the markers used for")}{" "}
            <span className="text-emerald-300 font-medium">{displayT(signal.protocolLabel)}</span> {displayT("are now within a healthy range. You can choose to keep your current plan, or deactivate the protocol and return to your Anti-Inflammatory foundation.")}
          </p>

          {/* Normalized markers */}
          {signal.normalFields.length > 0 && (
            <div className="bg-emerald-900/25 border border-emerald-500/20 rounded-xl px-4 py-3 space-y-1.5">
              <p className="text-[10px] text-emerald-400/70 uppercase tracking-widest font-semibold mb-2">
                {displayT("Markers now within normal range")}
              </p>
              {signal.normalFields.map((f) => (
                <div key={f} className="flex items-center gap-2">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                  <span className="text-xs text-white/75">{displayT(labelNormalField(f))}</span>
                </div>
              ))}
            </div>
          )}

          {/* What deactivating means */}
          <div className="bg-white/5 border border-white/10 rounded-xl px-4 py-3">
            <p className="text-xs text-white/55 leading-relaxed">
              {displayT("Deactivating")}{" "}
              <span className="text-white/75">{displayT(signal.protocolLabel)}</span> {displayT("means your meals will follow the broad Anti-Inflammatory plan without the specialized modifications. You can re-activate it at any time if your numbers change.")}
            </p>
          </div>

          {/* Citation */}
          {citation && (
            <div className="flex items-start gap-2 text-xs text-white/35">
              <BookOpen className="w-3.5 h-3.5 mt-0.5 shrink-0 text-white/25" />
              <span>{citation}</span>
            </div>
          )}
        </div>

        {/* Footer buttons */}
        {error && <p role="alert" className="px-6 text-sm text-red-300">{displayT(error)}</p>}
        {physicianLocked && <p className="px-6 text-sm text-amber-200">{displayT("Your clinical assignments require care-team review. This entry does not authorize stopping physician-directed guidance.")}</p>}
        <div className="px-6 pb-6 pt-2 flex flex-col-reverse gap-2.5">
          <Button
            className="w-full h-auto min-h-11 py-2.5 px-4 whitespace-normal text-center leading-snug bg-white/10 border border-white/15 text-white font-semibold active:bg-white/20 transition"
            disabled={busy}
            onClick={() => postDecision("advisory")}
          >
            {busy ? <Loader2 className="w-4 h-4 animate-spin mr-2 shrink-0" /> : null}
            {displayT("Stay the Same")}
          </Button>
          <Button
            className="w-full h-auto min-h-11 py-2.5 px-4 whitespace-normal text-center leading-snug bg-emerald-700 hover:bg-emerald-600 text-white font-semibold"
            disabled={busy || physicianLocked}
            onClick={() => postDecision("removed")}
          >
            {busy && <Loader2 className="w-4 h-4 animate-spin mr-2 shrink-0" />}
            {displayT("Turn Off Self-Managed {{protocol}}", { protocol: displayT(signal.protocolLabel) })}
          </Button>
        </div>
    </UniversalDialog>
  );
}
