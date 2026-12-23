import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { getAuthHeaders } from "@/lib/auth";

interface PilotWindowStatus {
  endsAt: string;
  businessId: string | null;
  organizationConsumed: boolean;
}

export default function BusinessPilotWindowNotice() {
  const { t, i18n } = useTranslation();
  const [pilot, setPilot] = useState<PilotWindowStatus | null>(null);

  useEffect(() => {
    let current = true;
    const controller = new AbortController();

    fetch("/api/business/pilot-activation/status", {
      credentials: "include",
      headers: getAuthHeaders(),
      cache: "no-store",
      signal: controller.signal,
    }).then(async response => {
      if (!response.ok || !current) return;

      const data = await response.json();

      if (!current || controller.signal.aborted) return;
      if (!data || typeof data !== "object") return;

      if (
        typeof data.organizationConsumed !== "boolean" ||
        !(data.businessId === null ||
          typeof data.businessId === "string")
      ) return;

      setPilot({
        endsAt: typeof data.endsAt === "string" ? data.endsAt : "",
        businessId: data.businessId,
        organizationConsumed: data.organizationConsumed,
      });
    }).catch(() => {});

    return () => {
      current = false;
      controller.abort();
    };
  }, []);

  if (!pilot) return null;

  const language = i18n.resolvedLanguage || i18n.language || "en";
  const locale = language.toLowerCase().startsWith("es") ? "es" : "en-US";
  const expiration = new Date(pilot.endsAt);
  const validExpiration = Number.isFinite(expiration.getTime());

  const organizationMessage = pilot.businessId
    ? "businessPilotWindow.linkedOrganization"
    : pilot.organizationConsumed
      ? "businessPilotWindow.consumedOrganization"
      : "businessPilotWindow.availableOrganization";

  return (
    <aside
      aria-label={t("businessPilotWindow.title")}
      className="my-4 space-y-2 rounded-xl border border-orange-500/40 bg-orange-950/20 p-4 text-sm leading-relaxed text-orange-100 break-words"
    >
      <h3 className="font-semibold text-orange-100">
        {t("businessPilotWindow.title")}
      </h3>

      <p>
        {validExpiration
          ? t("businessPilotWindow.endsAt", {
              date: expiration.toLocaleString(locale),
            })
          : t("businessPilotWindow.dateUnavailable")}
      </p>

      <p>{t(organizationMessage)}</p>

      <p>{t("businessPilotWindow.patientAccess")}</p>
    </aside>
  );
}
