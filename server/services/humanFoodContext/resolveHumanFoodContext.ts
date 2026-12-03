import { resolveAntiInflammatoryAuthority } from "../../../shared/antiInflammatoryAuthority";
import { createHmac, randomUUID } from "crypto";
import { readDevelopmentPersonalFoodSupports } from "../healthProtocols/developmentFoodSupports";
import { and, eq, inArray, sql } from "drizzle-orm";
import { users, householdProfiles } from "@shared/schema";
import { MPM_PUBLIC_ORG_ID } from "@shared/constants";
import {
  HUMAN_FOOD_CONTEXT_VERSION,
  type HumanFoodContext,
  type HumanFoodCreator,
} from "../../../shared/humanFoodContext";
import {
  normalizeFoodInclusionPrioritiesDocument,
} from "../../../shared/nutritionPriorities";
import { foodsIEnjoyDocumentSchema } from "../../../shared/foodsIEnjoy";
import { resolveUserGlucoseState } from "../glucoseStateResolver";
import {
  classifyGlycemicProduce,
  HYPOGLYCEMIA_PRODUCE_OVERRIDES,
} from "../glycemicProduceValidator";
import { db } from "../../db";
import { derivePreferenceProfile } from "../behavioralMemoryService";
import { resolveDailyNutritionState } from "../nutritionStateService";
import { resolveCurrentGLP1MealAuthority } from "../glp1/currentMealAuthority";
import { resolveFlavorCompatibility } from "./flavorCompatibility";
import {
  claimAdvisoryOverrideToken,
  rollbackAdvisoryOverrideToken,
} from "../safetyPinService";

const CONTEXT_TTL_MS = 15 * 60 * 1000;

export interface ResolveHumanFoodContextInput {
  actorUserId: string;
  subjectUserId: string;
  creator: HumanFoodCreator;
  executionContext?: import("../../../shared/humanFoodContext").FoodExecutionContext;
  correlationId?: string | null;
  /**
   * User-local calendar date for this resolution. Weekly planning must supply
   * this explicitly; resolving "now" for every slot incorrectly shares one
   * day's reservations and clinical state across the week.
   */
  dateISO?: string;
  /** Board reservation being replaced; excluded only for its own date. */
  excludeItemId?: string;
  dietOverride?: string | null;
  cuisine?: string | null;
  cuisineIntensity?: string | null;
  heat?: string | null;
  seasoningIntensity?: string | null;
  broadFlavor?: string | null;
  flavorStyle?: string | null;
  /** Exact user request that the acknowledgement was issued for. */
  actionRequest?: string | null;
  /** Creator/action receiving the acknowledgement; defaults to this creator. */
  authorizationAction?: string | null;
  /** Server-issued acknowledgement token. Never trust client waiver fields. */
  advisoryOverrideToken?: string | null;
}

function localDate(timeZone?: string | null): string {
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: timeZone || "UTC",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date());
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}

function fingerprint(context: Omit<HumanFoodContext, "internalFingerprint">): string {
  const key = process.env.SESSION_SECRET;
  if (!key) throw new Error("SESSION_SECRET is required for Human Food Context");
  return createHmac("sha256", key)
    .update(JSON.stringify(context))
    .digest("base64url");
}

function normalizeRulePart(value: string): string {
  return value.trim().toLowerCase().replace(/[_-]/g, " ").replace(/\s+/g, " ");
}

function resolveAdvisoryAuthorization(input: ResolveHumanFoodContextInput): HumanFoodContext["authorization"] {
  if (!input.advisoryOverrideToken || !input.actionRequest?.trim()) {
    return { status: "none", action: null, reservationId: null, waivers: [] };
  }
  const action = input.authorizationAction?.trim() || input.creator;
  const claim = claimAdvisoryOverrideToken(
    input.advisoryOverrideToken,
    input.actorUserId,
    input.actionRequest,
    action,
  );
  if (!claim) return { status: "none", action: null, reservationId: null, waivers: [] };

  const parsed = /^(dietary_identity|avoidance):(.+)$/i.exec(claim.reasonCode);
  const matchedTerm = normalizeRulePart(claim.matchedTerm);
  // A token can only waive one supported rule and one authoritative matched
  // term. For dietary identity the rule subject (for example "vegan") is
  // intentionally distinct from the conflicting food (for example "steak").
  if (!parsed || !normalizeRulePart(parsed[2]) || !matchedTerm) {
    // This reservation cannot safely authorize anything. Return it so an
    // invalid/tampered shape does not burn an otherwise retryable token.
    rollbackAdvisoryOverrideToken(input.advisoryOverrideToken);
    return { status: "none", action: null, reservationId: null, waivers: [] };
  }
  return {
    status: "authorized",
    action,
    reservationId: randomUUID(),
    waivers: [{
      dimension: parsed[1].toLowerCase() as "dietary_identity" | "avoidance",
      ruleCode: `${parsed[1].toLowerCase()}:${normalizeRulePart(parsed[2])}`,
      matchedTerm,
    }],
  };
}

