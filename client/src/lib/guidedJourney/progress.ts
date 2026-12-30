import { z } from "zod";
import { apiRequest } from "@/lib/apiRequest";
import { evaluateOrderedJourney, type JourneySnapshot } from "../../../../shared/guidedJourney";
import { mealBuilderGuidance, mealBuilderNamespaces } from "@shared/mealBuilderGuidance";

const action = z.object({
  kind: z.enum(["open_existing_activity", "select_builder"]), route: z.string().max(150),
}).strict().nullable();
const evidence = z.object({
  state: z.enum(["complete", "incomplete", "unknown", "not_applicable"]), reason: z.string().max(200),
}).strict();
const snapshotSchema = z.object({
  version: z.literal(2), journeyType: z.literal("personal"),
  scope: z.object({ actorId: z.string(), subjectId: z.string(), workspace: z.literal("personal") }).strict(),
  status: z.enum(["in_progress", "complete", "blocked", "not_applicable"]),
  steps: z.array(z.object({
    id: z.enum(["get_to_know_you", "nutrition_targets"]),
    evidence,
    action,
  }).strict()).length(2),
  nextStep: z.enum(["get_to_know_you", "nutrition_targets"]).nullable(),
  nextAction: action, builderKey: z.string().max(100).nullable(),
  savedPlan: z.object({ weekStartISO: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), namespace: z.string().max(100) }).strict().nullable(),
  mealPlan: evidence,
}).strict();

export function parsePersonalJourneyProgress(value: unknown, accountId: string): JourneySnapshot {
  const snapshot = snapshotSchema.parse(value);
  if (snapshot.scope.actorId !== accountId || snapshot.scope.subjectId !== accountId
    || snapshot.steps.map(step => step.id).join(",") !== "get_to_know_you,nutrition_targets") {
    throw new Error("Progress scope could not be verified.");
  }
  const evaluated = evaluateOrderedJourney(snapshot.steps);
  const builder = mealBuilderGuidance(snapshot.builderKey);
  if (snapshot.savedPlan && (!builder || !mealBuilderNamespaces(builder).includes(snapshot.savedPlan.namespace))) {
    throw new Error("Saved plan Builder scope could not be verified.");
  }
  if (evaluated.status !== snapshot.status || evaluated.nextStep !== snapshot.nextStep
    || JSON.stringify(evaluated.nextAction) !== JSON.stringify(snapshot.nextAction)) {
    throw new Error("Progress state could not be verified.");
  }
  if ((snapshot.mealPlan.state === "complete") !== Boolean(snapshot.savedPlan)) {
    throw new Error("Saved plan evidence could not be verified.");
  }
  return snapshot;
}

export async function fetchPersonalJourneyProgress(
  accountId: string, signal?: AbortSignal,
): Promise<JourneySnapshot> {
  const value = await apiRequest("/api/guided-journey/progress", {
    method: "GET", cache: "no-store", signal,
  });
  return parsePersonalJourneyProgress(value, accountId);
}
