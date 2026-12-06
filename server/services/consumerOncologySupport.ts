import { retainPregnancySupport } from "@shared/pregnancyAvailability";
import { eq } from "drizzle-orm";
import { db } from "../db";
import { users } from "@shared/schema";
import { recordSubjectProtocolChanges } from "./clinicalProtocolProvenance";
import { readOncologySupportSelection, ONCOLOGY_SYMPTOM_OPTIONS } from "../../shared/oncologySupportSelection";
import {
  validateOncologyPatientReportedProfile,
} from "../../shared/oncologyProfileValidation";
import type {
  OncologyLegacySymptom,
  OncologyPatientReportedProfile,
} from "../../shared/oncologyProfile";


export class ConsumerOncologyError extends Error {
  constructor(public status: number, public code: string, message: string) { super(message); }
}

export const SELF_SELECTABLE_SPECIALTY_CONDITIONS = [
  "renal", "cardiac", "liver-disease", "liver-support", "oncology-support",
  "thyroid-support", "hormone-optimization", "hashimotos", "hypothyroid",
  "hyperthyroid", "menopause", "perimenopause", "metabolic-recovery",
  "pregnancy-support", "alpha-gal-syndrome",
];
const RETAINED_SPECIALTY_CONDITIONS = ["therapeutic-support", "performance-nutrition"];

/** Retain established settings; this form cannot newly activate legacy supports. */
export function resolveConsumerSpecialtyConditions(requested: string[], stored: string[]): string[] {
  try {
    requested = retainPregnancySupport(requested, stored);
  } catch {
    throw new ConsumerOncologyError(403, "pregnancy_coming_soon", "My Perfect Pregnancy — Coming Soon in Clinical.");
  }
  const retained = stored.filter(condition => RETAINED_SPECIALTY_CONDITIONS.includes(condition));
  const invalid = requested.find(condition =>
    !SELF_SELECTABLE_SPECIALTY_CONDITIONS.includes(condition) && !retained.includes(condition));
  if (invalid !== undefined) {
    throw new ConsumerOncologyError(400, "invalid_specialty_condition", `Invalid condition: ${invalid}`);
  }
  return Array.from(new Set([...requested, ...retained]));
}

export interface ConsumerOncologyInput {
  symptoms?: OncologyLegacySymptom[];
  patientReported?: OncologyPatientReportedProfile;
}

export function parseConsumerOncologyInput(
  input: unknown,
): ConsumerOncologyInput | undefined {
  if (input === undefined) return undefined;

  const invalid = () => new ConsumerOncologyError(
    400,
    "invalid_oncology_selection",
    "Choose only valid oncology profile selections.",
  );

  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw invalid();
  }

  const value = input as Record<string, unknown>;
  const keys = Object.keys(value);

  if (!keys.length || keys.some(key =>
    key !== "symptoms" && key !== "patientReported")) {
    throw invalid();
  }

  const result: ConsumerOncologyInput = {};

  if (keys.includes("symptoms")) {
    if (!Array.isArray(value.symptoms) ||
        value.symptoms.some(symptom =>
          !ONCOLOGY_SYMPTOM_OPTIONS.some(option =>
            option.value === symptom))) {
      throw invalid();
    }

    result.symptoms = [...new Set(value.symptoms)] as OncologyLegacySymptom[];
  }

  if (keys.includes("patientReported")) {
    const validated = validateOncologyPatientReportedProfile(
      value.patientReported,
    );

    if (!validated.ok) {
      throw new ConsumerOncologyError(
        400,
        validated.code,
        "Choose only valid oncology profile selections.",
      );
    }

    result.patientReported = validated.profile;
  }

  return result;
}

