import type { CoachSubject } from "../../../shared/coaching/types";

/**
 * Partition key for coaching memories and conversation summaries. The member's
 * own records keep the plain specialization; anyone else is kept separate.
 */
export function memoryScope(specialization: string, subject: CoachSubject): string {
  return subject.subjectType === "user" && subject.subjectId === subject.ownerId
    ? specialization
    : `${specialization}:${subject.subjectType}:${subject.subjectId}`;
}
