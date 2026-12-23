import {
  type OncologyPatientReportedProfile,
  type OncologyLegacySymptom,
} from "@shared/oncologyProfile";
import {
  validateOncologyPatientReportedProfile,
} from "@shared/oncologyProfileValidation";
import {
  inspectOncologySymptomState,
  projectLegacyOncologySymptoms,
  replaceLegacyOncologySymptoms,
} from "@shared/oncologySymptomSynchronization";
import type {
  ProtocolProfileFieldValue,
  ProtocolProfileValues,
} from "./protocolProfileTypes";
import { oncologyProfileSections } from "./oncologyProfileDefinition";

export function readOncologyProfileState(
  legacySymptoms: readonly OncologyLegacySymptom[],
  patientReported: unknown,
) {
  const validated = validateOncologyPatientReportedProfile(
    patientReported === undefined ? {} : patientReported,
  );

  if (!validated.ok) {
    return { ok: false, reason: "invalid_profile" } as const;
  }

  const inspected = inspectOncologySymptomState(
    legacySymptoms,
    validated.profile.reportedSymptoms,
  );

  if (inspected.status === "reconciliation_required") {
    return {
      ok: false,
      reason: "symptom_conflict",
      conflict: inspected,
    } as const;
  }

  const profile: OncologyPatientReportedProfile = {
    ...validated.profile,
    ...(inspected.reportedSymptoms !== undefined
      ? { reportedSymptoms: inspected.reportedSymptoms }
      : {}),
  };

  return { ok: true, profile } as const;
}

export function oncologyProfileValues(
  profile: OncologyPatientReportedProfile,
): ProtocolProfileValues {
  return { ...profile };
}

export function updateOncologyProfileField(
  profile: OncologyPatientReportedProfile,
  fieldId: string,
  value: ProtocolProfileFieldValue,
) {
  const field = oncologyProfileSections
    .flatMap(section => [...section.fields] as readonly {
      id: string;
      kind: "single" | "multiple";
    }[])
    .find(candidate => candidate.id === fieldId);

  if (!field || value === undefined) {
    return { ok: false } as const;
  }

  const submitted = validateOncologyPatientReportedProfile({
    [fieldId]: value,
  });

  if (!submitted.ok) {
    return { ok: false } as const;
  }

  let nextValue = value;

  if (fieldId === "cancerLocations" && Array.isArray(value)) {
    const previous = profile.cancerLocations ?? [];

    if (value.includes("unknown") && value.length > 1) {
      nextValue = previous.includes("unknown")
        ? value.filter(item => item !== "unknown")
        : ["unknown"];
    }
  }

  const validated = validateOncologyPatientReportedProfile({
    ...profile,
    [fieldId]: nextValue,
  });

  if (!validated.ok) {
    return { ok: false } as const;
  }

  return { ok: true, profile: validated.profile } as const;
}

export function updateOncologyLegacySymptoms(
  profile: OncologyPatientReportedProfile,
  symptoms: readonly OncologyLegacySymptom[],
): OncologyPatientReportedProfile {
  return {
    ...profile,
    reportedSymptoms: replaceLegacyOncologySymptoms(
      profile.reportedSymptoms ?? [],
      symptoms,
    ),
  };
}

export function getOncologyLegacySymptoms(
  profile: OncologyPatientReportedProfile,
): OncologyLegacySymptom[] {
  return projectLegacyOncologySymptoms(
    profile.reportedSymptoms ?? [],
  );
}
