import type { 
  HubType, 
  HubModule, 
  HubContext, 
  HubGuardrails, 
  PromptFragment,
  ValidationResult,
  HubCouplingResult,
  ValidationViolation
} from './types';
import type { UnifiedMeal } from '../unifiedMealPipeline';
import { assertDiabetesAttemptSubject, type DiabetesGenerationAttempt } from '../diabetesGenerationSnapshot';
import type { UserProtocolEnvelope } from '../protocolEnvelope';

export type EnvelopeHubSignal = Pick<
  UserProtocolEnvelope,
  'hasDiabetes' | 'medicalHardLimits' | 'medicalOptimization' | 'dietaryIdentity' | 'resolvedProtocolIds'
>;

export interface ResolvedHubEntry {
  hubType: HubType;
  coupling: HubCouplingResult;
}

export interface ProtocolConflict {
  dimension: 'fat' | 'carbs_vs_fiber' | 'calories_vs_macro_floors';
  message: string;
  hubTypes: HubType[];
  lowerBound?: number;
  upperBound?: number;
}

export interface MultiHubConstraintIntersection {
  carbCeiling?: number;
  fatCeiling?: number;
  fatFloor?: number;
  proteinFloor?: number;
  fiberMin?: number;
  giCap?: number;
  portionCap?: number;
  blockedIngredients: string[];
  /** Non-blocking advisory tensions (e.g., advisory optimization targets that cannot both be hit simultaneously). */
  advisoryNotes: string[];
}

export class ProtocolConflictError extends Error {
  readonly code = 'CONFLICTING_MANDATORY_PROTOCOLS';
  readonly status = 422;
  readonly requiresProfessionalReview = true;
  readonly conflicts: ProtocolConflict[];

  constructor(conflicts: ProtocolConflict[]) {
    super(
      `Conflicting mandatory clinical restrictions cannot coexist without review: ${conflicts.map((c) => c.message).join('; ')}`,
    );
    this.name = 'ProtocolConflictError';
    this.conflicts = conflicts;
  }
}

export class MultiHubResolutionUnavailableError extends Error {
  readonly code = 'MANDATORY_VALIDATION_UNAVAILABLE';
  readonly status = 503;

  constructor(message: string) {
    super(message);
    this.name = 'MultiHubResolutionUnavailableError';
  }
}

export interface ResolvedMultiHubCoupling {
  /** Backward-compatible single presentation hub (explicit requested hub if valid, else first active hub). */
  primaryHubType: HubType | null;
  /** Backward-compatible single coupling matching primaryHubType. */
  primaryCoupling: HubCouplingResult | null;
  /** Complete deduplicated list of all simultaneously active hubs. */
  activeHubTypes: HubType[];
  /** Resolved coupling results for every active hub. */
  couplings: ResolvedHubEntry[];
  /** Compatible intersection of numeric & ingredient limits across all active hubs. */
  constraintIntersection: MultiHubConstraintIntersection;
  /** Any impossible conflicts detected across active hubs (empty when compatible). */
  conflicts: ProtocolConflict[];
  /** Merged prompt fragment combining all active hubs (ordered by priority descending). */
  combinedPromptFragment: PromptFragment | null;
}

export interface MultiHubValidationResult {
  isValid: boolean;
  violations: Array<ValidationViolation & { hubType: HubType }>;
  warnings: string[];
  combinedFixHint: string;
}

const hubRegistry = new Map<HubType, HubModule>();
let hubsRegistered = false;

const VALID_HUB_TYPES: HubType[] = ['diabetic', 'competition-pro', 'glp1', 'anti-inflammatory'];

export function registerHub(module: HubModule): void {
  if (hubRegistry.has(module.hubType)) {
    return;
  }
  hubRegistry.set(module.hubType, module);
  console.log(`🔌 Hub registered: ${module.hubType}`);
}

export function getHubModule(hubType: HubType): HubModule | undefined {
  return hubRegistry.get(hubType);
}

export function getRegisteredHubs(): HubType[] {
  return Array.from(hubRegistry.keys());
}

export function isValidHubType(dietType: string | null | undefined): dietType is HubType {
  return !!dietType && VALID_HUB_TYPES.includes(dietType as HubType);
}

