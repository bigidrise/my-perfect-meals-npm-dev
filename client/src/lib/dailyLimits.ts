import { apiUrl } from '@/lib/resolveApiBase';
import { apiRequest } from '@/lib/apiRequest';
import { getAuthHeaders } from '@/lib/auth';

export type DailyLimits = {
  date: string;
  calories: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
};

// Starch Meal Strategy: "one" = 1 starch meal per day (default), "flex" = 2 smaller portions
export type StarchStrategy = "one" | "flex";

export type CutIntensity = "standard" | "hard";
export type CutStyle = "balanced" | "lowCarb";
export type CycleMode = "none" | "carbCycle" | "fatCycle";
export type CycleDayType = "low" | "moderate" | "high";

export type MacroTargets = {
  calories: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
  // Optional starchy/fibrous breakdown (when set by pro or calculated)
  starchyCarbs_g?: number;
  fibrousCarbs_g?: number;
  // Starch Meal Strategy - defaults to "one" if not set
  starchStrategy?: StarchStrategy;
  // Strategy layer fields
  cutIntensity?: CutIntensity;
  cutStyle?: CutStyle;
  cycleMode?: CycleMode;
  cycleDayType?: CycleDayType;
  starchyCarbCap_g?: number | null;
  allowZeroStarchyOnLowDay?: boolean;
  fibrousCarbSafetyCap_g?: number;
  strictMode?: boolean;
  coachOverrideMode?: boolean;
  // Vegetable system — meals per day drives fibrous carb prescription
  mealsPerDay?: number;
  vegetableCupsPerMeal?: number;
  vegetableCupsPerDay?: number;
};

const LS_KEY = (userId?: string) => `mpm.dailyLimits.${userId ?? "anon"}`;
const TARGETS_KEY = (userId?: string) => `mpm.macroTargets.${userId ?? "anon"}`;

// NEW: Persistent macro targets (not date-specific - stays until you change it)
export async function setMacroTargets(targets: MacroTargets, userId?: string): Promise<void> {
  const key = TARGETS_KEY(userId);

  // Guest users only save to localStorage (they don't exist in database)
  if (!userId || userId.startsWith('guest-')) {
    localStorage.setItem(key, JSON.stringify(targets));
    console.log('✅ Macro targets saved to localStorage (guest user)');
    return;
  }

  // For authenticated users, the database is authoritative. Do not expose
  // replacement targets locally until the server confirms the atomic save.
  await apiRequest(`/api/users/${userId}/macro-targets`, {
    method: 'POST',
    body: JSON.stringify(targets),
  });
  localStorage.setItem(key, JSON.stringify(targets));

  console.log('✅ Macro targets saved to database and localStorage');
}

/** Saves Studio macro targets using one authoritative request. */
export async function saveStudioMacroTargets(
  userId: string,
  macros: {
    protein: number;
    starchyCarbs?: number;
    fibrousCarbs?: number;
    fat: number;
  },
): Promise<void> {
  const { protein, starchyCarbs, fibrousCarbs, fat } = macros;

  if (!userId || userId.startsWith("guest-") ||
      typeof starchyCarbs !== "number" ||
      typeof fibrousCarbs !== "number" ||
      ![protein, starchyCarbs, fibrousCarbs, fat]
        .every(value => Number.isFinite(value) && value >= 0)) {
    throw new Error("Invalid Studio macro targets");
  }

  const carbs = starchyCarbs + fibrousCarbs;
  const targets: MacroTargets = {
    calories: protein * 4 + carbs * 4 + fat * 9,
    protein_g: protein,
    carbs_g: carbs,
    fat_g: fat,
    starchyCarbs_g: starchyCarbs,
    fibrousCarbs_g: fibrousCarbs,
  };

  await apiRequest(`/api/users/${encodeURIComponent(userId)}/macro-targets`, {
    method: "POST",
    body: JSON.stringify(targets),
  });

  try {
    localStorage.setItem(TARGETS_KEY(userId), JSON.stringify(targets));
  } catch (error) {
    console.warn("Confirmed Studio target cache could not be updated:", error);
  }
}

export function notifyStudioMacroTargetsChanged(): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent("mpm:targetsUpdated"));
  window.dispatchEvent(new CustomEvent("macros:updated"));
}

export function getMacroTargets(userId?: string): MacroTargets | null {
  try {
    const key = TARGETS_KEY(userId);
    const stored = localStorage.getItem(key);
    if (stored) return JSON.parse(stored);
    if (userId) {
      const anonStored = localStorage.getItem(TARGETS_KEY(undefined));
      return anonStored ? JSON.parse(anonStored) : null;
    }
    return null;
  } catch (error) {
    console.error('Failed to parse macro targets:', error);
    return null;
  }
}

// OLD: Date-specific limits (kept for backward compatibility)
export function setDailyLimits(limits: DailyLimits, userId?: string) {
  const key = LS_KEY(userId);
  const map: Record<string, DailyLimits> = JSON.parse(localStorage.getItem(key) || "{}");
  map[limits.date] = limits;
  localStorage.setItem(key, JSON.stringify(map));
}

export function getDailyLimits(date: string, userId?: string): DailyLimits | null {
  try {
    const key = LS_KEY(userId);
    const map: Record<string, DailyLimits> = JSON.parse(localStorage.getItem(key) || "{}");
    return map[date] ?? null;
  } catch (error) {
    console.error('Failed to parse daily limits:', error);
    return null;
  }
}
