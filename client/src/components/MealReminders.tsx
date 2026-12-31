import { useState, useEffect, useRef, useSyncExternalStore } from "react";
import {
  Bell, BellOff, Plus, Trash2, Pencil, Check, X,
  CheckCircle2, XCircle, Loader2, ChevronDown, ChevronRight, Smartphone, Globe,
} from "lucide-react";
import { Capacitor } from "@capacitor/core";
import {
  loadRemindersFromServer,
  saveRemindersToServer,
  syncToiOS,
  canceliOSReminders,
  requestNotificationPermission,
  checkNotificationPermission,
  enrollWebPush,
  getWebPushPermission,
  checkWebPushPipeline,
  getDefaultSlots,
  ReminderSlot,
  PipelineDiagnostic,
  MAX_SLOTS,
  setupNotificationListeners,
  iosMealReminderScheduler,
  isIOSReminderDevice,
} from "@/services/mealReminderService";
import { useToast } from "@/hooks/use-toast";
import { useTranslation } from "react-i18next";

// ── TimeRow sub-component ────────────────────────────────────────────────────

function TimeRow({
  slot,
  index,
  total,
  disabled,
  onToggle,
  onTimeChange,
  onLabelChange,
  onRemove,
}: {
  slot: ReminderSlot;
  index: number;
  total: number;
  disabled: boolean;
  onToggle: () => void;
  onTimeChange: (t: string) => void;
  onLabelChange: (l: string) => void;
  onRemove: () => void;
}) {
  const { t } = useTranslation();
  const [editing, setEditing] = useState(false);
  // Numbered default names follow the display language; the stored name and
  // any customer-created name are left as they are.
  const numbered = /^(?:Meal|Comida) (\d+)$/.exec(slot.label);
  const displayLabel = numbered ? t("mealReminders.mealN", { n: Number(numbered[1]) }) : slot.label;
  const [draft, setDraft] = useState(displayLabel);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (editing) inputRef.current?.focus();
  }, [editing]);

  function commitLabel() {
    const trimmed = draft.trim() || t("mealReminders.mealN", { n: index + 1 });
    if (trimmed !== displayLabel) onLabelChange(trimmed);
    setDraft(trimmed);
    setEditing(false);
  }

  return (
    <div className="flex items-center gap-2 py-2 border-b border-white/10 last:border-b-0">
      {/* Toggle */}
      <button
        onClick={onToggle}
        disabled={disabled}
        aria-pressed={slot.enabled}
        className={`flex-shrink-0 w-6 h-6 rounded-full flex items-center justify-center transition-colors ${
          slot.enabled
            ? "bg-emerald-600 border border-emerald-400/60"
            : "bg-white/15 border border-white/30"
        } disabled:opacity-40`}
      >
        {slot.enabled ? (
          <Bell className="w-3 h-3 text-white" />
        ) : (
          <BellOff className="w-3 h-3 text-white/80" />
        )}
      </button>

      {/* Label + time stacked vertically */}
      <div className="flex-1 min-w-0 flex flex-col gap-0.5">
        {/* Label row */}
        {editing ? (
          <div className="flex items-center gap-1">
            <input
              ref={inputRef}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") commitLabel();
                if (e.key === "Escape") { setDraft(displayLabel); setEditing(false); }
              }}
              maxLength={30}
              className="bg-white/10 border border-orange-400/60 rounded px-2 py-0.5 text-white text-xs w-full focus:outline-none"
            />
            <button onClick={commitLabel} className="text-emerald-400">
              <Check className="w-3.5 h-3.5" />
            </button>
            <button onClick={() => { setDraft(displayLabel); setEditing(false); }} className="text-white/70">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        ) : (
          <button
            onClick={() => { setDraft(displayLabel); setEditing(true); }}
            className="flex items-center gap-1 group text-left"
          >
            <span className="text-white text-xs truncate">{displayLabel}</span>
            <Pencil className="w-2.5 h-2.5 text-white/50 flex-shrink-0" />
          </button>
        )}

        {/* Time pill — sits below the label */}
        <input
          type="time"
          value={slot.time}
          onChange={(e) => onTimeChange(e.target.value)}
          disabled={disabled}
          className="self-start bg-white/10 border border-white/30 rounded-full px-2 py-[1px] text-white text-[10px] font-semibold tracking-wide focus:outline-none focus:ring-1 focus:ring-orange-500 disabled:opacity-40"
        />
      </div>

      {/* Remove — always red so it's obvious */}
      {total > 1 && (
        <button onClick={onRemove} className="text-red-400 flex-shrink-0">
          <Trash2 className="w-3.5 h-3.5" />
        </button>
      )}
    </div>
  );
}