function envelopeHasSignal(
  envelope: EnvelopeHubSignal | null | undefined,
  pattern: RegExp,
): boolean {
  if (!envelope) return false;
  const pools = [
    ...(envelope.medicalHardLimits || []),
    ...(envelope.medicalOptimization || []),
    ...(envelope.dietaryIdentity || []),
  ];
  return pools.some((entry) => pattern.test(String(entry)));
}

/**
 * Centralized multi-hub discovery: resolves ALL simultaneously active clinical
 * hubs for a user from their authoritative UserProtocolEnvelope, database
 * clinical profiles, and optional requested builder/hub context.
 *
 * Selecting a different meal builder may influence primary presentation order,
 * but never removes an active mandatory clinical hub.
 */
export async function detectActiveHubTypesFromProfile(
  userId: string,
  envelope?: EnvelopeHubSignal | null,
  requestedDietType?: string | null,
): Promise<HubType[]> {
  const active: HubType[] = [];
  const addHub = (hub: HubType) => {
    if (!active.includes(hub)) active.push(hub);
  };

  if (isValidHubType(requestedDietType)) {
    addHub(requestedDietType);
  }

  if (envelope?.hasDiabetes || envelopeHasSignal(envelope, /diabet|glycemic|blood[\s_-]?sugar/i)) {
    addHub('diabetic');
  }
  if (envelopeHasSignal(envelope, /\bglp[\s_-]?1\b/i)) {
    addHub('glp1');
  }
  if (envelopeHasSignal(envelope, /anti[\s_-]?inflammatory/i)) {
    addHub('anti-inflammatory');
  }

  if (!userId || !String(userId).trim()) {
    throw new MultiHubResolutionUnavailableError(
      'Nutrition subject userId is missing or unresolved.',
    );
  }

  const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  if (!UUID_RE.test(userId)) {
    // Non-UUID IDs cannot exist in Postgres uuid columns (diabetes_profile.user_id).
    // Fail closed if no authoritative UserProtocolEnvelope was provided so an
    // invalid/unresolved subject can never silently bypass clinical profile loading.
    if (!envelope) {
      throw new MultiHubResolutionUnavailableError(
        `Invalid or unresolved nutrition subject identifier: ${String(userId).slice(0, 32)}`,
      );
    }
    return active;
  }

  // Use existing resolved protocol authority when available.
  // Historical clinical records alone must not reactivate inactive hubs.
  if (Array.isArray(envelope?.resolvedProtocolIds)) {
    if (envelope.resolvedProtocolIds.includes('diabetes')) addHub('diabetic');
    if (envelope.resolvedProtocolIds.includes('glp1')) addHub('glp1');
    if (envelope.resolvedProtocolIds.includes('anti-inflammatory')) addHub('anti-inflammatory');
    return active;
  }

  try {
    const { db } = await import('../../db');
    const { diabetesProfile, glp1Shots } = await import('../../../shared/schema');
    const { eq, desc } = await import('drizzle-orm');

    const [diabeticRow] = await db.select()
      .from(diabetesProfile)
      .where(eq(diabetesProfile.userId, userId))
      .limit(1);

    if (diabeticRow) {
      console.log(`🩺 Auto-detected diabetic hub for user ${userId.substring(0, 8)}...`);
      addHub('diabetic');
    }

    const [glp1Shot] = await db.select()
      .from(glp1Shots)
      .where(eq(glp1Shots.userId, userId))
      .orderBy(desc(glp1Shots.dateUtc))
      .limit(1);

    if (glp1Shot) {
      console.log(`💉 Auto-detected GLP-1 hub for user ${userId.substring(0, 8)}...`);
      addHub('glp1');
    }
  } catch (err) {
    console.error('🚫 Failed to query DB hub signals from profile — failing closed:', err);
    throw new MultiHubResolutionUnavailableError(
      'Unable to verify active clinical hub profiles from the database.',
    );
  }

  return active;
}

/**
 * Backward-compatible single-hub helper returning the highest-priority active hub.
 */
export async function detectHubTypeFromProfile(userId: string): Promise<HubType | null> {
  const active = await detectActiveHubTypesFromProfile(userId);
  return active[0] ?? null;
}

