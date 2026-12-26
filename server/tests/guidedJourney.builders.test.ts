import { createEmptyWeekStructure } from "../../shared/schema/weeklyBoard";
import { createGuidedJourneyService } from "../services/guidedJourney/service";
import { MEAL_BUILDER_GUIDANCE, type GuidedMealBuilderKey } from "../../shared/mealBuilderGuidance";
import { manualJourneyDestination } from "../../client/src/lib/guidedJourney/dashboardModel";
import { parsePersonalJourneyProgress } from "../../client/src/lib/guidedJourney/progress";

jest.mock("../../client/src/lib/apiRequest", () => ({ apiRequest: jest.fn() }));
const actor = { id: "synthetic-builder-owner", role: "client", professionalRole: null, isSandbox: false, mealPlanningAccess: "allowed" as const };
function service(builderKey: string, boards: unknown[] = []) {
  const readSavedBoards = jest.fn(async () => ({ records: boards, hasMore: false }));
  const inspect = createGuidedJourneyService({
    readAccount: async () => ({
      onboardingCompletedAt: "2026-10-01", dailyCalorieTarget: 1800, dailyProteinTarget: 120,
      dailyCarbsTarget: 130, dailyFatTarget: 65,
      activeBoard: builderKey, selectedMealBuilder: "general_nutrition", activeHouseholdProfileId: null,
    }),
    readSavedBoards: readSavedBoards as any,
  });
  return { inspect, readSavedBoards };
}

test.each(Object.keys(MEAL_BUILDER_GUIDANCE) as GuidedMealBuilderKey[])(
  "%s reads its own boards, and a missing plan leaves setup complete",
  async key => {
    const fixture = service(key);
    const progress = await fixture.inspect.inspect(actor);
    const definition = MEAL_BUILDER_GUIDANCE[key];
    expect(fixture.readSavedBoards).toHaveBeenCalledWith(actor.id, definition.namespace);
    expect(progress).toMatchObject({ status: "complete", mealPlan: { state: "incomplete" } });
    expect(manualJourneyDestination(progress)).toBeNull();
    expect(parsePersonalJourneyProgress(progress, actor.id).builderKey).toBe(key);
  },
);

test("unknown builders remain unresolved rather than being silently substituted", async () => {
  const fixture = service("unsupported_builder");
  const progress = await fixture.inspect.inspect(actor);
  expect(fixture.readSavedBoards).not.toHaveBeenCalled();
  expect(manualJourneyDestination(progress)).toBeNull();
});

test("saved-plan metadata cannot use another builder's namespace", async () => {
  const fixture = service("diabetic");
  const progress = await fixture.inspect.inspect(actor);
  expect(() => parsePersonalJourneyProgress({
    ...progress, savedPlan: { weekStartISO: "2026-10-12", namespace: "generalNutrition" },
  }, actor.id)).toThrow("Builder scope");
});

test("professional actors never inherit the personal owner's setup or board evidence", async () => {
  const fixture = service("diabetic");
  const progress = await fixture.inspect.inspect({ ...actor, role: "physician", professionalRole: "physician" });
  expect(progress.status).toBe("not_applicable");
  expect(fixture.readSavedBoards).not.toHaveBeenCalled();
});

test("a meal saved on an Anti-Inflammatory protocol board counts", async () => {
  const { week } = createEmptyWeekStructure("2026-12-21");
  week.days!["2026-12-21"].breakfast.push({ id: "meal-one", title: "Oats" });
  const boards: Record<string, any[]> = { heartFailure: [{ weekStartISO: "2026-12-21", boardJSON: week }] };
  const service = createGuidedJourneyService({
    readAccount: async () => ({ onboardingCompletedAt: "2026-12-01", dailyCalorieTarget: 2000, dailyProteinTarget: 150,
      dailyCarbsTarget: 200, dailyFatTarget: 70, activeBoard: "anti_inflammatory", selectedMealBuilder: null,
      activeHouseholdProfileId: null }),
    readSavedBoards: async (_id, namespace) => ({ records: boards[namespace] ?? [], hasMore: false }),
  });
  const snapshot = await service.inspect({ id: "actor-one", role: "client", professionalRole: null,
    isSandbox: false, mealPlanningAccess: "allowed" });
  expect(snapshot.status).toBe("complete");
  expect(snapshot.savedPlan).toEqual({ weekStartISO: "2026-12-21", namespace: "heartFailure" });
  // The app must accept it too, not only the server.
  expect(parsePersonalJourneyProgress(snapshot, "actor-one").mealPlan.state).toBe("complete");
});