/** Keep ownership and emphasis server-owned. Off retains answers, not activation. */
export function consumerOncologyUpdate(previous: typeof users.$inferSelect.oncologySupportContext,
  conditions: string[], input: unknown, userId: string) {
  const selected = parseConsumerOncologyInput(input);
  const enabled = conditions.includes("oncology-support");
  if (previous?.source === "physician" || previous?.locked) {
    if (selected !== undefined || enabled !== previous.enabled) {
      throw new ConsumerOncologyError(403, "physician_locked", "Your oncology support is managed by your care team.");
    }
    return previous;
  }
  if (previous && previous.source !== "self") {
    throw new ConsumerOncologyError(403, "unverified_oncology_owner", "Your oncology ownership could not be verified.");
  }
  const stored = readOncologySupportSelection(previous);
  if (!previous && !enabled &&
      !selected?.symptoms?.length &&
      !Object.keys(selected?.patientReported ?? {}).length) {
    return null;
  }

  const patientReported = selected?.patientReported === undefined
    ? previous?.patientReported
    : {
        ...previous?.patientReported,
        ...selected.patientReported,
      };
  return {
    ...previous,
    enabled,
    symptoms: selected?.symptoms ?? stored.symptoms,
    ...(patientReported !== undefined
      ? { profileVersion: 2 as const, patientReported }
      : {}),
    emphasis: stored.emphasis,
    source: "self" as const,
    locked: false,
    ownerName: previous?.ownerName ?? null,
    updatedBy: userId,
    updatedAt: new Date().toISOString(),
  };
}

/** One locked subject row: nutrition state and ownership decisions commit together. */
export async function saveConsumerSpecialtySupport(
  userId: string, conditions: string[], input: unknown,
  oncologyEnabled?: boolean,
) {
  parseConsumerOncologyInput(input);
  return persistConsumerSpecialtySupport(
    userId, conditions, input, true, oncologyEnabled,
  );
}

/** Persist explicit activation consistently across all runtimes. */
export async function saveConsumerSpecialtyConditions(
  userId: string, conditions: string[],
  oncologyEnabled?: boolean,
) {
  return persistConsumerSpecialtySupport(
    userId, conditions, undefined, true, oncologyEnabled,
  );
}

async function persistConsumerSpecialtySupport(
  userId: string, conditions: string[], input: unknown,
  updateOncologyContext: boolean, oncologyEnabled?: boolean,
) {
  return db.transaction(async tx => {
    const [record] = await tx.select({
      context: users.oncologySupportContext,
      conditions: users.specialtyConditions,
      primaryCondition: users.specialtyCondition,
    })
      .from(users).where(eq(users.id, userId)).limit(1).for("update");
    if (!record) throw new ConsumerOncologyError(404, "user_not_found", "User not found.");
    const { getPhysicianLockStatus } = await import("./labProtocolOwnership");
    if (await getPhysicianLockStatus(userId, true)) {
      throw new ConsumerOncologyError(403, "clinical_review_required", "Your care team must review changes to physician-directed or unattributed clinical settings.");
    }
    const resolvedConditions = resolveConsumerSpecialtyConditions(
      conditions, [...(record.conditions ?? []), ...(record.primaryCondition ? [record.primaryCondition] : [])]);
    const oncologyRequested = resolvedConditions.includes("oncology-support");
    const oncologyPreviouslySelected =
      (record.conditions ?? []).includes("oncology-support") ||
      record.primaryCondition === "oncology-support";

    // Legacy requests may activate support, but omission alone
    // must never deactivate an existing oncology protocol.
    const activationIntent = oncologyEnabled ??
      (oncologyRequested ? true : undefined);

    if (activationIntent === undefined && oncologyPreviouslySelected &&
        record.context?.enabled !== false) {
      resolvedConditions.push("oncology-support");
    }

    if (activationIntent !== undefined) {
      const index = resolvedConditions.indexOf("oncology-support");
      if (activationIntent && index === -1) {
        resolvedConditions.push("oncology-support");
      } else if (!activationIntent && index !== -1) {
        resolvedConditions.splice(index, 1);
      }
    }

    const shouldUpdateOncology = updateOncologyContext &&
      (activationIntent !== undefined || input !== undefined);

    const oncologyConditions = activationIntent === undefined &&
      record.context?.enabled
      ? [...new Set([...resolvedConditions, "oncology-support"])]
      : resolvedConditions;

    const context = shouldUpdateOncology
      ? consumerOncologyUpdate(record.context, oncologyConditions, input, userId)
      : record.context;
    await tx.update(users).set({
      specialtyCondition: resolvedConditions[0] ?? null,
      specialtyConditions: resolvedConditions,
      ...(shouldUpdateOncology ? { oncologySupportContext: context } : {}),
    }).where(eq(users.id, userId));
    await recordSubjectProtocolChanges(tx, userId,
      [...(record.conditions ?? []), ...(record.primaryCondition ? [record.primaryCondition] : [])],
      resolvedConditions);
    return { context, conditions: resolvedConditions };
  });
}