export async function ensureHubsRegistered(): Promise<void> {
  if (hubsRegistered) return;
  hubsRegistered = true;
  
  const { diabeticHubModule } = await import('./hubModules/diabetic');
  const { competitionProHubModule } = await import('./hubModules/competitionPro');
  const { glp1HubModule } = await import('./hubModules/glp1');
  const { antiInflammatoryHubModule } = await import('./hubModules/antiInflammatory');
  
  registerHub(diabeticHubModule);
  registerHub(competitionProHubModule);
  registerHub(glp1HubModule);
  registerHub(antiInflammatoryHubModule);
  
  console.log('✅ All hub coupling modules registered');
}

export async function resolveHubCoupling(
  hubType: HubType,
  userId: string,
  mealType: string,
  diabetesAttempt?: DiabetesGenerationAttempt,
): Promise<HubCouplingResult | null> {
  if (diabetesAttempt) {
    if (hubType !== "diabetic") throw new Error("Diabetes provenance cannot be applied to another hub");
    assertDiabetesAttemptSubject(diabetesAttempt, userId);
  }
  const module = hubRegistry.get(hubType);
  if (!module) {
    console.warn(`⚠️ No hub module registered for: ${hubType}`);
    return null;
  }

  try {
    const context = module.getContext 
      ? await module.getContext(userId, diabetesAttempt)
      : null;
    
    const guardrails = await module.getGuardrails(userId, diabetesAttempt);
    const promptFragment = module.buildPrompt(context, guardrails, mealType);

    console.log(`✅ Hub coupling resolved for ${hubType}: context=${!!context}, guardrails loaded`);

    return {
      context,
      guardrails,
      promptFragment
    };
  } catch (error) {
    console.error(`❌ Failed to resolve hub coupling for ${hubType}:`, error);
    return null;
  }
}

export function validateMealForHub(
  meal: UnifiedMeal,
  hubType: HubType,
  guardrails: HubGuardrails
): ValidationResult {
  const module = hubRegistry.get(hubType);
  if (!module) {
    return {
      isValid: true,
      violations: [],
      warnings: [`No validator registered for hub: ${hubType}`]
    };
  }

  return module.validate(meal, guardrails);
}

export function getRegenerationHint(
  hubType: HubType,
  violations: ValidationViolation[]
): string {
  const module = hubRegistry.get(hubType);
  if (module?.getFixHint) {
    return module.getFixHint(violations);
  }

  const hardViolations = violations.filter(v => v.severity === 'hard');
  if (hardViolations.length === 0) {
    return '';
  }

  const hints = hardViolations.map(v => {
    if (v.rule.includes('protein') && v.actualValue !== undefined) {
      return `increase protein to at least ${v.expectedValue}g`;
    }
    if (v.rule.includes('carb') && v.actualValue !== undefined) {
      return `reduce carbs to under ${v.expectedValue}g`;
    }
    if (v.rule.includes('fat') && v.actualValue !== undefined) {
      return `adjust fat content`;
    }
    return v.message;
  });

  return `Please regenerate the meal with these corrections: ${hints.join('; ')}. Keep the cuisine style and make it taste great.`;
}

export function hasHardViolations(result: ValidationResult): boolean {
  return result.violations.some(v => v.severity === 'hard');
}

