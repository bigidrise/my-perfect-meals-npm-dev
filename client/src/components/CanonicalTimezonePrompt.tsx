import { BackNavigationLabel } from "@/components/navigation/BackNavigationLabel";
import { useEffect, useMemo, useState } from "react";
import { useAuth } from "@/contexts/AuthContext";
import { useTranslation } from "react-i18next";
import { apiRequest } from "@/lib/queryClient";
import { ConfirmationModal } from "@/components/ui/universal-modal";
import {
  SUPPORTED_TIMEZONES,
  timezoneLabel,
  detectedTimezone,
  normalizeTimezoneIdentifier,
} from "@/lib/canonicalTimezones";

export function CanonicalTimezonePrompt() {
  const { user, loading, refreshUser } = useAuth();
  const { t } = useTranslation();
  const deviceTimezone = useMemo(() => {
    const detected = detectedTimezone();
    return detected ? normalizeTimezoneIdentifier(detected) : null;
  }, []);
  const localizedLabel = (timezone: string) => {
    const label = timezoneLabel(timezone);
    return t(`timezoneLabels.${label}`, { defaultValue: label });
  };
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [choosingAnother, setChoosingAnother] = useState(false);
  const [selectedTimezone, setSelectedTimezone] = useState<string>(
    SUPPORTED_TIMEZONES[0].timezone,
  );

  const canonicalTimezone = user?.timezone
    ? normalizeTimezoneIdentifier(user.timezone)
    : null;
  const mismatchKey =
    user && canonicalTimezone && deviceTimezone
      ? `timezone-mismatch-dismissed:${user.id}:${canonicalTimezone}:${deviceTimezone}`
      : null;

  useEffect(() => {
    if (loading || !user || !deviceTimezone) return;

    if (!canonicalTimezone) {
      void apiRequest("/api/users/profile", {
        method: "PUT",
        body: JSON.stringify({
          timezone: deviceTimezone,
          timezoneChangeConfirmed: true,
        }),
      }).then(() => refreshUser()).catch((error) => {
        console.warn("[timezone] Could not initialize canonical timezone", error);
      });
      return;
    }

    if (
      canonicalTimezone !== deviceTimezone &&
      mismatchKey &&
      localStorage.getItem(mismatchKey) !== "keep"
    ) {
      setOpen(true);
    }
  }, [canonicalTimezone, deviceTimezone, loading, mismatchKey, refreshUser, user]);

  if (!user || !canonicalTimezone || !deviceTimezone || canonicalTimezone === deviceTimezone) {
    return null;
  }

  const keepCurrent = () => {
    if (mismatchKey) localStorage.setItem(mismatchKey, "keep");
    setOpen(false);
  };

  const saveTimezone = async (timezone: string) => {
    setSaving(true);
    try {
      await apiRequest("/api/users/profile", {
        method: "PUT",
        body: JSON.stringify({
          timezone,
          timezoneChangeConfirmed: true,
        }),
      });
      if (mismatchKey) localStorage.removeItem(mismatchKey);
      await refreshUser();
      setChoosingAnother(false);
      setOpen(false);
    } finally {
      setSaving(false);
    }
  };

  const useDeviceTimezone = () => saveTimezone(deviceTimezone);
  const chooseAnother = () => {
    setSelectedTimezone(
      SUPPORTED_TIMEZONES.some(({ timezone }) => timezone === canonicalTimezone)
        ? canonicalTimezone
        : SUPPORTED_TIMEZONES[0].timezone,
    );
    setChoosingAnother(true);
  };

  return (
    <ConfirmationModal
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen && !saving) keepCurrent();
      }}
      className="bg-black border border-white/15 text-white shadow-2xl [&>button]:text-white/80"
      title={
        <span className="text-white text-lg font-semibold">
          {choosingAnother ? t("timezonePrompt.chooseTitle") : t("timezonePrompt.deviceTitle")}
        </span>
      }
      description={
        <span className="text-white/80 text-sm leading-relaxed">
          {choosingAnother
            ? t("timezonePrompt.chooseDescription")
            : t("timezonePrompt.deviceDescription")}
        </span>
      }
      footer={
        choosingAnother ? (
          <div className="flex w-full flex-col gap-2.5 sm:flex-row sm:justify-end">
            <button
              type="button"
              className="w-full min-w-0 whitespace-normal rounded-xl border border-white/25 bg-zinc-800 px-4 py-2.5 text-sm font-semibold text-white active:scale-[0.98] disabled:opacity-50 sm:w-auto"
              onClick={() => setChoosingAnother(false)}
              disabled={saving}
            >
              <BackNavigationLabel />
            </button>
            <button
              type="button"
              className="w-full min-w-0 whitespace-normal rounded-xl border border-orange-500/60 bg-orange-600 px-4 py-2.5 text-sm font-semibold text-white active:scale-[0.98] disabled:opacity-50 sm:w-auto"
              onClick={() => void saveTimezone(selectedTimezone)}
              disabled={saving}
            >
              {saving ? t("timezonePrompt.updating") : t("timezonePrompt.use", { zone: localizedLabel(selectedTimezone) })}
            </button>
          </div>
        ) : (
          <div className="flex w-full flex-col gap-2.5">
            <button
              type="button"
              className="w-full min-w-0 whitespace-normal rounded-xl border border-orange-500/60 bg-orange-600 px-4 py-2.5 text-sm font-semibold text-white active:scale-[0.98] disabled:opacity-50"
              onClick={() => void useDeviceTimezone()}
              disabled={saving}
            >
              {saving ? t("timezonePrompt.updating") : t("timezonePrompt.use", { zone: localizedLabel(deviceTimezone) })}
            </button>
            <button
              type="button"
              className="w-full min-w-0 whitespace-normal rounded-xl border border-white/25 bg-zinc-800 px-4 py-2.5 text-sm font-semibold text-white active:scale-[0.98] disabled:opacity-50"
              onClick={keepCurrent}
              disabled={saving}
            >
              {t("timezonePrompt.keep", { zone: localizedLabel(canonicalTimezone) })}
            </button>
            <button
              type="button"
              className="w-full min-w-0 whitespace-normal rounded-xl border border-orange-500/40 bg-zinc-900 px-4 py-2.5 text-sm font-medium text-orange-400 active:scale-[0.98] disabled:opacity-50"
              onClick={chooseAnother}
              disabled={saving}
            >
              {t("timezonePrompt.chooseAnother")}
            </button>
          </div>
        )
      }
    >
      {choosingAnother ? (
        <div className="space-y-2 py-1">
          <label htmlFor="timezone-choice" className="block text-sm font-medium text-white">
            {t("timezonePrompt.label")}
          </label>
          <select
            id="timezone-choice"
            value={selectedTimezone}
            onChange={(event) => setSelectedTimezone(event.target.value)}
            className="w-full min-w-0 rounded-xl border border-white/25 bg-zinc-900 px-3 py-2.5 text-sm text-white"
            disabled={saving}
          >
            {SUPPORTED_TIMEZONES.map(({ timezone }) => (
              <option key={timezone} value={timezone} className="bg-zinc-950 text-white">
                {localizedLabel(timezone)}
              </option>
            ))}
          </select>
        </div>
      ) : (
        <p className="text-sm leading-relaxed text-white/80">
          {t("timezonePrompt.travelNotice")}
        </p>
      )}
    </ConfirmationModal>
  );
}