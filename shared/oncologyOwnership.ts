import type {
  StoredOncologySupportContext,
} from "./oncologyProfile";
import { projectLegacyOncologySymptoms } from "./oncologySymptomSynchronization";

export type OncologyOwnershipTransition =
  | {
      changed: false;
      context: StoredOncologySupportContext | null;
    }
  | {
      changed: true;
      context: StoredOncologySupportContext;
    };

/**
 * Retire only the departing physician's oncology authority.
 * Preserve patient-reported information without transferring
 * former physician instructions to the patient.
 */
export function retireOncologyPhysicianAuthority(
  context: StoredOncologySupportContext | null,
  physicianId: string,
  changedAt: string,
): OncologyOwnershipTransition {
  if (
    !context ||
    context.source !== "physician" ||
    !physicianId ||
    context.updatedBy !== physicianId
  ) {
    return { changed: false, context };
  }

  return {
    changed: true,
    context: {
      enabled: false,
      symptoms: context.patientReported?.reportedSymptoms
        ? projectLegacyOncologySymptoms(context.patientReported.reportedSymptoms)
        : [],
      emphasis: {
        highProteinNutrientDensity: false,
      },
      source: "self",
      locked: false,
      ownerName: null,
      updatedBy: null,
      updatedAt: changedAt,
      ...(context.patientReported !== undefined
        ? {
            profileVersion: 2 as const,
            patientReported: context.patientReported,
          }
        : {}),
    },
  };
}
