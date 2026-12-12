import {
  createPlanAddReturnNotice,
  publishPlanAddReturnNotice,
  getPlanAddReturnNotice,
  clearPlanAddReturnNotice,
  subscribePlanAddReturnNotice,
  matchesPlanAddDestination,
} from "@/lib/planAddReturnNotice";

const base = {
  sourceRoute: "/saved-meals",
  destinationRoute: "/general-nutrition-builder/build?destinationDate=2026-12-11&destinationSlot=dinner",
  ownerId: "synthetic-owner",
  subjectId: "synthetic-owner",
};

afterEach(() => clearPlanAddReturnNotice());

test.each([
  ["/saved-meals", "Favorites"],
  ["/social-hub/restaurant-guide", "Restaurant Guide"],
  ["/social-hub/restaurant-finder", "Find Meals Near Me"],
  ["/social-hub/fast-food", "Fast Food"],
  ["/lifestyle/beverage-creator", "Beverage Creator"],
  ["/lifestyle/athlete-beverage-creator", "Athletes Beverage Creator"],
  ["/craving-creator", "Craving Creator"],
  ["/craving-desserts", "Dessert Creator"],
  ["/lifestyle/create-a-dish", "Create a Dish"],
  ["/fridge-rescue", "Fridge Rescue"],
  ["/lifestyle/sushi-creator", "Sushi Creator"],
  ["/lifestyle/my-perfect-gatherings", "My Perfect Gatherings"],
  ["/lifestyle/my-perfect-getaway", "My Perfect Getaway"],
  ["/lifestyle/chefs-kitchen", "Chef's Kitchen"],
  ["/foods-i-enjoy", "My Perfect Menu"],
])("recognizes source %s", (sourceRoute, sourceFeature) => {
  expect(createPlanAddReturnNotice({
    ...base, sourceRoute,
  })).toMatchObject({ sourceRoute, sourceFeature });
});

test.each([
  "/general-nutrition-builder/build",
  "/anti-inflammatory-menu-builder",
  "/diabetic-menu-builder",
  "/glp1-meal-builder",
])("accepts active builder %s", destinationRoute => {
  expect(createPlanAddReturnNotice({
    ...base, destinationRoute,
  })).not.toBeNull();
});

test.each([
  "https://external.example",
  "//external.example",
  "/unknown-feature",
  "/weekly-meal-board",
])("rejects unsupported source %s", sourceRoute => {
  expect(createPlanAddReturnNotice({
    ...base, sourceRoute,
  })).toBeNull();
});

test("rejects unsupported builder destinations", () => {
  expect(createPlanAddReturnNotice({
    ...base, destinationRoute: "/weekly-meal-board",
  })).toBeNull();
});

test("preserves exact destination date and slot", () => {
  expect(matchesPlanAddDestination(
    base.destinationRoute, base.destinationRoute
  )).toBe(true);
  expect(matchesPlanAddDestination(
    base.destinationRoute,
    base.destinationRoute.replace("dinner", "lunch")
  )).toBe(false);
  expect(matchesPlanAddDestination(
    base.destinationRoute,
    base.destinationRoute.replace("2026-12-11", "2026-12-12")
  )).toBe(false);
});

test("rejects mismatched household destinations", () => {
  expect(matchesPlanAddDestination(
    base.destinationRoute + "&householdProfileId=profile-a",
    base.destinationRoute + "&householdProfileId=profile-b"
  )).toBe(false);
});

test("notification persists without a dismissal timer", () => {
  jest.useFakeTimers();
  try {
    expect(publishPlanAddReturnNotice(base)).toBe(true);
    jest.advanceTimersByTime(600000);
    expect(getPlanAddReturnNotice()).not.toBeNull();
    clearPlanAddReturnNotice();
    expect(getPlanAddReturnNotice()).toBeNull();
  } finally {
    jest.useRealTimers();
  }
});

test("publishes replacement state and notifies subscribers", () => {
  const listener = jest.fn();
  const unsubscribe = subscribePlanAddReturnNotice(listener);
  try {
    publishPlanAddReturnNotice({ ...base, wasReplaced: true });
    expect(getPlanAddReturnNotice()?.wasReplaced).toBe(true);
    expect(listener).toHaveBeenCalledTimes(1);
    clearPlanAddReturnNotice();
    expect(listener).toHaveBeenCalledTimes(2);
  } finally {
    unsubscribe();
  }
});