function mergePromptFragments(
  couplings: ResolvedHubEntry[],
  intersection: MultiHubConstraintIntersection,
): PromptFragment | null {
  if (couplings.length === 0) return null;
  const sorted = [...couplings].sort(
    (a, b) => (b.coupling.promptFragment?.priority ?? 0) - (a.coupling.promptFragment?.priority ?? 0),
  );
  const authorityHeader =
    'PROTOCOL AUTHORITY: Medical, allergy, dietary identity, and physician-locked limits in the Protocol Envelope take absolute precedence over lower-priority suggestions. Satisfy the strictest compatible intersection of all active clinical hubs simultaneously.';

  const intersectionNotes: string[] = [];
  if (intersection.carbCeiling !== undefined) intersectionNotes.push(`max ${intersection.carbCeiling}g carbs`);
  if (intersection.proteinFloor !== undefined) intersectionNotes.push(`min ${intersection.proteinFloor}g protein`);
  if (intersection.fatFloor !== undefined) intersectionNotes.push(`min ${intersection.fatFloor}g fat`);
  if (intersection.fatCeiling !== undefined) intersectionNotes.push(`max ${intersection.fatCeiling}g fat`);
  if (intersection.fiberMin !== undefined) intersectionNotes.push(`min ${intersection.fiberMin}g fiber`);
  if (intersection.portionCap !== undefined) intersectionNotes.push(`max ${intersection.portionCap} kcal`);

  const intersectionLine =
    intersectionNotes.length > 0
      ? `ACTIVE MULTI-HUB INTERSECTION: ${intersectionNotes.join(', ')}.`
      : '';

  const systemPrompts = [
    authorityHeader,
    ...(intersectionLine ? [intersectionLine] : []),
    ...sorted
      .map((entry) => entry.coupling.promptFragment?.systemPrompt?.trim())
      .filter((s): s is string => Boolean(s)),
  ];
  const userAdditions = sorted
    .map((entry) => entry.coupling.promptFragment?.userPromptAddition?.trim())
    .filter((s): s is string => Boolean(s));

  return {
    systemPrompt: systemPrompts.join('\n\n'),
    userPromptAddition: userAdditions.join('\n\n'),
    priority: sorted[0]?.coupling.promptFragment?.priority ?? 0,
  };
}

/**
 * Computes the compatible intersection of limits across all simultaneously
 * active hubs and detects impossible MANDATORY conflicts so conflicting
 * clinical requirements are never silently weakened or dropped.
 *
 * Unit & mandatory/advisory semantics verified against hubModules:
 * - carbCeiling: per-meal total carbs (grams) — mandatory hard bound
 * - proteinFloor: per-meal protein (grams) — mandatory hard bound
 * - portionCap: per-meal energy (kcal) — advisory by default in glp1.ts (hard only if marked mandatory in customRules)
 * - fatCeiling / fatFloor: per-meal fat (grams) — advisory by default in glp1.ts / competitionPro.ts (hard only if marked mandatory in customRules)
 * - fiberMin: advisory; note diabetic.ts stores daily fiberMin (e.g. 25g/day) while glp1/anti-inflammatory store per-meal grams — never compare daily fiberMin against per-meal carbCeiling.
 */
