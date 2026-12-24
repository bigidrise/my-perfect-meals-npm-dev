import { resolveMyPerfectMenuBuilderForActor } from "../services/myPerfectMenu/builderResolver";
import { resolveEffectiveClinicalProtocolStatus } from "../services/healthProtocols/effectiveClinicalProtocolStatus";
import { resolveClinicalModeFromProtocols } from "@shared/clinical/clinicalModeResolver";
import { BUILDER_NS } from "@shared/builderNamespaces";
import { normalizeMealPlanNutrition } from "@shared/mealPlanNutritionTransfer";
import type { Express, Request, Response } from "express";
import { getWeekStartISO, isValidISODate } from '../utils/week';
import { getUserTimezoneStrict } from "../services/nutritionDayService";
import { buildShoppingList } from '../services/shopping-list/list-builder';
import { resolveUserId, getWeekBoard, upsertWeekBoard, AuthenticationRequiredError } from '../data/weekBoardsRepo';
import { processMealImageForSave } from '../services/imageLifecycle';
import { logActivityFireAndForget } from '../services/activityLog';
import { pushToCoachOfClient } from '../services/pushNotify';
import { db } from '../db';
import { clientLinks } from '../db/schema/procare';
import { eq, and, or, sql } from 'drizzle-orm';
import { enforceCarbs } from '../utils/carbClassifier';
import { rerollCanonicalWeeklyMeal, regenerateCanonicalWeeklyDay, WeeklyMealGenerationError } from '../services/canonicalWeeklyMealPlanning';
import { requireAuth } from "../middleware/requireAuth";
import { getAuthUserId } from "../utils/getAuthUserId";
import { householdProfiles, users, weekBoards } from "@shared/schema";
import { mediaAssets } from "../db/schema/mediaAssets";
import { validateMealImageAuthority } from "../services/mealImageAuthority";
import { publicObjectUrlForKey } from "../services/imageDeliveryRecovery";
import { z } from "zod";
import {
  isMyPerfectMenuBuilderKey,
  MY_PERFECT_MENU_BUILDERS,
} from "@shared/builderNamespaces";

// Type definition for WeekBoard
type WeekBoard = {
  id: string;
  version: number;
  lists: { breakfast: any[]; lunch: any[]; dinner: any[]; snacks: any[] };
  meta: { createdAt: string; lastUpdatedAt: string };
};

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export class InaccessibleHouseholdProfileError extends Error {}

/**
 * Household boards are still owned by the authenticated user in week_boards;
 * the profile is represented only by a server-derived builderType namespace.
 */
export function deriveBoardScope(
  actorUserId: string,
  requestedId: unknown,
  actorActiveHouseholdProfileId?: string | null,
  profileOwnerUserId?: string | null,
  builderNamespace?: string,
) {
  const profileId = typeof requestedId === "string" && requestedId.trim() ? requestedId.trim() : undefined;
  if (!profileId) {
    const ownerNamespace = builderNamespace ?? "";
    return { builderType: ownerNamespace, boardNamespace: ownerNamespace || "user", subjectId: actorUserId };
  }
  if (!UUID_RE.test(profileId)) throw new InaccessibleHouseholdProfileError();
  if (actorActiveHouseholdProfileId !== profileId || profileOwnerUserId !== actorUserId) {
    throw new InaccessibleHouseholdProfileError();
  }
  const householdNamespace = builderNamespace
    ? `household:${profileId}:${builderNamespace}`
    : `household:${profileId}`;
  return { builderType: householdNamespace, boardNamespace: householdNamespace, subjectId: profileId };
}

function namespaceForMpmBuilderKey(value: string): string | undefined {
  const normalized = value.trim();
  return isMyPerfectMenuBuilderKey(normalized)
    ? MY_PERFECT_MENU_BUILDERS[normalized].namespace
    : undefined;
}

function legacyBoardNamespace(value: string): string | undefined {
  const normalized = value.trim();
  return Object.values(MY_PERFECT_MENU_BUILDERS).some(
    (builder) => builder.namespace === normalized,
  ) ? normalized : undefined;
}

class InvalidBoardScopeError extends Error {}

/**
 * Resolve the subject and builder dimensions together. Household MPM boards
 * use a deliberately small allowlist; arbitrary client namespaces must never
 * become household repository keys.
 */
function requestedScopeValues(req: Request) {
  const householdProfileId = requestValue(req, "householdProfileId");
  const mpmBuilderKey = requestValue(req, "mpmBuilderKey");
  const bt = requestValue(req, "bt");
  const ns = requestValue(req, "ns");
  if (bt && ns && bt !== ns) throw new InvalidBoardScopeError("Conflicting bt and ns");
  const legacyBuilder = bt ?? ns;
  if (mpmBuilderKey && legacyBuilder && mpmBuilderKey !== legacyBuilder &&
      namespaceForMpmBuilderKey(mpmBuilderKey) !== legacyBoardNamespace(legacyBuilder)) {
    throw new InvalidBoardScopeError("Conflicting mpmBuilderKey and bt/ns");
  }
  if (householdProfileId && legacyBuilder && !mpmBuilderKey) {
    throw new InvalidBoardScopeError("householdProfileId cannot be combined with bt/ns");
  }
  if (householdProfileId) {
    // No builder key is the pre-MPM household contract; retain its original
    // household:<profile> repository key. MPM callers opt into a canonical
    // builder explicitly (or send General).
    if (!mpmBuilderKey && !legacyBuilder) {
      return { householdProfileId, builderNamespace: undefined };
    }
    const canonical = namespaceForMpmBuilderKey(mpmBuilderKey ?? "");
    if (!canonical) throw new InvalidBoardScopeError("Invalid mpmBuilderKey");
    return { householdProfileId, builderNamespace: canonical };
  }
  if (mpmBuilderKey) {
    const canonical = namespaceForMpmBuilderKey(mpmBuilderKey);
    if (!canonical) throw new InvalidBoardScopeError("Invalid mpmBuilderKey");
    return { householdProfileId, builderNamespace: canonical };
  }
  return { householdProfileId, builderNamespace: legacyBuilder ?? "" };
}

async function resolveBoardScope(req: Request, actorUserId: string, requestedId?: unknown, builderNamespace?: string) {
  const profileId = typeof requestedId === "string" && requestedId.trim() ? requestedId.trim() : undefined;
  if (!profileId) {
    const builderType = builderNamespace ?? "";
    return { builderType, boardNamespace: builderType || "user", subjectId: actorUserId };
  }
  const [actor] = await db.select({ activeHouseholdProfileId: users.activeHouseholdProfileId })
    .from(users).where(eq(users.id, actorUserId)).limit(1);
  if (!actor) throw new InaccessibleHouseholdProfileError();
  const [profile] = await db.select({
    id: householdProfiles.id,
    ownerUserId: householdProfiles.ownerUserId,
  })
    .from(householdProfiles)
    .where(and(eq(householdProfiles.id, profileId), eq(householdProfiles.ownerUserId, actorUserId)))
    .limit(1);
  return deriveBoardScope(actorUserId, profileId, actor.activeHouseholdProfileId, profile?.ownerUserId, builderNamespace);
}

/**
 * "anti_inflammatory" names a Builder, not a board: clinical support (cardiac,
 * renal, liver, oncology) has its own board. Without this, Menu meals land on a
 * board the Builder never shows. Household boards are unaffected.
 */
