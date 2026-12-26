import { useMemo, useState, useEffect } from "react";
import { Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PillButton } from "@/components/ui/pill-button";
import TrashButton from "@/components/ui/TrashButton";
import {
  useGlp1Shots,
  useCreateShot,
  useUpdateShot,
  useDeleteShot,
  type InjectionLocation,
  type ShotEntry,
} from "@/hooks/useGlp1Shots";
import { Capacitor } from "@capacitor/core";
import { logEnvironmentFingerprint, ApiError } from "@/lib/api";
import { useConsumerCopy } from "@/i18n/useConsumerCopy";
import { ModalCloseButton } from "@/components/ui/modal-close-button";

const MEDICATION_OPTIONS = [
  "Ozempic",
  "Wegovy",
  "Mounjaro",
  "Zepbound",
  "Rybelsus",
  "Retatrutide (Research/Trial)",
  "Other",
];

export default function ShotTrackerPanel({ onClose, userId }: { onClose: () => void; userId: string }) {
  const { t, i18n } = useConsumerCopy();
  const locale = i18n.resolvedLanguage === "es" ? "es" : "en";
  const LABEL: Record<InjectionLocation, string> = {
    abdomen: t("Abdomen"), thigh: t("Thigh"), upper_arm: t("Upper Arm"), buttock: t("Buttock"),
  };
  const shotsQ = useGlp1Shots(userId, { enabled: !!userId });
  const createM = useCreateShot(userId);
  const updateM = useUpdateShot(userId);
  const deleteM = useDeleteShot(userId);

  const shots = (shotsQ.data as ShotEntry[]) ?? [];
  const isNative = Capacitor.isNativePlatform();

  useEffect(() => {
    if (isNative) {
      logEnvironmentFingerprint('ShotTracker:mount', userId);
    }
  }, [isNative, userId]);

  useEffect(() => {
    if (isNative && (shotsQ.isError || shotsQ.isFetched)) {
      const error = shotsQ.error as ApiError | Error | null;
      console.log("[ShotTracker] Query state:", {
        isLoading: shotsQ.isLoading,
        isError: shotsQ.isError,
        status: error instanceof ApiError ? error.status : null,
        errorMessage: error?.message,
        isAuthError: error instanceof ApiError ? error.isAuthError : false,
        dataLength: shotsQ.data?.length,
        isFetched: shotsQ.isFetched,
      });
    }
  }, [isNative, shotsQ.isLoading, shotsQ.isError, shotsQ.error, shotsQ.data, shotsQ.isFetched]);

  const hasValidAuth = !!userId && userId !== 'undefined' && userId !== 'null';

  // quick add state
  const [doseMg, setDoseMg] = useState<number>(2.5);
  const [dateLocal, setDateLocal] = useState<string>(() => {
    const d = new Date(); d.setSeconds(0, 0);
    return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  });
  const [site, setSite] = useState<InjectionLocation | "">("");
  const [medicationName, setMedicationName] = useState<string>("");
  const [notes, setNotes] = useState("");

  // edit state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDose, setEditDose] = useState<number>(0);
  const [editSite, setEditSite] = useState<InjectionLocation | "">("");
  const [editMedicationName, setEditMedicationName] = useState<string>("");
  const [editNotes, setEditNotes] = useState("");
  const [editDateLocal, setEditDateLocal] = useState("");

  const addShot = async () => {
    if (!hasValidAuth) {
      alert(t("Session not available — please sign in again."));
      return;
    }
    if (!doseMg || doseMg <= 0) return alert(t("Enter a valid dose (mg)."));
    const asUTC = new Date(dateLocal).toISOString();
    try {
      if (isNative) {
        logEnvironmentFingerprint('ShotTracker:saveShot', userId);
        console.log("[ShotTracker] Saving shot on iOS:", { dateUtc: asUTC, doseMg, site, medicationName });
      }
      await createM.mutateAsync({
        dateUtc: asUTC,
        doseMg: Number(doseMg),
        location: site || undefined,
        medicationName: medicationName || undefined,
        notes: notes?.trim() || undefined,
      });
      if (isNative) {
        console.log("[ShotTracker] Shot saved successfully on iOS");
      }
      setNotes(""); setSite(""); setMedicationName("");
      const d = new Date(); d.setSeconds(0, 0);
      setDateLocal(new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16));
    } catch (err: any) {
      console.error("[ShotTracker] Error saving shot:", err);
      let errorMsg = t("Connection error");
      if (err instanceof ApiError) {
        if (err.isAuthError) {
          errorMsg = t("Session expired — please sign in again");
        } else if (err.isNetworkError) {
          errorMsg = t("No network connection");
        } else if (err.isServerError) {
          errorMsg = t("Server error — please try again later");
        } else {
          errorMsg = `Error ${err.status}: ${err.body || err.statusText}`;
        }
      } else if (err?.message) {
        errorMsg = err.message;
      }
      if (isNative) {
        alert(t("Failed to save shot: {{error}}", { error: errorMsg }));
      }
    }
  };

  const startEdit = (s: any) => {
    setEditingId(s.id);
    setEditDose(s.doseMg);
    setEditSite(s.location || "");
    setEditMedicationName(s.medicationName || "");
    setEditNotes(s.notes || "");
    const local = new Date(s.dateUtc);
    setEditDateLocal(new Date(local.getTime() - local.getTimezoneOffset() * 60000).toISOString().slice(0, 16));
  };

  const saveEdit = async () => {
    if (!editingId) return;
    await updateM.mutateAsync({
      id: editingId,
      dateUtc: new Date(editDateLocal).toISOString(),
      doseMg: Number(editDose),
      location: editSite || undefined,
      medicationName: editMedicationName || undefined,
      notes: editNotes?.trim() || undefined,
    });
    setEditingId(null);
  };

  const remove = async (id: string) => { await deleteM.mutateAsync(id); };

  const nextHint = useMemo(() => {
    if (shots.length === 0) return t("Not scheduled — log your first shot.");
    const last = new Date(shots[0].dateUtc);
    const next = new Date(last); next.setDate(last.getDate() + 7);
    return t("Estimated next: {{date}} ({{time}})", { date: next.toLocaleDateString(locale), time: next.toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" }) });
  }, [shots, locale, t]);

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h3 className="text-white font-bold text-lg">{t("Shot Tracker")}</h3>
        <div className="flex flex-col items-center gap-1">
          <ModalCloseButton
            onClick={onClose}
            aria-label={t("Close")}
          />
          <span className="text-[11px] text-white font-medium">{t("Close")}</span>
        </div>
      </div>

      {/* Quick Add */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label className="text-white/80 text-sm">{t("Medication")}</label>
          <select
            value={medicationName}
            onChange={(e) => setMedicationName(e.target.value)}
            className="w-full mt-1 rounded-md border border-white/20 bg-black/40 text-white p-2"
          >
            <option value="">{t("Select medication…")}</option>
            {MEDICATION_OPTIONS.map((m) => (
              <option key={m} value={m}>{m === "Other" ? t("Other medication") : m}</option>
            ))}
          </select>
        </div>
        <div>
          <label className="text-white/80 text-sm">{t("Dose (mg)")}</label>
          <input
            type="number" inputMode="decimal" step="0.1" min="0" max="20"
            value={doseMg || ""} onChange={(e) => setDoseMg(Number(e.target.value))}
            placeholder="e.g., 2.5, 5, 7.5, 10, 12.5, 15"
            className="w-full mt-1 rounded-md border border-white/20 bg-black/40 text-white p-2"
          />
        </div>
        <div>
          <label className="text-white/80 text-sm">{t("Date & time")}</label>
          <input
            type="datetime-local" value={dateLocal}
            onChange={(e) => setDateLocal(e.target.value)}
            className="w-full mt-1 rounded-md border border-white/20 bg-black/40 text-white p-2"
          />
        </div>
        <div>
          <label className="text-white/80 text-sm">{t("Injection Site (optional)")}</label>
          <select
            value={site}
            onChange={(e) => setSite(e.target.value as any)}
            className="w-full mt-1 rounded-md border border-white/20 bg-black/40 text-white p-2"
          >
            <option value="">{t("Select site…")}</option>
            <option value="abdomen">{t("Abdomen")}</option>
            <option value="thigh">{t("Thigh")}</option>
            <option value="upper_arm">{t("Upper Arm")}</option>
            <option value="buttock">{t("Buttock")}</option>
          </select>
        </div>
        <div className="sm:col-span-2">
          <label className="text-white/80 text-sm">{t("Notes (optional)")}</label>
          <input
            value={notes} onChange={(e) => setNotes(e.target.value)}
            placeholder="e.g., 2 inches from navel"
            className="w-full mt-1 rounded-md border border-white/20 bg-black/40 text-white p-2"
          />
        </div>
      </div>
      <div className="mt-3 flex items-center gap-4">
        <div className="flex flex-col items-center gap-1">
          <PillButton
            onClick={addShot}
            aria-label={t("Save Shot")}
            disabled={createM.isPending}
            active
            variant="emerald"
          >
            <Check className="w-3 h-3" />
          </PillButton>
          <span className="text-[11px] text-white font-medium">
            {createM.isPending ? t("Saving…") : t("Save Shot")}
          </span>
        </div>
        <div className="text-white/60 text-sm">{nextHint}</div>
      </div>

      {/* History */}
      <div className="bg-black/40 border border-white/15 rounded-xl p-3 mt-4">
        <h4 className="text-white font-semibold mb-2">{t("History")}</h4>
        {!hasValidAuth ? (
          <div className="text-amber-400/80 text-sm">
            {t("Please sign in to view shot history.")}
          </div>
        ) : shotsQ.isLoading ? (
          <div className="text-white/50 text-sm">{t("Loading history...")}</div>
        ) : shotsQ.isError ? (
          (() => {
            const error = shotsQ.error as ApiError | Error | null;
            const isApiError = error instanceof ApiError;
            const statusCode = isApiError ? error.status : null;
            const isAuthError = isApiError && error.isAuthError;
            return (
              <div className="text-red-400/80 text-sm space-y-1">
                <div>
                  {isAuthError ? t("Session expired — please sign in again") : t("History unavailable")}
                </div>
                {isNative && (
                  <div className="text-xs text-red-300/60">
                    {statusCode !== null ? `${t("Status {{status}}:", { status: statusCode })} ` : ''}
                    {error?.message || t("Connection failed")}
                  </div>
                )}
                <Button
                  onClick={() => shotsQ.refetch()}
                  className="mt-2 bg-white/10 hover:bg-white/20 text-white h-7 px-3 text-xs"
                >
                  {t("Retry")}
                </Button>
              </div>
            );
          })()
        ) : shots.length === 0 ? (
          <div className="text-white/70 text-sm">{t("No shots logged yet.")}</div>
        ) : (
          <ul className="space-y-2">
            {shots.map((s: any) => (
              <li key={s.id} className="rounded-lg border border-white/15 p-2 text-white">
                {editingId === s.id ? (
                  <div className="space-y-2">
                    <div className="grid sm:grid-cols-2 gap-2">
                      <select
                        value={editMedicationName}
                        onChange={(e) => setEditMedicationName(e.target.value)}
                        className="rounded-md border border-white/20 bg-black/40 text-white p-2"
                      >
                        <option value="">{t("Select medication…")}</option>
                        {MEDICATION_OPTIONS.map((m) => (
                          <option key={m} value={m}>{m === "Other" ? t("Other medication") : m}</option>
                        ))}
                      </select>
                      <input
                        type="number" step="0.1" min="0" max="20"
                        value={editDose}
                        onChange={(e) => setEditDose(Number(e.target.value))}
                        className="rounded-md border border-white/20 bg-black/40 text-white p-2"
                        placeholder={t("Dose (mg)")}
                      />
                      <input
                        type="datetime-local"
                        value={editDateLocal}
                        onChange={(e) => setEditDateLocal(e.target.value)}
                        className="rounded-md border border-white/20 bg-black/40 text-white p-2"
                      />
                      <select
                        value={editSite}
                        onChange={(e) => setEditSite(e.target.value as any)}
                        className="rounded-md border border-white/20 bg-black/40 text-white p-2"
                      >
                        <option value="">{t("Select site…")}</option>
                        <option value="abdomen">{t("Abdomen")}</option>
                        <option value="thigh">{t("Thigh")}</option>
                        <option value="upper_arm">{t("Upper Arm")}</option>
                        <option value="buttock">{t("Buttock")}</option>
                      </select>
                    </div>
                    <input
                      value={editNotes}
                      onChange={(e) => setEditNotes(e.target.value)}
                      className="w-full rounded-md border border-white/20 bg-black/40 text-white p-2"
                      placeholder={t("Notes (optional)")}
                    />
                    <div className="flex gap-2 justify-end">
                      <Button onClick={() => setEditingId(null)} className="bg-white/10 hover:bg-white/20 text-white h-8 px-3 text-xs">{t("Cancel")}</Button>
                      <Button onClick={saveEdit} disabled={updateM.isPending} className="bg-emerald-600 hover:bg-emerald-700 text-white h-8 px-3 text-xs">
                        {updateM.isPending ? t("Saving...") : t("Save")}
                      </Button>
                    </div>
                  </div>
                ) : (
                  <div className="flex items-center justify-between">
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-normal flex flex-wrap items-center gap-2">
                        <span>{new Date(s.dateUtc).toLocaleDateString(locale)} — {s.doseMg} mg</span>
                        {s.medicationName && (
                          <span className="px-2 py-0.5 rounded-full text-xs bg-orange-600/30 border border-orange-400/50 text-orange-300">
                            {s.medicationName}
                          </span>
                        )}
                        {s.location && (
                          <span className="px-2 py-0.5 rounded-full text-xs bg-emerald-600/30 border border-emerald-400/50 text-emerald-300">
                            {LABEL[s.location as InjectionLocation]}
                          </span>
                        )}
                      </div>
                      {s.notes && <div className="text-white/80 text-sm truncate mt-1">{s.notes}</div>}
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="text-white/60 text-xs">
                        {new Date(s.dateUtc).toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" })}
                      </span>
                      <Button onClick={() => startEdit(s)} className="bg-white/10 hover:bg-white/20 text-white px-2 py-1 h-7 text-xs">{t("Edit")}</Button>
                      <TrashButton
                        onClick={() => remove(s.id)}
                        disabled={deleteM.isPending}
                        size="sm"
                        confirm
                        confirmMessage={t("Delete this shot log?")}
                        ariaLabel={t("Delete shot")}
                        title={t("Delete shot")}
                        data-testid={`button-delete-shot-${s.id}`}
                      />
                    </div>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