export function computeMultiHubConstraintIntersection(
  couplings: ResolvedHubEntry[],
): { intersection: MultiHubConstraintIntersection; conflicts: ProtocolConflict[] } {
  const intersection: MultiHubConstraintIntersection = {
    blockedIngredients: [],
    advisoryNotes: [],
  };
  const blockedSet = new Set<string>();

  // Track mandatory-only bounds separately so advisory optimization targets
  // never trigger a false mandatory ProtocolConflictError.
  let mandatoryFatFloor: number | undefined;
  let mandatoryFatCeiling: number | undefined;
  let mandatoryPortionCap: number | undefined;
  let mandatoryPerMealFiberMin: number | undefined;

  const mandatoryFatFloorHubs: HubType[] = [];
  const mandatoryFatCeilingHubs: HubType[] = [];
  const carbCeilingHubs: HubType[] = [];
  const mandatoryFiberMinHubs: HubType[] = [];
  const mandatoryPortionCapHubs: HubType[] = [];
  const proteinFloorHubs: HubType[] = [];

  for (const { hubType, coupling } of couplings) {
    const g = coupling?.guardrails;
    if (!g) continue;
    const custom = (g.customRules ?? {}) as Record<string, unknown>;

    if (typeof g.carbCeiling === 'number' && Number.isFinite(g.carbCeiling)) {
      intersection.carbCeiling =
        intersection.carbCeiling === undefined ? g.carbCeiling : Math.min(intersection.carbCeiling, g.carbCeiling);
      carbCeilingHubs.push(hubType);
    }
    if (typeof g.fatCeiling === 'number' && Number.isFinite(g.fatCeiling)) {
      intersection.fatCeiling =
        intersection.fatCeiling === undefined ? g.fatCeiling : Math.min(intersection.fatCeiling, g.fatCeiling);
      if (custom.mandatoryFatCeiling === true) {
        mandatoryFatCeiling =
          mandatoryFatCeiling === undefined ? g.fatCeiling : Math.min(mandatoryFatCeiling, g.fatCeiling);
        mandatoryFatCeilingHubs.push(hubType);
      }
    }
    if (typeof g.fatFloor === 'number' && Number.isFinite(g.fatFloor)) {
      intersection.fatFloor =
        intersection.fatFloor === undefined ? g.fatFloor : Math.max(intersection.fatFloor, g.fatFloor);
      if (custom.mandatoryFatFloor === true) {
        mandatoryFatFloor =
          mandatoryFatFloor === undefined ? g.fatFloor : Math.max(mandatoryFatFloor, g.fatFloor);
        mandatoryFatFloorHubs.push(hubType);
      }
    }
    if (typeof g.proteinFloor === 'number' && Number.isFinite(g.proteinFloor)) {
      intersection.proteinFloor =
        intersection.proteinFloor === undefined ? g.proteinFloor : Math.max(intersection.proteinFloor, g.proteinFloor);
      proteinFloorHubs.push(hubType);
    }
    if (typeof g.fiberMin === 'number' && Number.isFinite(g.fiberMin)) {
      // Diabetic hub's fiberMin comes from daily DEFAULT_GUARDRAILS (25g/day), not per-meal.
      // Use the hub's own approved mealFrequency (from customRules, defaulting to 3 matching
      // diabetic.ts DEFAULT_GUARDRAILS) instead of inventing a fixed divisor.
      const isDailyFiber = hubType === 'diabetic' && custom.fiberIsPerMeal !== true;
      const mealFreq =
        typeof custom.mealFrequency === 'number' && custom.mealFrequency >= 1
          ? custom.mealFrequency
          : 3;
      const perMealFiber = isDailyFiber ? Math.round(g.fiberMin / mealFreq) : g.fiberMin;
      intersection.fiberMin =
        intersection.fiberMin === undefined ? perMealFiber : Math.max(intersection.fiberMin, perMealFiber);
      if (custom.mandatoryFiberMin === true) {
        mandatoryPerMealFiberMin =
          mandatoryPerMealFiberMin === undefined ? perMealFiber : Math.max(mandatoryPerMealFiberMin, perMealFiber);
        mandatoryFiberMinHubs.push(hubType);
      }
    }
    if (typeof g.giCap === 'number' && Number.isFinite(g.giCap)) {
      intersection.giCap =
        intersection.giCap === undefined ? g.giCap : Math.min(intersection.giCap, g.giCap);
    }
    if (typeof g.portionCap === 'number' && Number.isFinite(g.portionCap)) {
      intersection.portionCap =
        intersection.portionCap === undefined ? g.portionCap : Math.min(intersection.portionCap, g.portionCap);
      if (custom.mandatoryPortionCap === true) {
        mandatoryPortionCap =
          mandatoryPortionCap === undefined ? g.portionCap : Math.min(mandatoryPortionCap, g.portionCap);
        mandatoryPortionCapHubs.push(hubType);
      }
    }
    for (const item of g.blockedIngredients || []) {
      blockedSet.add(item);
    }
  }

  intersection.blockedIngredients = Array.from(blockedSet);

  const conflicts: ProtocolConflict[] = [];

  // 1. Mandatory fat floor vs mandatory fat ceiling (both per-meal grams)
  if (
    mandatoryFatFloor !== undefined &&
    mandatoryFatCeiling !== undefined &&
    mandatoryFatFloor > mandatoryFatCeiling
  ) {
    conflicts.push({
      dimension: 'fat',
      message: `Mandatory minimum fat floor (${mandatoryFatFloor}g) exceeds mandatory maximum fat ceiling (${mandatoryFatCeiling}g)`,
      hubTypes: Array.from(new Set([...mandatoryFatFloorHubs, ...mandatoryFatCeilingHubs])),
      lowerBound: mandatoryFatFloor,
      upperBound: mandatoryFatCeiling,
    });
  } else if (
    intersection.fatFloor !== undefined &&
    intersection.fatCeiling !== undefined &&
    intersection.fatFloor > intersection.fatCeiling
  ) {
    intersection.advisoryNotes.push(
      `Advisory fat target tension: preferred fat floor (${intersection.fatFloor}g) exceeds advisory fat ceiling (${intersection.fatCeiling}g); prioritize lower fat within mandatory medical limits.`,
    );
  }

  // 2. Mandatory per-meal fiber minimum vs mandatory per-meal total carb ceiling (both per-meal grams)
  if (
    intersection.carbCeiling !== undefined &&
    mandatoryPerMealFiberMin !== undefined &&
    mandatoryPerMealFiberMin > intersection.carbCeiling
  ) {
    conflicts.push({
      dimension: 'carbs_vs_fiber',
      message: `Mandatory per-meal fiber minimum (${mandatoryPerMealFiberMin}g) exceeds mandatory per-meal total carbohydrate ceiling (${intersection.carbCeiling}g)`,
      hubTypes: Array.from(new Set([...mandatoryFiberMinHubs, ...carbCeilingHubs])),
      lowerBound: mandatoryPerMealFiberMin,
      upperBound: intersection.carbCeiling,
    });
  }

  // 3. Mandatory macro energy floor (kcal) vs mandatory portionCap (kcal)
  if (mandatoryPortionCap !== undefined) {
    const minMandatoryMacroKcal =
      (intersection.proteinFloor ?? 0) * 4 + (mandatoryFatFloor ?? 0) * 9;
    if (minMandatoryMacroKcal > mandatoryPortionCap) {
      conflicts.push({
        dimension: 'calories_vs_macro_floors',
        message: `Mandatory macro energy floor (${minMandatoryMacroKcal} kcal) exceeds mandatory portion calorie cap (${mandatoryPortionCap} kcal)`,
        hubTypes: Array.from(new Set([...proteinFloorHubs, ...mandatoryFatFloorHubs, ...mandatoryPortionCapHubs])),
        lowerBound: minMandatoryMacroKcal,
        upperBound: mandatoryPortionCap,
      });
    }
  } else if (intersection.portionCap !== undefined) {
    const minMacroKcal = (intersection.proteinFloor ?? 0) * 4 + (intersection.fatFloor ?? 0) * 9;
    if (minMacroKcal > intersection.portionCap) {
      intersection.advisoryNotes.push(
        `Advisory portion cap tension: macro floors (${minMacroKcal} kcal) exceed advisory portion target (${intersection.portionCap} kcal); mandatory protein floor takes precedence.`,
      );
    }
  }

  return { intersection, conflicts };
}

