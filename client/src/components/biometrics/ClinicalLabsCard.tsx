import { useState, useEffect } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { apiUrl } from "@/lib/resolveApiBase";
import { getAuthHeaders } from "@/lib/auth";
import { apiRequest } from "@/lib/apiRequest";
import { useToast } from "@/hooks/use-toast";
import {
  FlaskConical, Loader2, Save,
  ChevronDown, ChevronUp,
  Heart, Droplets, Brain, Beaker, Activity, Flame, Wind, Ribbon,
  ShieldCheck, Lock,
} from "lucide-react";

import ProtocolRecommendationModal from "@/components/clinical/ProtocolRecommendationModal";
import { useConsumerCopy } from "@/i18n/useConsumerCopy";
import ThyroidRecommendationModal from "@/components/clinical/ThyroidRecommendationModal";
import ProtocolDowngradeModal from "@/components/clinical/ProtocolDowngradeModal";
import type {
  LabProtocolSignal,
  ThyroidLabSignal,
  HormoneLabSignal,
  LabDowngradeSignal,
} from "@shared/clinical/protocolDecision";

interface OncologySupportCtx {
  enabled: boolean;
  source?: string;
  locked?: boolean;
  ownerName?: string | null;
  symptoms?: string[];
  emphasis?: { highProteinNutrientDensity?: boolean };
}

function todayIso() {
  return new Date().toISOString().split("T")[0];
}

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface LabValues {
  // Cardiac & Metabolic
  ldl: string;
  hdl: string;
  triglycerides: string;
  blood_pressure_systolic: string;
  blood_pressure_diastolic: string;
  ejection_fraction: string;
  // Diabetes & Insulin
  a1c: string;
  glucose: string;
  fasting_insulin: string;
  // Hormonal / Stress + Sex Hormones (Phase 5)
  cortisol: string;
  total_testosterone: string;
  free_testosterone: string;
  estradiol: string;
  progesterone: string;
  shbg: string;
  lh: string;
  fsh: string;
  dhea_s: string;
  // Liver Panel
  alt: string;
  ast: string;
  bilirubin: string;
  albumin: string;
  // Thyroid Panel (Phase 5: +reverse_t3)
  tsh: string;
  free_t4: string;
  free_t3: string;
  reverse_t3: string;
  tpo_antibodies: string;
  thyroglobulin_antibodies: string;
  // Kidney / Renal
  creatinine: string;
  bun: string;
  inr: string;
  // Inflammation & Recovery
  crp: string;
  // Oncology & Recovery
  prealbumin: string;
  // Metadata
  notes: string;
  lab_date: string;
}

const EMPTY_LABS: LabValues = {
  ldl: "", hdl: "", triglycerides: "",
  blood_pressure_systolic: "", blood_pressure_diastolic: "", ejection_fraction: "",
  a1c: "", glucose: "", fasting_insulin: "",
  cortisol: "",
  total_testosterone: "", free_testosterone: "",
  estradiol: "", progesterone: "", shbg: "", lh: "", fsh: "", dhea_s: "",
  alt: "", ast: "", bilirubin: "", albumin: "",
  tsh: "", free_t4: "", free_t3: "", reverse_t3: "",
  tpo_antibodies: "", thyroglobulin_antibodies: "",
  creatinine: "", bun: "", inr: "",
  crp: "",
  prealbumin: "",
  notes: "",
  lab_date: todayIso(),
};

// ---------------------------------------------------------------------------
// Status chip — evaluates entered values against clinical thresholds
// ---------------------------------------------------------------------------

type FieldCheck =
  | { key: keyof LabValues; dir: "high"; threshold: number }
  | { key: keyof LabValues; dir: "low"; threshold: number }
  | { key: keyof LabValues; dir: "either"; hi: number; lo: number };

function evalStatus(form: LabValues, checks: FieldCheck[]) {
  let entered = 0;
  let elevated = 0;
  for (const c of checks) {
    const raw = (form[c.key] as string).trim();
    if (!raw) continue;
    const n = parseFloat(raw);
    if (!isFinite(n)) continue;
    entered++;
    if (c.dir === "high"   && n >  c.threshold) elevated++;
    if (c.dir === "low"    && n <  c.threshold) elevated++;
    if (c.dir === "either" && (n > c.hi || n < c.lo)) elevated++;
  }
  if (entered === 0) return null;
  if (elevated === 0) return { labelKey: "clinicalLabs.status.normal",      cls: "text-emerald-400 bg-emerald-500/10 border-emerald-500/25" };
  if (elevated === 1) return { labelKey: "clinicalLabs.status.needsReview", cls: "text-amber-400 bg-amber-500/10 border-amber-500/25" };
  return { labelKey: "clinicalLabs.status.elevated", labelParams: { count: elevated }, cls: "text-red-400 bg-red-500/10 border-red-500/25" };
}

// ---------------------------------------------------------------------------
// Section definitions
// ---------------------------------------------------------------------------

interface SectionDef {
  id: string;
  label: string;
  icon: React.ReactNode;
  iconColor: string;
  checks: FieldCheck[];
  content: (form: LabValues, onChange: (k: keyof LabValues, v: string) => void) => React.ReactNode;
}

// ---------------------------------------------------------------------------
// LabField sub-component
// ---------------------------------------------------------------------------

