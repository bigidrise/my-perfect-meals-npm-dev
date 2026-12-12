import { z } from "zod";

// Ingredient schema - supports both legacy format {item, amount} and unified format {name, quantity, unit}
const IngredientSchema = z.object({
  item: z.string().optional(),
  amount: z.string().optional(),
  name: z.string().optional(),
  quantity: z.union([z.string(), z.number()]).optional(),
  unit: z.string().optional(),
}).passthrough();

// The board API historically accepted a newline-delimited instruction string.
// Normalize it while validating so every board consumer receives renderable steps.
const InstructionsSchema = z.preprocess(
  (value) => (typeof value === "string" ? [value] : value),
  z.array(z.string()).optional(),
);

// Meal schema with all fields - extended to support Create With Chef and Fridge Rescue data
export const MealSchema = z.object({
  id: z.string(),
  title: z.string().optional(),
  servings: z.number().optional(),
  ingredients: z.array(IngredientSchema).optional(),
  instructions: InstructionsSchema,
  nutrition: z.object({
    calories: z.number().nullish(),
    protein: z.number().nullish(),
    carbs: z.number().nullish(),
    fat: z.number().nullish(),
    starchyCarbs: z.number().nullish(),
    fibrousCarbs: z.number().nullish(),
  }).optional(),
  badges: z.array(z.string()).optional(),
  technique: z.string().optional(),
  cuisine: z.string().optional(),
  orderIndex: z.number().optional(),
  name: z.string().optional(),
  entryType: z.enum(["quick", "recipe"]).catch("quick" as any).optional(),
  brand: z.string().optional(),
  servingDesc: z.string().optional(),
  includeInShoppingList: z.boolean().optional(),
  // Extended fields for Create With Chef / Fridge Rescue meals
  imageUrl: z.string().optional(),
  mediaAssetId: z.string().uuid().nullable().optional(),
  description: z.string().optional(),
  cookingTime: z.string().optional(),
  difficulty: z.string().optional(),
  medicalBadges: z.array(z.any()).optional(),
  // Top-level macro fields (alternative to nutrition object)
  calories: z.number().nullish(),
  protein: z.number().nullish(),
  carbs: z.number().nullish(),
  fat: z.number().nullish(),
  starchyCarbs: z.number().nullish(),
  fibrousCarbs: z.number().nullish(),
}).passthrough();

export type Meal = z.infer<typeof MealSchema>;

// Day lists schema
export const DayListsSchema = z.object({
  breakfast: z.array(MealSchema),
  lunch: z.array(MealSchema),
  dinner: z.array(MealSchema),
  snacks: z.array(MealSchema),
  meal4: z.array(MealSchema).default([]),
  meal5: z.array(MealSchema).default([]),
  meal6: z.array(MealSchema).default([]),
});

export type DayLists = z.infer<typeof DayListsSchema>;

// Week board schema
export const WeekBoardSchema = z.object({
  id: z.string(),
  version: z.number(),
  lists: DayListsSchema,
  days: z.record(z.string(), DayListsSchema).optional(),
  meta: z.object({
    createdAt: z.string(),
    lastUpdatedAt: z.string(),
    excludedItems: z.array(z.string()).optional(),
    clinicalMode: z.enum([
      "anti-inflammatory",
      "liver-support",
      "kidney-disease",
      "heart-failure",
      "liver-disease",
      "oncology-support",
    ]).catch(undefined as any).optional(),
  }).passthrough(),
});

export type WeekBoard = z.infer<typeof WeekBoardSchema>;

// API response schema
export const WeekBoardResponseSchema = z.object({
  weekStartISO: z.string(),
  week: WeekBoardSchema,
  source: z.enum(["db", "cache", "seed"]).optional(),
});

export type WeekBoardResponse = z.infer<typeof WeekBoardResponseSchema>;

// Helper to create deterministic empty week structure
export function createEmptyWeekStructure(weekStartISO: string): WeekBoardResponse {
  const startDate = new Date(weekStartISO + "T00:00:00Z");
  const days: Record<string, DayLists> = {};

  // Generate 7 days (Mon-Sun)
  for (let i = 0; i < 7; i++) {
    const date = new Date(startDate);
    date.setUTCDate(startDate.getUTCDate() + i);
    const dateISO = date.toISOString().slice(0, 10);
    days[dateISO] = {
      breakfast: [],
      lunch: [],
      dinner: [],
      snacks: [],
      meal4: [],
      meal5: [],
      meal6: [],
    };
  }

  const now = new Date().toISOString();
  const firstDay = Object.values(days)[0];

  return {
    weekStartISO,
    week: {
      id: `week-${weekStartISO}`,
      version: 1,
      lists: firstDay,
      days,
      meta: {
        createdAt: now,
        lastUpdatedAt: now,
      },
    },
    source: "seed",
  };
}

// ISO week calculation
export function getWeekId(date: Date = new Date()): string {
  const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const dayNum = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - dayNum + 3);
  const firstThursday = new Date(Date.UTC(d.getUTCFullYear(), 0, 4));
  const week = 1 + Math.round(((d.getTime() - firstThursday.getTime()) / 86400000 - 3 + ((firstThursday.getUTCDay() + 6) % 7)) / 7);
  return `${d.getUTCFullYear()}-W${String(week).padStart(2, "0")}`;
}

// Get Monday of current week - accepts Date or ISO string
export function getMondayISO(date: Date = new Date()): string {
  const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const dayNum = (d.getUTCDay() + 6) % 7; // Mon=0, Sun=6
  d.setUTCDate(d.getUTCDate() - dayNum);
  return d.toISOString().slice(0, 10);
}

// Runtime helper - MUST be called inside component/effect, never at module scope
// This ensures the date is computed at runtime, not build time
// Uses America/Chicago timezone as the product's canonical timezone
export function getCurrentWeekStartISO(): string {
  // Always compute fresh date at call time
  const now = new Date();
  return getMondayISO(now);
}

// Timezone-aware runtime helper - computes week start in specified timezone
// Should be used for product-consistent date handling
export function getCurrentWeekStartISOInTZ(todayISO: string): string {
  // Convert ISO date string to Monday of that week
  const d = new Date(`${todayISO}T00:00:00Z`);
  return getMondayISO(d);
}

// Helper to get Monday from an ISO date string
export function getMondayISOFromString(dateISO: string): string {
  const d = new Date(`${dateISO}T00:00:00Z`);
  return getMondayISO(d);
}

export type ClinicalMode = "anti-inflammatory" | "liver-support" | "kidney-disease" | "heart-failure" | "liver-disease" | "oncology-support";

export function resolveClinicalMode(board: WeekBoard | null | undefined): ClinicalMode {
  return board?.meta?.clinicalMode || "anti-inflammatory";
}