/**
 * Centralized multi-hub coupling resolver: resolves every active clinical hub
 * simultaneously so no builder selection can silence another active restriction.
 * Fails closed if any active hub cannot be resolved or if mandatory limits conflict.
 */
export async function resolveMultiHubCoupling(input: {
  userId: string;
  mealType: string;
  requestedDietType?: string | null;
  envelope?: EnvelopeHubSignal | null;
  diabetesAttempt?: DiabetesGenerationAttempt;
}): Promise<ResolvedMultiHubCoupling> {
  await ensureHubsRegistered();

  const activeHubTypes = await detectActiveHubTypesFromProfile(
    input.userId,
    input.envelope,
    input.requestedDietType,
  );

  const couplings: ResolvedHubEntry[] = [];
  for (const hubType of activeHubTypes) {
    const coupling = await resolveHubCoupling(
      hubType,
      input.userId,
      input.mealType,
      hubType === 'diabetic' ? input.diabetesAttempt : undefined,
    );
    if (!coupling) {
      throw new MultiHubResolutionUnavailableError(
        `Mandatory clinical hub coupling unavailable for active hub: ${hubType}`,
      );
    }
    couplings.push({ hubType, coupling });
  }

  const { intersection, conflicts } = computeMultiHubConstraintIntersection(couplings);
  if (conflicts.length > 0) {
    throw new ProtocolConflictError(conflicts);
  }

  const primaryEntry =
    (isValidHubType(input.requestedDietType)
      ? couplings.find((c) => c.hubType === input.requestedDietType)
      : undefined) ?? couplings[0] ?? null;

  return {
    primaryHubType: primaryEntry?.hubType ?? activeHubTypes[0] ?? null,
    primaryCoupling: primaryEntry?.coupling ?? null,
    activeHubTypes,
    couplings,
    constraintIntersection: intersection,
    conflicts,
    combinedPromptFragment: mergePromptFragments(couplings, intersection),
  };
}

