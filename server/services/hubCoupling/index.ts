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
  'hasDiabetes' | 'medicalHardLimits' | 'medicalOptimization' | 'dietaryIdentity'
>;

export interface ResolvedHubEntry {
  hubType: HubType;
  coupling: HubCouplingResult;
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
    console.warn('⚠️ Failed to query DB hub signals from profile:', err);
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

function mergePromptFragments(couplings: ResolvedHubEntry[]): PromptFragment | null {
  if (couplings.length === 0) return null;
  const sorted = [...couplings].sort(
    (a, b) => (b.coupling.promptFragment?.priority ?? 0) - (a.coupling.promptFragment?.priority ?? 0),
  );
  const systemPrompts = sorted
    .map((entry) => entry.coupling.promptFragment?.systemPrompt?.trim())
    .filter((s): s is string => Boolean(s));
  const userAdditions = sorted
    .map((entry) => entry.coupling.promptFragment?.userPromptAddition?.trim())
    .filter((s): s is string => Boolean(s));

  return {
    systemPrompt: systemPrompts.length > 0 ? systemPrompts.join('\n\n') : undefined,
    userPromptAddition: userAdditions.join('\n\n'),
    priority: sorted[0]?.coupling.promptFragment?.priority ?? 0,
  };
}

/**
 * Centralized multi-hub coupling resolver: resolves every active clinical hub
 * simultaneously so no builder selection can silence another active restriction.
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
    if (coupling) {
      couplings.push({ hubType, coupling });
    } else if (hubType === 'diabetic' && input.diabetesAttempt) {
      throw new Error('Diabetic hub coupling unavailable for authorized diabetes attempt');
    }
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
    combinedPromptFragment: mergePromptFragments(couplings),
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
    const result = validateMealForHub(meal, hubType, coupling.guardrails);
    if (result.warnings?.length) {
      allWarnings.push(...result.warnings.map((w) => `[${hubType}] ${w}`));
    }
    if (result.violations?.length) {
      for (const v of result.violations) {
        allViolations.push({ ...v, hubType });
      }
      if (hasHardViolations(result)) {
        const hint = getRegenerationHint(hubType, result.violations);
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
