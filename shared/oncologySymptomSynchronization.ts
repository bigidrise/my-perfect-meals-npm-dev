import {
  ONCOLOGY_LEGACY_SYMPTOMS,
  ONCOLOGY_REPORTED_SYMPTOMS,
  type OncologyLegacySymptom,
} from "./oncologyProfile";

export type OncologyReportedSymptom =
  typeof ONCOLOGY_REPORTED_SYMPTOMS[number];

export function projectLegacyOncologySymptoms(
  symptoms: readonly OncologyReportedSymptom[],
): OncologyLegacySymptom[] {
  return ONCOLOGY_LEGACY_SYMPTOMS.filter(
    symptom => symptoms.includes(symptom),
  );
}

export function replaceLegacyOncologySymptoms(
  current: readonly OncologyReportedSymptom[],
  selected: readonly OncologyLegacySymptom[],
): OncologyReportedSymptom[] {
  const additional = current.filter(
    symptom => !ONCOLOGY_LEGACY_SYMPTOMS.some(
      legacy => legacy === symptom,
    ),
  );

  const combined = new Set<OncologyReportedSymptom>([
    ...selected,
    ...additional,
  ]);

  return ONCOLOGY_REPORTED_SYMPTOMS.filter(
    symptom => combined.has(symptom),
  );
}

export function oncologySymptomsAgree(
  legacy: readonly OncologyLegacySymptom[],
  expanded: readonly OncologyReportedSymptom[],
): boolean {
  const projected = projectLegacyOncologySymptoms(expanded);
  const selected = new Set(legacy);

  return selected.size === projected.length &&
    projected.every(symptom => selected.has(symptom));
}

export function inspectOncologySymptomState(
  legacy: readonly OncologyLegacySymptom[],
  expanded?: readonly OncologyReportedSymptom[],
) {
  if (expanded === undefined) {
    return {
      status: legacy.length ? "legacy" : "unanswered",
      reportedSymptoms: legacy.length
        ? projectLegacyOncologySymptoms(legacy)
        : undefined,
    } as const;
  }

  if (!oncologySymptomsAgree(legacy, expanded)) {
    return {
      status: "reconciliation_required",
      legacySymptoms: [...legacy],
      reportedSymptoms: [...expanded],
    } as const;
  }

  return {
    status: "synchronized",
    reportedSymptoms: ONCOLOGY_REPORTED_SYMPTOMS.filter(
      symptom => expanded.includes(symptom),
    ),
  } as const;
}