/**
 * Validates a meal across ALL simultaneously active hubs without short-circuiting,
 * aggregating every violation and building one combined regeneration hint.
 */
export function validateMealForActiveHubs(
  meal: UnifiedMeal,
  couplings: ResolvedHubEntry[],
): MultiHubValidationResult {
  const allViolations: Array<ValidationViolation & { hubType: HubType }> = [];
  const allWarnings: string[] = [];
  const fixHints: string[] = [];

  for (const { hubType, coupling } of couplings) {
    if (!coupling?.guardrails) continue;
    const g = coupling.guardrails;
    const custom = (g.customRules ?? {}) as Record<string, unknown>;
    const result = validateMealForHub(meal, hubType, g);
    if (result.warnings?.length) {
      allWarnings.push(...result.warnings.map((w) => `[${hubType}] ${w}`));
    }
    const hubViolations: ValidationViolation[] = [...(result.violations ?? [])];

    // Enforce explicit physician-designated mandatory limits during candidate
    // validation (not merely during conflict detection).
    if (custom.mandatoryFatCeiling === true && typeof g.fatCeiling === 'number') {
      if (!Number.isFinite(meal.fat) || meal.fat > g.fatCeiling) {
        hubViolations.push({
          rule: 'physician_mandatory_fat_ceiling',
          message: `Fat (${meal.fat}g) exceeds physician-directed mandatory maximum (${g.fatCeiling}g)`,
          severity: 'hard',
          actualValue: meal.fat,
          expectedValue: g.fatCeiling,
        });
      }
    }
    if (custom.mandatoryFatFloor === true && typeof g.fatFloor === 'number') {
      if (!Number.isFinite(meal.fat) || meal.fat < g.fatFloor) {
        hubViolations.push({
          rule: 'physician_mandatory_fat_floor',
          message: `Fat (${meal.fat}g) is below physician-directed mandatory minimum (${g.fatFloor}g)`,
          severity: 'hard',
          actualValue: meal.fat,
          expectedValue: g.fatFloor,
        });
      }
    }
    if (custom.mandatoryPortionCap === true && typeof g.portionCap === 'number') {
      if (!Number.isFinite(meal.calories) || meal.calories > g.portionCap) {
        hubViolations.push({
          rule: 'physician_mandatory_portion_cap',
          message: `Calories (${meal.calories}) exceed physician-directed mandatory portion cap (${g.portionCap} kcal)`,
          severity: 'hard',
          actualValue: meal.calories,
          expectedValue: g.portionCap,
        });
      }
    }
    if (custom.mandatoryFiberMin === true && typeof g.fiberMin === 'number') {
      const mealFreq =
        typeof custom.mealFrequency === 'number' && custom.mealFrequency >= 1 ? custom.mealFrequency : 3;
      const perMealFiber = hubType === 'diabetic' && custom.fiberIsPerMeal !== true
        ? Math.round(g.fiberMin / mealFreq)
        : g.fiberMin;
      const actualFiber = (meal as any).fiber ?? (meal as any).fibrousCarbs;
      if (typeof actualFiber === 'number' && Number.isFinite(actualFiber) && actualFiber < perMealFiber) {
        hubViolations.push({
          rule: 'physician_mandatory_fiber_min',
          message: `Fiber (${actualFiber}g) is below physician-directed mandatory minimum (${perMealFiber}g)`,
          severity: 'hard',
          actualValue: actualFiber,
          expectedValue: perMealFiber,
        });
      }
    }

    if (hubViolations.length > 0) {
      for (const v of hubViolations) {
        allViolations.push({ ...v, hubType });
      }
      if (hubViolations.some((v) => v.severity === 'hard')) {
        const hint = getRegenerationHint(hubType, hubViolations);
        if (hint) fixHints.push(`[${hubType.toUpperCase()}] ${hint}`);
      }
    }
  }

  const hasHard = allViolations.some((v) => v.severity === 'hard');
  return {
    isValid: !hasHard,
    violations: allViolations,
    warnings: allWarnings,
    combinedFixHint: fixHints.join('\n'),
  };
}

export * from './types';
