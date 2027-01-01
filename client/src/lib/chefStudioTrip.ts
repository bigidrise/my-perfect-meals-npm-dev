/**
 * Remembers that this chef left Chef Studio to use another feature, so the app
 * can offer the way back. Set only by Chef Studio's own buttons, per tab and
 * per account; nobody else ever has a trip.
 */
const KEY = "mpm.chefStudioTrip";
const completionListeners = new Set<() => void>();

export type ChefStudioTrip = { ownerId: string; route: string };

export function isCustomerKitchenRoute(route: string): boolean {
  return /^\/kitchen\/[a-z0-9_-]+$/.test(route);
}

function isKitchenTripRoute(route: string): boolean {
  return isCustomerKitchenRoute(route) || [
    "/creator/studio",
    "/creator-studio",
    "/creator-studio/workspace",
    "/business-center/creator-studio",
    "/business-center/creator-studio/workspace",
  ].includes(route);
}

export function startChefStudioTrip(ownerId: string | undefined, route: string) {
  if (!ownerId || !isKitchenTripRoute(route)) return;
  try {
    sessionStorage.setItem(KEY, JSON.stringify({ ownerId, route }));
  } catch {}
}

export function readChefStudioTrip(ownerId: string | undefined): ChefStudioTrip | null {
  try {
    const trip = JSON.parse(sessionStorage.getItem(KEY) || "null");
    return trip && ownerId && trip.ownerId === ownerId &&
      typeof trip.route === "string" && isKitchenTripRoute(trip.route)
      ? trip : null;
  } catch {
    return null;
  }
}

export function endChefStudioTrip() {
  try {
    sessionStorage.removeItem(KEY);
  } catch {}
}

/** Called when the chef finishes something; a no-op without an open prompt or trip. */
export function announceChefStudioCompletion() {
  completionListeners.forEach(listener => listener());
}

export function onChefStudioCompletion(listener: () => void) {
  completionListeners.add(listener);
  return () => { completionListeners.delete(listener); };
}
