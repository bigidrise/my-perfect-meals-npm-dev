import { useEffect, useMemo, useState } from "react";
import { ONCOLOGY_SYMPTOM_OPTIONS, readOncologySupportSelection, type OncologySymptomSelection } from "../../../shared/oncologySupportSelection";
import { useConsumerCopy } from "@/i18n/useConsumerCopy";

import type { OncologyPatientReportedProfile } from "@shared/oncologyProfile";
import type { ProtocolProfileFieldValue } from "./healthProtocols/protocolProfileTypes";
import {
  readOncologyProfileState,
  oncologyProfileValues,
  updateOncologyProfileField,
  updateOncologyLegacySymptoms,
  getOncologyLegacySymptoms,
} from "./healthProtocols/oncologyProfileState";

function normalizeOncologyBaseline(value: unknown): unknown {
  if (Array.isArray(value)) {
    const normalized = value.map(normalizeOncologyBaseline);

    return normalized.every(item => typeof item === "string")
      ? [...normalized].sort()
      : normalized;
  }

  if (value !== null && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value)
        .sort(([left], [right]) => left.localeCompare(right))
        .map(([key, item]) => [
          key,
          normalizeOncologyBaseline(item),
        ]),
    );
  }

  return value;
}

function oncologyFieldValuesEqual(
  left: ProtocolProfileFieldValue,
  right: ProtocolProfileFieldValue,
): boolean {
  if (Array.isArray(left) && Array.isArray(right)) {
    return JSON.stringify([...left].sort()) ===
      JSON.stringify([...right].sort());
  }

  return left === right;
}

export function useConsumerOncologySelection(
  context: unknown,
  userId: string | null | undefined,
) {
  const ownership = context as {
    source?: string;
    locked?: boolean;
    patientReported?: unknown;
  } | null | undefined;

  const saved = useMemo(() => {
    try {
      const selection = readOncologySupportSelection(context);
      const state = readOncologyProfileState(
        selection.symptoms,
        ownership?.patientReported,
      );

      return {
        selection,
        profile: state.ok ? state.profile : {},
        error: state.ok
          ? null
          : "Your oncology settings could not be verified. Reload before saving.",
      };
    } catch {
      return {
        selection: readOncologySupportSelection(null),
        profile: {},
        error: "Your oncology settings could not be verified. Reload before saving.",
      };
    }
  }, [context]);

  const baselineKey = JSON.stringify([
    userId ?? null,
    normalizeOncologyBaseline(context ?? null),
  ]);

  const [draft, setDraft] = useState(() => ({
    baselineKey,
    profile: saved.profile as OncologyPatientReportedProfile,
  }));

  const profile = draft.baselineKey === baselineKey
    ? draft.profile
    : saved.profile as OncologyPatientReportedProfile;

  useEffect(() => {
    setDraft(current => current.baselineKey === baselineKey
      ? current
      : {
          baselineKey,
          profile: saved.profile,
        });
  }, [baselineKey, saved]);

  const setProfile = (
    update: (
      current: OncologyPatientReportedProfile,
    ) => OncologyPatientReportedProfile,
  ) => {
    setDraft(current => ({
      baselineKey,
      profile: update(
        current.baselineKey === baselineKey
          ? current.profile
          : saved.profile,
      ),
    }));
  };

  const readOnly = Boolean(
    !userId ||
    saved.error ||
    ownership?.source === "physician" ||
    ownership?.locked ||
    (context != null && ownership?.source !== "self")
  );

  const symptoms = readOnly
    ? saved.selection.symptoms
    : getOncologyLegacySymptoms(profile);

  const changedFields = Object.entries(profile).filter(
    ([key, value]) => !oncologyFieldValuesEqual(
      value,
      saved.profile[key as keyof OncologyPatientReportedProfile],
    ),
  );

  const changed = !readOnly && changedFields.length > 0;

  return {
    symptoms,
    profile,
    profileValues: oncologyProfileValues(profile),
    readOnly,
    error: saved.error,
    enabled: saved.selection.enabled,
    changed,

    setSymptoms: (values: OncologySymptomSelection[]) => {
      if (!readOnly) {
        setProfile(current =>
          updateOncologyLegacySymptoms(current, values),
        );
      }
    },

    setProfileField: (
      fieldId: string,
      value: ProtocolProfileFieldValue,
    ) => {
      if (!readOnly) {
        setProfile(current => {
          const updated = updateOncologyProfileField(
            current, fieldId, value,
          );
          return updated.ok ? updated.profile : current;
        });
      }
    },

    payload: () => {
      if (saved.error) throw new Error(saved.error);
      if (readOnly || !changed) return undefined;

      const patientReported = Object.fromEntries(
        changedFields,
      ) as OncologyPatientReportedProfile;

      return {
        ...(patientReported.reportedSymptoms !== undefined
          ? { symptoms }
          : {}),
        patientReported,
      };
    },
  };
}

export function OncologySymptomSelector({ symptoms, onChange, readOnly = false, error }: {
  symptoms: OncologySymptomSelection[];
  onChange: (values: OncologySymptomSelection[]) => void;
  readOnly?: boolean;
  error?: string | null;
}) {
  const { t } = useConsumerCopy();
  return <fieldset className="mt-3 rounded-xl border border-rose-400/40 bg-rose-950/20 p-3">
    <legend className="px-1 text-sm font-semibold text-white">{t("What are you currently experiencing?")}</legend>
    {readOnly && <p className="mb-2 text-xs text-white/80">{t(error || "Managed by your care team. Contact them to change these selections.")}</p>}
    <div className="grid gap-2 sm:grid-cols-2">
      {ONCOLOGY_SYMPTOM_OPTIONS.map(option => <label key={option.value} className="flex items-center gap-2 text-sm text-white">
        <input type="checkbox" disabled={readOnly} checked={symptoms.includes(option.value)}
          onChange={() => onChange(symptoms.includes(option.value) ? symptoms.filter(value => value !== option.value) : [...symptoms, option.value])} />
        {t(option.value === "fatigue_low_prep" ? "Fatigue / need easier meals" : option.label)}
      </label>)}
      <label className="flex items-center gap-2 text-sm text-white">
        <input type="checkbox" disabled={readOnly} checked={symptoms.length === 0} onChange={() => onChange([])} />
        {t("None currently")}
      </label>
    </div>
  </fieldset>;
}
