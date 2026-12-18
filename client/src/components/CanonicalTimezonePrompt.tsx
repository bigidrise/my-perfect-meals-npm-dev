import { BackNavigationLabel } from "@/components/navigation/BackNavigationLabel";
import { useEffect, useMemo, useState } from "react";
import { useAuth } from "@/contexts/AuthContext";
import { useTranslation } from "react-i18next";
import { apiRequest } from "@/lib/queryClient";
import { Button } from "@/components/ui/button";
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
      title={choosingAnother ? t("timezonePrompt.chooseTitle") : t("timezonePrompt.deviceTitle")}
      description={
        choosingAnother
          ? t("timezonePrompt.chooseDescription")
          : t("timezonePrompt.deviceDescription")
      }
      footer={
        choosingAnother ? (
          <>
            <Button
              type="button"
              variant="outline"
              className="w-full min-w-0 whitespace-normal sm:w-auto"
              onClick={() => setChoosingAnother(false)}
              disabled={saving}
            >
              <BackNavigationLabel />
            </Button>
            <Button
              type="button"
              className="w-full min-w-0 whitespace-normal sm:w-auto"
              onClick={() => void saveTimezone(selectedTimezone)}
              disabled={saving}
            >
              {saving ? t("timezonePrompt.updating") : t("timezonePrompt.use", { zone: localizedLabel(selectedTimezone) })}
            </Button>
          </>
        ) : (
          <>
            <Button
              type="button"
              variant="outline"
              className="w-full min-w-0 whitespace-normal sm:w-auto"
              onClick={keepCurrent}
              disabled={saving}
            >
              {t("timezonePrompt.keep", { zone: localizedLabel(canonicalTimezone) })}
            </Button>
            <Button
              type="button"
              className="w-full min-w-0 whitespace-normal sm:w-auto"
              onClick={() => void useDeviceTimezone()}
              disabled={saving}
            >
              {saving ? t("timezonePrompt.updating") : t("timezonePrompt.use", { zone: localizedLabel(deviceTimezone) })}
            </Button>
          </>
        )
      }
    >
      {choosingAnother ? (
        <div className="space-y-2">
          <label htmlFor="timezone-choice" className="text-sm font-medium">
            {t("timezonePrompt.label")}
          </label>
          <select
            id="timezone-choice"
            value={selectedTimezone}
            onChange={(event) => setSelectedTimezone(event.target.value)}
            className="w-full min-w-0 rounded-md border border-input bg-background px-3 py-2 text-sm"
            disabled={saving}
          >
            {SUPPORTED_TIMEZONES.map(({ timezone }) => (
              <option key={timezone} value={timezone}>{localizedLabel(timezone)}</option>
            ))}
          </select>
        </div>
      ) : (
        <>
          <p className="text-sm text-muted-foreground">
            {t("timezonePrompt.travelNotice")}
          </p>
          <Button
            type="button"
            variant="link"
            className="h-auto max-w-full justify-start whitespace-normal px-0 text-left"
            onClick={chooseAnother}
            disabled={saving}
          >
            {t("timezonePrompt.chooseAnother")}
          </Button>
        </>
      )}
    </ConfirmationModal>
  );
}