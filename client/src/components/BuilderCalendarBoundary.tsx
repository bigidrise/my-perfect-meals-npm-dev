import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { useAuth } from "@/contexts/AuthContext";
import { apiRequest } from "@/lib/queryClient";
import { normalizeTimezoneIdentifier } from "@/lib/canonicalTimezones";
import { useTranslation } from "react-i18next";

const CalendarContext = createContext<string | null>(null);

export function resolveNutritionTimezone(value: unknown): string {
  if (typeof value !== "string" || !value.trim()) return "UTC";
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: value });
    return normalizeTimezoneIdentifier(value);
  } catch {
    return "UTC";
  }
}

export function useBuilderTimezone(): string {
  const timezone = useContext(CalendarContext);
  const { user } = useAuth();
  return timezone ?? resolveNutritionTimezone(user?.timezone);
}

export function BuilderCalendarBoundary({
  clientId,
  children,
}: {
  clientId?: string;
  children: ReactNode;
}) {
  const { user, loading } = useAuth();
  const identity = JSON.stringify([
    user?.id ?? "",
    clientId ?? user?.id ?? "",
    loading
  ]);

  return (
    <ScopedBuilderCalendar key={identity} clientId={clientId}>
      {children}
    </ScopedBuilderCalendar>
  );
}

function ScopedBuilderCalendar({
  clientId,
  children,
}: {
  clientId?: string;
  children: ReactNode;
}) {
  const { user, loading } = useAuth();
  const { t } = useTranslation();
  const viewerId = user?.id ?? "";
  const delegated = Boolean(clientId && clientId !== viewerId);
  const identity = JSON.stringify([viewerId, clientId ?? viewerId]);
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{
    identity: string;
    timezone: string | null;
    failed: boolean;
  } | null>(null);

  useEffect(() => {
    if (loading || !viewerId || !delegated || !clientId) return;
    let active = true;

    apiRequest<{ timezone: string }>(
      `/api/pro/clients/${encodeURIComponent(clientId)}/calendar-context`
    ).then((data) => {
      if (!active) return;
      if (!data || typeof data.timezone !== "string") {
        throw new Error("Invalid calendar context");
      }
      setResult({
        identity,
        timezone: resolveNutritionTimezone(data.timezone),
        failed: false,
      });
    }).catch(() => {
      if (active) setResult({ identity, timezone: null, failed: true });
    });

    return () => { active = false; };
  }, [loading, viewerId, delegated, clientId, identity, attempt]);

  const current = result?.identity === identity ? result : null;
  const timezone = delegated
    ? current?.timezone ?? null
    : resolveNutritionTimezone(user?.timezone);

  if (loading || !viewerId || !timezone) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-4 bg-black text-white p-6 text-center">
        {current?.failed ? (
          <>
            <p role="alert">{t("builderCalendar.loadFailed")}</p>
            <button
              type="button"
              className="rounded-lg bg-orange-600 px-5 py-3 font-semibold"
              onClick={() => {
                setResult(null);
                setAttempt(value => value + 1);
              }}
            >
              {t("builderCalendar.retry")}
            </button>
          </>
        ) : (
          <p role="status">{t("builderCalendar.loading")}</p>
        )}
      </div>
    );
  }

  return (
    <CalendarContext.Provider key={identity} value={timezone}>
      {children}
    </CalendarContext.Provider>
  );
}