export function freezeHumanFoodContext<T>(value: T): T {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const nested of Object.values(value as Record<string, unknown>)) {
      freezeHumanFoodContext(nested);
    }
  }
  return value;
}

export async function assertHumanFoodSubjectAccess(
  actorUserId: string,
  subjectUserId: string,
): Promise<void> {
  if (actorUserId === subjectUserId) return;

  try {
    const [ownedHouseholdSubject] = await db
      .select({ id: householdProfiles.id })
      .from(householdProfiles)
      .where(and(
        eq(householdProfiles.id, subjectUserId),
        eq(householdProfiles.ownerUserId, actorUserId),
      ))
      .limit(1);
    if (ownedHouseholdSubject) return;
  } catch {
    throw Object.assign(
      new Error("Food context subject authorization is temporarily unavailable"),
      { status: 503 },
    );
  }

  try {
    const organizationRows = await db
      .select({
        id: users.id,
        organizationId: users.organizationId,
      })
      .from(users)
      .where(inArray(users.id, [actorUserId, subjectUserId]))
      .limit(2);
    const actor = organizationRows.find((row) => row.id === actorUserId);
    const subject = organizationRows.find((row) => row.id === subjectUserId);
    if (!actor || !subject) {
      throw Object.assign(new Error("Food context subject was not found"), { status: 404 });
    }
    const actorOrganizationId = actor.organizationId ?? MPM_PUBLIC_ORG_ID;
    const subjectOrganizationId = subject.organizationId ?? MPM_PUBLIC_ORG_ID;
    if (actorOrganizationId !== subjectOrganizationId) {
      throw Object.assign(new Error("Food context subject was not found"), { status: 404 });
    }
  } catch (error) {
    if ((error as { status?: number })?.status === 404) throw error;
    throw Object.assign(
      new Error("Food context subject authorization is temporarily unavailable"),
      { status: 503 },
    );
  }

  try {
    const { verifyPhysicianClientAccess } = await import("../procareAccessService");
    const authorized = await verifyPhysicianClientAccess(actorUserId, subjectUserId);
    if (authorized) return;
  } catch (error) {
    if (
      error instanceof Error &&
      (error as Error & { code?: string }).code === "ORG_ISOLATION_VIOLATION"
    ) {
      throw Object.assign(new Error("Food context subject was not found"), { status: 404 });
    }
    throw Object.assign(
      new Error("Food context subject authorization is temporarily unavailable"),
      { status: 503 },
    );
  }

  // Keep unauthorized adult and nonexistent subject responses indistinguishable.
  throw Object.assign(new Error("Food context subject was not found"), { status: 404 });
}

