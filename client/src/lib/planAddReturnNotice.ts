import { sanitizeMyPerfectMenuReturnTarget } from "@/lib/myPerfectMenuReturn";

const sourceFeatures: Readonly<Record<string, string>> = Object.freeze({
  "/saved-meals": "Favorites",
  "/social-hub/restaurant-guide": "Restaurant Guide",
  "/social-hub/restaurant-finder": "Find Meals Near Me",
  "/social-hub/fast-food": "Fast Food",
  "/lifestyle/beverage-creator": "Beverage Creator",
  "/lifestyle/athlete-beverage-creator": "Athletes Beverage Creator",
  "/craving-creator": "Craving Creator",
  "/craving-desserts": "Dessert Creator",
  "/lifestyle/create-a-dish": "Create a Dish",
  "/fridge-rescue": "Fridge Rescue",
  "/lifestyle/sushi-creator": "Sushi Creator",
  "/sushi-creator": "Sushi Creator",
  "/lifestyle/my-perfect-gatherings": "My Perfect Gatherings",
  "/lifestyle/ultimate-experiences": "My Perfect Gatherings",
  "/lifestyle/my-perfect-getaway": "My Perfect Getaway",
  "/lifestyle/chefs-kitchen": "Chef's Kitchen",
  "/foods-i-enjoy": "My Perfect Menu",
});

const activeBuilderRoutes = new Set([
  "/general-nutrition-builder/build",
  "/anti-inflammatory-menu-builder",
  "/diabetic-menu-builder",
  "/glp1-meal-builder",
]);

export interface PlanAddReturnState {
  sourceRoute: string;
  sourceFeature: string;
  destinationRoute: string;
  ownerId: string;
  subjectId: string;
  wasReplaced: boolean;
}

let current: PlanAddReturnState | null = null;
const listeners = new Set<() => void>();

function parseInternalRoute(value: string): URL | null {
  if (
    !value.startsWith("/") ||
    value.startsWith("//") ||
    /[\\\u0000-\u0020]/.test(value)
  ) return null;

  try {
    const base = "https://mpm.internal";
    const url = new URL(value, base);
    return url.origin === base ? url : null;
  } catch {
    return null;
  }
}

export function createPlanAddReturnNotice(input: {
  sourceRoute: string;
  destinationRoute: string;
  ownerId: string;
  subjectId: string;
  wasReplaced?: boolean;
}): PlanAddReturnState | null {
  const source = parseInternalRoute(input.sourceRoute);
  const destination = parseInternalRoute(input.destinationRoute);

  if (!source || !destination || !input.ownerId || !input.subjectId) {
    return null;
  }

  const sourceFeature = sourceFeatures[source.pathname];

  if (
    !sourceFeature ||
    !activeBuilderRoutes.has(destination.pathname) ||
    source.pathname === destination.pathname
  ) return null;

  return {
    sourceRoute: source.pathname === "/foods-i-enjoy"
      ? sanitizeMyPerfectMenuReturnTarget(source.pathname + source.search) || source.pathname
      : source.pathname,
    sourceFeature,
    destinationRoute: destination.pathname + destination.search,
    ownerId: input.ownerId,
    subjectId: input.subjectId,
    wasReplaced: input.wasReplaced === true,
  };
}

export function matchesPlanAddDestination(
  expectedRoute: string,
  actualRoute: string,
): boolean {
  const expected = parseInternalRoute(expectedRoute);
  const actual = parseInternalRoute(actualRoute);
  if (!expected || !actual || expected.pathname !== actual.pathname) return false;
  return ["householdProfileId", "destinationDate", "destinationSlot"].every(
    key => expected.searchParams.get(key) === actual.searchParams.get(key)
  );
}

export function getPlanAddReturnNotice() {
  return current;
}

export function subscribePlanAddReturnNotice(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function clearPlanAddReturnNotice() {
  current = null;
  listeners.forEach(listener => listener());
}

export function publishPlanAddReturnNotice(
  input: Parameters<typeof createPlanAddReturnNotice>[0]
) {
  const notice = createPlanAddReturnNotice(input);
  if (!notice) return false;
  current = notice;
  listeners.forEach(listener => listener());
  return true;
}