function LabField({
  label, name, value, unit, placeholder, onChange,
}: {
  label: string; name: keyof LabValues; value: string;
  unit?: string; placeholder?: string;
  onChange: (k: keyof LabValues, v: string) => void;
}) {
  const { t } = useConsumerCopy();
  return (
    <div className="flex items-center gap-2">
      <span className="text-xs text-white/50 w-36 shrink-0">{t(label)}</span>
      <div className="flex items-center gap-1 flex-1">
        <Input
          type="number" inputMode="decimal" step="any"
          value={value} placeholder={placeholder?.startsWith("e.g. ") ? t("e.g. {{value}}", { value: placeholder.slice(5) }) : placeholder || "—"}
          onChange={(e) => onChange(name, e.target.value)}
          className="bg-black/40 border-white/20 text-white placeholder:text-white/25 text-sm h-8 focus:bg-black/40 focus:text-white caret-white"
        />
        {unit && <span className="text-[10px] text-white/30 shrink-0">{unit}</span>}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// CollapsibleSection sub-component
// ---------------------------------------------------------------------------

function CollapsibleSection({
  section, form, open, onToggle, onChange,
}: {
  section: SectionDef;
  form: LabValues;
  open: boolean;
  onToggle: () => void;
  onChange: (k: keyof LabValues, v: string) => void;
}) {
  const { t } = useConsumerCopy();
  const status = evalStatus(form, section.checks);

  return (
    <div className="rounded-xl border border-white/20 overflow-hidden bg-black/20">
      <button
        onClick={onToggle}
        className="w-full flex items-center justify-between px-4 py-3 text-left active:opacity-80"
      >
        <div className="flex items-center gap-2.5">
          <span className={`shrink-0 ${section.iconColor}`}>{section.icon}</span>
          <span className="text-sm font-medium text-white/85">{section.label}</span>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {status && (
            <span className={`text-[10px] font-semibold border rounded-full px-2 py-0.5 leading-none ${status.cls}`}>
              {t(status.labelKey, status.labelParams)}
            </span>
          )}
          {open
            ? <ChevronUp className="w-4 h-4 text-white/30" />
            : <ChevronDown className="w-4 h-4 text-white/30" />}
        </div>
      </button>
      {open && (
        <div className="px-4 pb-4 pt-1 space-y-3 border-t border-white/20">
          {section.content(form, onChange)}
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Main component
// ---------------------------------------------------------------------------

interface ClinicalLabsCardProps {
  userId: string;
}

export default function ClinicalLabsCard({ userId }: ClinicalLabsCardProps) {
  const { t } = useConsumerCopy();
  const { toast } = useToast();
  const [form, setForm] = useState<LabValues>(EMPTY_LABS);
  const [saving, setSaving] = useState(false);
  const [justSaved, setJustSaved] = useState(false);
  const [loading, setLoading] = useState(true);
  const [lastSaved, setLastSaved] = useState<string | null>(null);
  const [openSections, setOpenSections] = useState<Set<string>>(new Set());

  const [pendingSignal, setPendingSignal] = useState<LabProtocolSignal | null>(null);
  const [pendingLabId, setPendingLabId] = useState<number | null>(null);
  const [physicianLocked, setPhysicianLocked] = useState(false);
  const [showModal, setShowModal] = useState(false);

  const [pendingThyroidSignal, setPendingThyroidSignal] = useState<ThyroidLabSignal | null>(null);
  const [showThyroidModal, setShowThyroidModal] = useState(false);

  // Phase 5: hormone signal (pending — queued after thyroid modal)
  const [pendingHormoneSignal, setPendingHormoneSignal] = useState<HormoneLabSignal | null>(null);

  const [downgradeQueue, setDowngradeQueue] = useState<LabDowngradeSignal[]>([]);
  const [showDowngradeModal, setShowDowngradeModal] = useState(false);
  const [oncologyCtx, setOncologyCtx] = useState<OncologySupportCtx | null>(null);

  useEffect(() => {
    if (!userId) return;
    const fetchLabs = async () => {
      setLoading(true);
      try {
        const data = await apiRequest(`/api/biometrics/labs/${userId}`);
        if (data.labs) {
          const l = data.labs;
          const loaded: LabValues = {
            ldl:                     l.ldl                     != null ? String(l.ldl)                     : "",
            hdl:                     l.hdl                     != null ? String(l.hdl)                     : "",
            triglycerides:           l.triglycerides           != null ? String(l.triglycerides)           : "",
            blood_pressure_systolic: l.blood_pressure_systolic != null ? String(l.blood_pressure_systolic) : "",
            blood_pressure_diastolic:l.blood_pressure_diastolic!= null ? String(l.blood_pressure_diastolic): "",
            ejection_fraction:       l.ejection_fraction       != null ? String(l.ejection_fraction)       : "",
            a1c:                     l.a1c                     != null ? String(l.a1c)                     : "",
            glucose:                 l.glucose                 != null ? String(l.glucose)                 : "",
            fasting_insulin:         l.fasting_insulin         != null ? String(l.fasting_insulin)         : "",
            cortisol:                l.cortisol                != null ? String(l.cortisol)                : "",
            total_testosterone:      l.total_testosterone      != null ? String(l.total_testosterone)      : "",
            free_testosterone:       l.free_testosterone       != null ? String(l.free_testosterone)       : "",
            estradiol:               l.estradiol               != null ? String(l.estradiol)               : "",
            progesterone:            l.progesterone            != null ? String(l.progesterone)            : "",
            shbg:                    l.shbg                    != null ? String(l.shbg)                    : "",
            lh:                      l.lh                      != null ? String(l.lh)                      : "",
            fsh:                     l.fsh                     != null ? String(l.fsh)                     : "",
            dhea_s:                  l.dhea_s                  != null ? String(l.dhea_s)                  : "",
            alt:                     l.alt                     != null ? String(l.alt)                     : "",
            ast:                     l.ast                     != null ? String(l.ast)                     : "",
            bilirubin:               l.bilirubin               != null ? String(l.bilirubin)               : "",
            albumin:                 l.albumin                 != null ? String(l.albumin)                 : "",
            tsh:                     l.tsh                     != null ? String(l.tsh)                     : "",
            free_t4:                 l.free_t4                 != null ? String(l.free_t4)                 : "",
            free_t3:                 l.free_t3                 != null ? String(l.free_t3)                 : "",
            reverse_t3:              l.reverse_t3              != null ? String(l.reverse_t3)              : "",
            tpo_antibodies:          l.tpo_antibodies          != null ? String(l.tpo_antibodies)          : "",
            thyroglobulin_antibodies:l.thyroglobulin_antibodies!= null ? String(l.thyroglobulin_antibodies): "",
            creatinine:              l.creatinine              != null ? String(l.creatinine)              : "",
            bun:                     l.bun                     != null ? String(l.bun)                     : "",
            inr:                     l.inr                     != null ? String(l.inr)                     : "",
            crp:                     l.crp                     != null ? String(l.crp)                     : "",
            prealbumin:              l.prealbumin              != null ? String(l.prealbumin)              : "",
            notes:    l.notes    || "",
            lab_date: l.lab_date || todayIso(),
          };
          setForm(loaded);

          // Auto-expand sections that have saved data
          const sectionsWithData = new Set<string>();
          if ([loaded.ldl, loaded.hdl, loaded.triglycerides, loaded.blood_pressure_systolic, loaded.ejection_fraction].some(Boolean)) sectionsWithData.add("cardiac");
          if ([loaded.a1c, loaded.glucose, loaded.fasting_insulin].some(Boolean)) sectionsWithData.add("diabetes");
          if ([loaded.cortisol, loaded.total_testosterone, loaded.free_testosterone,
               loaded.estradiol, loaded.progesterone, loaded.shbg, loaded.lh, loaded.fsh, loaded.dhea_s].some(Boolean)) sectionsWithData.add("hormonal");
          if ([loaded.alt, loaded.ast, loaded.bilirubin, loaded.albumin].some(Boolean)) sectionsWithData.add("liver");
          if ([loaded.tsh, loaded.free_t4, loaded.free_t3, loaded.reverse_t3,
               loaded.tpo_antibodies, loaded.thyroglobulin_antibodies].some(Boolean)) sectionsWithData.add("thyroid");
          if ([loaded.creatinine, loaded.bun, loaded.inr].some(Boolean)) sectionsWithData.add("kidney");
          if (loaded.crp) sectionsWithData.add("inflammation");
          if (loaded.prealbumin) sectionsWithData.add("oncology");
          setOpenSections(sectionsWithData);

          setLastSaved(
            new Date(l.recorded_at).toLocaleDateString(undefined, {
              month: "short", day: "numeric", year: "numeric",
            })
          );
        }
        if (data.oncologySupportContext) {
          setOncologyCtx(data.oncologySupportContext as OncologySupportCtx);
        }
      } catch {
        // silently ignore
      } finally {
        setLoading(false);
      }
    };
    fetchLabs();
  }, [userId]);

  const handleChange = (name: keyof LabValues, val: string) => {
    setForm((prev) => ({ ...prev, [name]: val }));
  };

  const toggleSection = (id: string) => {
    setOpenSections((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleSave = async () => {
    const hasAnyValue = Object.entries(form).some(
      ([k, v]) => k !== "notes" && k !== "lab_date" && (v as string).trim() !== ""
    );
    if (!hasAnyValue) {
      toast({ title: t("clinicalLabs.toast.enterOne"), variant: "destructive" });
      return;
    }

    setSaving(true);
    try {
      const payload: Record<string, any> = { recorded_at: new Date().toISOString() };
      const numFields: Array<keyof LabValues> = [
        "ldl", "hdl", "triglycerides",
        "blood_pressure_systolic", "blood_pressure_diastolic", "ejection_fraction",
        "a1c", "glucose", "fasting_insulin",
        "cortisol",
        "total_testosterone", "free_testosterone",
        "estradiol", "progesterone", "shbg", "lh", "fsh", "dhea_s",
        "alt", "ast", "bilirubin", "albumin",
        "tsh", "free_t4", "free_t3", "reverse_t3",
        "tpo_antibodies", "thyroglobulin_antibodies",
        "creatinine", "bun", "inr",
        "crp",
        "prealbumin",
      ];
      for (const field of numFields) {
        const v = (form[field] as string).trim();
        payload[field] = v !== "" ? parseFloat(v) : null;
      }
      payload.notes = form.notes.trim() || null;
      payload.lab_date = form.lab_date || todayIso();

      const res = await fetch(apiUrl("/api/biometrics/labs"), {
        method: "POST",
        headers: { "Content-Type": "application/json", ...getAuthHeaders() },
        credentials: "include",
        body: JSON.stringify(payload),
      });

      if (!res.ok) throw new Error("Save failed");

      const data = await res.json();
      setPhysicianLocked(!!data.physicianLocked);

      setLastSaved(new Date().toLocaleDateString(undefined, {
        month: "short", day: "numeric", year: "numeric",
      }));
      setJustSaved(true);
      setTimeout(() => setJustSaved(false), 6000);

      const hasProtocol        = !!data.protocolSignal;
      const hasThyroid         = !!data.thyroidSignal?.hasThyroidIndicators;
      const hasHormone         = !!data.hormoneSignal?.hasHormoneIndicators;
      const hasDowngrades      = Array.isArray(data.downgradeSignals) && data.downgradeSignals.length > 0;
      const thyroidMonitoring  = !!data.thyroidMonitoring;
      const labId              = data.labId ?? null;

      if (hasThyroid)   { setPendingThyroidSignal(data.thyroidSignal); setPendingLabId(labId); }
      if (hasHormone)   { setPendingHormoneSignal(data.hormoneSignal); setPendingLabId(labId); }
      if (hasDowngrades){ setDowngradeQueue(data.downgradeSignals); setPendingLabId(labId); }

      if (hasProtocol) {
        setPendingSignal(data.protocolSignal);
        setPendingLabId(labId);
        setPhysicianLocked(!!data.physicianLocked);
        setShowModal(true);
      } else if (hasThyroid) {
        setShowThyroidModal(true);
      } else if (hasHormone) {
        // Hormone modal shown after thyroid chain; if no thyroid, show right away
        // For now, record acceptance via a toast (dedicated modal to follow)
        recordHormoneConditionsAsTakenNote(data.hormoneSignal, labId);
      } else if (hasDowngrades) {
        setShowDowngradeModal(true);
      } else if (thyroidMonitoring) {
        toast({
          title: t("Thyroid Labs Saved"),
          description:
            t("Some markers (TPO or Thyroglobulin antibodies) are still above the reference range. Your Thyroid Support protocol remains active. When all markers return to normal, you'll be prompted to reassess."),
        });
      } else {
        toast({ title: t("Clinical Labs Saved"), description: t("Your lab values have been recorded.") });
      }
    } catch {
      toast({ title: t("clinicalLabs.toast.failed"), variant: "destructive" });
    } finally {
      setSaving(false);
    }
  };

  /**
   * When hormone conditions are detected, record them and notify the user.
   * A dedicated HormoneRecommendationModal should be added in a future pass;
   * for now, we send an advisory POST and show a toast.
   */
  async function recordHormoneConditionsAsTakenNote(
    signal: HormoneLabSignal,
    labId: number | null,
  ) {
    if (!signal?.conditions?.length) return;
    try {
      for (const cond of signal.conditions) {
        await fetch(apiUrl("/api/biometrics/labs/recommendation"), {
          method: "POST",
          headers: { "Content-Type": "application/json", ...getAuthHeaders() },
          credentials: "include",
          body: JSON.stringify({
            protocol: cond,
            status: "advisory",
            labId,
            triggerFields: signal.triggerFields,
            confidenceLevel: signal.confidence,
            reason: signal.reason,
          }),
        });
      }
      const conditionLabels: Record<string, string> = {
        'hormone-optimization': 'Hormone Optimization',
        'menopause': 'Menopause Support',
        'perimenopause': 'Perimenopause Support',
      };
      const labels = signal.conditions.map(c => t(conditionLabels[c] ?? c)).join(", ");
      toast({
        title: t("Hormone Markers Flagged"),
        description: t("Your measurements suggest {{labels}} may be beneficial. This is an advisory only; no protocol was activated.", { labels }),
      });
    } catch {
      // ignore — advisory only
    }
  }

  const PROTOCOL_LABEL: Record<string, string> = {
    "liver-disease":       "Liver Disease",
    "kidney-disease":      "Kidney Disease",
    "heart-failure":       "Cardiac Health",
    "liver-support":       "Liver Support",
    "metabolic-support":   "Metabolic Support",
    "inflammation-support":"Inflammation Support",
    "metabolic-stress":    "Metabolic Stress Support",
  };

  function advanceChain(opts: { skipThyroid?: boolean; skipDowngrades?: boolean } = {}) {
    if (!opts.skipThyroid && pendingThyroidSignal) { setShowThyroidModal(true); return; }
    // After thyroid, check for pending hormone signal
    if (pendingHormoneSignal) {
      const sig = pendingHormoneSignal;
      setPendingHormoneSignal(null);
      recordHormoneConditionsAsTakenNote(sig, pendingLabId);
      return;
    }
    if (!opts.skipDowngrades && downgradeQueue.length > 0) { setShowDowngradeModal(true); return; }
    setPendingLabId(null);
    toast({ title: t("Clinical Labs Saved"), description: t("Your lab values have been recorded.") });
  }

  const handleModalAccepted = () => {
    const label = pendingSignal ? (PROTOCOL_LABEL[pendingSignal.protocol] ?? "Clinical") : "Clinical";
    toast({ title: `${label} protocol activated`, description: "Your meals will now follow the recommended nutrition guardrails." });
    setShowModal(false);
    setPendingSignal(null);
    if (pendingThyroidSignal) {
      setShowThyroidModal(true);
    } else if (pendingHormoneSignal) {
      const sig = pendingHormoneSignal;
      setPendingHormoneSignal(null);
      recordHormoneConditionsAsTakenNote(sig, pendingLabId);
    } else if (downgradeQueue.length > 0) {
      setShowDowngradeModal(true);
    } else {
      setTimeout(() => { window.location.href = "/anti-inflammatory-menu-builder"; }, 700);
    }
  };

  const handleModalClose = () => { setShowModal(false); setPendingSignal(null); advanceChain(); };

  const handleThyroidAccepted = () => {
    toast({ title: "Thyroid Support activated", description: "Your meals will now include thyroid-supportive nutrition guidance." });
    setShowThyroidModal(false); setPendingThyroidSignal(null); advanceChain({ skipThyroid: true });
  };

  const handleThyroidClose = () => { setShowThyroidModal(false); setPendingThyroidSignal(null); advanceChain({ skipThyroid: true }); };

  const handleDowngradeRemoved = () => {
    const current = downgradeQueue[0];
    if (current) {
      toast({ title: `${current.protocolLabel} protocol removed`, description: "You have returned to the Anti-Inflammatory foundation." });
    }
    const remaining = downgradeQueue.slice(1);
    setDowngradeQueue(remaining);
    setShowDowngradeModal(false);
    if (remaining.length > 0) setTimeout(() => setShowDowngradeModal(true), 180);
    else setPendingLabId(null);
  };

  const handleDowngradeKept = () => {
    const remaining = downgradeQueue.slice(1);
    setDowngradeQueue(remaining);
    setShowDowngradeModal(false);
    if (remaining.length > 0) setTimeout(() => setShowDowngradeModal(true), 180);
    else { setPendingLabId(null); toast({ title: t("Clinical Labs Saved"), description: t("Your lab values have been recorded.") }); }
  };

  // ── TG/HDL ratio for display in Cardiac section ──────────────────────────
  const tgHdlRatio = (() => {
    const tg  = parseFloat(form.triglycerides);
    const hdl = parseFloat(form.hdl);
    if (isFinite(tg) && isFinite(hdl) && hdl > 0) return (tg / hdl).toFixed(2);
    return null;
  })();

  // ---------------------------------------------------------------------------
  // Section definitions
  // ---------------------------------------------------------------------------

  const SECTIONS: SectionDef[] = [
    {
      id: "cardiac",
      label: t("clinicalLabs.sections.cardiac"),
      icon: <Heart className="w-4 h-4" />,
      iconColor: "text-rose-400",
      checks: [
        { key: "ldl",                     dir: "high", threshold: 130 },
        { key: "blood_pressure_systolic",  dir: "high", threshold: 130 },
        { key: "ejection_fraction",        dir: "low",  threshold: 50  },
        { key: "triglycerides",            dir: "high", threshold: 150 },
      ],
      content: (f, oc) => (
        <>
          <LabField label={t("clinicalLabs.fields.ldl")}          name="ldl"          value={f.ldl}          unit="mg/dL" placeholder="e.g. 145" onChange={oc} />
          <LabField label={t("clinicalLabs.fields.hdl")}          name="hdl"          value={f.hdl}          unit="mg/dL" placeholder="e.g. 55"  onChange={oc} />
          <LabField label={t("clinicalLabs.fields.triglycerides")} name="triglycerides" value={f.triglycerides} unit="mg/dL" placeholder="e.g. 130" onChange={oc} />
          {tgHdlRatio && (
            <div className="flex items-center gap-2">
              <span className="text-xs text-white/50 w-36 shrink-0">{t("clinicalLabs.fields.tgHdlRatio")}</span>
              <div className="flex items-center gap-2 flex-1">
                <span className="text-sm text-white/80 font-mono">{tgHdlRatio}</span>
                <span className={`text-[10px] border rounded-full px-1.5 py-0.5 leading-none font-semibold ${parseFloat(tgHdlRatio) > 3.5 ? "text-amber-400 bg-amber-500/10 border-amber-500/25" : "text-emerald-400 bg-emerald-500/10 border-emerald-500/25"}`}>
                  {parseFloat(tgHdlRatio) > 3.5 ? t("clinicalLabs.elevated") : t("clinicalLabs.normal")}
                </span>
              </div>
            </div>
          )}
          {/* Blood Pressure — dual input */}
          <div className="flex items-center gap-2">
            <span className="text-xs text-white/50 w-36 shrink-0">{t("clinicalLabs.fields.bloodPressure")}</span>
            <div className="flex items-center gap-1 flex-1">
              <Input
                type="number" inputMode="numeric"
                value={f.blood_pressure_systolic} placeholder={t("clinicalLabs.fields.sys")}
                onChange={(e) => oc("blood_pressure_systolic", e.target.value)}
                className="bg-black/40 border-white/20 text-white placeholder:text-white/25 text-sm h-8 focus:bg-black/40 focus:text-white caret-white"
              />
              <span className="text-white/30 text-sm">/</span>
              <Input
                type="number" inputMode="numeric"
                value={f.blood_pressure_diastolic} placeholder={t("clinicalLabs.fields.dia")}
                onChange={(e) => oc("blood_pressure_diastolic", e.target.value)}
                className="bg-black/40 border-white/20 text-white placeholder:text-white/25 text-sm h-8 focus:bg-black/40 focus:text-white caret-white"
              />
              <span className="text-[10px] text-white/30 shrink-0">mmHg</span>
            </div>
          </div>
          <LabField label={t("clinicalLabs.fields.ejectionFraction")} name="ejection_fraction" value={f.ejection_fraction} unit="%" placeholder="e.g. 55" onChange={oc} />
        </>
      ),
    },
    {
      id: "diabetes",
      label: t("Diabetes & Insulin"),
      icon: <Droplets className="w-4 h-4" />,
      iconColor: "text-sky-400",
      checks: [
        { key: "a1c",            dir: "high", threshold: 5.7  },
        { key: "glucose",        dir: "high", threshold: 100  },
        { key: "fasting_insulin",dir: "high", threshold: 15   },
      ],
      content: (f, oc) => (
        <>
          <LabField label={t("clinicalLabs.fields.a1c")}             name="a1c"             value={f.a1c}             unit="%"       placeholder="e.g. 6.2" onChange={oc} />
          <LabField label="Fasting Glucose" name="glucose"         value={f.glucose}         unit="mg/dL"   placeholder="e.g. 95"  onChange={oc} />
          <LabField label="Fasting Insulin" name="fasting_insulin" value={f.fasting_insulin} unit="µIU/mL" placeholder="e.g. 10"  onChange={oc} />
        </>
      ),
    },
    {
      id: "hormonal",
      label: t("clinicalLabs.sections.hormonal"),
      icon: <Brain className="w-4 h-4" />,
      iconColor: "text-amber-400",
      checks: [
        { key: "cortisol",          dir: "high", threshold: 20  },
        { key: "total_testosterone",dir: "low",  threshold: 300 },
        { key: "free_testosterone", dir: "low",  threshold: 5   },
        { key: "fsh",               dir: "high", threshold: 40  },
        { key: "dhea_s",            dir: "low",  threshold: 70  },
      ],
      content: (f, oc) => (
        <>
          <LabField label="Cortisol (AM)"       name="cortisol"           value={f.cortisol}           unit="µg/dL" placeholder="e.g. 14"   onChange={oc} />
          <LabField label="Total Testosterone"  name="total_testosterone" value={f.total_testosterone} unit="ng/dL" placeholder="e.g. 550"  onChange={oc} />
          <LabField label="Free Testosterone"   name="free_testosterone"  value={f.free_testosterone}  unit="pg/mL" placeholder="e.g. 12.5" onChange={oc} />
          <LabField label="DHEA-S"              name="dhea_s"             value={f.dhea_s}             unit="µg/dL" placeholder="e.g. 180"  onChange={oc} />
          {/* Divider — Menopause / Perimenopause panel */}
          <div className="pt-1 border-t border-white/10">
            <p className="text-[10px] text-white/30 mb-3">{t("clinicalLabs.menopausePanel")}</p>
          </div>
          <LabField label="Estradiol (E2)"      name="estradiol"          value={f.estradiol}          unit="pg/mL" placeholder="e.g. 65"   onChange={oc} />
          <LabField label="Progesterone"        name="progesterone"       value={f.progesterone}       unit="ng/mL" placeholder="e.g. 1.5"  onChange={oc} />
          <LabField label="FSH"                 name="fsh"                value={f.fsh}                unit="mIU/mL" placeholder="e.g. 8"  onChange={oc} />
          <LabField label="LH"                  name="lh"                 value={f.lh}                 unit="mIU/mL" placeholder="e.g. 6"  onChange={oc} />
          <LabField label="SHBG"                name="shbg"               value={f.shbg}               unit="nmol/L" placeholder="e.g. 55" onChange={oc} />
        </>
      ),
    },
    {
      id: "liver",
      label: t("clinicalLabs.sections.liver"),
      icon: <Beaker className="w-4 h-4" />,
      iconColor: "text-amber-500",
      checks: [
        { key: "alt",       dir: "high", threshold: 36  },
        { key: "ast",       dir: "high", threshold: 33  },
        { key: "bilirubin", dir: "high", threshold: 1.2 },
        { key: "albumin",   dir: "low",  threshold: 3.4 },
      ],
      content: (f, oc) => (
        <>
          <LabField label="ALT"              name="alt"       value={f.alt}       unit="U/L"   placeholder="e.g. 25"  onChange={oc} />
          <LabField label="AST"              name="ast"       value={f.ast}       unit="U/L"   placeholder="e.g. 22"  onChange={oc} />
          <LabField label="Bilirubin (Total)"name="bilirubin" value={f.bilirubin} unit="mg/dL" placeholder="e.g. 0.8" onChange={oc} />
          <LabField label="Albumin"          name="albumin"   value={f.albumin}   unit="g/dL"  placeholder="e.g. 4.0" onChange={oc} />
        </>
      ),
    },
    {
      id: "thyroid",
      label: t("clinicalLabs.sections.thyroid"),
      icon: <Activity className="w-4 h-4" />,
      iconColor: "text-teal-400",
      checks: [
        { key: "tsh",                     dir: "either", hi: 4.5, lo: 0.4 },
        { key: "free_t4",                 dir: "low",    threshold: 0.8   },
        { key: "free_t3",                 dir: "low",    threshold: 2.3   },
        { key: "reverse_t3",              dir: "high",   threshold: 25    },
        { key: "tpo_antibodies",          dir: "high",   threshold: 9     },
        { key: "thyroglobulin_antibodies",dir: "high",   threshold: 1     },
      ],
      content: (f, oc) => (
        <>
          <LabField label="TSH"              name="tsh"                      value={f.tsh}                      unit="mIU/L" placeholder="e.g. 2.5"  onChange={oc} />
          <LabField label="Free T4"          name="free_t4"                  value={f.free_t4}                  unit="ng/dL" placeholder="e.g. 1.2"  onChange={oc} />
          <LabField label="Free T3"          name="free_t3"                  value={f.free_t3}                  unit="pg/mL" placeholder="e.g. 3.1"  onChange={oc} />
          <LabField label="Reverse T3 (rT3)" name="reverse_t3"              value={f.reverse_t3}               unit="ng/dL" placeholder="e.g. 15"   onChange={oc} />
          <LabField label="TPO Antibodies"   name="tpo_antibodies"           value={f.tpo_antibodies}           unit="IU/mL" placeholder="e.g. 17"   onChange={oc} />
          <LabField label="Thyroglobulin Ab" name="thyroglobulin_antibodies" value={f.thyroglobulin_antibodies} unit="IU/mL" placeholder="e.g. 245"  onChange={oc} />
        </>
      ),
    },
    {
      id: "kidney",
      label: t("clinicalLabs.sections.kidney"),
      icon: <Wind className="w-4 h-4" />,
      iconColor: "text-blue-400",
      checks: [
        { key: "creatinine", dir: "high", threshold: 1.2 },
        { key: "bun",        dir: "high", threshold: 20  },
      ],
      content: (f, oc) => (
        <>
          <LabField label="Creatinine" name="creatinine" value={f.creatinine} unit="mg/dL" placeholder="e.g. 1.1" onChange={oc} />
          <LabField label="BUN"        name="bun"        value={f.bun}        unit="mg/dL" placeholder="e.g. 18"  onChange={oc} />
          <LabField label="INR"        name="inr"        value={f.inr}                     placeholder="e.g. 1.0" onChange={oc} />
        </>
      ),
    },
    {
      id: "inflammation",
      label: t("clinicalLabs.sections.inflammation"),
      icon: <Flame className="w-4 h-4" />,
      iconColor: "text-orange-400",
      checks: [
        { key: "crp", dir: "high", threshold: 3.0 },
      ],
      content: (f, oc) => (
        <LabField label="CRP (hs-CRP)" name="crp" value={f.crp} unit="mg/L" placeholder="e.g. 1.5" onChange={oc} />
      ),
    },
  ];

  // ---------------------------------------------------------------------------
  // Render
  // ---------------------------------------------------------------------------

  return (
    <>
      <Card className="bg-black/30 backdrop-blur-lg border border-white/10 rounded-2xl shadow-xl">
        <CardHeader className="flex flex-row items-center justify-between pb-2">
          <CardTitle data-walkthrough-target="biometrics-labs" className="text-white text-xl flex items-center gap-2">
            <FlaskConical className="w-5 h-5 text-cyan-400" />
            {t("clinicalLabs.title")}
          </CardTitle>
          {lastSaved && (
            <span className="text-sm text-white">{t("clinicalLabs.last", { date: lastSaved })}</span>
          )}
        </CardHeader>
        <CardContent className="space-y-2">
          {loading ? (
            <div className="flex items-center justify-center py-6">
              <Loader2 className="w-5 h-5 animate-spin text-white/30" />
            </div>
          ) : (
            <>
              {/* Lab Date — always visible */}
              <div className="flex items-center gap-2 pb-2 mb-1 border-b border-white/10">
                <span className="text-sm font-medium text-white w-36 shrink-0">{t("clinicalLabs.labDate")}</span>
                <Input
                  type="date"
                  value={form.lab_date}
                  max={todayIso()}
                  onChange={(e) => handleChange("lab_date", e.target.value)}
                  className="bg-black/40 border-white/20 text-white text-base h-9 focus:bg-black/40 focus:text-white caret-white flex-1"
                />
              </div>

              {/* Collapsible sections */}
              {SECTIONS.map((section) => (
                <CollapsibleSection
                  key={section.id}
                  section={section}
                  form={form}
                  open={openSections.has(section.id)}
                  onToggle={() => toggleSection(section.id)}
                  onChange={handleChange}
                />
              ))}

              {/* Oncology & Recovery — pink/rose accent, physician-controlled aware */}
              {(() => {
                const isPhysicianControlled = !!(oncologyCtx?.locked && oncologyCtx?.source === "physician");
                const prealbuminVal = parseFloat(form.prealbumin);
                const prealbuminEntered = form.prealbumin.trim() !== "" && isFinite(prealbuminVal);
                const prealbuminLow = prealbuminEntered && prealbuminVal < 15;

                // Derive status chip
                let oncologyStatus: { label: string; cls: string } | null = null;
                if (prealbuminEntered) {
                  oncologyStatus = prealbuminLow
                    ? { label: t("clinicalLabs.oncology.needsAttention"), cls: "text-rose-300 bg-rose-500/10 border-rose-400/30" }
                    : { label: t("clinicalLabs.normal"), cls: "text-emerald-400 bg-emerald-500/10 border-emerald-500/25" };
                } else if (oncologyCtx?.enabled) {
                  oncologyStatus = { label: isPhysicianControlled ? t("clinicalLabs.oncology.physicianGuided") : t("clinicalLabs.active"), cls: "text-rose-300 bg-rose-500/10 border-rose-400/30" };
                }

                const open = openSections.has("oncology");

                return (
                  <div className="rounded-xl border border-white/20 overflow-hidden bg-rose-950/10">
                    <button
                      onClick={() => toggleSection("oncology")}
                      className="w-full flex items-center justify-between px-4 py-3 text-left active:opacity-80"
                    >
                      <div className="flex items-center gap-2.5">
                        <Ribbon className="w-4 h-4 text-rose-400 shrink-0" />
                        <span className="text-sm font-medium text-rose-200/90">{t("clinicalLabs.sections.oncology")}</span>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        {oncologyStatus && (
                          <span className={`text-[10px] font-semibold border rounded-full px-2 py-0.5 leading-none ${oncologyStatus.cls}`}>
                            {oncologyStatus.label}
                          </span>
                        )}
                        {open
                          ? <ChevronUp className="w-4 h-4 text-rose-400/40" />
                          : <ChevronDown className="w-4 h-4 text-rose-400/40" />}
                      </div>
                    </button>
                    {open && (
                      <div className="px-4 pb-4 pt-1 space-y-3 border-t border-white/20">
                        {/* Physician-controlled banner */}
                        {isPhysicianControlled && (
                          <div className="flex items-start gap-2 bg-rose-950/40 border border-rose-800/30 rounded-lg px-3 py-2.5 mt-2">
                            <Lock className="w-3.5 h-3.5 text-rose-400 shrink-0 mt-0.5" />
                            <div>
                              <p className="text-xs font-semibold text-rose-300">{t("Physician-guided protocol active")}</p>
                              {oncologyCtx?.ownerName && (
                                <p className="text-[10px] text-rose-400/70 mt-0.5">
                                  {t("Assigned by")} {oncologyCtx.ownerName}
                                </p>
                              )}
                              <p className="text-[10px] text-rose-400/60 mt-1 leading-relaxed">
                                {t("Your oncology support context is managed by your care team. Labs entered here are informational and support nutrition tracking only.")}
                              </p>
                            </div>
                          </div>
                        )}

                        {/* Self-guided info banner when oncology enabled but not physician-controlled */}
                        {oncologyCtx?.enabled && !isPhysicianControlled && (
                          <div className="flex items-start gap-2 bg-rose-950/20 border border-rose-800/20 rounded-lg px-3 py-2 mt-1">
                            <ShieldCheck className="w-3.5 h-3.5 text-rose-400/70 shrink-0 mt-0.5" />
                            <p className="text-[10px] text-rose-300/60 leading-relaxed">
                              {t("Recovery & oncology support is active. Lab values here support adaptive nutrition guidance only — not diagnosis or treatment assessment.")}
                            </p>
                          </div>
                        )}

                        {/* Prealbumin — entry field */}
                        <div className="flex items-center gap-2">
                          <span className="text-xs text-rose-200/50 w-36 shrink-0">{t("Prealbumin")}</span>
                          <div className="flex items-center gap-1 flex-1">
                            <Input
                              type="number" inputMode="decimal" step="any"
                              value={form.prealbumin}
                            placeholder={t("e.g. {{value}}", { value: "22" })}
                              disabled={isPhysicianControlled}
                              onChange={(e) => handleChange("prealbumin", e.target.value)}
                              className="bg-black/40 border-rose-900/40 text-rose-100 placeholder:text-rose-300/20 text-sm h-8 focus:bg-black/40 focus:text-white caret-white disabled:opacity-40"
                            />
                            <span className="text-[10px] text-rose-300/30 shrink-0">mg/dL</span>
                          </div>
                        </div>
                        {prealbuminEntered && (
                          <p className={`text-[10px] pl-[9.5rem] leading-relaxed ${prealbuminLow ? "text-rose-400/70" : "text-emerald-400/60"}`}>
                            {prealbuminLow
                              ? "Below normal range (15–35 mg/dL). Supportive high-protein nutrition may be beneficial."
                              : "Within normal range (15–35 mg/dL)."}
                          </p>
                        )}

                        {/* Albumin reference — read from Liver Panel */}
                        {form.albumin && (
                          <div className="flex items-center gap-2">
                            <span className="text-xs text-rose-200/40 w-36 shrink-0">{t("Albumin (ref.)")}</span>
                            <span className="text-sm text-rose-100/50 font-mono">{form.albumin} g/dL</span>
                            <span className="text-[10px] text-rose-300/30">{t("from Liver Panel")}</span>
                          </div>
                        )}

                        {/* CRP reference — read from Inflammation & Recovery */}
                        {form.crp && (
                          <div className="flex items-center gap-2">
                            <span className="text-xs text-rose-200/40 w-36 shrink-0">{t("CRP (ref.)")}</span>
                            <span className="text-sm text-rose-100/50 font-mono">{form.crp} mg/L</span>
                            <span className="text-[10px] text-rose-300/30">{t("from Inflammation")}</span>
                          </div>
                        )}

                        {/* Guidance note */}
                        <p className="text-[10px] text-rose-300/40 leading-relaxed pt-1 border-t border-rose-800/15">
                          {t("These values support adaptive nutrition guidance only. Always follow your care team's recommendations.")}
                        </p>
                      </div>
                    )}
                  </div>
                );
              })()}

              {/* Notes — always visible */}
              <div className="flex items-start gap-2 pt-2">
                <span className="text-sm font-medium text-white w-36 shrink-0 pt-2">{t("clinicalLabs.notes")}</span>
                <textarea
                  value={form.notes}
                  onChange={(e) => handleChange("notes", e.target.value)}
                  placeholder={t("clinicalLabs.notesPlaceholder")}
                  rows={2}
                  className="flex-1 bg-black/40 border border-white/20 rounded-md px-3 py-2 text-base text-white placeholder:text-white/75 resize-none focus:outline-none focus:border-white/40"
                />
              </div>

              <Button
                onClick={handleSave}
                disabled={saving}
                className="w-full bg-cyan-700 hover:bg-cyan-600 text-white font-semibold mt-2"
              >
                {saving ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : <Save className="w-4 h-4 mr-2" />}
                {t("clinicalLabs.saveButton")}
              </Button>
              {justSaved && (
                <div className="flex items-center justify-center gap-2 rounded-lg bg-green-900/40 border border-green-500/40 px-4 py-2 mt-1">
                  <svg className="w-4 h-4 text-green-400 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M5 13l4 4L19 7" /></svg>
                  <span className="text-sm font-medium text-green-300">{t("clinicalLabs.savedSuccess")}</span>
                </div>
              )}
              {lastSaved && !justSaved && (
                <p className="text-xs text-white/50 text-center mt-1">{t("clinicalLabs.lastSaved", { date: lastSaved })}</p>
              )}
            </>
          )}
        </CardContent>
      </Card>

      {/* Primary protocol recommendation modal */}
      {pendingSignal && (
        <ProtocolRecommendationModal
          open={showModal}
          onClose={handleModalClose}
          signal={pendingSignal}
          labId={pendingLabId}
          physicianLocked={physicianLocked}
          onAccepted={handleModalAccepted}
        />
      )}

      {/* Thyroid additive-modifier modal */}
      {pendingThyroidSignal && (
        <ThyroidRecommendationModal
          open={showThyroidModal}
          onClose={handleThyroidClose}
          signal={pendingThyroidSignal}
          labId={pendingLabId}
          onAccepted={handleThyroidAccepted}
          physicianLocked={physicianLocked}
        />
      )}

      {/* Protocol downgrade / reassessment modal */}
      {downgradeQueue.length > 0 && (
        <ProtocolDowngradeModal
          open={showDowngradeModal}
          onClose={handleDowngradeKept}
          signal={downgradeQueue[0]}
          labId={pendingLabId}
          onRemoved={handleDowngradeRemoved}
          physicianLocked={physicianLocked}
        />
      )}
    </>
  );
}