async function withClinicalBoard<T extends { householdProfileId?: string; builderNamespace?: string }>(
  req: Request, actorUserId: string, requested: T,
): Promise<T> {
  if (requested.householdProfileId || requestValue(req, "mpmBuilderKey") !== "anti_inflammatory") return requested;
  const protocols = await resolveEffectiveClinicalProtocolStatus(actorUserId);
  if (!protocols) throw new UnverifiedClinicalBoardError("Clinical protocol status could not be verified.");
  return { ...requested, builderNamespace: resolveClinicalModeFromProtocols(protocols).namespace };
}

class UnverifiedClinicalBoardError extends Error {}

function requestValue(req: Request, key: string): string | undefined {
  const query = req.query[key];
  const body = (req.body as any)?.[key];
  const q = typeof query === "string" && query ? query : undefined;
  const b = typeof body === "string" && body ? body : undefined;
  if (q && b && q !== b) throw new Error(`Mismatched ${key}`);
  return b ?? q;
}

export function sanitizeDietClassification(value: any): any | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const out: any = {};
  if (value.kosherCategory === "meat" || value.kosherCategory === "dairy" || value.kosherCategory === "pareve") {
    out.kosherCategory = value.kosherCategory;
  }
  for (const key of ["halalFlags", "veganFlags"]) {
    const flags = value[key];
    if (!flags || typeof flags !== "object" || Array.isArray(flags)) continue;
    if (key === "halalFlags" && typeof flags.alcoholFree === "boolean" && typeof flags.porkFree === "boolean") {
      out.halalFlags = { alcoholFree: flags.alcoholFree, porkFree: flags.porkFree };
    }
    if (key === "veganFlags" && typeof flags.plantBased === "boolean") {
      out.veganFlags = { plantBased: flags.plantBased };
    }
  }
  return Object.keys(out).length ? out : undefined;
}

export function resolveRequestedBoardNamespace(
  householdProfileId: string | undefined,
  requestedBuilder: string,
  householdNamespace: string,
): string {
  if (householdProfileId && requestedBuilder) {
    throw new Error("householdProfileId cannot be combined with bt/ns");
  }
  return householdProfileId ? householdNamespace : requestedBuilder;
}

function hasUnsafeGeneratedMeal(payload: any): boolean {
  const visit = (value: any): boolean => {
    if (Array.isArray(value)) return value.some(visit);
    if (!value || typeof value !== "object") return false;
    const generated = value.canonicalGenerator || value.humanFoodValidation;
    if (generated) {
      const validation = value.humanFoodValidation;
      return !validation || validation.outcome !== "pass" || !validation.authoritativeContextFingerprint;
    }
    return Object.values(value).some(visit);
  };
  return visit(payload);
}

// Legacy store (keep for backward compatibility)
const store: { board: any|null } = { board: null };

// NEW: week storage keyed by weekStartISO (YYYY-MM-DD)
const weekStore: Record<string, WeekBoard> = {};

// Enhanced Meal normalizer with support for unlimited snacks (orderIndex + name)
function normalizeMeal(meal: any, idx: number = 0) {
  const m = meal && typeof meal === "object" ? { ...meal } : {};
  
  // Core meal properties
  m.id = String(m?.id ?? `m-${idx}`);
  m.title = String(m?.title ?? 'Untitled');
  m.servings = Number(m?.servings ?? 1);
  
  // ensure ingredients array of { item, amount, unit }
  const src = Array.isArray(m.ingredients) ? m.ingredients : [];
  m.ingredients = src
    .map((ing: any) => {
      if (!ing) return null;
      if (typeof ing === "string") return { item: ing.trim(), amount: "", unit: "" };
      const item = String(ing.item ?? ing.name ?? "").trim();
      const amount = String(ing.amount ?? ing.quantity ?? "").trim();
      const unit = String(ing.unit ?? "").trim();
      return item ? { item, amount, unit } : null;
    })
    .filter(Boolean);

  // instructions must be array of strings
  m.instructions = Array.isArray(m.instructions) ? m.instructions.map(String) : [];

  // nutrition required
  const n = m.nutrition || {};
  m.nutrition = {
    calories: Number(n.calories) || 0,
    protein:  Number(n.protein)  || 0,
    carbs:    Number(n.carbs)    || 0,
    fat:      Number(n.fat)      || 0,
  };

  // badges optional
  m.badges = Array.isArray(m.badges) ? m.badges.map(String) : undefined;
  m.technique = m?.technique ? String(m.technique) : undefined;
  m.cuisine = m?.cuisine ? String(m.cuisine) : undefined;

  // NEW: Support for unlimited snacks with ordering + custom labels
  m.orderIndex = typeof m?.orderIndex === 'number' ? m.orderIndex : undefined;
  m.name = m?.name ? String(m.name) : undefined;

  // AI Meal Creator fields
  m.description = m?.description ? String(m.description) : undefined;
  m.imageUrl = m?.imageUrl ? String(m.imageUrl) : undefined;
  m.mediaAssetId = UUID_RE.test(String(m?.mediaAssetId ?? "")) ? String(m.mediaAssetId) : undefined;
  m.cookingTime = m?.cookingTime ? String(m.cookingTime) : undefined;
  m.difficulty = m?.difficulty ? String(m.difficulty) : undefined;
  m.medicalBadges = Array.isArray(m?.medicalBadges) ? m.medicalBadges : undefined;
  m.dietClassification = sanitizeDietClassification(m?.dietClassification);
  m.diabeticMemory = (m?.diabeticMemory && typeof m.diabeticMemory === 'object') ? m.diabeticMemory : undefined;

  return m;
}

