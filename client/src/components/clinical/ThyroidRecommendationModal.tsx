import { useState } from "react";
import { useConsumerCopy } from "@/i18n/useConsumerCopy";
import { UniversalDialog } from "@/components/ui/universal-modal";
import { DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Loader2, FlaskConical, BookOpen, Activity } from "lucide-react";
import { apiUrl } from "@/lib/resolveApiBase";
import { getAuthHeaders } from "@/lib/auth";
import type { ThyroidLabSignal } from "@shared/clinical/protocolDecision";
import { refreshClinicalProtocols } from "@/hooks/useEffectiveClinicalProtocols";

const CITATION = "ATA / AACE / Endocrine Society Guidelines";

const CONFIDENCE_COLOR: Record<string, string> = {
  high:     "bg-red-500/20 text-red-300 border-red-500/30",
  moderate: "bg-amber-500/20 text-amber-300 border-amber-500/30",
  low:      "bg-blue-500/20 text-blue-300 border-blue-500/30",
};

function labelTrigger(field: string): string {
  const map: Record<string, string> = {
    tsh_high:                 "TSH (elevated)",
    tsh_low:                  "TSH (suppressed)",
    free_t4_low:              "Free T4 (low)",
    free_t3_low:              "Free T3 (low)",
    free_t4_high:             "Free T4 (high)",
    free_t3_high:             "Free T3 (high)",
    reverse_t3_high:          "Reverse T3 (high)",
    tpo_antibodies:           "TPO Antibodies",
    thyroglobulin_antibodies: "Thyroglobulin Antibodies",
  };
  return map[field] ?? field;
}

interface ThyroidRecommendationModalProps {
  open: boolean;
  onClose: () => void;
  signal: ThyroidLabSignal;
  labId: number | null;
  onAccepted: () => void;
  physicianLocked?: boolean;
}

export default function ThyroidRecommendationModal({
  open,
  onClose,
  signal,
  labId,
  onAccepted,
  physicianLocked = false,
}: ThyroidRecommendationModalProps) {
  const { t: displayT } = useConsumerCopy();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const confColor = CONFIDENCE_COLOR[signal.confidence] ?? CONFIDENCE_COLOR.low;

  async function postDecision(status: "accepted" | "rejected") {
    setBusy(true);
    setError("");
    try {
      const response = await fetch(apiUrl("/api/biometrics/labs/recommendation"), {
        method: "POST",
        headers: { "Content-Type": "application/json", ...getAuthHeaders() },
        credentials: "include",
        body: JSON.stringify({
          protocol: "thyroid-support",
          status,
          labId: labId ?? null,
          triggerFields: signal.triggerFields,
          confidenceLevel: signal.confidence,
          reason: signal.reason,
        }),
      });
      if (!response.ok) throw new Error("This decision could not be saved. Your protocol was not changed.");
      refreshClinicalProtocols();
      if (status === "accepted") onAccepted();
      else onClose();
    } catch {
      setError("This decision could not be saved. Your protocol was not changed. Contact your care team if review is required.");
    } finally {
      setBusy(false);
    }

  }

  return (
    <UniversalDialog rawLayout open={open} onOpenChange={(o) => { if (!o && !busy) onClose(); }} className="bg-[#0e1a1a] border-teal-500/20 text-white max-w-md rounded-2xl p-0 overflow-hidden">
        <DialogHeader className="px-6 pt-6 pb-3">
          <div className="flex items-center gap-2 mb-1">
            <FlaskConical className="w-4 h-4 text-teal-400 shrink-0" />
            <DialogTitle className="text-base font-semibold text-white leading-snug">
              {displayT("Thyroid Support Nutrition Modifier")}
            </DialogTitle>
          </div>
          <DialogDescription className="text-xs text-white/50">
            {displayT("Lab-based modifier — additive to your current nutrition protocol")}
          </DialogDescription>
        </DialogHeader>

        <div className="px-6 pb-4 space-y-4">
          {/* Confidence + autoimmune badges */}
          <div className="flex flex-wrap gap-2">
            <Badge
              variant="outline"
              className={`text-[10px] font-medium border px-2 py-0.5 rounded-full ${confColor}`}
            >
              {displayT("{{confidence}} confidence", { confidence: displayT(signal.confidence.charAt(0).toUpperCase() + signal.confidence.slice(1)) })}
            </Badge>
            {signal.isAutoimmune && (
              <Badge
                variant="outline"
                className="text-[10px] font-medium border px-2 py-0.5 rounded-full bg-teal-500/10 text-teal-300 border-teal-500/30"
              >
                {displayT("Autoimmune Pattern")}
              </Badge>
            )}
          </div>

          {/* Reason text */}
          <p className="text-sm text-white/80 leading-relaxed">{displayT(signal.reason)}</p>

          {/* Trigger fields */}
          {signal.triggerFields.length > 0 && (
            <div className="bg-white/5 rounded-xl p-3 space-y-1">
              <p className="text-[10px] text-white/40 uppercase tracking-wide mb-1">
                {displayT("Markers detected")}
              </p>
              {signal.triggerFields.map((f) => (
                <div key={f} className="flex items-center gap-2">
                  <Activity className="w-3 h-3 text-teal-400 shrink-0" />
                  <span className="text-xs text-white/70">{displayT(labelTrigger(f))}</span>
                </div>
              ))}
            </div>
          )}

          {/* What happens on accept */}
          <div className="bg-teal-900/20 border border-teal-500/20 rounded-xl px-4 py-3">
            <p className="text-xs text-teal-300/80 leading-relaxed">
              {displayT("Activating Thyroid Support adds selenium-rich foods, anti-inflammatory meal patterns, and medication-timing awareness to your meal guidance — without changing your current meal builder.")}
            </p>
          </div>

          {/* Citation */}
          <div className="flex items-start gap-2 text-xs text-white/40">
            <BookOpen className="w-3.5 h-3.5 mt-0.5 shrink-0 text-white/30" />
            <span>{CITATION}</span>
          </div>
        </div>

        {error && <p role="alert" className="px-6 text-sm text-red-300">{displayT(error)}</p>}
        {physicianLocked && <p className="px-6 text-sm text-amber-200">{displayT("Your clinical assignments require care-team review before activation.")}</p>}
        <div className="px-6 pb-6 pt-2 flex flex-col-reverse gap-2.5">
          <Button
            className="w-full h-auto min-h-11 py-2.5 px-4 whitespace-normal text-center leading-snug bg-white/10 border border-white/20 text-white hover:bg-white/20 active:bg-white/30 transition"
            disabled={busy}
            onClick={() => postDecision("rejected")}
          >
            {busy ? <Loader2 className="w-4 h-4 animate-spin mr-2 shrink-0" /> : null}
            {displayT("Stay the Same")}
          </Button>
          <Button
            className="w-full h-auto min-h-11 py-2.5 px-4 whitespace-normal text-center leading-snug bg-teal-700 hover:bg-teal-600 text-white font-semibold"
            disabled={busy || physicianLocked}
            onClick={() => { if (!physicianLocked) void postDecision("accepted"); }}
          >
            {busy ? <Loader2 className="w-4 h-4 animate-spin mr-2 shrink-0" /> : null}
            {displayT("Activate Thyroid Support")}
          </Button>
        </div>
    </UniversalDialog>
  );
}