// ── Main component ───────────────────────────────────────────────────────────

export default function MealReminders() {
  const [slots, setSlots] = useState<ReminderSlot[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const [loadRetry, setLoadRetry] = useState(0);
  const [webPermission, setWebPermission] = useState<string>("default");
  const [iOSPermission, setiOSPermission] = useState<boolean | null>(null);
  const [pipeline, setPipeline] = useState<PipelineDiagnostic | null>(null);
  const [pipelineChecking, setPipelineChecking] = useState(false);
  const [showDiagnostics, setShowDiagnostics] = useState(false);
  const { toast } = useToast();
  const { t } = useTranslation();

  const isNative = Capacitor.isNativePlatform();
  const isIOS = isIOSReminderDevice();
  const iosSchedule = useSyncExternalStore(
    iosMealReminderScheduler.subscribe, iosMealReminderScheduler.getStatus,
  );
  const anyEnabled = slots.some((s) => s.enabled);

  async function runPipelineCheck() {
    if (isNative) return;
    setPipelineChecking(true);
    try {
      const result = await checkWebPushPipeline();
      setPipeline(result);
      setWebPermission(getWebPushPermission());
    } finally {
      setPipelineChecking(false);
    }
  }

  // Mount: load reminders + run initial pipeline check
  useEffect(() => {
    let disposed = false;
    const sessionCurrent = isIOS ? iosMealReminderScheduler.captureSession() : () => true;
    const current = () => !disposed && sessionCurrent();
    async function init() {
      setLoading(true);
      setSaving(false);
      setLoadFailed(false);
      if (isNative) setiOSPermission(null);
      if (isIOS) setSlots([]);
      console.log('[MealReminders] ① mounted — isNative:', isNative);
      try {
        console.log('[MealReminders] ② calling loadRemindersFromServer');
        const saved = await loadRemindersFromServer({ strict: true });
        if (!current()) return;
        console.log('[MealReminders] ③ fetch returned — slots:', saved.length);
        setSlots(saved.length > 0 ? saved : getDefaultSlots());
        console.log('[MealReminders] ④ slots applied');
        // Saved times are ready to edit. Notification diagnostics must not keep
        // the entire settings panel behind a spinner (native checks can stall).
        setLoading(false);
        if (isNative) {
          console.log('[MealReminders] ⑤ iOS — checking notification permission');
          const allowed = await checkNotificationPermission();
          if (!current()) return;
          setiOSPermission(allowed);
          console.log('[MealReminders] ⑥ iOS — permission checked');
        } else {
          setWebPermission(getWebPushPermission());
          const result = await checkWebPushPipeline();
          if (!current()) return;
          setPipeline(result);
          // Re-read permission after the async pipeline check so the status
          // badge never lags behind a state change that occurred during the await.
          setWebPermission(getWebPushPermission());
        }
      } catch (e) {
        if (!current()) return;
        console.error('[MealReminders] ✗ init error:', e);
        setLoadFailed(true);
        toast({
          title: t("mealReminders.loadFailedTitle"),
          description: t(isIOS ? "mealReminders.loadFailedDescription" : "mealReminders.toastTryAgain"),
          variant: "destructive",
        });
      } finally {
        console.log('[MealReminders] ⑦ setLoading(false)');
        if (current()) setLoading(false);
      }
    }
    init();
    return () => { disposed = true; };
  }, [isNative, isIOS, iosSchedule.session, loadRetry]);

  // iOS tap-to-route listener
  useEffect(() => {
    if (!isNative) return;
    const cleanup = setupNotificationListeners((path) => {
      window.location.href = path;
    });
    return cleanup;
  }, [isNative]);

  // Re-check on tab focus (user may have changed browser/system settings)
  useEffect(() => {
    function onVisible() {
      if (document.visibilityState !== "visible") return;
      if (isNative) {
        // User may have changed iOS notification permission in Settings
        checkNotificationPermission().then(setiOSPermission);
      } else {
        runPipelineCheck();
      }
    }
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [isNative]);

  // ── Actions ────────────────────────────────────────────────────────────────

  async function persist(next: ReminderSlot[]) {
    const current = isIOS ? iosMealReminderScheduler.captureSession() : () => true;
    const previous = slots;
    setSaving(true);
    try {
      const saved = await saveRemindersToServer(next, isIOS ? { strict: true } : undefined);
      if (!current()) return;
      setSlots(saved);
      if (isNative) {
        try {
          await syncToiOS(saved);
        } catch (error) {
          if (!isIOS) throw error;
          toast({
            title: t("mealReminders.scheduleUnconfirmedTitle"),
            description: t("mealReminders.scheduleUnconfirmedDescription"),
            variant: "destructive",
          });
        }
      }
    } catch (e) {
      if (!current()) return;
      if (isIOS) setSlots(previous);
      console.error("[MealReminders] save failed:", e);
      toast({ title: t("mealReminders.toastSaveFailed"), variant: "destructive" });
    } finally {
      if (current()) setSaving(false);
    }
  }

  async function handleToggleSlot(index: number) {
    const slot = slots[index];
    const willEnable = !slot.enabled;

    if (willEnable) {
      if (isNative) {
        const granted = await requestNotificationPermission();
        if (!granted) {
          toast({
            title: t("mealReminders.toastBlockedTitle"),
            description: t("mealReminders.toastBlockedIosDesc"),
            variant: "destructive",
          });
          return;
        }
        setiOSPermission(true);
      } else {
        const perm = getWebPushPermission();
        if (perm === "unsupported") {
          toast({ title: t("mealReminders.toastNotSupportedTitle"), description: t("mealReminders.toastNotSupportedDesc"), variant: "destructive" });
          return;
        }
        if (perm === "denied") {
          toast({ title: t("mealReminders.toastBlockedTitle"), description: t("mealReminders.toastBlockedWebDesc"), variant: "destructive" });
          return;
        }
        const result = await enrollWebPush();
        if (!result.success) {
          toast({ title: t("mealReminders.toastEnableFailedTitle"), description: result.reason === "denied" ? t("mealReminders.toastPermissionDenied") : t("mealReminders.toastTryAgain"), variant: "destructive" });
          return;
        }
        // Re-run pipeline after enrollment
        runPipelineCheck();
      }
    }

    const next = slots.map((s, i) => i === index ? { ...s, enabled: willEnable } : s);
    if (!next.some((s) => s.enabled) && isNative && !isIOS) await canceliOSReminders();
    await persist(next);
  }

  function handleTimeChange(index: number, time: string) {
    const next = slots.map((s, i) => i === index ? { ...s, time } : s);
    setSlots(next);
    persist(next);
  }

  function handleLabelChange(index: number, label: string) {
    persist(slots.map((s, i) => i === index ? { ...s, label } : s));
  }

  function handleRemove(index: number) {
    if (slots.length <= 1) return;
    persist(slots.filter((_, i) => i !== index));
  }

  function handleAdd() {
    if (slots.length >= MAX_SLOTS) return;
    const n = slots.length + 1;
    const h = Math.min(6 + n * 3, 21);
    persist([...slots, { label: t("mealReminders.mealN", { n }), time: `${h.toString().padStart(2, "0")}:00`, enabled: false }]);
  }

  // ── Derived status ─────────────────────────────────────────────────────────

  // For web: derive a simple 3-state user status from the pipeline result
  function webStatus(): "blocked" | "unsupported" | "ready" | "partial" | "pending" {
    if (webPermission === "unsupported") return "unsupported";
    if (webPermission === "denied") return "blocked";
    if (!pipeline) return "pending";
    if (pipeline.ready) return "ready";
    // Permission granted but something else missing
    if (webPermission === "granted") return "partial";
    return "pending";
  }

  // ── Render ─────────────────────────────────────────────────────────────────

  if (loading) {
    return (
      <div className="bg-white/5 rounded-xl p-3 space-y-3" aria-busy="true" role="status" aria-label={t("mealReminders.title")}>
        <div className="animate-pulse space-y-3" aria-hidden="true">
          <div className="h-5 bg-white/10 rounded w-1/2" />
          <div className="h-4 bg-white/10 rounded w-2/3" />
          <div className="h-4 bg-white/10 rounded w-3/4" />
          {isNative && <div className="h-20 bg-white/5 rounded" />}
          <div className="h-4 bg-white/5 rounded w-1/2" />
          {[0, 1, 2].map(row => (
            <div key={row} className="h-14 flex items-center gap-3 border-b border-white/10">
              <div className="w-6 h-6 rounded-full bg-white/10" />
              <div className="space-y-2 flex-1">
                <div className="h-3 bg-white/10 rounded w-1/3" />
                <div className="h-5 bg-white/10 rounded w-1/2" />
              </div>
            </div>
          ))}
          <div className="h-4 bg-white/10 rounded w-1/2" />
          <div className="h-6 bg-white/5 rounded" />
        </div>
      </div>
    );
  }

  const status = webStatus();
  const isBlocked = !isNative && (status === "blocked" || status === "unsupported");

  if (loadFailed) return (
    <div role="alert" className="bg-white/5 rounded-xl p-3 space-y-2 text-sm text-amber-300">
      <p>{t(isIOS ? "mealReminders.loadFailedMessage" : "mealReminders.loadFailedTitle")}</p>
      <button type="button" className="underline" onClick={() => setLoadRetry(value => value + 1)}>{t("mealReminders.retryLoading")}</button>
    </div>
  );

  return (
    <div className="bg-white/5 rounded-xl p-3 space-y-3">

      {/* ── Header ── */}
      <div className="flex items-center gap-2">
        <Bell className="w-4 h-4 text-orange-400" />
        <span className="text-white text-sm font-medium">{t("mealReminders.title")}</span>
        {saving && <span className="text-white/60 text-[10px] ml-auto">{t("mealReminders.saving")}</span>}
      </div>

      {/* ── Delivery channel badge ── */}
      <div className="flex items-center gap-1.5">
        {isNative ? (
          <Smartphone className="w-3 h-3 text-white/60" />
        ) : (
          <Globe className="w-3 h-3 text-white/60" />
        )}
        <span className="text-white/60 text-[11px]">
          {isNative ? t("mealReminders.nativeDelivery") : t("mealReminders.webDelivery")}
        </span>
      </div>

      {/* ── iOS permission status badge ── */}
      {isNative && (
        <div className="flex items-center gap-2" data-testid="ios-permission-status">
          {iOSPermission === null ? (
            <>
              <Loader2 className="w-3.5 h-3.5 animate-spin text-white/60" />
              <span className="text-white/60 text-xs" data-testid="ios-permission-label">
                {t("mealReminders.iosScheduleChecking")}
              </span>
            </>
          ) : iOSPermission ? (
            <>
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 flex-shrink-0" />
              <span className="text-emerald-400 text-xs font-medium" data-testid="ios-permission-label">
              {isIOS ? t("mealReminders.permissionAllowed") : t("mealReminders.statusConnected")}
              </span>
            </>
          ) : (
            <>
              <XCircle className="w-3.5 h-3.5 text-red-400 flex-shrink-0" />
              <span className="text-red-400 text-xs font-medium" data-testid="ios-permission-label">
                {t("mealReminders.statusBlockedIos")}
              </span>
            </>
          )}
        </div>
      )}

      {/* ── Simple user-facing status ── */}
      {isIOS && (
        <div className="space-y-2 text-xs" role="status" data-testid="ios-reminder-schedule">
          <p className={iosSchedule.state === "error" || iosSchedule.state === "blocked" ? "text-amber-300" : "text-white/80"}>
            {iosSchedule.state === "scheduled" ? t("mealReminders.iosScheduleConfirmed", { count: iosSchedule.count })
              : iosSchedule.state === "off" ? t("mealReminders.iosScheduleOff")
              : iosSchedule.state === "blocked" ? t("mealReminders.iosScheduleBlocked")
              : iosSchedule.state === "error" ? t("mealReminders.iosScheduleError")
              : t("mealReminders.iosScheduleChecking")}
          </p>
          <button type="button" className="text-orange-300 underline" disabled={iosSchedule.state === "checking" || saving}
            onClick={() => { void iosMealReminderScheduler.restore().catch(() => {}); }}>
            {t("mealReminders.checkIOSReminders")}
          </button>
          <p className="text-white/50">{t("mealReminders.iosDeliveryNote")}</p>
        </div>
      )}
      {!isNative && (
        <div className="flex items-center gap-2">
          {status === "ready" && (
            <>
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 flex-shrink-0" />
              <span className="text-emerald-400 text-xs font-medium">{t("mealReminders.statusConnected")}</span>
            </>
          )}
          {status === "partial" && (
            <>
              <XCircle className="w-3.5 h-3.5 text-orange-400 flex-shrink-0" />
              <span className="text-white text-xs">{t("mealReminders.statusPartial")}</span>
            </>
          )}
          {status === "pending" && (
            <>
              <BellOff className="w-3.5 h-3.5 text-white/60 flex-shrink-0" />
              <span className="text-white/80 text-xs">{t("mealReminders.statusPending")}</span>
            </>
          )}
          {status === "blocked" && (
            <>
              <XCircle className="w-3.5 h-3.5 text-red-400 flex-shrink-0" />
              <span className="text-white text-xs font-medium">{t("mealReminders.statusBlocked")}</span>
            </>
          )}
          {status === "unsupported" && (
            <>
              <XCircle className="w-3.5 h-3.5 text-white/60 flex-shrink-0" />
              <span className="text-white/80 text-xs">{t("mealReminders.statusUnsupported")}</span>
            </>
          )}
        </div>
      )}

      {/* ── Blocked: instructions + check again ── */}
      {status === "blocked" && (
        <div className="bg-white/5 rounded-lg p-3 space-y-2">
          <p className="text-white text-[11px] leading-relaxed font-medium">{t("mealReminders.toUnblock")}</p>
          <ol className="text-white/80 text-[11px] leading-relaxed list-decimal list-inside space-y-0.5">
            <li>{t("mealReminders.unblockStep1Before")} <strong className="text-white">{t("mealReminders.unblockLock")}</strong> {t("mealReminders.unblockStep1After")}</li>
            <li>{t("mealReminders.unblockStep2Before")} <strong className="text-white">{t("mealReminders.unblockNotifications")}</strong> {t("mealReminders.unblockStep2Mid")} <strong className="text-white">{t("mealReminders.unblockAllow")}</strong></li>
            <li>{t("mealReminders.unblockStep3Before")} <strong className="text-white">{t("mealReminders.checkAgain")}</strong> {t("mealReminders.unblockStep3After")}</li>
          </ol>
          <button
            onClick={() => runPipelineCheck()}
            disabled={pipelineChecking}
            className="flex items-center gap-1.5 bg-orange-600 text-white text-xs rounded-lg px-3 py-1.5 font-medium disabled:opacity-60"
          >
            {pipelineChecking ? <Loader2 className="w-3 h-3 animate-spin" /> : null}
            {t("mealReminders.checkAgain")}
          </button>
        </div>
      )}

      {status === "unsupported" && (
        <p className="text-white/70 text-[11px] leading-relaxed">
          {t("mealReminders.unsupportedHint")}
        </p>
      )}

      {/* ── Expandable connection diagnostics (for admins / debugging) ── */}
      {!isNative && pipeline && status !== "unsupported" && (
        <div>
          <button
            onClick={() => setShowDiagnostics((v) => !v)}
            className="flex items-center gap-1 text-white/50 text-[10px]"
          >
            {showDiagnostics ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />}
            {t("mealReminders.connectionDiagnostics")}
          </button>

          {showDiagnostics && (
            <div className="mt-2 space-y-1.5 pl-1">
              {pipeline.steps.map((step, i) => (
                <div key={i} className="flex items-start gap-1.5">
                  {step.ok ? (
                    <CheckCircle2 className="w-3 h-3 text-emerald-400 flex-shrink-0 mt-0.5" />
                  ) : (
                    <XCircle className="w-3 h-3 text-orange-400 flex-shrink-0 mt-0.5" />
                  )}
                  <div className="min-w-0">
                    <span className={`text-[11px] ${step.ok ? "text-white/70" : "text-white"}`}>
                      {step.label}
                    </span>
                    {!step.ok && step.detail && (
                      <span className="block text-[10px] text-white/60 leading-tight">{step.detail}</span>
                    )}
                  </div>
                </div>
              ))}
              {pipelineChecking && (
                <div className="flex items-center gap-1.5">
                  <Loader2 className="w-3 h-3 text-white/20 animate-spin" />
                  <span className="text-[11px] text-white/25">{t("mealReminders.checking")}</span>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* ── Slot list ─────────────────────────────────────────────────── */}
      <div>
        {slots.map((slot, i) => (
          <TimeRow
            key={slot.id || i}
            slot={slot}
            index={i}
            total={slots.length}
            disabled={saving}
            onToggle={() => handleToggleSlot(i)}
            onTimeChange={(t) => handleTimeChange(i, t)}
            onLabelChange={(l) => handleLabelChange(i, l)}
            onRemove={() => handleRemove(i)}
          />
        ))}
      </div>

      {/* Add slot */}
      {slots.length < MAX_SLOTS && (
        <button
          onClick={handleAdd}
          disabled={saving}
          className="flex items-center gap-1.5 text-orange-400 text-xs transition-colors disabled:opacity-40"
        >
          <Plus className="w-3.5 h-3.5" />
          {t("mealReminders.addReminder")}
        </button>
      )}

      {/* Footer hint */}
      <p className="text-white/60 text-[10px] leading-relaxed">
        {isNative
          ? t("mealReminders.footerNative")
          : isBlocked
          ? t("mealReminders.footerBlocked")
          : anyEnabled
          ? t("mealReminders.footerEnabled")
          : t("mealReminders.footerDefault")}
      </p>
    </div>
  );
}
