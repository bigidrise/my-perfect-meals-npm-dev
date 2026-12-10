/**
 * ACTIVE BUILDER NAMESPACE — SINGLE SOURCE OF TRUTH
 *
 * Each builder page calls setActiveBuilderNs(ns) on mount.
 * AddToMealPlanButton (and any other cross-context component) calls
 * getActiveBuilderNs() so writes and reads always target the correct board.
 *
 * localStorage key: mpm.activeBuilderNs
 * Value: the bt= namespace string, or '' for the default weekly board.
 */

import { getWeekStartFromDate, getWeekStartISOInTZ } from "@/utils/midnight";

const STORAGE_KEY = 'mpm.activeBuilderNs';

/** Set the currently active board namespace. Call on builder mount. */
export function setActiveBuilderNs(ns: string | undefined): void {
  const value = ns ?? '';
  if (value) {
    localStorage.setItem(STORAGE_KEY, value);
  } else {
    localStorage.removeItem(STORAGE_KEY);
  }
}

/** Get the currently active board namespace. Returns '' for default board. */
export function getActiveBuilderNs(): string {
  return localStorage.getItem(STORAGE_KEY) ?? '';
}

/** Map a board namespace (server or client) to its canonical Meal Builder route. */
export function resolveBuilderRouteForNamespace(boardNamespace?: string | null): string {
  let raw = (boardNamespace ?? '').trim();
  if (raw.startsWith('household:')) {
    const parts = raw.split(':');
    raw = parts.slice(2).join(':');
  }
  if (!raw || raw === 'user' || raw === 'weekly') return '/weekly-meal-board';
  if (
    raw === 'antiInflammatory' ||
    raw.startsWith('antiInflammatory:') ||
    raw === 'heartFailure' ||
    raw === 'kidneyDisease' ||
    raw === 'liverDisease'
  ) {
    return '/anti-inflammatory-menu-builder';
  }
  if (raw === 'diabetic') return '/diabetic-menu-builder';
  if (raw === 'glp1') return '/glp1-meal-builder';
  if (raw === 'generalNutrition') return '/general-nutrition-builder/build';
  if (raw === 'performanceCompetition') return '/performance-competition-builder';
  if (raw === 'beachBody') return '/beach-body-meal-board';
  return '/weekly-meal-board';
}

/** Build a Meal Builder URL targeting the chosen date and slot. */
export function buildPlanDestinationUrl(
  boardNamespace?: string | null,
  dateISO?: string | null,
  slot?: string | null,
): string {
  const route = resolveBuilderRouteForNamespace(boardNamespace);
  const params = new URLSearchParams();
  if (boardNamespace?.startsWith("household:")) {
    const profileId = boardNamespace.split(":")[1];
    if (profileId) params.set("householdProfileId", profileId);
  }
  if (dateISO && /^\d{4}-\d{2}-\d{2}$/.test(dateISO)) {
    params.set('destinationDate', dateISO);
  }
  if (slot) {
    params.set('destinationSlot', slot);
  }
  const query = params.toString();
  return query ? `${route}?${query}` : route;
}

/** Read a valid YYYY-MM-DD destinationDate query parameter if present. */
export function readInitialDestinationDate(): string | null {
  if (typeof window === 'undefined') return null;
  const value = new URLSearchParams(window.location.search).get('destinationDate');
  return value && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : null;
}

/** Compute initial weekStartISO honoring destinationDate when navigated from Add to Plan. */
export function getInitialBuilderWeekStart(tz: string = 'America/Chicago'): string {
  const destinationDate = readInitialDestinationDate();
  return destinationDate
    ? getWeekStartFromDate(destinationDate, tz)
    : getWeekStartISOInTZ(tz);
}