// Enhanced normalizeBoard function with unlimited snacks support
function normalizeBoard(raw: any, requestedWeekISO?: string): any {
  const base = raw ?? {};
  const lists = base.lists ?? {};

  const normalizeMealArray = (arr: any): any[] => {
    if (!Array.isArray(arr)) return [];
    return arr.map((m: any, idx: number) => ({
      id: String(m?.id ?? `m-${idx}`),
      title: String(m?.title ?? 'Untitled'),
      servings: m?.servings ?? m?.meal?.servings,
      ...(m?.meal?.servings !== undefined
        ? { meal: { servings: m.meal.servings } }
        : {}),
      recipeServings: m?.recipeServings,
      recipeYield: m?.recipeYield,
      shoppingRecipeYield: m?.shoppingRecipeYield,
      servingCount: m?.servingCount,
      totalSlices: m?.totalSlices,
      nutritionBasis: m?.nutritionBasis,
      consumedServings: m?.consumedServings,
      servingSize: m?.servingSize,
      shoppingQuantityBasis: m?.shoppingQuantityBasis,
      sourceType: m?.sourceType,
      groceryCoachNutritionHandoff: m?.groceryCoachNutritionHandoff,
      carbohydrateReview: m?.carbohydrateReview,
      savedMealId: UUID_RE.test(String(m?.savedMealId ?? "")) ? String(m.savedMealId) : undefined,
      ingredients: Array.isArray(m?.ingredients) ? m.ingredients.map((i: any) => ({
        ...(i && typeof i === 'object' ? i : {}),
        item: String(typeof i === 'string' ? i : i?.item ?? i?.name ?? ''),
        amount: String(i?.amount ?? i?.quantity ?? ''),
        unit: String(i?.unit ?? ''),
      })) : [],
      instructions: typeof m?.instructions === 'string' 
        ? m.instructions 
        : Array.isArray(m?.instructions) 
          ? m.instructions.map((s: any) => String(s)) 
          : [],
      nutrition: {
        ...(m?.nutrition ?? m?.macros ?? {}),
        ...Object.fromEntries(
          ["calories", "protein", "carbs", "fat", "starchyCarbs", "fibrousCarbs"].map(key => {
            const nutrition = m?.nutrition ?? m?.macros ?? {};
            const aliases: Record<string, string[]> = {
              protein: ["protein_g"],
              carbs: ["carbohydrates", "carbs_g"],
              fat: ["fat_g"],
            };
            const keys = [key, ...(aliases[key] ?? [])];
            let raw: unknown = undefined;
            for (const source of [nutrition, m ?? {}]) {
              const matched = keys.find(candidate =>
                Object.prototype.hasOwnProperty.call(source, candidate)
              );
              if (matched !== undefined) {
                raw = source[matched];
                break;
              }
            }
            const value = typeof raw === "number" ||
              (typeof raw === "string" && raw.trim() !== "")
              ? Number(raw) : NaN;
            return [key, Number.isFinite(value) && value >= 0 ? value : null];
          })
        ),
      },
      badges: Array.isArray(m?.badges) ? m.badges.map(String) : undefined,
      technique: m?.technique ? String(m.technique) : undefined,
      cuisine: m?.cuisine ? String(m.cuisine) : undefined,

      // existing snack ordering
      orderIndex: typeof m?.orderIndex === 'number' ? m.orderIndex : undefined,
      name: m?.name ? String(m.name) : undefined,

      // NEW snack quick-log fields (kept optional)
      entryType: m?.entryType === 'recipe' ? 'recipe' : (m?.entryType === 'quick' ? 'quick' : undefined),
      brand: m?.brand ? String(m.brand) : undefined,
      servingDesc: m?.servingDesc ? String(m.servingDesc) : undefined,
      includeInShoppingList: typeof m?.includeInShoppingList === 'boolean' ? m.includeInShoppingList : undefined,

      // AI Meal Creator fields
      description: m?.description ? String(m.description) : undefined,
      imageUrl: m?.imageUrl ? String(m.imageUrl) : undefined,
      mediaAssetId: UUID_RE.test(String(m?.mediaAssetId ?? "")) ? String(m.mediaAssetId) : undefined,
      cookingTime: m?.cookingTime ? String(m.cookingTime) : undefined,
      difficulty: m?.difficulty ? String(m.difficulty) : undefined,
      medicalBadges: Array.isArray(m?.medicalBadges) ? m.medicalBadges : undefined,
      dietClassification: sanitizeDietClassification(m?.dietClassification),

      // Diabetic Meal Memory — BGL context stamped at meal birth, must survive round-trip
      diabeticMemory: (m?.diabeticMemory && typeof m.diabeticMemory === 'object') ? m.diabeticMemory : undefined,
    }));
  };

  const breakfast = normalizeMealArray(lists.breakfast);
  const lunch     = normalizeMealArray(lists.lunch);
  const dinner    = normalizeMealArray(lists.dinner);
  const meal4     = normalizeMealArray(lists.meal4);
  const meal5     = normalizeMealArray(lists.meal5);
  const meal6     = normalizeMealArray(lists.meal6);

  // 👇 KEY PART: ensure snacks is ALWAYS an array (any length) and stably ordered
  let snacks = normalizeMealArray(lists.snacks);
  // Assign orderIndex if missing, then sort
  snacks = snacks.map((m, idx) => ({
    ...m,
    orderIndex: typeof m.orderIndex === 'number' ? m.orderIndex : idx,
  })).sort((a, b) => (a.orderIndex! - b.orderIndex!));

  // NEW: Ensure 7-day structure exists
  // If this board doesn't have days yet, create them from the legacy lists (backward compatibility)
  let days = base.days ?? {};
  
  // Determine what week this board represents
  const boardId = String(base.id ?? 'current');
  let weekStartISO: string;
  
  if (boardId.startsWith('week-')) {
    weekStartISO = boardId.replace('week-', '');
  } else {
    // Fallback to current week
    weekStartISO = requestedWeekISO ?? getWeekStartISO();
  }
  
  // Generate all 7 dates for this week (Mon-Sun)
  const weekDates: string[] = [];
  const startDate = new Date(weekStartISO + 'T00:00:00Z');
  for (let i = 0; i < 7; i++) {
    const date = new Date(startDate);
    date.setUTCDate(startDate.getUTCDate() + i);
    const year = date.getUTCFullYear();
    const month = String(date.getUTCMonth() + 1).padStart(2, '0');
    const day = String(date.getUTCDate()).padStart(2, '0');
    weekDates.push(`${year}-${month}-${day}`);
  }
  
  // Ensure all 7 days exist
  weekDates.forEach(dateISO => {
    if (!days[dateISO]) {
      // If this is Monday and we have legacy lists, use them for backward compatibility
      if (dateISO === weekDates[0] && (breakfast.length || lunch.length || dinner.length || snacks.length)) {
        days[dateISO] = {
          breakfast: breakfast,
          lunch: lunch,
          dinner: dinner,
          snacks: snacks,
          meal4: meal4,
          meal5: meal5,
          meal6: meal6,
        };
      } else {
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
    } else {
      // Normalize existing days
      const dayLists = days[dateISO];
      let daySnacks = normalizeMealArray(dayLists.snacks);
      daySnacks = daySnacks.map((m, idx) => ({
        ...m,
        orderIndex: typeof m.orderIndex === 'number' ? m.orderIndex : idx,
      })).sort((a, b) => (a.orderIndex! - b.orderIndex!));
      
      days[dateISO] = {
        breakfast: normalizeMealArray(dayLists.breakfast),
        lunch: normalizeMealArray(dayLists.lunch),
        dinner: normalizeMealArray(dayLists.dinner),
        snacks: daySnacks,
        meal4: normalizeMealArray(dayLists.meal4),
        meal5: normalizeMealArray(dayLists.meal5),
        meal6: normalizeMealArray(dayLists.meal6),
      };
    }
  });

  return {
    id: boardId,
    version: Number(base.version ?? 1),
    // Keep legacy lists for backward compatibility (use Monday's data)
    lists: days[weekDates[0]] || { breakfast, lunch, dinner, snacks, meal4, meal5, meal6 },
    // NEW: 7-day structure
    days: days,
    meta: {
      ...(base.meta ?? {}),
      createdAt: String(base.meta?.createdAt ?? new Date().toISOString()),
      lastUpdatedAt: String(new Date().toISOString()),
    },
  };
}

// Helper to append snacks safely with proper ordering
function appendSnack(day: any, snack: any): any {
  const current = day.lists.snacks ?? [];
  const nextIndex = current.length > 0
    ? Math.max(...current.map((s: any) => s.orderIndex ?? 0)) + 1
    : 0;

  const newSnack = {
    id: snack.id ?? `snk-${Date.now()}`,
    title: snack.title ?? 'Snack',
    name: snack.name ?? `Snack ${nextIndex + 1}`,
    servings: snack.servings ?? 1,
    ingredients: snack.ingredients ?? [],
    instructions: snack.instructions ?? [],
    nutrition: snack.nutrition ?? { calories: 0, protein: 0, carbs: 0, fat: 0 },
    orderIndex: nextIndex,
  };

  return {
    ...day,
    lists: {
      ...day.lists,
      snacks: [...current, newSnack],
    },
    version: (day.version ?? 0) + 1,
    meta: {
      ...day.meta,
      lastUpdatedAt: new Date().toISOString(),
    }
  };
}

// Safe default board factory for week-aware storage
function createEmptyWeekBoard(weekStartISO: string): WeekBoard {
  const now = new Date().toISOString();
  return {
    id: `week-${weekStartISO}`,
    version: 1,
    lists: { breakfast: [], lunch: [], dinner: [], snacks: [] },
    meta: { createdAt: now, lastUpdatedAt: now },
  };
}

function getOrCreateWeek(weekStartISO: string): WeekBoard {
  if (!weekStore[weekStartISO]) {
    weekStore[weekStartISO] = createEmptyWeekBoard(weekStartISO);
  }
  return weekStore[weekStartISO];
}

/**
 * Canva-style image lifecycle: Process all meal images before save
 * Ensures no temporary URLs are persisted - converts to permanent storage
 */
async function processAllMealImagesForSave(board: any): Promise<{ board: any; imagesProcessed: number; imagesPending: number }> {
  let imagesProcessed = 0;
  let imagesPending = 0;

  const processMealList = async (meals: any[]): Promise<any[]> => {
    if (!Array.isArray(meals)) return [];
    
    const processed = await Promise.all(meals.map(async (meal) => {
      if (!meal?.imageUrl) return meal;

      // Guard: strip base64 data URIs before the lifecycle gate — client-side
      // localStorage may cache meals with raw base64 before the permanent URL
      // is available.  Null it out here so the meal saves with no image rather
      // than producing a lifecycle_violation ERROR log.
      const rawMealImageUrl: string = meal.imageUrl;
      const sanitisedMealImageUrl = rawMealImageUrl.startsWith("data:")
        ? null
        : rawMealImageUrl;
      if (!sanitisedMealImageUrl) {
        console.warn(
          `[weekBoard/processAllMealImagesForSave] Stripped base64 imageUrl for "${meal.title || meal.name || 'Meal'}" — client sent stale localStorage data`,
        );
        return { ...meal, imageUrl: null };
      }

      if (UUID_RE.test(String(meal.mediaAssetId ?? ""))) {
        const [asset] = await db.select({
          id: mediaAssets.id,
          status: mediaAssets.status,
          thumbnailUrl: mediaAssets.thumbnailUrl,
          displayUrl: mediaAssets.displayUrl,
        }).from(mediaAssets).where(eq(mediaAssets.id, meal.mediaAssetId)).limit(1);
        if (asset?.status === "ready" &&
            (asset.thumbnailUrl === sanitisedMealImageUrl || asset.displayUrl === sanitisedMealImageUrl)) {
          const authority = await validateMealImageAuthority(sanitisedMealImageUrl);
          if (authority.status === "available") {
            return {
              ...meal,
              imageUrl: authority.canonicalUrl,
              mediaAssetId: asset.id,
              imagePending: undefined,
            };
          }
        }
      }

      const result = await processMealImageForSave(sanitisedMealImageUrl, meal.title || meal.name || 'Meal');
      
      if (result.ingestionAttempted) {
        imagesProcessed++;
        if (result.imagePending) {
          imagesPending++;
        }
      }
      
      return {
        ...meal,
        imageUrl: result.imageUrl,
        mediaAssetId: result.mediaAssetId,
        imagePending: result.imagePending || undefined,
      };
    }));
    
    return processed;
  };

  // Process all meal lists
  const lists = board.lists || {};
  const processedLists = {
    breakfast: await processMealList(lists.breakfast || []),
    lunch: await processMealList(lists.lunch || []),
    dinner: await processMealList(lists.dinner || []),
    snacks: await processMealList(lists.snacks || []),
    meal4: await processMealList(lists.meal4 || []),
    meal5: await processMealList(lists.meal5 || []),
    meal6: await processMealList(lists.meal6 || []),
  };

  // Process days structure if present
  // IMPORTANT: normalizeBoard produces days[date] = {breakfast:[], lunch:[], ...} (NOT wrapped in .lists)
  let processedDays = board.days;
  if (board.days && typeof board.days === 'object') {
    const dayEntries = Object.entries(board.days);
    const processedDayEntries = await Promise.all(
      dayEntries.map(async ([dateKey, dayData]: [string, any]) => {
        if (!dayData || typeof dayData !== 'object') return [dateKey, dayData];
        
        // Handle BOTH formats:
        // 1. Normalized format: {breakfast:[], lunch:[], dinner:[], snacks:[]}
        // 2. Legacy format: {lists:{breakfast:[], ...}}
        const hasDirectMealArrays = Array.isArray(dayData.breakfast) || 
                                    Array.isArray(dayData.lunch) || 
                                    Array.isArray(dayData.dinner) || 
                                    Array.isArray(dayData.snacks);
        
        if (hasDirectMealArrays) {
          // Normalized format - process and preserve structure
          const processedDay = {
            ...dayData,
            breakfast: await processMealList(dayData.breakfast || []),
            lunch: await processMealList(dayData.lunch || []),
            dinner: await processMealList(dayData.dinner || []),
            snacks: await processMealList(dayData.snacks || []),
            meal4: await processMealList(dayData.meal4 || []),
            meal5: await processMealList(dayData.meal5 || []),
            meal6: await processMealList(dayData.meal6 || []),
          };
          return [dateKey, processedDay];
        } else if (dayData.lists) {
          // Legacy format with nested lists
          const dayLists = {
            breakfast: await processMealList(dayData.lists.breakfast || []),
            lunch: await processMealList(dayData.lists.lunch || []),
            dinner: await processMealList(dayData.lists.dinner || []),
            snacks: await processMealList(dayData.lists.snacks || []),
          };
          return [dateKey, { ...dayData, lists: dayLists }];
        }
        
        // Unknown format - return as-is
        return [dateKey, dayData];
      })
    );
    processedDays = Object.fromEntries(processedDayEntries);
  }

  return {
    board: {
      ...board,
      lists: processedLists,
      days: processedDays,
    },
    imagesProcessed,
    imagesPending,
  };
}

export default function weekBoardRoutes(app: Express) {
  app.post("/api/weekly-board/image-recovery", requireAuth, async (req: Request, res: Response) => {
    const parsed = z.object({
      weekStartISO: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      dateISO: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      slot: z.enum(["breakfast", "lunch", "dinner", "meal4", "meal5", "meal6", "snack", "snacks"]),
      mealId: z.string().min(1).max(200),
      imageUrl: z.string().min(1).max(2_048),
      mediaAssetId: z.string().uuid().nullish(),
    }).safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "Invalid Board image recovery target" });

    const actorUserId = getAuthUserId(req);
    const slot = parsed.data.slot === "snack" ? "snacks" : parsed.data.slot;
    const rows = await db.select().from(weekBoards).where(and(
      eq(weekBoards.userId, actorUserId),
      eq(weekBoards.weekStartISO, parsed.data.weekStartISO),
    ));

    const matches = rows.flatMap((row) => {
      const meals = (row.boardJSON as any)?.days?.[parsed.data.dateISO]?.[slot];
      if (!Array.isArray(meals)) return [];
      const index = meals.findIndex((meal: any) => String(meal?.id) === parsed.data.mealId);
      return index >= 0 ? [{ row, meals, index, meal: meals[index] }] : [];
    });
    if (matches.length !== 1) return res.status(404).json({ error: "Board meal image was not found" });

    const target = matches[0];
    if (target.meal.imageUrl !== parsed.data.imageUrl) {
      return res.status(409).json({ error: "Board meal image changed before recovery" });
    }
    if (target.meal.mediaAssetId && parsed.data.mediaAssetId &&
        target.meal.mediaAssetId !== parsed.data.mediaAssetId) {
      return res.status(409).json({ error: "Board meal media asset changed before recovery" });
    }

    const authority = await validateMealImageAuthority(parsed.data.imageUrl);
    if (authority.status === "unavailable") {
      console.log(JSON.stringify({ event: "board_image_recovery", outcome: "retry", mealId: parsed.data.mealId }));
      return res.json({ status: "retry", imageUrl: parsed.data.imageUrl });
    }
    if (authority.status === "available") {
      return res.json({ status: "retry", imageUrl: authority.canonicalUrl });
    }

    // Another runtime's bucket is not permission to generate a local substitute.
    if (authority.reason === "inactive" || authority.reason === "invalid") {
      return res.json({ status: "unavailable" });
    }
    const assets = await db.select({
      thumbnailUrl: mediaAssets.thumbnailUrl,
      displayUrl: mediaAssets.displayUrl,
      originalObjectKey: mediaAssets.originalObjectKey,
    }).from(mediaAssets).where(or(
      eq(mediaAssets.thumbnailUrl, parsed.data.imageUrl),
      eq(mediaAssets.displayUrl, parsed.data.imageUrl),
    )).limit(5);
    const variants = [...new Set(assets.flatMap(asset => [
      asset.thumbnailUrl, asset.displayUrl,
      publicObjectUrlForKey(parsed.data.imageUrl, asset.originalObjectKey),
    ]).filter((url): url is string => Boolean(url && url !== parsed.data.imageUrl)))];
    for (const variant of variants) {
      const original = await validateMealImageAuthority(variant);
      if (original.status === "available") {
        // Same original asset, viewer-only variant. Never update the Board,
        // canonical media, Favorites or its nutrition/recipe snapshot here.
        return res.json({ status: "recovered", imageUrl: original.canonicalUrl });
      }
    }
    return res.json({ status: "unavailable" });
  });

  app.get("/api/week-board", (req: Request, res: Response) => {
    if (!store.board) {
      const today = new Date().toISOString().slice(0,10);
      store.board = {
        id: "current",
        version: 1,
        lists: { breakfast: [], lunch: [], dinner: [], snacks: [] },
        meta: { createdAt: today, lastUpdatedAt: today }
      };
    }
    res.json(store.board);
  });

  app.put("/api/week-board", (req: Request, res: Response) => {
    const b = req.body || {};
    b.version = (b.version|0) + 1;
    b.meta = { ...(b.meta||{}), lastUpdatedAt: new Date().toISOString() };
    store.board = normalizeBoard(b);
    res.json(store.board);
  });

  app.post("/api/week-board/add", (req: Request, res: Response) => {
    const { list, meal } = req.body || {};
    if (!store.board) return res.status(400).json({ error: "board not initialized" });
    if (!["breakfast","lunch","dinner","snacks"].includes(list)) return res.status(400).json({ error: "invalid list" });
    
    // For snacks, use the appendSnack helper to maintain proper ordering
    if (list === "snacks") {
      store.board = appendSnack(store.board, meal);
    } else {
      const normalized = normalizeMeal(meal, store.board.lists[list].length);
      store.board.lists[list].push(normalized);
      store.board.version++;
      store.board.meta.lastUpdatedAt = new Date().toISOString();
    }
    
    res.json(store.board);
  });

  app.post("/api/week-board/remove", (req: Request, res: Response) => {
    const { list, mealId } = req.body || {};
    if (!store.board) return res.status(400).json({ error: "board not initialized" });
    store.board.lists[list] = store.board.lists[list].filter((m:any) => m.id !== mealId);
    store.board.version++;
    store.board.meta.lastUpdatedAt = new Date().toISOString();
    res.json(store.board);
  });

  // NEW WEEK-AWARE ENDPOINTS

  // GET current week board using the nutrition owner timezone
  app.get("/api/week-boards/current-week", async (req: Request, res: Response) => {
    try {
      const userId = await resolveUserId(req);
      const weekStartISO = getWeekStartISO(undefined, await getUserTimezoneStrict(userId));
      let board = await getWeekBoard(userId, weekStartISO);
      if (!board) {
        board = getOrCreateWeek(weekStartISO);
        await upsertWeekBoard(userId, weekStartISO, board);
      }
      return res.json({ weekStartISO, week: normalizeBoard(board, weekStartISO) });
    } catch (error) {
      if (error instanceof AuthenticationRequiredError) {
        return res.status(401).json({ error: 'Authentication required' });
      }
      throw error;
    }
  });

  // GET specific week board by weekStartISO (YYYY-MM-DD)
  app.get("/api/week-board/:weekStartISO", async (req: Request, res: Response) => {
    const { weekStartISO } = req.params;
    if (!isValidISODate(weekStartISO)) {
      return res.status(400).json({ error: 'Invalid weekStartISO format (YYYY-MM-DD)' });
    }
    try {
      const userId = await resolveUserId(req);
      let board = await getWeekBoard(userId, weekStartISO);
      if (!board) {
        board = getOrCreateWeek(weekStartISO);
        await upsertWeekBoard(userId, weekStartISO, board);
      }
      return res.json({ weekStartISO, week: normalizeBoard(board, weekStartISO) });
    } catch (error) {
      if (error instanceof AuthenticationRequiredError) {
        return res.status(401).json({ error: 'Authentication required' });
      }
      throw error;
    }
  });

  // PUT specific week board (save/replace the week)
  // Canva-style image lifecycle: Process all images before save
  app.put("/api/week-board/:weekStartISO", requireAuth, async (req: Request, res: Response) => {
    const { weekStartISO } = req.params;
    if (!isValidISODate(weekStartISO)) {
      return res.status(400).json({ error: 'Invalid weekStartISO format (YYYY-MM-DD)' });
    }

    try {
      const userId = getAuthUserId(req);
      if (hasUnsafeGeneratedMeal(req.body?.week ?? req.body)) {
        return res.status(422).json({ error: "GENERATED_MEAL_VALIDATION_REQUIRED" });
      }
      // Accept the same shape your current /api/week-board expects
      const incoming = normalizeBoard(req.body?.week ?? req.body, weekStartISO);
      
      // Canva-style image gate: Process all meal images before save
      const { board: processedBoard, imagesProcessed, imagesPending } = await processAllMealImagesForSave(incoming);
      if (imagesProcessed > 0) {
        console.log(`📦 Processed ${imagesProcessed} images (${imagesPending} pending) for week ${weekStartISO}`);
      }
      
      // enforce id + timestamps for consistency
      const now = new Date().toISOString();
      const existingBoard2 = await getWeekBoard(userId, weekStartISO);
      const saved: WeekBoard = {
        ...processedBoard,
        id: `week-${weekStartISO}`,
        meta: {
          ...existingBoard2?.meta,
          ...processedBoard.meta,
          createdAt: existingBoard2?.meta?.createdAt ?? now,
          lastUpdatedAt: now,
        },
      };
      await upsertWeekBoard(userId, weekStartISO, saved);
      return res.json({ weekStartISO, week: normalizeBoard(saved, weekStartISO), imagesProcessed, imagesPending });
    } catch (error) {
      if (error instanceof AuthenticationRequiredError) {
        return res.status(401).json({ error: 'Authentication required' });
      }
      throw error;
    }
  });

  // BULLETPROOF WEEKLY BOARD API (guarantees response, create-if-missing)
  
  // GET weekly board with guaranteed response (query param version)
  // Supports ?bt= for builder type isolation (medical/pro builders); ?ns= accepted as fallback
  app.get("/api/weekly-board", async (req: Request, res: Response) => {
    const weekParam = req.query.week as string | undefined;
    try {
      const userId = await resolveUserId(req);
      const weekStartISO = weekParam && isValidISODate(weekParam)
        ? weekParam
        : getWeekStartISO(undefined, await getUserTimezoneStrict(userId));
      const requested = await withClinicalBoard(req, userId, requestedScopeValues(req));
      const scope = await resolveBoardScope(req, userId, requested.householdProfileId, requested.builderNamespace);
      const builderType = scope.builderType;
      let board = await getWeekBoard(userId, weekStartISO, builderType);
      let source = "db";
      
      if (!board) {
        board = getOrCreateWeek(weekStartISO);
        await upsertWeekBoard(userId, weekStartISO, board, builderType);
        source = "seed";
      }
      
      return res.json({ 
        weekStartISO, 
        week: normalizeBoard(board, weekStartISO),
        source,
        boardNamespace: scope.boardNamespace,
        subjectId: scope.subjectId,
      });
    } catch (error) {
      if (error instanceof AuthenticationRequiredError) {
        return res.status(401).json({ error: 'Authentication required' });
      }
      if (error instanceof InaccessibleHouseholdProfileError) return res.status(404).json({ error: "Weekly board not found" });
      if (error instanceof UnverifiedClinicalBoardError) return res.status(503).json({ error: error.message });
      if (error instanceof Error && (error.message.startsWith("Mismatched ") || error instanceof InvalidBoardScopeError)) return res.status(400).json({ error: error.message });
      throw error;
    }
  });

  // GET board lock status — board control feature removed; always returns unlocked
  app.get("/api/me/board-lock", (_req: Request, res: Response) => {
    return res.json({ locked: false });
  });

  // PUT weekly board with idempotent saves (query param version)
  // Canva-style image lifecycle: Process all images before save
  // Supports ?bt= for builder type isolation; ?ns= accepted as fallback
  app.put("/api/weekly-board", requireAuth, async (req: Request, res: Response) => {
    const weekParam = req.query.week as string | undefined;
    try {
      const userId = getAuthUserId(req);
      const weekStartISO = weekParam && isValidISODate(weekParam)
        ? weekParam
        : getWeekStartISO(undefined, await getUserTimezoneStrict(userId));
      const requested = await withClinicalBoard(req, userId, requestedScopeValues(req));
      const scope = await resolveBoardScope(req, userId, requested.householdProfileId, requested.builderNamespace);
      const builderType = scope.builderType;
      if (hasUnsafeGeneratedMeal(req.body?.week ?? req.body)) {
        return res.status(422).json({ error: "GENERATED_MEAL_VALIDATION_REQUIRED" });
      }

       const incoming = normalizeBoard(req.body?.week ?? req.body, weekStartISO);
       // Only generated meals carry this marker. A client cannot use PUT to
       // downgrade a known-invalid generated candidate; ordinary manual board
       // editing remains deliberately unaffected.
      const opId = req.body?.opId; // Idempotent operation ID (for future use)
      
      // Canva-style image gate: Process all meal images before save
      const { board: processedBoard, imagesProcessed, imagesPending } = await processAllMealImagesForSave(incoming);
      if (imagesProcessed > 0) {
        console.log(`📦 Processed ${imagesProcessed} images (${imagesPending} pending) for weekly board ${weekStartISO}${builderType ? ` [bt=${builderType}]` : ''}`);
      }
      
      const now = new Date().toISOString();
      const existingBoard = await getWeekBoard(userId, weekStartISO, builderType);
      const saved: WeekBoard = {
        ...processedBoard,
        id: `week-${weekStartISO}`,
        meta: {
          ...existingBoard?.meta,
          ...processedBoard.meta,
          createdAt: existingBoard?.meta?.createdAt ?? now,
          lastUpdatedAt: now,
        },
      };
      
      await upsertWeekBoard(userId, weekStartISO, saved, builderType);

      logActivityFireAndForget(
        userId,
        userId,
        "board_updated",
        "weekly_board",
        `week-${weekStartISO}`,
        { weekStartISO, builderType, imagesProcessed, imagesPending }
      );

      pushToCoachOfClient(userId, {
        title: "Client updated their meal plan",
        body: "A client modified their weekly meal board.",
        url: "/care-team/trainer",
      });
      
      return res.json({ 
        weekStartISO, 
        week: normalizeBoard(saved, weekStartISO),
        source: "db",
        boardNamespace: scope.boardNamespace,
        subjectId: scope.subjectId,
        imagesProcessed,
        imagesPending
      });
    } catch (error) {
      if (error instanceof AuthenticationRequiredError) {
        return res.status(401).json({ error: 'Authentication required' });
      }
      if (error instanceof InaccessibleHouseholdProfileError) return res.status(404).json({ error: "Weekly board not found" });
      if (error instanceof UnverifiedClinicalBoardError) return res.status(503).json({ error: error.message });
      if (error instanceof Error && (error.message.startsWith("Mismatched ") || error instanceof InvalidBoardScopeError)) return res.status(400).json({ error: error.message });
      throw error;
    }
  });

  // Canonical regeneration adapters for the JSONB weekly-board shape. The
  // board stays Monday-keyed, while canonical generation receives the actual
  // user-local date and Sunday-indexed seven-day view.
  const boardWeekView = (board: any, dateISO: string) => {
    const sunday = new Date(`${dateISO}T12:00:00Z`);
    sunday.setUTCDate(sunday.getUTCDate() - sunday.getUTCDay());
    const dates = Array.from({ length: 7 }, (_, index) => {
      const date = new Date(sunday); date.setUTCDate(date.getUTCDate() + index);
      return date.toISOString().slice(0, 10);
    });
    return {
      weeks: [{ days: dates.map(date => ({
        date,
        meals: Object.values((board.days?.[date] ?? {}) as Record<string, any[]>).flatMap(items => Array.isArray(items) ? items : []),
      })) }],
    };
  };
  const dayIndexFor = (dateISO: string) => new Date(`${dateISO}T12:00:00Z`).getUTCDay();

  app.post("/api/weekly-board/regenerate-day", requireAuth, async (req: Request, res: Response) => {
    try {
      const dateISO = String(req.body?.dateISO ?? "");
      if (!isValidISODate(dateISO)) return res.status(400).json({ error: "Invalid dateISO" });
      const weekStartISO = String(req.body?.week ?? req.query.week ?? toMondayISO(dateISO));
      if (toMondayISO(dateISO) !== weekStartISO) return res.status(400).json({ error: "DATE_OUTSIDE_WEEK" });
      const namespace = String(req.body?.bt ?? req.query.bt ?? req.body?.ns ?? req.query.ns ?? "");
      const userId = getAuthUserId(req);
      const board = await getWeekBoard(userId, weekStartISO, namespace);
      if (!board) return res.status(404).json({ error: "Weekly board not found" });
      const dayIndex = dayIndexFor(dateISO);
      const generated = await regenerateCanonicalWeeklyDay({
        userId,
        existingPlan: boardWeekView(board, dateISO),
        dayIndex,
        dietOverride: namespace === "diabetic" ? "diabetic" : undefined,
        correlationId: (req as any).id,
      });
      const day = generated.plan.weeks[0].days[dayIndex];
      const next = { ...(board as any), days: { ...(board as any).days } };
      // Canonical day meals are returned as a direct replacement; preserve
      // all unrelated board date objects byte-for-byte.
      next.days[dateISO] = { breakfast: [], lunch: [], dinner: [], snacks: day.meals };
      await upsertWeekBoard(userId, weekStartISO, next, namespace);
      return res.json({ weekStartISO, dateISO, day: next.days[dateISO], meta: generated.meta });
    } catch (error) {
      const typed = error instanceof WeeklyMealGenerationError ? error : null;
      return res.status(typed?.status ?? 500).json({ error: typed?.code ?? "DAY_REGENERATION_FAILED" });
    }
  });

  app.post("/api/weekly-board/reroll-meal", requireAuth, async (req: Request, res: Response) => {
    try {
      const dateISO = String(req.body?.dateISO ?? "");
      const slot = String(req.body?.slot ?? "");
      const index = Number(req.body?.index);
      if (!isValidISODate(dateISO) || !slot || !Number.isInteger(index) || index < 0) {
        return res.status(400).json({ error: "dateISO, slot, and nonnegative index are required" });
      }
      const weekStartISO = String(req.body?.week ?? req.query.week ?? toMondayISO(dateISO));
      if (toMondayISO(dateISO) !== weekStartISO) return res.status(400).json({ error: "DATE_OUTSIDE_WEEK" });
      const namespace = String(req.body?.bt ?? req.query.bt ?? req.body?.ns ?? req.query.ns ?? "");
      const userId = getAuthUserId(req);
      const board: any = await getWeekBoard(userId, weekStartISO, namespace);
      const oldMeal = board?.days?.[dateISO]?.[slot]?.[index];
      if (!oldMeal) return res.status(404).json({ error: "Meal slot not found" });
      const dayIndex = dayIndexFor(dateISO);
      const view = boardWeekView(board, dateISO);
      const mealIndex = view.weeks[0].days[dayIndex].meals.indexOf(oldMeal);
      const rerolled = await rerollCanonicalWeeklyMeal({
        userId,
        existingPlan: view,
        dayIndex,
        mealIndex,
        excludeItemId: oldMeal.id,
        dietOverride: namespace === "diabetic" ? "diabetic" : undefined,
        correlationId: (req as any).id,
      });
      const replacement = rerolled.plan.weeks[0].days[dayIndex].meals[mealIndex];
      const next = { ...board, days: { ...board.days, [dateISO]: { ...board.days[dateISO], [slot]: [...board.days[dateISO][slot]] } } };
      next.days[dateISO][slot][index] = replacement;
      await upsertWeekBoard(userId, weekStartISO, next, namespace);
      return res.json({ weekStartISO, dateISO, slot, index, meal: replacement, meta: rerolled.meta });
    } catch (error) {
      const typed = error instanceof WeeklyMealGenerationError ? error : null;
      return res.status(typed?.status ?? 500).json({ error: typed?.code ?? "MEAL_REROLL_FAILED" });
    }
  });

  // SHOPPING LIST ENDPOINT

  // Helper functions for shopping list endpoint
  function toMondayISO(iso: string): string {
    const d = new Date(`${iso}T00:00:00Z`);
    // Normalize to UTC Monday (ISO week start)
    const weekday = d.getUTCDay(); // 0..6
    const backToMon = (weekday + 6) % 7; // Sun->6, Mon->0, Tue->1...
    d.setUTCDate(d.getUTCDate() - backToMon);
    const y = d.getUTCFullYear();
    const m = String(d.getUTCMonth() + 1).padStart(2, "0");
    const day = String(d.getUTCDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
  }

  function isYYYYMMDD(s: string): boolean {
    return /^\d{4}-\d{2}-\d{2}$/.test(s);
  }

  // GET shopping list for specific week
  app.get("/api/shopping-list/:weekStartISO", requireAuth, async (req: Request, res: Response) => {
    const { weekStartISO } = req.params;

    // Basic shape check first (keeps error messages clear)
    if (!isYYYYMMDD(weekStartISO)) {
      return res.status(400).json({ error: "Invalid weekStartISO format (YYYY-MM-DD)" });
    }

    try {
      // Normalize to Monday (UTC) so server always works with a canonical key
      const mondayISO = toMondayISO(weekStartISO);

      const userId = await resolveUserId(req);
      let board = await getWeekBoard(userId, mondayISO);
      if (!board) {
        board = getOrCreateWeek(mondayISO);
        await upsertWeekBoard(userId, mondayISO, board);
      }

      const week = normalizeBoard(board, mondayISO);
      const excludedItems = (board.meta as any)?.excludedItems || [];
      const list = buildShoppingList(week, excludedItems);

      // Return the normalized canonical weekStartISO
      return res.json({ weekStartISO: mondayISO, list });
    } catch (error) {
      if (error instanceof AuthenticationRequiredError) {
        return res.status(401).json({ error: 'Authentication required' });
      }
      throw error;
    }
  });

  // POST add a single meal to a specific day/slot (structured clone, no AI)
  app.post("/api/weekly-board/add-meal", requireAuth, async (req: Request, res: Response) => {
    try {
      const { dateISO, slot, meal } = req.body;

      // Resolve the same server-derived namespace as GET/PUT. Household IDs
      // never become repository keys directly and cannot be mixed with bt/ns.
      const requested = requestedScopeValues(req);

      // Validate inputs
      if (!dateISO || !isValidISODate(dateISO)) {
        return res.status(400).json({ error: "Invalid or missing dateISO (YYYY-MM-DD format required)" });
      }

      const validSlots = ["breakfast", "lunch", "dinner", "meal4", "meal5", "meal6", "snacks"];
      if (!slot || !validSlots.includes(slot)) {
        return res.status(400).json({ error: "Invalid slot. Must be one of: breakfast, lunch, dinner, meal4, meal5, meal6, or snacks" });
      }

      if (!meal || typeof meal !== "object") {
        return res.status(400).json({ error: "Missing or invalid meal object" });
      }

      // Determine the week this date belongs to
      const mondayISO = toMondayISO(dateISO);
      const userId = await resolveUserId(req);
      const destination = await withClinicalBoard(req, userId, requested);
      const scope = await resolveBoardScope(req, userId, destination.householdProfileId, destination.builderNamespace);
      if (req.body.destinationAuthority === "assigned-builder") {
        let expectedNamespace: string;

        if (requested.householdProfileId) {
          expectedNamespace = BUILDER_NS.GENERAL_NUTRITION;
        } else {
          const assignment = await resolveMyPerfectMenuBuilderForActor(userId);

          switch (assignment.key) {
            case "general_nutrition":
              expectedNamespace = BUILDER_NS.GENERAL_NUTRITION;
              break;
            case "diabetic":
              expectedNamespace = BUILDER_NS.DIABETIC;
              break;
            case "glp1":
              expectedNamespace = BUILDER_NS.GLP1;
              break;
            case "anti_inflammatory": {
              const protocols = await resolveEffectiveClinicalProtocolStatus(userId);
              if (!protocols) {
                return res.status(503).json({
                  error: "Clinical protocol status could not be verified.",
                });
              }
              const clinicalNamespace = resolveClinicalModeFromProtocols(protocols).namespace;

              if (!clinicalNamespace) {
                return res.status(503).json({
                  error: "Clinical meal plan destination could not be verified.",
                });
              }

              expectedNamespace = clinicalNamespace;
              break;
            }
            default:
              return res.status(409).json({
                error: "Meal plan destination could not be verified.",
              });
          }
        }

        if (requested.builderNamespace !== expectedNamespace) {
          return res.status(409).json({
            error: "Meal plan destination has changed.",
          });
        }
      }

      const builderType = scope.builderType;

      // Get or create the week board — scoped to the correct builder namespace
      let board = await getWeekBoard(userId, mondayISO, builderType);
      if (!board) {
        board = getOrCreateWeek(mondayISO);
      }

      // Preserve original meta before normalizing (preserves excludedItems, etc.)
      const originalMeta = board.meta ? { ...board.meta } : null;

      // Normalize the board to ensure days structure exists
      board = normalizeBoard(board, mondayISO);

      // Restore preserved meta fields
      if (originalMeta) {
        board.meta = {
          ...board.meta,
          ...originalMeta,
        };
      }

      // Ensure the day exists
      if (!board.days[dateISO]) {
        board.days[dateISO] = { breakfast: [], lunch: [], dinner: [], snacks: [], meal4: [], meal5: [], meal6: [] };
      }

      // Detect saved-meal UUID: preserve it as savedMealId for content translation,
      // then assign a board-specific id so the two namespaces stay independent.
      const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
      const incomingSavedMealId =
        typeof meal.id === "string" && UUID_RE.test(meal.id) ? meal.id : null;

      const assignedTransfer = req.body.destinationAuthority === "assigned-builder";

      let normalizedTransfer: ReturnType<typeof normalizeMealPlanNutrition> | undefined;

      if (assignedTransfer) {
        try {
          normalizedTransfer = normalizeMealPlanNutrition(meal);
        } catch {
          return res.status(400).json({
            error: "Invalid meal nutrition or serving information.",
          });
        }
      }

      const mealToAdd = {
        ...meal,
        id: `meal-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        ...(incomingSavedMealId ? { savedMealId: incomingSavedMealId } : {}),
        title: meal.name || meal.title || "Untitled Meal",
        name: meal.name || meal.title || "Untitled Meal",
        // Normalize nutrition
        // Use ?? (not ||) for starchy/fibrous so an explicit 0 from a
        // no-starch or all-fibrous meal is preserved — || would lose it
        // by falling through to the sibling field, then to undefined.
        nutrition: normalizedTransfer?.nutrition ?? {
          calories: meal.nutrition?.calories || meal.calories || 0,
          protein: meal.nutrition?.protein || meal.protein || 0,
          carbs: meal.nutrition?.carbs || meal.carbs || 0,
          fat: meal.nutrition?.fat || meal.fat || 0,
          starchyCarbs: meal.nutrition?.starchyCarbs ?? meal.starchyCarbs,
          fibrousCarbs: meal.nutrition?.fibrousCarbs ?? meal.fibrousCarbs,
        },
        // Preserve extended fields
        imageUrl: meal.imageUrl,
        mediaAssetId: UUID_RE.test(String(meal.mediaAssetId ?? "")) ? meal.mediaAssetId : undefined,
        description: meal.description,
        cookingTime: meal.cookingTime,
        difficulty: meal.difficulty,
        medicalBadges: meal.medicalBadges || [],
        ingredients: meal.ingredients || [],
        instructions: meal.instructions || [],
        dietClassification: sanitizeDietClassification(meal.dietClassification),
        ...(normalizedTransfer ? {
          ...normalizedTransfer,
          ...normalizedTransfer.nutrition,
        } : {}),
      };

      // Derive starchyCarbs/fibrousCarbs from ingredients when the meal arrives
      // without them. This runs the density-weighted classifier server-side so
      // board-saved meals always carry accurate starch attribution regardless of
      // which builder or transfer path added them.
      // Development Grocery Coach must never replace unknown categories with
      // the legacy density/keyword split, including a genuine sourced 0/0.
      const mealWithCarbs = normalizedTransfer ||
        (process.env.NODE_ENV === "development" &&
          meal.sourceType === "grocery-coach" && meal.groceryCoachNutritionHandoff)
        ? mealToAdd : enforceCarbs(mealToAdd);
      // Sync the derived values back into the flat nutrition object so both the
      // top-level fields and the nested nutrition block agree.
      if (mealWithCarbs.starchyCarbs !== undefined) {
        (mealWithCarbs as any).nutrition.starchyCarbs = mealWithCarbs.starchyCarbs;
      }
      if (mealWithCarbs.fibrousCarbs !== undefined) {
        (mealWithCarbs as any).nutrition.fibrousCarbs = mealWithCarbs.fibrousCarbs;
      }
      Object.assign(mealToAdd, mealWithCarbs);

      // Check occupancy before replacing
      type MealSlot = "breakfast" | "lunch" | "dinner" | "meal4" | "meal5" | "meal6" | "snacks";
      const existingMeals = (board.days[dateISO] as any)[slot] || [];
      const wasOccupied = slot !== "snacks" && existingMeals.length > 0;
      const previousMealTitle = wasOccupied ? (existingMeals[0]?.title || existingMeals[0]?.name || null) : null;

      // Replace existing meal in slot (single meal per slot for all meal slots; snacks can stack)
      if (slot === "snacks") {
        // Snacks can have multiple, append
        board.days[dateISO].snacks.push(mealToAdd);
      } else {
        // All meal slots (Meal 1-6): replace (single meal per slot — no stacking)
        (board.days[dateISO] as any)[slot] = [mealToAdd];
      }

      // Update metadata
      board.meta.lastUpdatedAt = new Date().toISOString();

      // Save the board — scoped to the same builder namespace used for the read
      await upsertWeekBoard(userId, mondayISO, board, builderType);

      console.log(`✅ Added meal "${mealToAdd.title}" to ${dateISO} ${slot}${builderType ? ` [bt=${builderType}]` : ''}`);

      return res.json({
        success: true,
        message: `Meal added to ${dateISO} ${slot}`,
        meal: mealToAdd,
        wasOccupied,
        previousMealTitle: wasOccupied ? previousMealTitle : null,
        weekStartISO: mondayISO,
        dateISO,
        slot,
        boardNamespace: scope.boardNamespace,
        subjectId: scope.subjectId,
        updatedDay: board.days[dateISO],
      });
    } catch (error) {
      if (error instanceof AuthenticationRequiredError) {
        return res.status(401).json({ error: 'Authentication required' });
      }
      if (error instanceof InaccessibleHouseholdProfileError) return res.status(404).json({ error: "Weekly board not found" });
      if (error instanceof UnverifiedClinicalBoardError) return res.status(503).json({ error: error.message });
      if (error instanceof Error && (error.message.startsWith("Mismatched ") || error instanceof InvalidBoardScopeError)) return res.status(400).json({ error: error.message });
      console.error("❌ Error adding meal to board:", error);
      return res.status(500).json({ error: "Failed to add meal to board" });
    }
  });

  // DELETE shopping list item for specific week
  app.delete("/api/shopping-list/:weekStartISO/item", requireAuth, async (req: Request, res: Response) => {
    const { weekStartISO } = req.params;
    const { type, name, amount } = req.body;

    // Validate input
    if (!isYYYYMMDD(weekStartISO)) {
      return res.status(400).json({ error: "Invalid weekStartISO format (YYYY-MM-DD)" });
    }

    if (!type || !name || (type !== "pantry" && type !== "groceries")) {
      return res.status(400).json({ error: "Missing or invalid type/name in request body" });
    }

    try {
      // Normalize to Monday (UTC)
      const mondayISO = toMondayISO(weekStartISO);

      const userId = await resolveUserId(req);
      let board = await getWeekBoard(userId, mondayISO);
      
      if (!board) {
        return res.status(404).json({ error: "Week board not found" });
      }

      // Initialize excludedItems if it doesn't exist
      if (!board.meta) {
        board.meta = { createdAt: new Date().toISOString(), lastUpdatedAt: new Date().toISOString() };
      }
      if (!(board.meta as any).excludedItems) {
        (board.meta as any).excludedItems = [];
      }

      // Create a unique key for the excluded item
      const excludedKey = type === "pantry" 
        ? `pantry||${name}`
        : `groceries||${name}||${amount ?? ''}`;

      // Add to excluded items if not already there
      const excludedItems = (board.meta as any).excludedItems as string[];
      if (!excludedItems.includes(excludedKey)) {
        excludedItems.push(excludedKey);
      }

      // Update the board
      board.meta.lastUpdatedAt = new Date().toISOString();
      await upsertWeekBoard(userId, mondayISO, board);

      return res.json({ success: true, weekStartISO: mondayISO });
    } catch (error) {
      if (error instanceof AuthenticationRequiredError) {
        return res.status(401).json({ error: 'Authentication required' });
      }
      throw error;
    }
  });
}