export async function resolveHumanFoodContext(
  input: ResolveHumanFoodContextInput,
): Promise<HumanFoodContext> {
  if (!input.actorUserId || !input.subjectUserId) {
    throw Object.assign(new Error("Authenticated food context is required"), { status: 401 });
  }
  await assertHumanFoodSubjectAccess(input.actorUserId, input.subjectUserId);

  const [userProfile] = await db
    .select({
      id: users.id,
      dietaryRestrictions: users.dietaryRestrictions,
      allergies: users.allergies,
      avoidedFoods: users.avoidedFoods,
      dislikedFoods: users.dislikedFoods,
      likedFoods: users.likedFoods,
      foodsIEnjoy: users.foodsIEnjoy,
      foodInclusionPriorities: users.foodInclusionPriorities,
      healthConditions: users.healthConditions,
      selectedMealBuilder: users.selectedMealBuilder,
      medicalConditions: users.medicalConditions,
      specialtyConditions: users.specialtyConditions,
      palateSpiceTolerance: users.palateSpiceTolerance,
      palateSeasoningIntensity: users.palateSeasoningIntensity,
      palateFlavorStyle: users.palateFlavorStyle,
      cuisinePreference: users.cuisinePreference,
      cuisineIntensity: users.cuisineIntensity,
      flavorPreference: users.flavorPreference,
      heatPreference: users.heatPreference,
      preferredSweeteners: users.preferredSweeteners,
      avoidSweeteners: users.avoidSweeteners,
      timezone: users.timezone,
      activeHouseholdProfileId: users.activeHouseholdProfileId,
    })
    .from(users)
    .where(eq(users.id, input.subjectUserId))
    .limit(1);

  let profile: any = userProfile ?? null;
  if (profile?.activeHouseholdProfileId && input.actorUserId === input.subjectUserId) {
    const [activeProfile] = await db.select({
      dietaryRestrictions: householdProfiles.dietaryRestrictions,
      allergies: householdProfiles.allergies,
      avoidedFoods: householdProfiles.avoidedFoods,
      dislikedFoods: householdProfiles.dislikedFoods,
      likedFoods: householdProfiles.likedFoods,
      foodsIEnjoy: householdProfiles.foodsIEnjoy,
      foodInclusionPriorities: householdProfiles.foodInclusionPriorities,
      healthConditions: householdProfiles.healthConditions,
      palateSpiceTolerance: householdProfiles.palateSpiceTolerance,
      palateSeasoningIntensity: householdProfiles.palateSeasoningIntensity,
      palateFlavorStyle: householdProfiles.palateFlavorStyle,
      cuisinePreference: householdProfiles.cuisinePreference,
      cuisineIntensity: householdProfiles.cuisineIntensity,
      preferredSweeteners: householdProfiles.preferredSweeteners,
      avoidSweeteners: sql<string[]>`ARRAY[]::text[]`,
    }).from(householdProfiles).where(and(
      eq(householdProfiles.id, profile.activeHouseholdProfileId),
      eq(householdProfiles.ownerUserId, input.actorUserId),
    )).limit(1);
    if (activeProfile) {
      // Keep the owner's timezone and nutrition identity; food-generation
      // preferences belong to the active person being fed.
      profile = { ...profile, ...activeProfile, timezone: userProfile?.timezone };
    }
  }
  if (!profile) {
    const [householdProfile] = await db
      .select({
        id: householdProfiles.id,
        dietaryRestrictions: householdProfiles.dietaryRestrictions,
        allergies: householdProfiles.allergies,
        avoidedFoods: householdProfiles.avoidedFoods,
        dislikedFoods: householdProfiles.dislikedFoods,
        likedFoods: householdProfiles.likedFoods,
        foodsIEnjoy: householdProfiles.foodsIEnjoy,
        foodInclusionPriorities: householdProfiles.foodInclusionPriorities,
        healthConditions: householdProfiles.healthConditions,
        palateSpiceTolerance: householdProfiles.palateSpiceTolerance,
        palateSeasoningIntensity: householdProfiles.palateSeasoningIntensity,
        palateFlavorStyle: householdProfiles.palateFlavorStyle,
        cuisinePreference: householdProfiles.cuisinePreference,
        cuisineIntensity: householdProfiles.cuisineIntensity,
        preferredSweeteners: householdProfiles.preferredSweeteners,
        avoidSweeteners: sql<string[]>`ARRAY[]::text[]`,
        flavorPreference: sql<string | null>`NULL`,
        heatPreference: sql<string | null>`NULL`,
        timezone: sql<string | null>`'UTC'`,
      })
      .from(householdProfiles)
      .where(and(eq(householdProfiles.id, input.subjectUserId), eq(householdProfiles.ownerUserId, input.actorUserId)))
      .limit(1);
    profile = householdProfile ? { ...householdProfile, activeHouseholdProfileId: null } : null;
  }
  if (!profile) {
    throw Object.assign(new Error("Food context subject was not found"), { status: 404 });
  }
  const isExplicitHouseholdSubject = !userProfile;
  const nutritionUserId = input.subjectUserId;

  const gaps: string[] = [];
  const notices: string[] = [];
  let nutrition: HumanFoodContext["nutrition"] = null;
  let behavior: HumanFoodContext["behavior"] = null;
  let diabetesFoodPreferences: HumanFoodContext["diabetesFoodPreferences"] = null;
  const foodsDocument = foodsIEnjoyDocumentSchema.safeParse(profile.foodsIEnjoy);
  const foodsIEnjoy: HumanFoodContext["foodsIEnjoy"] = {
    explicit: foodsDocument.success ? foodsDocument.data.items.filter((item: { revokedAt: string | null }) => !item.revokedAt) : [],
    legacyLikes: profile.likedFoods ?? [],
  };
  const priorityDocument = normalizeFoodInclusionPrioritiesDocument(
    profile.foodInclusionPriorities,
  );
  let status: HumanFoodContext["status"] = "resolved";

  const { FOOD_EXECUTION_CONTEXT } = await import("../../../shared/humanFoodContext");
  const executionContext = input.executionContext ?? FOOD_EXECUTION_CONTEXT[input.creator];
  if (!isExplicitHouseholdSubject && executionContext === "meal_planning") try {
    const dateISO = input.dateISO ?? localDate(profile.timezone);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateISO)) {
      throw new Error("dateISO must be a YYYY-MM-DD user-local calendar date");
    }
    nutrition = await resolveDailyNutritionState(nutritionUserId, dateISO, input.excludeItemId);
  } catch (error) {
    if (process.env.NODE_ENV === "development") {
      console.warn("[HumanFoodContext:diagnostic] daily nutrition resolution failed", {
        creator: input.creator,
        correlationId: input.correlationId,
        errorName: error instanceof Error ? error.name : "UnknownError",
        errorMessage: error instanceof Error ? error.message : String(error),
      });
    }
    status = "resolved_with_gaps";
    gaps.push("daily_nutrition_state");
    notices.push("Daily planning guidance is unavailable. This does not prohibit food generation.");
  }

  if (!isExplicitHouseholdSubject) try {
    const profileMemory = await derivePreferenceProfile(nutritionUserId);
    if (profileMemory) {
      behavior = {
        preferredCuisines: profileMemory.patterns.prefersCuisines ?? [],
        preferredProteins: profileMemory.patterns.prefersProteins ?? [],
        preferredMethods: profileMemory.patterns.prefersCookingMethods ?? [],
        softAvoidances: profileMemory.avoids ?? [],
        profileVersion: profileMemory.auditMeta.profileHash ?? null,
      };
    } else {
      gaps.push("behavioral_history");
    }
  } catch {
    gaps.push("behavioral_history");
  }

  const flavor = resolveFlavorCompatibility(profile, {
    cuisine: input.cuisine,
    cuisineIntensity: input.cuisineIntensity,
    heat: input.heat,
    seasoningIntensity: input.seasoningIntensity,
    broadFlavor: input.broadFlavor,
    flavorStyle: input.flavorStyle,
  });
  for (const [key, value] of Object.entries(flavor)) {
    if (!value.available) gaps.push(`flavor.${key}`);
  }

  const storedDiet = profile.dietaryRestrictions ?? [];
  const requestDiet = input.dietOverride?.trim() || null;
  const effectiveDiet = requestDiet ? [requestDiet] : storedDiet;
  const diabetesActive = [...(profile.healthConditions ?? []), ...effectiveDiet]
    .some((value) => normalizeRulePart(value).includes("diabet"));
  if (diabetesActive && !isExplicitHouseholdSubject) {
    try {
      const glucose = await resolveUserGlucoseState(nutritionUserId);
      const produce = glucose.activePreferences
        .map(classifyGlycemicProduce)
        .filter((item): item is NonNullable<typeof item> => item !== null);
      const selectedFruits = produce
        .filter((item) => item.category === "fruit")
        .map((item) => item.canonical);
      const selectedVegetables = produce
        .filter((item) => item.category === "vegetable")
        .map((item) => item.canonical);
      const selectedHypoTreatmentAvailable = glucose.state === "LOW" &&
        glucose.activePreferences.some((item) =>
          HYPOGLYCEMIA_PRODUCE_OVERRIDES.includes(
            (classifyGlycemicProduce(item)?.canonical ?? "") as typeof HYPOGLYCEMIA_PRODUCE_OVERRIDES[number],
          ),
        );
      const hypoOverrideActive = glucose.state === "LOW" &&
        glucose.preferencesConfigured &&
        !selectedHypoTreatmentAvailable;
      diabetesFoodPreferences = {
        ...glucose,
        preferenceBand: glucose.state === "LOW" || glucose.state === "IN_RANGE" || glucose.state === "HIGH"
          ? glucose.state
          : null,
        selectedFruits,
        selectedVegetables,
        safetyOverride: {
          active: hypoOverrideActive,
          reason: hypoOverrideActive ? "HYPOGLYCEMIA_TREATMENT" : null,
          allowedProduce: hypoOverrideActive ? [...HYPOGLYCEMIA_PRODUCE_OVERRIDES] : [],
        },
      };
    } catch (error) {
      if (process.env.NODE_ENV === "development") {
        console.warn("[HumanFoodContext:diagnostic] glucose preference resolution failed", {
          creator: input.creator,
          correlationId: input.correlationId,
          errorName: error instanceof Error ? error.name : "UnknownError",
          errorMessage: error instanceof Error ? error.message : String(error),
        });
      }
      status = "review_required";
      gaps.push("diabetes.glucose_food_preferences");
      notices.push("Current glucose-based food preferences could not be resolved safely.");
    }
  }
  if (!effectiveDiet.length) gaps.push("diet.preference");
  if (status === "resolved" && gaps.length) status = "resolved_with_gaps";

  const glp1MealAuthorityActive = (await resolveCurrentGLP1MealAuthority({
    id: input.subjectUserId,
    selectedMealBuilder: profile.selectedMealBuilder,
    medicalConditions: profile.medicalConditions,
    specialtyConditions: profile.specialtyConditions,
    activeHouseholdProfileId: userProfile?.activeHouseholdProfileId,
  }, !userProfile || !!userProfile.activeHouseholdProfileId)).length > 0;
  const householdSubject = isExplicitHouseholdSubject || !!profile.activeHouseholdProfileId;
  const antiInflammatoryAuthority = resolveAntiInflammatoryAuthority({
    selectedMealBuilder: profile.selectedMealBuilder,
    personalSupport: !householdSubject && (await readDevelopmentPersonalFoodSupports(input.subjectUserId)).has("anti_inflammatory"),
    householdSubject,
  });
  const authorization = resolveAdvisoryAuthorization(input);
  const base: Omit<HumanFoodContext, "internalFingerprint"> = {
    version: HUMAN_FOOD_CONTEXT_VERSION,
    status,
    creator: input.creator,
    executionContext,
    actorUserId: input.actorUserId,
    subjectUserId: input.subjectUserId,
    generationChainId: randomUUID(),
    correlationId: input.correlationId || randomUUID(),
    resolvedAt: new Date().toISOString(),
    expiresAt: new Date(Date.now() + CONTEXT_TTL_MS).toISOString(),
    diet: {
      stored: storedDiet,
      effective: effectiveDiet,
      source: requestDiet ? "request" : storedDiet.length ? "profile" : "unavailable",
      requestOverride: requestDiet,
      adaptationOutcome: requestDiet
        ? "request_override_applied"
        : storedDiet.length
          ? "not_needed"
          : "unavailable",
    },
    flavor,
    safety: {
      personalAntiInflammatorySupport: antiInflammatoryAuthority.personalSupportActive,
      antiInflammatoryAuthorityActive: antiInflammatoryAuthority.active,
      allergies: profile.allergies ?? [],
      avoidedFoods: profile.avoidedFoods ?? [],
      dislikedFoods: profile.dislikedFoods ?? [],
      healthConditions: profile.healthConditions ?? [],
      glp1MealAuthorityActive,
    },
    authorization,
    nutrition,
    behavior,
    foodsIEnjoy,
    nutritionPriorities: {
      selectedPriorityIds: priorityDocument.selectedPriorityIds,
      registryVersion: priorityDocument.registryVersion,
    },
    sweeteners: {
      preferred: profile.preferredSweeteners ?? [],
      avoided: profile.avoidSweeteners ?? [],
    },
    diabetesFoodPreferences,
    gaps: [...new Set(gaps)],
    notices,
    blockedReasons: [],
  };

  try {
    return freezeHumanFoodContext({ ...base, internalFingerprint: fingerprint(base) });
  } catch (error) {
    // A context that never resolved must not strand its claimed authorization.
    if (authorization.status === "authorized" && input.advisoryOverrideToken) {
      rollbackAdvisoryOverrideToken(input.advisoryOverrideToken);
    }
    throw error;
  }
}
