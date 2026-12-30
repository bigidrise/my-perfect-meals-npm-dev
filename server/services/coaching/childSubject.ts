/**
 * Child subject authority for specialized coaches. No coach is registered here;
 * a future adapter uses these as its loadSubject and loadAdditionalContext.
 * Never reads the parent's own nutrition profile or targets.
 */
import type { CoachSubject } from "../../../shared/coaching/types";
import { loadOwnedActiveChildProfile } from "../pediatric/authoritativeChildAccess";

const denied = (status: number, message: string) => Object.assign(new Error(message), { status });

export async function resolveOwnedChildSubject(req: any): Promise<CoachSubject> {
  const ownerId = req?.authUser?.id;
  if (!ownerId) throw denied(401, "Unauthorized");
  const childId = req?.body?.childProfileId;
  if (typeof childId !== "string" || !childId.trim()) throw denied(400, "A child profile is required");
  const child = await loadOwnedActiveChildProfile(ownerId, childId);
  if (!child) throw denied(403, "Child profile is not available");
  return { subjectType: "child", subjectId: child.id, ownerId };
}

/** Reloaded per turn so one child's records are never carried into another's. */
export async function loadChildNutritionContext(subject: CoachSubject): Promise<Record<string, unknown>> {
  if (subject.subjectType !== "child") throw denied(403, "A child subject is required");
  const child = await loadOwnedActiveChildProfile(subject.ownerId, subject.subjectId);
  if (!child || child.id !== subject.subjectId || child.user_id !== subject.ownerId) {
    throw denied(403, "Child profile is not available");
  }
  return {
    childNutritionContext: {
      ageStage: child.age_stage,
      dateOfBirth: child.date_of_birth,
      allergies: child.allergies,
      allergyDetails: child.allergy_details,
      medicalConditions: child.medical_conditions,
      dietaryPreferences: child.dietary_preferences,
      feedingConcerns: child.feeding_concerns,
      feedingAbility: child.feeding_ability,
      growthContext: child.growth_context,
      birthHistory: child.birth_history,
    },
  };
}
