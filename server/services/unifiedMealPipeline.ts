import { reconcileRecipeNutrition } from "./recipeNutritionReconciliation";
import {
  INGREDIENT_MEASUREMENT_GUIDANCE,
  buildIngredientMeasurementRepairHint,
} from "../../shared/ingredientMeasurementGuidance";
import { INGREDIENT_SPEC_VERSION, buildIngredientSpecificationPromptBlock, validateIngredientSpecifications } from "../../shared/ingredientSpecificationStandard";
import { verifyGeneratedIngredients } from './generatedIngredientAdapter';
import { isPregnancyRecommendationPause, PREGNANCY_PAUSE_MESSAGE } from "@shared/pregnancyAvailability";
import {
  CARDIAC_DESSERT_ADAPTATION,
  SnackCompatibilityError,
} from "./snackCompatibilityRepair";
/**
 * Unified Meal Generation Pipeline
 * 
 * This service provides a single, consistent interface for all meal generation
 * across the application. It ensures:
 * - Consistent response formats
 * - Guaranteed image URLs (DALL-E or fallback)
 * - Proper error handling with catalog fallbacks
 * - Retry logic for transient failures
 * 
 * Used by: AI Meal Creator, AI Premades, Fridge Rescue
 */

import { isRecipeSensitiveDish } from './dishEngineRouter';
import { buildCravingSelectionPrompt, filterCravingSelectionCandidates, type CravingSelection } from "./craving/categorySelection";
import {
  resolveRequestedMealMacros,
  buildRequestedMealMacroPrompt,
  validateRequestedMealMacros,
  type RequestedMealMacroTargets,
  type RequestedMealMacroConstraint,
} from './requestedMealMacros';
import { parseGeneratedRecipeSteps } from './recipeInstructions';

import { getMeasurementPromptBlock, resolveMeasurementSystem, MeasurementSystem } from '../../shared/units';
import { loadUserProtocolEnvelope, loadGenerationProtocolEnvelope, ProtocolContextUnavailableError, enforceBeforeGenerate, scanGeneratedOutput, filterMealsByProtocol, buildGuestEnvelope, deriveProcedureRules, type UserProtocolEnvelope } from './protocolEnvelope';
import { buildVegetableStrategyPrompt, NutritionStrategyContext, buildStrictModeBlock } from './promptBuilder';
import { getDeterministicFallback, findMatchingTemplates, templateToMeal, TemplateNutritionError } from './templateMatcher';
import { STARCHY_KEYWORDS } from '../../shared/starchKeywords';
import { createIngredientSignature, hashSignature } from './ingredientSignature';
import { getCachedMeals, cacheMeals } from './mealCachePersistent';
import { generateFridgeRescueMeals } from './fridgeRescueGenerator';
import { applyGuardrails, validateMealForDiet, getSystemPromptForDiet, DietType, BuilderMode } from './guardrails';
import {
  filterPreparedMealResponse, isPreparedRecipe, RECIPE_PREPARATION_GUIDANCE,
  validateRecipePreparation,
} from "./recipePreparationValidator";
import { buildGLP1ConstraintOverlay } from './guardrails/prompt/glp1PromptBuilder';
import type { ResolvedGLP1Targets } from './glp1/resolveGLP1MealTargets';
import { getGLP1FatCeiling } from './glp1/resolveGLP1MealTargets';
import { normalizeIngredients as normalizeIngredientsToUS } from './ingredientNormalizer';
import { 
  resolveHubCoupling, 
  resolveMultiHubCoupling,
  validateMealForHub, 
  validateMealForActiveHubs,
  hasHardViolations, 
  getRegenerationHint,
  isValidHubType,
  ensureHubsRegistered,
  detectHubTypeFromProfile,
  ProtocolConflictError,
  MultiHubResolutionUnavailableError,
  HubType,
  HubCouplingResult,
  type ResolvedMultiHubCoupling
} from './hubCoupling';
import { enforceCarbs } from '../utils/carbClassifier';
import { 
  buildForbiddenIngredients, 
  buildSafetyGuardrails, 
  scanForViolations,
  validateMealSafety,
  logSafetyEnforcement,
  extractSafetyProfile,
  UserSafetyProfile,
  buildDietPromptBlock,
  violatesDietaryConstraints,
  getPrimaryDiet,
  applyDietarySubstitutions,
  RESTRICTION_EXPANSION,
  AVOIDANCE_EXPANSION,
  getSafeSubstitute,
  allergenKeysMatch,
} from './allergyGuardrails';
import { normalizeGeneratedFoodIdentityEvidence } from './generatedFoodIdentityEvidence';
import { validateDietaryRestriction, type DietaryMode } from './guardrails/validators/dietaryRestrictionValidator';
import { db } from '../db';
import { users } from '@shared/schema';
import { eq } from 'drizzle-orm';
import { 
  enforceSafetyProfile,
  loadSafetyProfile,
  validateGeneratedMeal,
  extractSafetyProfileFromUser,
  SafetyAssessment
} from './safetyProfileService';
import { storage } from '../storage';
import OpenAI from 'openai';
import { getLanguageInstruction, resolveRequestLanguagePreference } from '../utils/languageInstruction';
import { resolveAICarbsStrict, requireGeneratedMacro, safeMacroValue } from './guardrails/macroTruthContract';
import { macroAudit, macroAuditPrompt, macroAuditCache } from '../utils/macroAuditLogger';
import { derivePreferenceProfile, buildBehavioralMemoryPromptSection } from './behavioralMemoryService';
import { buildOncologySupportPrompt, isOncologySupportEnabled, type OncologySupportContext } from './guardrails/prompt/oncologySupportPromptBuilder';
import { validateOncologyMealSafety, filterOncologySafeMeals } from './guardrails/validators/oncologySupportValidator';
import { validateThyroidSupportMeal } from './guardrails/validators/thyroidSupportValidator';
import { filterByStarchStructure, validateStarchStructure, buildStarchFixHint } from './guardrails/validators/vegetarianMacroValidator';
import { scoreOncologyMealQuality } from './guardrails/validators/oncologyQualityScorer';
import { scoreOncologySnackQuality } from './guardrails/validators/oncologySnackScorer';
import { applyOncologySymptomPriority, oncologySymptomPriorityEnabled } from './guardrails/prompt/oncologySymptomPriority';
import { generateMealImageUnified } from './mealImageGenerator';
import { normalizeMealName, culturalNameTransform } from './mealNameNormalizer';
import { evaluateNutritionPlausibility, checkIngredientSanity, validateGeneratedIngredientMeasurements, normalizeGeneratedIngredientRows } from './calorieEstimator';
import { applyNutritionReconciliation, recipePreviewPermitted, unverifiedNutritionMessage, applyIngredientNutritionWhenComplete } from './recipeNutritionReconciliation';
import { fromScratchComponentGuidance, withSubstitutionNotice } from "./wholeFoodStandard";
import { normalizeAndCheckMealIngredients, recalculateNutritionIfImplausible, splitSpecificationFindings } from './mealCompletionPipeline';
import { mealVerificationFailure } from "./mealVerificationFailure";
import { aiQuotaFailureCount } from "../lib/openaiQuotaGuard";
import { keepsSelectedFrozenDessert, menuSelectedTitle, selectedRecipeName } from "./selectedFoodTitle";
import { isClinicalAdaptationActive } from './clinicalMacroGate';
import { resolveVarietyClassificationInput } from './createDish/varietyClassificationInput';
import { classifyFoodIdentity, protectedFoodIdentityLabel } from '../../shared/foodIdentity';
import { validateDishIdentity } from './dishAdaptation/dishIdentityValidator';
import {
  resolveDiabetesGenerationAttempt,
  type DiabetesGenerationAttempt,
} from './diabetesGenerationSnapshot';

export class GLP1ComplianceRetryExhaustedError extends Error {
  readonly status = 422;
  readonly code = "glp1_compliance_retry_exhausted";
  readonly retryable = true;
  readonly violations: string[];

  constructor(kind: "meal" | "snack", violations: string[], attempts: number) {
    super(
      `We couldn't safely adapt this ${kind} to your current GLP-1 targets after ${attempts} attempts. ` +
      `Try a lighter preparation or a smaller portion.`,
    );
    this.name = "GLP1ComplianceRetryExhaustedError";
    this.violations = [...violations];
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// IMAGE PERSISTENCE HELPER — DEPRECATED THIN WRAPPER
// Redirects all callers to the canonical generateMealImageUnified pipeline,
// which owns DB caching, normalization, fallback, and source-type routing.
// Do NOT add logic here — extend mealImageGenerator.ts instead.
// ─────────────────────────────────────────────────────────────────────────────

/** @deprecated Thin redirect wrapper. Use generateMealImageUnified directly. */
async function generateImageCached(
  name: string,
  ingredients: string[],
  type: string,
  _style: string,
  _extraParams?: Record<string, any>
): Promise<string | null> {
  return generateMealImageUnified(name, ingredients, type as any);
}

// ─────────────────────────────────────────────────────────────────────────────
// AVOIDANCE PROMPT BLOCK BUILDER
// Expands user avoidance categories into concrete ingredient lists for injection.
// ─────────────────────────────────────────────────────────────────────────────

function buildVarietyAvoidanceBlock(avoidList: string[]): string {
  if (!avoidList?.length) return "";
  const expanded = new Set<string>();
  for (const item of avoidList) {
    const key = item.trim().toLowerCase();
    expanded.add(key);
    const mapped = AVOIDANCE_EXPANSION[key];
    if (mapped) mapped.forEach(t => expanded.add(t));
  }
  const list = Array.from(expanded).join(", ");
  return `\n⛔ FOODS TO AVOID — ABSOLUTE RULE (applies to ALL 3 options, overrides everything including the user's craving):
The user has marked these as foods they do not eat: ${list}
- Do NOT include any of these as a main ingredient, in a sauce, broth, seasoning, garnish, or coating.
- If the user's craving is itself an avoided food (e.g. "lobster" when seafood is avoided), substitute with a compliant protein and keep the dish style.
- This rule has NO exceptions across all 3 options.\n`;
}

let _openai: OpenAI | null = null;
function getOpenAI(): OpenAI {
  if (!_openai) {
    if (!process.env.OPENAI_API_KEY) {
      throw new Error("OPENAI_API_KEY is required for AI meal generation");
    }
    _openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
  }
  return _openai;
}

// Fallback images by meal type
const FALLBACK_IMAGES: Record<string, string> = {
  breakfast: '/images/cravings/protein-pancakes.jpg',
  lunch: '/images/cravings/mediterranean-hummus-plate.jpg',
  dinner: '/images/cravings/turkey-nacho-skillet.jpg',
  snack: '/images/cravings/protein-trailmix-clusters.jpg',
  snacks: '/images/cravings/protein-trailmix-clusters.jpg', // Handle plural form
  dessert: '/images/cravings/choc-strawberry-bites.jpg',
  default: '/images/cravings/satisfy-cravings.jpg'
};

/**
 * Normalize meal type to canonical form (handle plural forms, etc.)
 */
function normalizeMealType(mealType: string): 'breakfast' | 'lunch' | 'dinner' | 'snack' {
  const normalized = mealType.toLowerCase().trim();
  
  // Handle plural forms
  if (normalized === 'snacks') return 'snack';
  if (normalized === 'breakfasts') return 'breakfast';
  if (normalized === 'lunches') return 'lunch';
  if (normalized === 'dinners') return 'dinner';
  
  // Validate and return canonical form
  if (['breakfast', 'lunch', 'dinner', 'snack'].includes(normalized)) {
    return normalized as 'breakfast' | 'lunch' | 'dinner' | 'snack';
  }

  // Extended meal slots (meal4/meal5/meal6) are valid client slots — treat as lunch for generation
  if (/^meal[4-9]$/.test(normalized)) return 'lunch';
  
  // Default to lunch for unknown types
  console.warn(`⚠️ Unknown meal type "${mealType}", defaulting to lunch`);
  return 'lunch';
}

// Standard meal interface
// Nutrition Schema v1.1 - Added starchyCarbs/fibrousCarbs (Dec 2024)
export interface UnifiedMeal {
  id: string;
  name: string;
  description: string;
  ingredients: Array<{
    name: string;
    quantity: string;
    unit: string;
    notes?: string;
    preparationNote?: string;
  }>;
  instructions: string | string[];
  calories: number;
  protein: number;
  carbs: number | null; // Total carbs — null means unknown (AI did not provide). NEVER invented.
  starchyCarbs?: number; // Nutrition Schema v1.1: Rice, pasta, bread, potatoes, etc.
  fibrousCarbs?: number; // Nutrition Schema v1.1: Vegetables, leafy greens, etc.
  fat: number;
  cookingTime?: string;
  difficulty?: 'Easy' | 'Medium' | 'Hard';
  imageUrl: string; // ALWAYS present
  substitutionNotes?: string[]; // Smart Substitutions: explains ingredient swaps made for nutrition strategy
  medicalBadges?: Array<{
    id: string;
    label: string;
    description: string;
    color: string;
    textColor: string;
    category: string;
  }>;
  source?: 'ai' | 'catalog' | 'fallback';
  /**
   * What the nutrition numbers rest on: calculated from matched USDA ingredients,
   * or a model estimate that only passed consistency checks. Not a clinical clearance.
   */
  nutritionVerification?: "ingredient_reconciled" | "consistency_checked_estimate" | "unavailable";
  /** Set only when nutrition could not be verified; numbers are stripped before release. */
  recipePreview?: boolean;
  /**
   * Set to 'beverages' when Create With Chef detects beverage intent.
   * Tells the client image hook to use beverage sourceType for image generation.
   */
  mealType?: string;
  /**
   * True only when post-generation dietary validation confirmed full compliance
   * for vegan / vegetarian / pescatarian diets (isValid: true AND confidence: high).
   * Undefined / false means the badge should NOT be shown.
   */
  dietaryComplianceVerified?: boolean;
  diabeticMemory?: import("../../shared/diabeticGenerationSnapshot").DiabeticGenerationSnapshot;
  /**
   * Candidate-derived food identity evidence. These values describe what the
   * generated recipe actually contains; callers must never backfill them from
   * the requested preference.
   */
  evidence?: import("../../shared/humanFoodValidation").HumanFoodCandidateEvidence;
}

/**
 * Starch Context - Used for intelligent carb distribution
 * The starch strategy controls how many meals per day can contain starchy carbs.
 * This is behavioral coaching, not macro tracking.
 *
 * Preferred fields (from DailyNutritionPrescription):
 *   starchMealsAllowed — integer from the prescription resolver (replaces strategy string)
 *   starchyCarbsRemaining — adaptive gram budget remaining today
 *   gramsPerRemainingStarchMeal — per-meal gram target
 *   distributionStrategy — how starch is spread across meals
 *   isZeroStarchDay — true when the prescription eliminates starch (rest day, clinical)
 *   dateISO — the date this context applies to
 *
 * Legacy field (kept for backward compat with callers that predate the prescription):
 *   strategy: 'one' | 'flex' — still accepted; ignored when starchMealsAllowed is present
 */
export interface StarchContext {
  strategy: 'one' | 'flex'; // legacy — kept for backward compat; ignored when starchMealsAllowed is set
  // ── Prescription fields (preferred) ──────────────────────────────────────
  starchMealsAllowed?: number;           // integer from prescription resolver
  starchyCarbsRemaining?: number;        // grams of starchy carbs remaining today
  gramsPerRemainingStarchMeal?: number;  // adaptive per-meal gram target
  distributionStrategy?: 'even' | 'workout' | 'morning' | 'evening' | 'ai';
  isZeroStarchDay?: boolean;             // rest day / clinical zero-starch protocol
  dateISO?: string;                      // YYYY-MM-DD the context applies to
  // ── Existing slots ────────────────────────────────────────────────────────
  existingMeals?: Array<{
    slot: 'breakfast' | 'lunch' | 'dinner' | 'snack';
    hasStarch: boolean;
  }>;
  forceStarch?: boolean; // User explicitly requested starch (overrides coaching)
  forceFiberBased?: boolean; // User explicitly requested no starch
}

export interface ExplicitOverride {
  item: string;
  confirmed: boolean;
}

export interface MealGenerationRequest {
  type: 'craving' | 'fridge-rescue' | 'premade' | 'create-with-chef' | 'snack-creator';

  mealType: 'breakfast' | 'lunch' | 'dinner' | 'snack';

  input: string | string[]; // craving text, meal description, or ingredient list

  userId?: string;
  protocolEnvelope?: UserProtocolEnvelope;
  /** Server-owned context, added only after authorized subject resolution. */
  diabetesAttempt?: DiabetesGenerationAttempt;
  /** Server-owned subject scope. Household requests have no owner glucose authority. */
  diabetesSubjectScope?: "personal" | "household";

  macroTargets?: RequestedMealMacroTargets;
  /** Frozen, server-resolved person-fed context. Never accepted from request JSON. */
  chefFoodContext?: import("../../shared/humanFoodContext").HumanFoodContext;

  count?: number; // number of meals to generate (default 1)

  dietType?: DietType; // Diet-specific guardrails (anti-inflammatory, diabetic, etc.)

  dietPhase?: string; // Phase for phase-aware builders (e.g. BeachBody: 'lean' | 'carb-control' | 'maintenance' | 'sculpt')
  /**
   * Remaining macro budget for today. When provided, the AI generates
   * within these values — not the baseline daily targets.
   * Used by BeachBody (and future builders) for real-time budget awareness.
   */

  remainingMacros?: {
    protein?: number;
    carbs?: number;
    fat?: number;
    calories?: number;
  };

  starchContext?: StarchContext; // Starch Game Plan context for intelligent carb distribution

  diversityContext?: { usedBases: Record<string, number>; usedTypes: Record<string, number> } | null; // Meal diversity tracking

  nutritionStrategy?: NutritionStrategyContext; // Vegetable system + cut intensity guardrails

  /** The requesting client can display a recipe without nutrition. */
  allowRecipePreview?: boolean;
  safetyAlreadyChecked?: boolean; // Skip duplicate intent precheck only; never skip finished-recipe safety

  strictMode?: boolean; // "Keep It Simple" — AI uses ONLY user-listed ingredients, no additions

  skipImage?: boolean; // Skip DALL-E generation — client handles image async via /api/meals/generate-image

  explicitOverride?: ExplicitOverride | null; // User confirmed override for a builder guardrail conflict
  /**
   * Controls how remainingMacros is presented to the AI.
   * - targeted: hard ceiling (BeachBody, GLP-1, Anti-Inflammatory, Diabetic)
   * - lifestyle: guidance only (General Nutrition, Weekly)
   * - hybrid: strong aim with small deviation allowed (Performance)
   */

  builderMode?: BuilderMode;
  /**
   * Today's performance session context — injected into the prompt so the AI
   * behaves like a performance coach, adjusting meal composition by session type
   * (strength, endurance, recovery, competition, off, etc.).
   * Only used when dietType === 'beachbody' and the builder is performance-context-aware.
   */

  performanceSessionContext?: {
    sessionType: string;
    sessionLabel: string;
    reasoning: string;
    starchyCarbs_g?: number;
    fibrousCarbs_g?: number;
  };
  /**
   * Training-day context from the builder. "performance_training_day" injects
   * high-carb fuelling guidance; "rest_day" injects recovery guidance.
   * Only used when performanceSessionContext is absent.
   */

  generationContext?: string;
  humanFoodExecutionState?: import("./humanFoodContext/requestExecutionState").HumanFoodRequestExecutionState;
  /**
   * Patient-specific GLP-1 resolved targets from the canonical context resolver.
   * When provided, applyGuardrails() and validateMealForDiet() use personalized
   * protein/fat/calorie constraints instead of static 400 kcal / 12 g fat defaults.
   * Loaded server-side by the route handler — never trusted from the client body.
   */

  glp1Targets?: ResolvedGLP1Targets;
  /** User's preferred language code (BCP-47). Forwarded to downstream generators. */

  preferredLanguage?: string;
  /**
   * Express request correlation ID (set by the request-id middleware).
   * When present, passed through to enforceSafetyProfile so any override audit
   * rows written during batch/unified generation are traceable back to the
   * originating HTTP request.
   */

  correlationId?: string;
  /** Temporary dietary identity override — replaces the profile diet for one generation.
   *  Allergies, medical conditions, and procedural protections are never affected. */

  dietaryRestrictionsOverride?: string[];
  /** Requested serving count — passed to the recipe generator for accurate ingredient scaling. */

  servings?: number;
  /**
   * Server-authoritative clinical generation context from the chef budget
   * resolver ("diabetic" | "glp1" | "standard"). Drives the clinical
   * adaptation retry path independently of the client-selected dietType, so a
   * profile-confirmed diabetic gets adaptation retries even when the builder
   * sends no diet type. Never trusted from the client body.
   */

  clinicalGenerationContext?: string;
  /**
   * Allergen category/categories authorised by a Safety PIN override for this
   * single generation. When set, scanGeneratedOutput suppresses violations for
   * the listed allergen(s) and their derivatives (via ALLERGEN_EXPANSION).
   * Populated by the route handler after a successful CUSTOM_AUTHENTICATED
   * override token validation — never trusted from the client body.
   *
   * All other clinical, dietary, and allergy protections remain active.
   */

  overriddenAllergens?: string[];
}

export interface MealGenerationResponse {
  success: boolean;
  /** Application failure metadata; the legacy route may still transport HTTP 200. */
  code?: string;
  status?: number;
  meal?: UnifiedMeal;
  meals?: UnifiedMeal[];
  source: 'ai' | 'catalog' | 'fallback' | 'error';
  error?: string;
  /** Internal proof that the legacy person-fed check ran before image generation. */
  chefPersonFedValidated?: true;
  foodProfileViolations?: string[];
  requestedMacroNotice?: string;
  macroGoalNotice?: ReturnType<typeof import("./humanFoodContext/chefCandidateValidation").buildChefMacroGoalNotice>;
  // Safety Profile enforcement fields
  safetyBlocked?: boolean;
  safetyAmbiguous?: boolean;
  blockedTerms?: string[];
  ambiguousTerms?: string[];
  suggestion?: string;
}

async function getDiabetesAttemptForBuilder(
  userId: string | undefined,
  dietType: DietType | undefined,
  attempt?: DiabetesGenerationAttempt,
  subjectScope?: MealGenerationRequest["diabetesSubjectScope"],
): Promise<DiabetesGenerationAttempt | undefined> {
  if (subjectScope === "household") {
    if (attempt) throw new ProtocolContextUnavailableError();
    return undefined;
  }
  if (attempt) {
    if (!userId) throw new ProtocolContextUnavailableError();
    const { assertDiabetesAttemptSubject } = await import("./diabetesGenerationSnapshot");
    assertDiabetesAttemptSubject(attempt, userId);
    return attempt;
  }
  if (dietType !== "diabetic") return undefined;
  if (!userId) throw new ProtocolContextUnavailableError();
  return resolveDiabetesGenerationAttempt(userId);
}

/**
 * Apply the request's diabetes authority to the exact successful candidates
 * leaving a diabetic-aware generation path. This final check also covers
 * deterministic recovery results: a fallback is never stamped solely because
 * the request was diabetic.
 */
async function validateAndStampDiabetesResult(
  result: MealGenerationResponse,
  userId: string,
  mealType: string,
  attempt: DiabetesGenerationAttempt,
): Promise<MealGenerationResponse> {
  if (!result.success) return result;

  const { assertDiabetesAttemptSubject } = await import("./diabetesGenerationSnapshot");
  assertDiabetesAttemptSubject(attempt, userId);
  await ensureHubsRegistered();
  const envelope = await loadGenerationProtocolEnvelope(userId, attempt);
  const multiHub = await resolveMultiHubCoupling({
    userId,
    mealType,
    requestedDietType: "diabetic",
    envelope,
    diabetesAttempt: attempt,
  });
  const diabeticEntry = multiHub.couplings.find((c) => c.hubType === "diabetic");
  if (!diabeticEntry?.coupling?.guardrails) {
    throw new ProtocolContextUnavailableError();
  }

  const candidates = result.meals?.length ? result.meals : result.meal ? [result.meal] : [];
  if (candidates.length === 0) {
    return {
      success: false,
      source: "error",
      error: "No meal passed the diabetic protocol for this generation attempt. Please retry.",
    };
  }

  const validated = candidates.filter((meal) => {
    const validation = validateMealForActiveHubs(meal, multiHub.couplings);
    return validation.isValid;
  }).map((meal) => ({
    ...meal,
    diabeticMemory: attempt.snapshot,
  }));

  if (validated.length === 0) {
    return {
      success: false,
      source: "error",
      error: "The generated meal did not pass the diabetic protocol for this generation attempt. Please retry.",
    };
  }

  return {
    ...result,
    meal: result.meal ? validated.find((meal) => meal.id === result.meal?.id) : validated[0],
    meals: validated,
  };
}

/**
 * Determine if this meal should be starch-based or fiber-based.
 *
 * Priority:
 *  1. forceStarch / forceFiberBased — explicit user intent always wins
 *  2. isZeroStarchDay — prescription says no starch today (rest day, clinical)
 *  3. starchMealsAllowed (integer from prescription) — preferred source of max slots
 *  4. strategy 'one'/'flex' — legacy fallback when starchMealsAllowed is absent
 */
function determineStarchPlacement(
  mealType: 'breakfast' | 'lunch' | 'dinner' | 'snack',
  starchContext?: StarchContext
): { shouldIncludeStarch: boolean; reason: string } {
  if (!starchContext) {
    return { shouldIncludeStarch: true, reason: 'no_starch_context' };
  }

  // Explicit user intent always overrides coaching
  if (starchContext.forceStarch) {
    return { shouldIncludeStarch: true, reason: 'user_requested_starch' };
  }
  if (starchContext.forceFiberBased) {
    return { shouldIncludeStarch: false, reason: 'user_requested_fiber' };
  }

  // Zero-starch day from prescription (rest day or clinical protocol)
  if (starchContext.isZeroStarchDay) {
    return { shouldIncludeStarch: false, reason: 'zero_starch_day' };
  }

  // Count existing starch meals already on the board
  const existingStarchCount = (starchContext.existingMeals || [])
    .filter(m => m.hasStarch).length;

  // Max starch slots: prefer integer from prescription; fall back to legacy strategy
  const maxStarchSlots =
    starchContext.starchMealsAllowed !== undefined
      ? starchContext.starchMealsAllowed
      : starchContext.strategy === 'flex' ? 2 : 1;

  const slotsRemaining = maxStarchSlots - existingStarchCount;

  if (slotsRemaining <= 0) {
    return { shouldIncludeStarch: false, reason: 'starch_slots_used' };
  }

  // Slots available — decide by meal type priority and distribution strategy
  const existingSlots = (starchContext.existingMeals || []).map(m => m.slot);
  const hasStarchAlready = existingStarchCount > 0;
  const dist = starchContext.distributionStrategy ?? 'even';

  if (!hasStarchAlready) {
    // Apply distribution strategy when placing the first starch meal
    if (dist === 'morning' || dist === 'even') {
      if (mealType === 'breakfast') return { shouldIncludeStarch: true, reason: 'morning_distribution_breakfast' };
      if (mealType === 'lunch' && !existingSlots.includes('breakfast')) return { shouldIncludeStarch: true, reason: 'lunch_is_default_starch_slot' };
      if (mealType === 'dinner' && !existingSlots.includes('breakfast') && !existingSlots.includes('lunch')) {
        return { shouldIncludeStarch: true, reason: 'dinner_fallback_for_starch' };
      }
    } else if (dist === 'workout') {
      // Workout distribution: favor lunch as the pre/post workout window
      if (mealType === 'lunch') return { shouldIncludeStarch: true, reason: 'workout_distribution_lunch' };
      if (mealType === 'breakfast' && !existingSlots.includes('lunch')) return { shouldIncludeStarch: true, reason: 'workout_distribution_breakfast_fallback' };
    } else if (dist === 'evening') {
      if (mealType === 'dinner') return { shouldIncludeStarch: true, reason: 'evening_distribution_dinner' };
      if (mealType === 'lunch' && !existingSlots.includes('dinner')) return { shouldIncludeStarch: true, reason: 'evening_distribution_lunch_fallback' };
    } else {
      // 'ai' or unrecognised — use default priority (lunch > breakfast > dinner)
      if (mealType === 'lunch') return { shouldIncludeStarch: true, reason: 'ai_dist_lunch_default' };
      if (mealType === 'breakfast' && !existingSlots.includes('lunch')) return { shouldIncludeStarch: true, reason: 'ai_dist_breakfast' };
      if (mealType === 'dinner' && !existingSlots.includes('lunch') && !existingSlots.includes('breakfast')) {
        return { shouldIncludeStarch: true, reason: 'ai_dist_dinner_fallback' };
      }
    }
  }

  // More than one slot allowed — use remaining slots (prescription integer or flex)
  if (slotsRemaining > 0) {
    return { shouldIncludeStarch: true, reason: 'slot_available' };
  }

  return { shouldIncludeStarch: false, reason: 'preserving_starch_slot' };
}

/**
 * Build starch guidance for the AI prompt.
 * When prescription fields are present, includes gram budget and distribution context.
 */
function buildStarchGuidance(
  mealType: 'breakfast' | 'lunch' | 'dinner' | 'snack',
  starchContext?: StarchContext
): string {
  if (!starchContext) return "";
  return `DAILY STARCH PLANNING GUIDANCE (${mealType}): ${
    starchContext.starchyCarbsRemaining ?? "unknown"
  }g remaining; suggested allocation ${
    starchContext.gramsPerRemainingStarchMeal ?? "unknown"
  }g. These are NOT generation ceilings, floors, ingredient bans, or clinical authority.
Preserve the requested dish with dietary and safety adaptations, even when daily starch is exhausted.
Report honest starch nutrition; show an overage and offer an optional adjustment rather than rejecting or silently replacing food.`;
}

/**
 * Get a fallback image URL based on meal type
 */
function getFallbackImage(mealType: string): string {
  return FALLBACK_IMAGES[mealType.toLowerCase()] || FALLBACK_IMAGES.default;
}

/**
 * Ensure a meal has an image URL, generating one if needed
 * @param useFallbackOnly - If true, skip DALL-E and use static fallback immediately (for premades)
 */
// -----------------------
// BEGIN CANVA IMAGE SYSTEM — ensureImage
// -----------------------
interface MealVisualDescriptor {
  title: string;
  mealType: string;
  keyFoods: string[];
  style: string;
}

function buildMealVisual(meal: {
  name?: string;
  description?: string;
  ingredients?: Array<{ name: string; quantity?: string; unit?: string }>;
  mealType: string;
}): MealVisualDescriptor {
  const keyFoods = (meal.ingredients || [])
    .map(i => i?.name)
    .filter(Boolean)
    .slice(0, 6) as string[];

  return {
    title: meal.name || "Healthy homemade meal",
    mealType: meal.mealType,
    keyFoods,
    style:
      "realistic professional food photography, natural light, plated, clean background, shallow depth of field, no text, no watermark, no logo, no people, no hands, no utensils in motion",
  };
}

async function ensureImage(
  meal: Partial<UnifiedMeal>,
  mealType: string,
  useFallbackOnly: boolean = false
): Promise<string> {
  // 1) Trust ONLY static local image paths (templates, fallbacks, snack assets).
  //    AI-generated S3 URLs are NOT trusted here — they bypass the cache pipeline
  //    and may serve stale wrong images (e.g., a salad for a smoothie).
  //    S3/AI URLs fall through to generateImageCached which validates via versioned
  //    cache keys, regenerating only when the cached version is stale or wrong.
  const storedUrl = meal.imageUrl;
  if (storedUrl && storedUrl.startsWith('/images/')) {
    return storedUrl; // static local asset — always correct, no regeneration needed
  }
  // AI-generated URLs (S3, temp DALL-E) intentionally fall through to cache pipeline.

  // 2) Premades / forced fallback: neutral placeholder ONLY
  if (useFallbackOnly) {
    return "/images/placeholders/meal-placeholder.jpg";
  }

  // 3) Canva-style image generation (image matches the meal)
  try {
    const visual = buildMealVisual({
      name: meal.name,
      description: meal.description,
      ingredients: meal.ingredients as any,
      mealType,
    });

    const keyFoodsLine =
      visual.keyFoods.length > 0
        ? `Key foods visible: ${visual.keyFoods.join(", ")}.`
        : `Key foods visible: ingredients consistent with "${visual.title}".`;

    const imageUrl = await generateImageCached(
      visual.title,
      visual.keyFoods,
      "meal",
      visual.style,
    );

    if (imageUrl) {
      console.log(`🖼️ Canva-style image generated for: ${meal.name || visual.title}`);
      return imageUrl;
    }
  } catch (error) {
    console.warn(`⚠️ Canva-style image generation failed for "${meal.name}"`, error);
  }

  // 4) Last resort: neutral placeholder (never pancakes)
  return "/images/placeholders/meal-placeholder.jpg";
}
// -----------------------
// END CANVA IMAGE SYSTEM — ensureImage
// -----------------------


/**
 * Convert FinalMeal ingredients to unified U.S. format
 * Uses the new ingredient normalizer that enforces U.S. measurements
 */
function normalizeIngredients(ingredients: any[], preservePreparationNotes = false): UnifiedMeal['ingredients'] {
  if (!ingredients || !Array.isArray(ingredients)) return [];
  
  // Use the new U.S. measurement normalizer
  const normalized = normalizeIngredientsToUS(ingredients);
  
  // Convert to the format expected by UnifiedMeal (quantity instead of amount)
  return normalized.map(ing => ({
    name: ing.name,
    quantity: ing.amount, // Map amount -> quantity for backward compat
    unit: ing.unit,
    ...(ing.notes ? { notes: ing.notes } : {}),
    ...(preservePreparationNotes && ing.preparationNote
      ? { preparationNote: ing.preparationNote }
      : {}),
  }));
}

/**
 * Convert medical badges to unified format
 */
function normalizeMedicalBadges(badges: any[]): Array<{ id: string; label: string; description: string; color: string; textColor: string; category: string }> {
  if (!badges || !Array.isArray(badges)) return [];
  
  return badges.map(badge => {
    if (typeof badge === 'string') {
      return {
        id: badge.toLowerCase().replace(/\s+/g, '-'),
        label: badge,
        description: badge,
        color: '#4CAF50',
        textColor: '#FFFFFF',
        category: 'dietary'
      };
    }
    return badge;
  });
}

/**
 * Generate a single meal using the craving creator
 * 
 * Flow: Cache → Templates → AI (deterministic first, AI second)
 * NOTE: This is Craving Creator - DO NOT MODIFY per user directive
 */
function unavailableTemplateResponse(language?: string): MealGenerationResponse {
  return {
    success: false,
    source: 'error',
    error: /^es(?:[-_]|$)/i.test(language ?? '')
      ? 'No pudimos verificar la información nutricional de una receta alternativa. Inténtalo de nuevo.'
      : 'We could not verify the nutrition of an alternative recipe. Please try again.',
  };
}

export async function generateCravingMealUnified(
  cravingInput: string,
  mealType: string,
  userId?: string,
  dietaryRestrictionsOverride?: string[],
  strictMode: boolean = false,
  starchContext?: StarchContext,
  glp1Targets?: ResolvedGLP1Targets,
  preferredLanguage?: string,
  /** Allergens authorized by a valid Safety PIN override for this request only. */
  overriddenAllergens?: string[],
  humanFoodExecutionState?: import("./humanFoodContext/requestExecutionState").HumanFoodRequestExecutionState,
): Promise<MealGenerationResponse> {
  const result = await generateCravingMealUnifiedInternal(
    cravingInput, mealType, userId, dietaryRestrictionsOverride,
    strictMode, starchContext, glp1Targets, preferredLanguage,
  );

  // ── Post-generation/cache protocol scan (full envelope + PIN override) ────
  // Applied to EVERY successful result — cache hits, template matches, and
  // fresh AI generations alike — so cached/template meals are re-validated
  // against the user's CURRENT full protocol. The overriddenAllergens context
  // suppresses only the exact allergen(s) a valid Safety PIN authorized
  // (exact canonical-key matching inside scanGeneratedOutput); every other
  // allergy, dietary rule, and avoidance stays enforced.
  if (result.success && userId) {
    const _cravingEnvelope =
      await loadGenerationProtocolEnvelope(userId);
    const _scanCtx = {
      generatorName: 'craving_unified',
      overriddenAllergens: overriddenAllergens?.length ? overriddenAllergens : undefined,
    };
    if (result.meal) {
      const _scan = scanGeneratedOutput(result.meal, _cravingEnvelope, _scanCtx);
      if (!_scan.passed) {
        console.error(`🚫 [CRAVING/Unified] Post-scan FAILED for "${result.meal.name}" — ${_scan.message}`);
        return {
          success: false,
          source: 'error',
          error: _scan.message || 'Generated meal did not pass your dietary safety requirements. Please try again.',
        };
      }
    }
    if (result.meals?.length) {
      const _kept = filterMealsByProtocol(result.meals, _cravingEnvelope, _scanCtx);
      if (_kept.length === 0) {
        return {
          success: false,
          source: 'error',
          error: 'Generated meals did not pass your dietary safety requirements. Please try again.',
        };
      }
      result.meals = _kept;
      if (result.meal && !_kept.some(m => m.name === result.meal!.name)) {
        result.meal = _kept[0];
      }
    }
    // The protocol scan and a request preflight are not proof that every
    // realized ingredient was checked. Apply the final recipe check to cache,
    // template and AI results, including direct callers of this function.
    const profile = await loadSafetyProfile(userId);
    if (!profile) {
      return { success: false, source: 'error', error: 'Your food safety profile could not be verified.' };
    }
    const scopedProfile = {
      ...profile,
      allergies: profile.allergies.filter(allergy =>
        !overriddenAllergens?.some(authorized => allergenKeysMatch(allergy, authorized))),
    };
    const check = (meal: UnifiedMeal) => validateGeneratedMeal({
      name: meal.name, description: meal.description, ingredients: meal.ingredients,
      instructions: Array.isArray(meal.instructions) ? meal.instructions : meal.instructions ? [meal.instructions] : [],
    }, scopedProfile).result !== 'BLOCKED';
    if (result.meal && !check(result.meal)) {
      return { success: false, source: 'error', safetyBlocked: true,
        error: 'The generated recipe contains an ingredient that conflicts with your allergy profile.' };
    }
    if (result.meals?.length) {
      result.meals = result.meals.filter(check);
      if (!result.meals.length) {
        return { success: false, source: 'error', safetyBlocked: true,
          error: 'No generated recipes passed the final ingredient safety check.' };
      }
    }
  }
  return filterPreparedMealResponse(result);
}

async function generateCravingMealUnifiedInternal(
  cravingInput: string,
  mealType: string,
  userId?: string,
  dietaryRestrictionsOverride?: string[],
  strictMode: boolean = false,
  starchContext?: StarchContext,
  glp1Targets?: ResolvedGLP1Targets,
  preferredLanguage?: string
): Promise<MealGenerationResponse> {
  const validMealType = normalizeMealType(mealType);

  // ── Starch distribution — resolve placement & prompt guidance ──────────────
  // Mirror the auto-detect logic from generateFromDescriptionUnified:
  // if the user's craving explicitly names a starchy food, treat it as forceStarch
  // so the prescription never blocks an explicit request.
  let effectiveStarchContext = starchContext;
  if (effectiveStarchContext && !effectiveStarchContext.forceStarch && !effectiveStarchContext.forceFiberBased) {
    const inputLower = cravingInput.toLowerCase();
    const userRequestedStarch = STARCHY_KEYWORDS.some(kw => inputLower.includes(kw));
    if (userRequestedStarch) {
      effectiveStarchContext = { ...effectiveStarchContext, forceStarch: true };
      console.log(`🥔 [CRAVING/StarchOverride] User craving explicitly contains starchy food — forcing starch inclusion`);
    }
  }
  const starchPlacement = determineStarchPlacement(validMealType, effectiveStarchContext);
  const starchGuidance  = buildStarchGuidance(validMealType, effectiveStarchContext);
  const starchCacheKey  = effectiveStarchContext
    ? (starchPlacement.shouldIncludeStarch ? 'starch' : 'fiber')
    : 'any';

  // Step 0: Fetch dietary restrictions FIRST — before cache or template checks
  // This ensures the cache key is diet-aware and templates are validated against the user's diet
  let cravingDietBlock = "";
  let cravingDietRestrictions: string[] = [];
  if (userId) {
    try {
      const [cravingUser] = await db.select({ dietaryRestrictions: users.dietaryRestrictions })
        .from(users).where(eq(users.id, userId)).limit(1);
      cravingDietRestrictions = (cravingUser?.dietaryRestrictions as string[]) || [];
    } catch (err) {
      console.warn("[CRAVING] Could not fetch dietary restrictions:", err);
    }
  }
  // Supplement with client-provided override (for UI diet selectors or guest flows).
  // REPLACEMENT semantics: the override replaces the profile diet for this generation —
  // never merges with it, because merging vegan + keto produces a conflicting constraint
  // that makes generation fail or produce incoherent results.
  if (dietaryRestrictionsOverride && dietaryRestrictionsOverride.length > 0) {
    cravingDietRestrictions = [...dietaryRestrictionsOverride];
    console.log(`🔀 [CRAVING] Diet override replaces profile diet — effective: [${cravingDietRestrictions.join(", ")}]`);
  }
  cravingDietBlock = buildDietPromptBlock(cravingDietRestrictions);
  // Kosher category intent: inject DAIRY/MEAT/PAREVE block so the AI
  // never auto-converts explicit dairy (butter, milk) to pareve/coconut milk.
  const cravingKosherIntent = detectKosherCategoryIntent(cravingDietRestrictions, cravingInput);
  if (cravingKosherIntent) {
    cravingDietBlock += (cravingDietBlock ? '\n' : '') + buildKosherCategoryBlock(cravingKosherIntent);
    console.log(`🕍 [CRAVING] Kosher category intent: ${cravingKosherIntent}`);
  }
  if (cravingDietBlock) {
    console.log(`🥗 [CRAVING] Dietary constraint enforced: ${cravingDietRestrictions.join("|")}`);
  }

  // Resolve primary diet for cache key segregation
  const cravingPrimaryDiet = getPrimaryDiet(cravingDietRestrictions) || "none";

  const cravingSpecificationContext = {
    sourceType: "generated_recipe" as const,
    language: resolveRequestLanguagePreference(preferredLanguage) === "es" ? "es" as const : "en" as const,
  };

  const hasCravingIngredientIntegrity = (ingredients: unknown): boolean => {
    const verified = verifyGeneratedIngredients(ingredients);
    return Boolean(verified &&
      validateIngredientSpecifications(
        verified,
        cravingSpecificationContext,
      ).length === 0);
  };

  
  // Step 1: Check diet-aware cache (includes primaryDiet + starch direction in key)
  // starchCacheKey ('starch' | 'fiber' | 'any') prevents a fiber-prescribed call from
  // hitting a cached starchy result (and vice-versa).
  const signature = createIngredientSignature({
    ingredients: [cravingInput, starchCacheKey],
    mealType: validMealType,
    primaryDiet: cravingPrimaryDiet,
    policyVersion: `mtp1-spec${INGREDIENT_SPEC_VERSION}-${cravingSpecificationContext.language}`
  });
  
  const cached = await getCachedMeals(signature);
  if (cached && cached.meals.length > 0) {
    // Fiber-prescribed calls must never serve a starchy cached meal
    const cachedMeal = cached.meals[0];
    const cachedIsStarchy = (cachedMeal.starchyCarbs ?? 0) > 5;
    if (!hasCravingIngredientIntegrity(cachedMeal.ingredients)) {
      console.warn("[CRAVING/Cache] Incomplete ingredient specifications — bypassing cache");
    } else if (!starchPlacement.shouldIncludeStarch && cachedIsStarchy) {
      console.log(`🥦 [CRAVING/Cache] Skipping starchy cached meal ("${cachedMeal.name}") — prescription says fiber-based (${starchPlacement.reason})`);
    } else if (glp1Targets) {
      // GLP-1 active — validate cached meal before serving. Cached meals may pre-date
      // the patient's current phase/targets, so they must pass the same validation gate.
      const cacheVr = validateMealForDiet(cachedMeal as any, 'glp1', undefined, validMealType === 'snack', glp1Targets);
      if (cacheVr.isValid) {
        macroAuditCache(cachedMeal.name ?? cravingInput, "hit", signature, { carbs: cachedMeal.carbs });
        console.log(`🚀 [GLP-1] Cache hit (validated) for craving: "${cravingInput}" — ${cachedMeal.name}`);
        return { success: true, meal: cachedMeal, source: cachedMeal.source === 'ai' ? 'ai' : 'catalog' };
      } else {
        console.log(`💊 [CRAVING/Cache] Cached meal "${cachedMeal.name}" fails GLP-1 validation — bypassing cache, regenerating`);
        // Fall through to AI generation with GLP-1 constraints active
      }
    } else {
      macroAuditCache(cachedMeal.name ?? cravingInput, "hit", signature, { carbs: cachedMeal.carbs });
      console.log(`🚀 Cache hit for craving: "${cravingInput}" diet:${cravingPrimaryDiet} starch:${starchCacheKey} (source: ${cached.source})`);
      return {
        success: true,
        meal: cachedMeal,
        source: cachedMeal.source === 'ai' ? 'ai' : 'catalog'
      };
    }
  }

  // Step 2: Check for template match BEFORE trying AI
  const templateMatches = findMatchingTemplates({
    ingredients: [cravingInput],
    mealType: validMealType
  }, 1);

  if (templateMatches.length > 0 && templateMatches[0].score >= 0.3) {
    const meal = templateToMeal(templateMatches[0].template);

    // TEMPLATE DIET ENFORCEMENT: reject templates that violate the user's dietary restrictions
    // before returning — a vegan user must never receive an egg-based template
    if (!hasCravingIngredientIntegrity(meal.ingredients)) {
      console.warn("[CRAVING/Template] Incomplete ingredient specifications — escalating to AI");
    } else if (cravingDietRestrictions.length > 0) {
      const templateText = `${meal.name} ${(meal.ingredients || []).map((i: any) => i.name).join(' ')}`;
      const { violates, reasons } = violatesDietaryConstraints(templateText, cravingDietRestrictions);
      if (violates) {
        console.log(`🚫 [TEMPLATE GUARD] Template "${meal.name}" violates ${cravingPrimaryDiet} diet (${reasons.join(", ")}) — escalating to AI`);
        // Fall through to AI generation below — do NOT return this template
      } else {
        // Template passes dietary check — validate against GLP-1 targets if active
        const candidateUnifiedMeal: UnifiedMeal = {
          id: meal.id, name: meal.name, description: meal.description,
          ingredients: meal.ingredients, instructions: meal.instructions,
          calories: meal.calories, protein: meal.protein, carbs: meal.carbs,
          starchyCarbs: 0, fibrousCarbs: 0, fat: meal.fat,
          cookingTime: '20 minutes', difficulty: 'Easy',
          imageUrl: meal.imageUrl, medicalBadges: [], source: 'catalog'
        };
        if (glp1Targets) {
          const tVr = validateMealForDiet(candidateUnifiedMeal as any, 'glp1', undefined, validMealType === 'snack', glp1Targets);
          if (!tVr.isValid) {
            console.log(`💊 [TEMPLATE/GLP-1] Template "${meal.name}" fails GLP-1 validation — escalating to AI`);
            // Fall through to AI generation below — do NOT return this template
          } else {
            console.log(`📋 Template match for "${cravingInput}" (score: ${templateMatches[0].score}) — diet OK, GLP-1 validated`);
            await cacheMeals(signature, [candidateUnifiedMeal], validMealType, 'template');
            return { success: true, meal: candidateUnifiedMeal, source: 'catalog' };
          }
        } else {
          console.log(`📋 Template match for "${cravingInput}" (score: ${templateMatches[0].score}) — diet OK`);
          await cacheMeals(signature, [candidateUnifiedMeal], validMealType, 'template');
          return { success: true, meal: candidateUnifiedMeal, source: 'catalog' };
        }
      }
    } else {
      // No dietary restrictions — validate against GLP-1 if active, then use template
      const candidateUnifiedMeal: UnifiedMeal = {
        id: meal.id, name: meal.name, description: meal.description,
        ingredients: meal.ingredients, instructions: meal.instructions,
        calories: meal.calories, protein: meal.protein, carbs: meal.carbs,
        starchyCarbs: 0, fibrousCarbs: 0, fat: meal.fat,
        cookingTime: '20 minutes', difficulty: 'Easy',
        imageUrl: meal.imageUrl, medicalBadges: [], source: 'catalog'
      };
      if (glp1Targets) {
        const tVr = validateMealForDiet(candidateUnifiedMeal as any, 'glp1', undefined, validMealType === 'snack', glp1Targets);
        if (!tVr.isValid) {
          console.log(`💊 [TEMPLATE/GLP-1] Template "${meal.name}" fails GLP-1 validation (no diet restrictions) — escalating to AI`);
          // Fall through to AI generation
        } else {
          console.log(`📋 Template match for "${cravingInput}" (score: ${templateMatches[0].score}) — GLP-1 validated`);
          await cacheMeals(signature, [candidateUnifiedMeal], validMealType, 'template');
          return { success: true, meal: candidateUnifiedMeal, source: 'catalog' };
        }
      } else {
        console.log(`📋 Template match for "${cravingInput}" (score: ${templateMatches[0].score})`);
        await cacheMeals(signature, [candidateUnifiedMeal], validMealType, 'template');
        return { success: true, meal: candidateUnifiedMeal, source: 'catalog' };
      }
    }
  }

  {
    // No valid template (or template was rejected by diet guard) — use AI generation
    console.log(`🤖 Using AI generation for "${cravingInput}" (diet: ${cravingPrimaryDiet})`);

    try {
      const openai = getOpenAI();

      // When the user is on the Cancer Support protocol, inject a clinical
      // transformation block so the AI targets quality ingredients from the start.
      const isOncologyCraving = cravingDietRestrictions.includes('oncology-support');
      const oncologyCravingBlock = isOncologyCraving
        ? `\nCANCER SUPPORT PROTOCOL — MANDATORY CRAVING TRANSFORMATION:
You are NOT generating a standard meal. You are transforming the user's craving into a clinically-safe, anti-cancer version.
TRANSFORMATION RULES (follow ALL of them):
- "pancakes" or "cake" or "pastry" → Use rolled oats, eggs, and mashed banana or berries. NEVER all-purpose flour or granulated sugar.
- "cookies" or "brownies" or "dessert" → Greek yogurt or cottage cheese base with berries, walnuts, dark chocolate (70%+), chia seeds.
- "pizza" → Egg-based or cauliflower crust with vegetables and lean protein.
- "pasta" → Zucchini noodles, spaghetti squash, or quinoa base.
- "fried food" → Oven-baked or air-fried with almond flour or oats coating.
FORBIDDEN INGREDIENTS: all-purpose flour, white flour, granulated sugar, powdered sugar, corn syrup, white bread, white rice.
REQUIRED STRUCTURE FOR EVERY MEAL:
1. PROTEIN: ≥20g from eggs, chicken, salmon, Greek yogurt, tofu, lentils, or chickpeas
2. FIBER ANCHOR: quinoa, oats, lentils, chickpeas, sweet potato, or brown rice
3. ANTI-INFLAMMATORY VEG: broccoli, kale, spinach, mushrooms, or bell peppers
4. HEALTHY FAT: olive oil, avocado, tahini, or nuts
5. THERAPEUTIC BOOSTER: garlic, turmeric, ginger, berries, lemon, or fresh herbs
`
        : '';
      
      // ── GLP-1 personalized guardrail block ───────────────────────────────────
      // When the canonical resolver provided patient-specific targets, inject
      // them into the prompt so the AI uses phase/appetite/training-adjusted
      // meal targets rather than the static 400 kcal / 12 g fat defaults.
      let glp1CravingBlock = "";
      if (glp1Targets) {
        // applyGuardrails returns GuardrailResult — extract the modifiedPrompt string.
        const _glp1GuardrailResult = applyGuardrails(
          "",           // empty base — extract only the GLP-1 guidance additions
          'glp1',
          validMealType,
          undefined,    // dietPhase — carried inside glp1Targets
          undefined,    // remainingMacros — not relevant for single-meal craving
          undefined,    // builderMode
          undefined,    // dailyProteinTarget
          glp1Targets,
        );
        glp1CravingBlock = _glp1GuardrailResult.modifiedPrompt ?? "";
        console.log(
          `💊 [CRAVING/GLP-1] Personalized targets: ` +
          `${glp1Targets.resolvedMealCalories}kcal / ` +
          `${glp1Targets.targetProteinGrams}g prot / ` +
          `${glp1Targets.maximumToleratedFatGrams}g fat-ceiling ` +
          `[phase: ${glp1Targets.treatmentPhase}] [baseline: ${glp1Targets.usedBaseline}]`
        );
      }

      // Resolve simultaneous active clinical hubs BEFORE initial prompt build so
      // Active Craving Creator receives combined clinical constraints up front.
      let cravingMultiHub: ResolvedMultiHubCoupling | null = null;
      if (userId) {
        try {
          const cravingMultiHubEnvelope = await loadGenerationProtocolEnvelope(userId);
          cravingMultiHub = await resolveMultiHubCoupling({
            userId,
            mealType: validMealType,
            envelope: cravingMultiHubEnvelope,
          });
        } catch (hubErr) {
          if (hubErr instanceof ProtocolConflictError) {
            return { success: false, source: 'error', error: hubErr.message };
          }
          console.error(`🚫 [CRAVING/MULTI-HUB] Pre-generation multi-hub resolution unavailable — failing closed:`, hubErr);
          return {
            success: false,
            source: 'error',
            error: "We couldn't verify your active clinical guardrails for this craving. Please try again shortly.",
          };
        }
      }
      const cravingMultiHubBlock = cravingMultiHub?.combinedPromptFragment
        ? [
            cravingMultiHub.combinedPromptFragment.systemPrompt,
            cravingMultiHub.combinedPromptFragment.userPromptAddition,
          ].filter(Boolean).join("\n")
        : "";

      const cravingLangInstruction = getLanguageInstruction(preferredLanguage);
      const cravingSpecificationBlock =
        buildIngredientSpecificationPromptBlock(cravingSpecificationContext);

      const prompt = `${cravingLangInstruction ? cravingLangInstruction + "\n\n" : ""}You are a creative chef helping someone satisfy their food craving.
${cravingDietBlock ? `\n${cravingDietBlock}\n` : ""}${cravingMultiHubBlock ? `\n${cravingMultiHubBlock}\n` : ""}${glp1CravingBlock ? `\n${glp1CravingBlock}\n` : ""}${oncologyCravingBlock}${strictMode ? `\n${buildStrictModeBlock(cravingInput)}\n` : ""}${starchGuidance ? `\n${starchGuidance}\n` : ""}
${cravingSpecificationBlock}

CRAVING: "${cravingInput}"
MEAL TYPE: ${validMealType}

Create ONE delicious meal that perfectly satisfies this craving. The meal should be:
- Realistic and cookable at home
- Focused on the craving flavors/ingredients mentioned
- Balanced and nutritious

INGREDIENT MEASUREMENT RULES (NON-NEGOTIABLE):
Every ingredient MUST use a precise, measurable quantity:
- Proteins (chicken, beef, fish): ALWAYS oz — e.g. "6 oz chicken breast"
- Potatoes/yams: ALWAYS oz — e.g. "5 oz sweet potato" (NEVER "1 potato" or "each")
- Rice/grains: cooked weight in oz — e.g. "4 oz cooked rice"
- Eggs: MUST include size — e.g. "3 large eggs" (NEVER just "2 eggs")
- Garlic: ALWAYS cloves — e.g. "4 cloves garlic" (NEVER "units", "each", "medium")
- Onions / shallots: ALWAYS cup — e.g. "1 cup diced onion" (NEVER "1 medium onion")
- Oils/sauces: tbsp or tsp — e.g. "1 tbsp olive oil"
- Liquids: cup or fl oz — e.g. "8 fl oz almond milk"
FORBIDDEN: "each", "piece", "serving", "handful", "unit", "units", "medium", "large", "small" as units

CARB CLASSIFICATION RULES (CRITICAL):
- starchyCarbs: Energy-dense carbs from rice, pasta, bread, potatoes, grains, beans, corn, peas
- fibrousCarbs: Volume-dense carbs from vegetables, leafy greens, broccoli, cauliflower, peppers, tomatoes, cucumbers
- Both are measured in grams and should sum to approximate total carbs
- Vegetables ARE carbs (fibrous) - never return 0 for fibrousCarbs if vegetables are present

Respond with ONLY valid JSON in this exact format:
The instructions field MUST be an array of ordered strings; each element is one cooking action, with no embedded step numbers or multiple actions in one element.
{
  "name": "Creative meal name matching the craving",
  "description": "Appetizing 1-2 sentence description",
  "ingredients": [
    {"name": "ingredient name", "quantity": "4", "unit": "oz", "notes": "required ingredient specifications", "preparationNote": "preparation details when applicable"},
    {"name": "another ingredient", "quantity": "1", "unit": "cup"}
  ],
  "instructions": ["Prepare the first component.", "Cook and finish the dish."],
  "calories": 400,
  "protein": 25,
  "starchyCarbs": 20,
  "fibrousCarbs": 15,
  "fat": 15,
       "cookingTime": "20 minutes",
       "evidence": {
         "cuisine": "The cuisine this finished recipe actually expresses, or null",
         "cuisineIntensity": "subtle, balanced, authentic, or null",
         "heat": "none, mild, medium, hot, very-hot, or null",
         "seasoningIntensity": "light, balanced, strong, or null",
         "broadFlavor": "The dominant finished flavor, or null",
         "flavorStyle": "The finished flavor style, or null",
         "dishIdentityPreserved": true
       }
}`;

      const response = await openai.chat.completions.create({
        model: "gpt-4o",
        messages: [{ role: "user", content: prompt }],
        temperature: 0.7,
        max_tokens: 1000,
      });

      const content = response.choices[0]?.message?.content;
      if (!content) throw new Error("Empty AI response");

      // Parse JSON from response (handle markdown code blocks)
      let jsonStr = content;
      const jsonMatch = content.match(/```(?:json)?\s*([\s\S]*?)```/);
      if (jsonMatch) {
        jsonStr = jsonMatch[1];
      }
      
      const aiMeal = JSON.parse(jsonStr.trim());
      if (Array.isArray(aiMeal.ingredients) &&
          validateIngredientSpecifications(
            aiMeal.ingredients.map((item: any) =>
              typeof item === "string"
                ? { name: item }
                : { ...item, name: item?.name || item?.item || item?.ingredient || "" }
            ),
            cravingSpecificationContext,
          ).length > 0) {
        throw new Error("CRAVING_INVALID_INGREDIENT_SPECIFICATIONS");
      }

      aiMeal.ingredients = normalizeGeneratedIngredientRows(aiMeal.ingredients);
      if (!validateGeneratedIngredientMeasurements(aiMeal.ingredients)) {
        throw new Error("CRAVING_INVALID_INGREDIENT_MEASUREMENTS");
      }
      const cravingNutrition = await applyNutritionReconciliation(aiMeal, 1);
      if (!cravingNutrition.ok) {
        throw Object.assign(new Error("CRAVING_INCONSISTENT_NUTRITION"), { unresolved: cravingNutrition.unresolved });
      }

      
      // Normalize ingredients to U.S. measurements
      const normalizedIngredients = normalizeIngredients(aiMeal.ingredients || [], true);
      
      // Extract starchyCarbs and fibrousCarbs from AI response
      const starchyCarbs = aiMeal.starchyCarbs ?? 0;
      const fibrousCarbs = aiMeal.fibrousCarbs ?? 0;
      // Total carbs: resolveAICarbsStrict returns null if AI provided no carb data (never invents a value)
      const totalCarbs = resolveAICarbsStrict(aiMeal);
      macroAudit("ai_raw", aiMeal.name ?? cravingInput, { carbs: totalCarbs, protein: aiMeal.protein, calories: aiMeal.calories }, { source: "craving-ai" });
      
      const rawMeal: UnifiedMeal = {
        id: `craving-ai-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
        name: aiMeal.name || `${cravingInput} Delight`,
        description: aiMeal.description || `A delicious ${validMealType} inspired by ${cravingInput}`,
        ingredients: normalizedIngredients,
        instructions: parseGeneratedRecipeSteps(aiMeal.instructions),
        calories: requireGeneratedMacro(aiMeal.calories),
        protein: requireGeneratedMacro(aiMeal.protein),
        carbs: totalCarbs,
        starchyCarbs: starchyCarbs,
        fibrousCarbs: fibrousCarbs,
        fat: requireGeneratedMacro(aiMeal.fat),
        cookingTime: aiMeal.cookingTime || '20 minutes',
        difficulty: 'Easy',
        imageUrl: FALLBACK_IMAGES[validMealType] || FALLBACK_IMAGES.default,
        medicalBadges: [],
        source: 'ai',
        nutritionVerification: aiMeal.nutritionVerification,
      };
      
      // ENFORCE CARBS: If AI returned 0s, derive from ingredients (data-layer enforcement)
      let unifiedMeal = enforceCarbs(rawMeal);
      let cravingDietaryComplianceVerified = false;

      // ── GLP-1 post-generation validation — fail closed ───────────────────────
      // Throws if the generated meal violates GLP-1 targets so the outer attempt
      // loop retries with a different prompt variant rather than returning a
      // clinically non-compliant meal. Do NOT mutate nutrition fields.
      if (glp1Targets) {
        const glp1PostCheck = validateMealForDiet(rawMeal as any, 'glp1', undefined, validMealType === 'snack', glp1Targets);
        if (!glp1PostCheck.isValid) {
          const msg =
            `⚠️ [CRAVING/GLP-1] Post-gen validation FAILED — ` +
            `meal: "${rawMeal.name}" | violations: ${glp1PostCheck.violations.join('; ')} | ` +
            `generated: ${rawMeal.calories}kcal / ${rawMeal.protein}g prot / ${rawMeal.fat}g fat`;
          console.warn(msg);
          // Throw so the variety engine retries this attempt slot with a new prompt.
          throw new Error(`GLP-1 validation failed: ${glp1PostCheck.violations.join('; ')}`);
        }
        console.log(
          `✅ [CRAVING/GLP-1] Post-gen validation PASSED — ` +
          `meal: "${rawMeal.name}" | ` +
          `${rawMeal.calories}kcal / ${rawMeal.protein}g prot / ${rawMeal.fat}g fat`
        );
      }

      // POST-GENERATION dietary validation (vegan / vegetarian / pescatarian)
      // Order: validate → substitute (max 1 pass) → re-validate → single AI regeneration
      const cravingPrimaryDiet = getPrimaryDiet(cravingDietRestrictions);
      if (cravingPrimaryDiet && ['vegan', 'vegetarian', 'pescatarian'].includes(cravingPrimaryDiet)) {
        let cravingDietValidation = validateDietaryRestriction(
          { name: unifiedMeal.name, ingredients: unifiedMeal.ingredients },
          cravingPrimaryDiet as DietaryMode,
        );

        if (!cravingDietValidation.isValid || cravingDietValidation.confidence === 'low') {
          // Step A: substitution pass (max 1)
          if (cravingDietValidation.violations.length > 0) {
            const { ingredients: subIngredients, substitutionsApplied } = applyDietarySubstitutions(
              unifiedMeal.ingredients,
              cravingPrimaryDiet as any,
            );
            if (substitutionsApplied.length > 0) {
              console.log(`🔄 [DIET GUARD] Craving substitution pass for ${cravingPrimaryDiet}: ${substitutionsApplied.map(s => `${s.original} → ${s.replacement}`).join(', ')}`);
              unifiedMeal = { ...unifiedMeal, ingredients: subIngredients };
              cravingDietValidation = validateDietaryRestriction(
                { name: unifiedMeal.name, ingredients: unifiedMeal.ingredients },
                cravingPrimaryDiet as any,
              );
            }
          }

          // Step B: single AI regeneration if still invalid
          if (!cravingDietValidation.isValid || cravingDietValidation.confidence === 'low') {
            console.warn(`⚠️ [DIET GUARD] Craving ${cravingPrimaryDiet} violation: ${cravingDietValidation.violations.join('; ')} — triggering single regeneration`);
            try {
              const openai = getOpenAI();
              const fixHint = `DIETARY VIOLATION DETECTED. This user strictly follows a ${cravingPrimaryDiet.toUpperCase()} diet. ` +
                `Violations: ${cravingDietValidation.violations.join('; ')}. ` +
                `Regenerate a fully compliant ${cravingPrimaryDiet} meal for the craving "${cravingInput}". ` +
                `FORBIDDEN: ${(RESTRICTION_EXPANSION[cravingPrimaryDiet] || []).join(', ')}.`;
              const regenResponse = await openai.chat.completions.create({
                model: "gpt-4o",
                messages: [
                  { role: 'user', content: prompt + '\n\n' + fixHint },
                ],
                response_format: { type: "json_object" },
                max_tokens: 1500,
              });
              const regenContent = regenResponse.choices?.[0]?.message?.content;
              if (regenContent) {
                const regenMeal = JSON.parse(regenContent);
                if (Array.isArray(regenMeal.ingredients) &&
                    validateIngredientSpecifications(
                      regenMeal.ingredients.map((item: any) =>
                        typeof item === "string"
                          ? { name: item }
                          : { ...item, name: item?.name || item?.item || item?.ingredient || "" }
                      ),
                      cravingSpecificationContext,
                    ).length > 0) {
                  throw new Error("CRAVING_INVALID_INGREDIENT_SPECIFICATIONS");
                }

                regenMeal.ingredients = normalizeGeneratedIngredientRows(regenMeal.ingredients);
                if (!validateGeneratedIngredientMeasurements(regenMeal.ingredients)) {
                  throw new Error("CRAVING_INVALID_INGREDIENT_MEASUREMENTS");
                }

                // New ingredients need their own nutrition, not the replaced recipe's.
                if (!(await applyNutritionReconciliation(regenMeal, 1)).ok) {
                  throw new Error("CRAVING_INCONSISTENT_NUTRITION");
                }

                const regenNormalized = normalizeIngredients(regenMeal.ingredients || [], true);
                const regenRaw: UnifiedMeal = {
                  ...unifiedMeal,
                  name: regenMeal.name || unifiedMeal.name,
                  description: regenMeal.description || unifiedMeal.description,
                  ingredients: regenNormalized,
                  instructions: regenMeal.instructions || unifiedMeal.instructions,
                  calories: regenMeal.calories ?? unifiedMeal.calories,
                  protein: regenMeal.protein ?? unifiedMeal.protein,
                  carbs: resolveAICarbsStrict(regenMeal) ?? unifiedMeal.carbs,
                  fat: regenMeal.fat ?? unifiedMeal.fat,
                  starchyCarbs: regenMeal.starchyCarbs ?? unifiedMeal.starchyCarbs,
                  fibrousCarbs: regenMeal.fibrousCarbs ?? unifiedMeal.fibrousCarbs,
                };
                const regenValidation = validateDietaryRestriction(
                  { name: regenRaw.name, ingredients: regenRaw.ingredients },
                  cravingPrimaryDiet as DietaryMode,
                );
                if (regenValidation.isValid && regenValidation.confidence !== 'low') {
                  console.log(`✅ [DIET GUARD] Craving regeneration succeeded — ${cravingPrimaryDiet} compliant: ${regenRaw.name}`);
                  unifiedMeal = enforceCarbs(regenRaw);
                  cravingDietaryComplianceVerified = true;
                } else {
                  console.error(`❌ [DIET GUARD] Craving regeneration still non-compliant for ${cravingPrimaryDiet} — failing closed`);
                  return {
                    success: false,
                    source: 'error',
                    error: `We couldn't generate a ${cravingPrimaryDiet}-compliant version of that dish. Please try a different request.`,
                  };
                }
              }
            } catch (regenErr) {
              if (
                regenErr instanceof Error &&
                (
                  regenErr.message === "CRAVING_INVALID_INGREDIENT_MEASUREMENTS" ||
                  regenErr.message === "CRAVING_INVALID_INGREDIENT_SPECIFICATIONS"
                )
              ) {
                throw regenErr;
              }

              console.warn(`⚠️ [DIET GUARD] Craving regeneration attempt failed:`, regenErr);
            }
          } else {
            console.log(`✅ [DIET GUARD] Craving ${cravingPrimaryDiet} compliance confirmed after substitution — confidence: ${cravingDietValidation.confidence}`);
            cravingDietaryComplianceVerified = true;
          }
        } else {
          console.log(`✅ [DIET GUARD] Craving ${cravingPrimaryDiet} compliance confirmed — confidence: ${cravingDietValidation.confidence}`);
          cravingDietaryComplianceVerified = true;
        }

        unifiedMeal = { ...unifiedMeal, dietaryComplianceVerified: cravingDietaryComplianceVerified };
        if (cravingDietaryComplianceVerified) {
          console.log(`🌿 [DIET GUARD] ${cravingPrimaryDiet} badge authorized for craving: ${unifiedMeal.name}`);
        }
      }

      // Oncology quality is advisory, not authority to replace a requested dish.
      // Existing mandatory clinical and dietary validation remains independent.
      if (cravingDietRestrictions.includes('oncology-support')) {
        const quality = scoreOncologyMealQuality({
          name: unifiedMeal.name,
          ingredients: unifiedMeal.ingredients,
          description: unifiedMeal.description,
        });
        (unifiedMeal as any).qualityStatus = quality.approvedForDisplay
          ? `premium_${quality.total}`
          : `advisory_${quality.total}`;
        console.log(`[ONCOLOGY CRAVING] Quality score ${quality.total}/100 — requested meal retained for existing safety validation`);
      }

      const specificationFindings = validateIngredientSpecifications(
        unifiedMeal.ingredients,
        cravingSpecificationContext,
      );

      if (specificationFindings.length > 0) {
        console.warn("[CRAVING] Incomplete ingredient specifications:",
          specificationFindings.map(finding => finding.code));
        return {
          success: false,
          source: "error",
          error: cravingSpecificationContext.language === "es"
            ? "No pudimos verificar los detalles de los ingredientes. Inténtalo de nuevo."
            : "We couldn't verify the ingredient details. Please try again.",
        };
      }

      // Independent multi-hub clinical validation on Active Craving Creator delivery.
      if (userId) {
        try {
          const cravingMultiHubEnvelope = await loadGenerationProtocolEnvelope(userId);
          const cravingMultiHub = await resolveMultiHubCoupling({
            userId,
            mealType: validMealType,
            envelope: cravingMultiHubEnvelope,
          });
          if (cravingMultiHub.couplings.length > 0) {
            const cravingHubValidation = validateMealForActiveHubs(unifiedMeal, cravingMultiHub.couplings);
            if (!cravingHubValidation.isValid) {
              console.error(`🚫 [CRAVING/MULTI-HUB] Rejected "${unifiedMeal.name}": ${cravingHubValidation.violations.map(v => `[${v.hubType}] ${v.message}`).join('; ')}`);
              return {
                success: false,
                source: 'error',
                error: "This craving exceeded one or more of your active clinical nutrition limits. Please try a lighter or adjusted version.",
              };
            }
          }
        } catch (hubErr) {
          if (hubErr instanceof ProtocolConflictError) {
            return { success: false, source: 'error', error: hubErr.message };
          }
          console.error(`🚫 [CRAVING/MULTI-HUB] Mandatory multi-hub validation unavailable — failing closed:`, hubErr);
          return {
            success: false,
            source: 'error',
            error: "We couldn't verify this meal against your active clinical guardrails. Please try again shortly.",
          };
        }
      }

      console.log(`✅ AI generated meal: ${unifiedMeal.name}`);
      macroAudit("post_processing", unifiedMeal.name, { carbs: unifiedMeal.carbs, protein: unifiedMeal.protein, calories: unifiedMeal.calories }, { diet: cravingPrimaryDiet });
      macroAuditCache(unifiedMeal.name, "write", signature, { carbs: unifiedMeal.carbs });
      // Cache the AI-generated meal
      await cacheMeals(signature, [unifiedMeal], validMealType, 'ai');
      
      return {
        success: true,
        meal: unifiedMeal,
        source: 'ai'
      };
      
    } catch (aiError: any) {
      if (
        aiError?.message === "CRAVING_INVALID_INGREDIENT_MEASUREMENTS" ||
        aiError?.message === "CRAVING_INVALID_INGREDIENT_SPECIFICATIONS"
      ) {
        return {
          success: false,
          source: "error",
          error: resolveRequestLanguagePreference(preferredLanguage) === "es"
            ? "No pudimos verificar los detalles de los ingredientes. Inténtalo de nuevo."
            : "We couldn't verify the ingredient details. Please try again.",
        };
      }

      // Never serve a different, stock dish because this one's numbers failed.
      if (aiError?.message === "CRAVING_INCONSISTENT_NUTRITION") {
        return {
          success: false,
          source: "error",
          error: unverifiedNutritionMessage(aiError.unresolved, preferredLanguage),
        };
      }

      // ── GLP-1 validation failures must never enter the catalog fallback ──────
      // The GLP-1 post-gen check throws a typed error so the outer attempt loop
      // (variety engine) can retry the slot with a new prompt variant.
      // Swallowing it and serving an unvalidated catalog meal violates fail-closed.
      if (glp1Targets && aiError?.message?.startsWith('GLP-1 validation failed')) {
        console.warn(`💊 [CRAVING/UNIFIED] Re-throwing GLP-1 validation error — no catalog fallback for active GLP-1 context`);
        throw aiError;
      }

      // AI failed for a non-GLP-1 reason - fall back to deterministic catalog
      console.error(`❌ AI generation failed, using catalog fallback:`, aiError.message);
      
      let fallback: ReturnType<typeof getDeterministicFallback>;
    try {
      fallback = getDeterministicFallback(validMealType, [cravingInput]);
    } catch (fallbackError) {
      if (fallbackError instanceof TemplateNutritionError) {
        return unavailableTemplateResponse(preferredLanguage);
      }
      throw fallbackError;
    }
      const CRAVING_DIET_VALIDATION_REQUIRED = ['vegan', 'vegetarian', 'pescatarian'];
      const rawFallbackMeal: UnifiedMeal = {
        id: fallback.id,
        name: fallback.name,
        description: fallback.description,
        ingredients: fallback.ingredients,
        instructions: fallback.instructions,
        calories: fallback.calories,
        protein: fallback.protein,
        carbs: fallback.carbs,
        starchyCarbs: 0,
        fibrousCarbs: 0,
        fat: fallback.fat,
        cookingTime: '20 minutes',
        difficulty: 'Easy',
        imageUrl: fallback.imageUrl,
        medicalBadges: [],
        source: 'catalog',
        // Hard guarantee: unverified catalog fallbacks are never vegan/veg/pesc compliant
        dietaryComplianceVerified: CRAVING_DIET_VALIDATION_REQUIRED.includes(cravingPrimaryDiet) ? false : undefined,
      };
      
      // ENFORCE CARBS: Derive from ingredients for catalog fallback
      const unifiedMeal = enforceCarbs(rawFallbackMeal);

      if (!hasCravingIngredientIntegrity(unifiedMeal.ingredients)) {
        return unavailableTemplateResponse(preferredLanguage);
      }


      // ── GLP-1 defense-in-depth: validate fallback before serving ─────────────
      // Even for non-GLP-1 AI errors, the catalog fallback must pass GLP-1 targets
      // before it can be returned to an active GLP-1 patient.
      if (glp1Targets) {
        const fallbackVr = validateMealForDiet(unifiedMeal as any, 'glp1', undefined, validMealType === 'snack', glp1Targets);
        if (!fallbackVr.isValid) {
          console.warn(
            `💊 [CRAVING/UNIFIED] Catalog fallback "${unifiedMeal.name}" fails GLP-1 validation — ` +
            `rejecting rather than serving non-compliant meal. Violations:`, fallbackVr.violations
          );
          // Throw so the outer retry loop can try a different prompt variant.
          throw new Error(`GLP-1 validation failed (catalog fallback): ${fallbackVr.violations.join('; ')}`);
        }
        console.log(`✅ [CRAVING/UNIFIED] Catalog fallback "${unifiedMeal.name}" passes GLP-1 validation`);
      }
      
      await cacheMeals(signature, [unifiedMeal], validMealType, 'template');
      
      return {
        success: true,
        meal: unifiedMeal,
        source: 'catalog'
      };
    }
  }
}

/**
 * 🎲 VARIETY ENGINE: Generate 3 distinct meal options
 * Layer 1: Temperature 0.85 (creative variety, breaks repetition)
 * Layer 2: Explicit protein pool + rotation rules (no portobello default)
 * Layer 3: excludeMeals anti-repetition memory
 * Layer 4: Always returns 3 genuinely distinct options
 */
// ─── VARIETY ENGINE HELPERS ────────────────────────────────────────────────

/** Determine if the craving is dessert-like */
function isCravingDessert(input: string): boolean {
  // Note: "sweet" and broad flavor words are intentionally excluded — they match savory dishes
  // (e.g. "sweet and savory Huli Huli Chicken"). Only actual dessert dish names trigger this.
  const dessertTerms = /cheesecake|cake|cookie|brownie|\btarts?\b|\bpies?\b|pudding|mousse|parfait|custard|ice.?cream|gelato|sorbet|frozen.?yogurt|froyo|fudge|truffle|macaron|crepe|waffle|muffin|donut|sundae|tiramisu|cannoli|panna.?cotta|cobbler|crisp|bread.?pudding|eclair|profiterole|\bdessert\b|chocolate.*(cake|cookie|mousse|brownie)|vanilla.*(cake|pudding|custard)|caramel.*(cake|flan|tart)|strawberry.*cake|lemon.*bar|banana.*bread/i;
  return dessertTerms.test(input);
}

/**
 * Detect explicit savory protein or cooking markers.
 * These override flavor-language dessert detection — a dish described as "sweet, sticky,
 * tropical" containing "chicken" is savory, not dessert.
 */
function isClearlySavory(input: string): boolean {
  return /\b(chicken|beef|pork|fish|salmon|shrimp|steak|lamb|turkey|duck|venison|bison|tuna|cod|tilapia|halibut|crab|lobster|clam|mussel|scallop|grilled|bbq|barbecue|roasted|braised|saut[eé]ed|stir.?fry|poached|broiled|smoked|carnitas|pulled pork|short rib|chicken breast|chicken thigh|chicken wing|bone.?in|boneless)\b/i.test(input);
}

/** Infer dominant category from craving text */
function inferCravingCategory(input: string, mealType: string): string {
  // Savory protein/cooking markers take priority — prevents "sweet", "pineapple", or "tropical"
  // flavor language from misclassifying a savory dish (e.g. Huli Huli Chicken) as dessert
  if (isClearlySavory(input)) return "meal";
  if (isCravingDessert(input)) return "dessert";
  if (/smoothie|juice|shake|latte|coffee|tea|drink|beverage|cocktail|mocktail/i.test(input)) return "beverage";
  if (/soup|salad|sandwich|wrap|bowl|pasta|rice|steak|chicken|fish|shrimp|burger|taco|burrito|pizza/i.test(input)) return "meal";
  if (/snack|bite|bar|chip|dip|hummus|cracker/i.test(input)) return "snack";
  return mealType;
}

/** Extract dish family keyword from craving (e.g. "cheesecake", "steak", "smoothie") */
function extractDishFamily(input: string): string {
  const words = input.toLowerCase().split(/\s+/);
  // Key dish-type nouns to lock onto
  const dishNouns = ['cheesecake','cake','pie','tart','brownie','cookie','pudding','mousse','parfait','smoothie','shake','bowl','soup','salad','sandwich','wrap','steak','burger','pasta','pizza','taco','burrito','curry','stir-fry','risotto','omelette','pancake','waffle','muffin','scone','crepe','ice cream','gelato','frozen yogurt','froyo'];
  for (const noun of dishNouns) {
    // Photo descriptions contain prose such as "a nutritious start to your
    // day". Substrings turned that taco request into a mandatory "tart",
    // rejecting every correctly generated taco. Match food words, not pieces
    // of unrelated words; retain the existing noun priority and plurals.
    if (new RegExp(`\\b${noun}(?:s|es)?\\b`, "i").test(input)) return noun;
  }
  // fallback: last meaningful word
  return words[words.length - 1] || input;
}

/** Server-side validation: check each option stays within category and diet */
function validateVarietyOption(opt: any, category: string, dishFamily: string, dietRestrictions: string[]): boolean {
  const nameAndDesc = `${opt.name || ''} ${opt.description || ''}`.toLowerCase();
  
  // Category drift check — dessert requests must not return savory mains
  if (category === "dessert") {
    const savoryTerms = /lettuce wrap|taco|steak|chicken breast|salmon|shrimp|burger|pasta salad|rice bowl|stir.?fry|carnitas|pulled pork|fish fillet|pork chop|beef|lamb chop/i;
    if (savoryTerms.test(nameAndDesc)) return false;
  }
  if (category === "beverage") {
    const nonBeverageTerms = /salad|sandwich|steak|pasta|taco|burger|rice bowl|stir.?fry/i;
    if (nonBeverageTerms.test(nameAndDesc)) return false;
  }
  
  // Dish family drift check — core dish type must appear in name or description
  const simpleDishFamily = dishFamily.replace(/-/g, ' ');
  if (dishFamily.length > 3 && !nameAndDesc.includes(simpleDishFamily)) {
    // Allow very close synonyms before rejecting
    const synonymMap: Record<string, string[]> = {
      // 'cashew cream' and 'cream cheese' removed — too broad; a cashew cheese spread or cream-cheese dip is NOT a cheesecake.
      // Only terms that unambiguously identify a cheesecake-format dessert are allowed.
      cheesecake: ['cheesecake', 'cheese cake', 'no-bake cheesecake', 'cheesecake parfait', 'cheesecake mousse', 'cheesecake bar', 'cheesecake cup'],
      smoothie: ['smoothie', 'shake', 'blend'],
      steak: ['steak', 'beef', 'sirloin', 'ribeye'],
      burger: ['burger', 'patty', 'smash'],
      'frozen yogurt': ['frozen yogurt', 'froyo', 'frozen yogurt bark', 'yogurt bark', 'yogurt parfait', 'frozen yogurt bowl'],
      froyo: ['froyo', 'frozen yogurt', 'yogurt'],
    };
    const synonyms = synonymMap[dishFamily] || [simpleDishFamily];
    const passes = synonyms.some(s => nameAndDesc.includes(s));
    if (!passes) return false;
  }
  
  // Diet compliance — vegan: no meat/dairy/egg keywords in name/desc
  const primaryDiet = getPrimaryDiet(dietRestrictions);
  if (primaryDiet === 'vegan') {
    const nonVeganTerms = /beef|chicken|pork|salmon|shrimp|tuna|lamb|bacon|turkey|milk|butter|cream cheese|heavy cream|egg(?!plant)|gelatin|whey/i;
    if (nonVeganTerms.test(nameAndDesc)) return false;
  }
  
  return true;
}

/**
 * Normalise a meal name for exclusion comparison.
 * Strips punctuation, collapses whitespace, and lowercases so that
 * "Herb-Roasted Chicken Thighs" and "Herb Roasted Chicken Thighs" are treated
 * as the same name (same meal re-served under minor title variation).
 *
 * @internal Exported for unit testing only.
 */
export function normalizeForExclusion(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')  // punctuation → space
    .replace(/\s+/g, ' ')           // collapse multiple spaces
    .trim();
}

/**
 * Filter variety options whose normalised name matches any excluded meal name.
 *
 * Safety guarantees:
 * - Non-string / null / empty entries in `excludeMeals` are silently ignored
 *   so a malformed client payload never causes a runtime crash.
 * - Comparison is normalised (see normalizeForExclusion) so minor punctuation
 *   or spacing differences ("Herb-Roasted …" vs "Herb Roasted …") are treated
 *   as the same meal.
 *
 * @internal Exported for unit testing only.
 */
export function filterExcludedMealNames(
  options: Array<{ name?: string; [key: string]: any }>,
  excludeMeals: string[]
): Array<{ name?: string; [key: string]: any }> {
  if (!excludeMeals || excludeMeals.length === 0) return options;
  // Validate each entry — only non-empty strings are considered
  const safeExcluded = excludeMeals.filter(
    (e): e is string => typeof e === 'string' && e.trim().length > 0
  );
  if (safeExcluded.length === 0) return options;
  const excludedNorm = safeExcluded.map(normalizeForExclusion);
  return options.filter(opt => {
    const optNorm = normalizeForExclusion(opt.name ?? '');
    return !excludedNorm.some(ex => optNorm === ex);
  });
}

// Exported for unit testing — do not use in application code outside this module
export const __varietyTestables = {
  validateVarietyOption, filterExcludedMealNames, normalizeForExclusion,
  extractDishFamily, inferCravingCategory, buildVarietyPrompt, buildRecipeVarietyPrompt, buildCuisineGroundingBlock,
  buildVarietyMeasurementPrompt,
};

// ── Kosher category intent detection ─────────────────────────────────────────
// Reads the user's craving text to determine which kosher category they are
// implicitly requesting, so the AI never auto-converts dairy to pareve when
// the user explicitly mentions butter, milk, cream, etc.

const DAIRY_INTENT_TERMS = [
  'milk', 'butter', 'cream', 'cheese', 'yogurt', 'dairy',
  'mozzarella', 'cheddar', 'parmesan', 'brie', 'camembert',
  'ricotta', 'sour cream', 'heavy cream', 'half and half',
  'whipped cream', 'ice cream', 'milchig', 'milchige', 'queso',
];

const MEAT_INTENT_TERMS = [
  'chicken', 'beef', 'lamb', 'turkey', 'veal', 'duck', 'goose',
  'brisket', 'steak', 'burger', 'meatball', 'liver', 'pastrami',
  'corned beef', 'schnitzel', 'flanken', 'ribs', 'fleishig',
  'ground beef', 'ground turkey', 'ground chicken',
];

/**
 * Detect which kosher category the craving implies.
 * Returns null when the user is not on a kosher diet.
 * Returns 'pareve' when no specific dairy/meat terms are found, OR when both
 * are present (meat-dairy mix is a conflict — safe fallback is pareve).
 */
function detectKosherCategoryIntent(
  restrictions: string[],
  craving: string,
): 'dairy' | 'meat' | 'pareve' | null {
  // getPrimaryDiet only covers strict diet modes (vegan/keto/paleo/etc) — not religious diets.
  // Check for kosher directly so "Kosher" (capital K from DB) is not missed.
  const normalizedRestrictions = (restrictions || []).map(r => r.trim().toLowerCase());
  const isKosher = normalizedRestrictions.includes('kosher') || normalizedRestrictions.includes('kosher-halal');
  if (!isKosher) return null;
  const lower = craving.toLowerCase();
  const hasDairy = DAIRY_INTENT_TERMS.some(t => lower.includes(t));
  const hasMeat = MEAT_INTENT_TERMS.some(t => lower.includes(t));
  if (hasDairy && !hasMeat) return 'dairy';
  if (hasMeat && !hasDairy) return 'meat';
  return 'pareve'; // conflict (both) or neutral (neither) → safe pareve
}

/**
 * Build a kosher category enforcement block to inject into the AI prompt.
 * This tells the AI exactly which category to generate and what's forbidden.
 */
function buildKosherCategoryBlock(category: 'dairy' | 'meat' | 'pareve'): string {
  if (category === 'dairy') {
    return [
      `KOSHER CATEGORY — DAIRY (Milchig):`,
      `The user explicitly requested dairy ingredients. Generate a DAIRY kosher dish.`,
      `✅ USE FREELY: milk, butter, cream, cream cheese, sour cream, yogurt, and all cheeses.`,
      `❌ FORBIDDEN: ALL meat and poultry — no chicken, beef, lamb, turkey, veal, or meat products of any kind.`,
      `⛔ DO NOT substitute dairy with non-dairy alternatives (no coconut milk, oat milk, cashew cream, vegan butter).`,
      `The dairy ingredients ARE the dish. Honor the user's explicit request and use them as written.`,
    ].join('\n');
  }
  if (category === 'meat') {
    return [
      `KOSHER CATEGORY — MEAT (Fleishig):`,
      `The user requested a meat-based dish. Generate a MEAT kosher dish.`,
      `✅ USE FREELY: chicken, beef, lamb, turkey, veal, and all kosher meats.`,
      `❌ FORBIDDEN: ALL dairy — no milk, butter, cream, cheese, yogurt, or any dairy products.`,
      `For richness and creaminess, use: olive oil, meat broths, reduced stock sauces, or vegetable-based foundations.`,
    ].join('\n');
  }
  return [
    `KOSHER CATEGORY — PAREVE:`,
    `Generate a PAREVE kosher dish (neither meat nor dairy).`,
    `✅ USE FREELY: fish, eggs, vegetables, fruits, grains, legumes, olive oil, vegetable broths.`,
    `❌ FORBIDDEN: ALL meat AND ALL dairy — absolutely no mixing of the two.`,
  ].join('\n');
}

/**
 * Detect if the previous generation attempt violated kosher meat/dairy separation
 * and return a targeted correction block to append to the retry prompt.
 * Returns undefined when no targeted correction is needed (non-kosher, non-meat, or no dairy found).
 */
function buildKosherViolationHint(
  rawOptions: any[],
  dietRestrictions: string[],
  kosherIntent: 'dairy' | 'meat' | 'pareve' | null,
): string | undefined {
  if (kosherIntent !== 'meat') return undefined;
  const normalized = (dietRestrictions || []).map(r => r.trim().toLowerCase());
  const isKosher = normalized.includes('kosher') || normalized.includes('kosher-halal');
  if (!isKosher) return undefined;

  const DAIRY_DETECTION = [
    'butter', 'ghee', 'cream', 'heavy cream', 'light cream', 'half-and-half', 'half and half',
    'cheese', 'feta', 'parmesan', 'mozzarella', 'cheddar', 'brie', 'goat cheese', 'ricotta',
    'milk', 'yogurt', 'sour cream', 'crème fraîche', 'creme fraiche', 'tzatziki',
  ];

  const hasDairy = rawOptions.some(opt => {
    const text = [
      opt.name || '',
      opt.description || '',
      ...(opt.ingredients || []).map((i: any) => i.name || ''),
    ].join(' ').toLowerCase();
    return DAIRY_DETECTION.some(t => text.includes(t));
  });

  if (!hasDairy) return undefined;

  return [
    `DIETARY VIOLATION FIX — URGENT CORRECTION:`,
    `Your previous response included dairy in a KOSHER MEAT dish (butter, cream, feta, cheese, or similar).`,
    `This is a strict kosher law violation (basar b'chalav). Correct this immediately.`,
    ``,
    `MANDATORY FOR THIS RETRY:`,
    `❌ ZERO dairy: no butter, ghee, cream, heavy cream, half-and-half, cheese, feta,`,
    `   parmesan, mozzarella, cheddar, goat cheese, ricotta, milk, yogurt, sour cream`,
    `✅ COOKING FAT: olive oil, avocado oil, grapeseed oil, or rendered meat drippings ONLY`,
    `✅ RICHNESS/CREAMINESS: use pureed vegetables, reduced meat stock, tahini, or hummus — never cream`,
    `✅ MEDITERRANEAN DISHES: replace feta entirely with olives, capers, lemon zest, or sun-dried tomatoes`,
    `✅ HERB SAUCES: chimichurri, salsa verde, lemon-herb vinaigrette — all dairy-free`,
    ``,
    `Generate 3 options that are 100% dairy-free. Check every ingredient before including it.`,
  ].join('\n');
}

/**
 * Detect ingredient-level conflicts in generated options and build a targeted
 * substitution correction for the retry prompt. Covers avoidances, allergies,
 * and dietary identity (e.g. vegan user receiving a meat dish).
 *
 * Returns undefined when no actionable conflicts are found.
 * This mirrors the kosher hint pattern — specific violation → targeted fix → dish identity locked.
 */
function buildIngredientConflictHint(
  rawOptions: any[],
  avoidances: string[],
  allergies: string[],
  dietRestrictions: string[],
  dishFamily: string,
): string | undefined {
  const conflicts: Array<{ ingredient: string; reason: string }> = [];

  // Build blocked terms: avoidances + allergies, min 3 chars to avoid false positives
  const blockedTerms = [
    ...avoidances.map(a => ({ term: a.toLowerCase().trim(), reason: 'avoidance list' })),
    ...allergies.map(a => ({ term: a.toLowerCase().trim(), reason: 'allergy' })),
  ].filter(b => b.term.length >= 3);

  // Dietary identity conflicts — vegan user receiving meat/dairy
  const primaryDiet = getPrimaryDiet(dietRestrictions);
  const dietConflictTerms: Array<{ term: string; reason: string }> = [];
  if (primaryDiet === 'vegan') {
    ['chicken', 'beef', 'pork', 'lamb', 'turkey', 'fish', 'salmon', 'shrimp', 'tuna',
     'milk', 'butter', 'cream', 'cheese', 'yogurt', 'egg'].forEach(t =>
      dietConflictTerms.push({ term: t, reason: 'vegan dietary identity' })
    );
  } else if (primaryDiet === 'vegetarian') {
    ['chicken', 'beef', 'pork', 'lamb', 'turkey', 'fish', 'salmon', 'shrimp', 'tuna'].forEach(t =>
      dietConflictTerms.push({ term: t, reason: 'vegetarian dietary identity' })
    );
  }

  const allBlocked = [...blockedTerms, ...dietConflictTerms];
  if (allBlocked.length === 0) return undefined;

  // Scan all raw options for blocked terms in name, description, and ingredient lists
  for (const opt of rawOptions) {
    const ingredientNames: string[] = (opt.ingredients || []).map((i: any) =>
      (i.name || i.item || '').toLowerCase()
    );
    const fullText = [opt.name || '', opt.description || '', ...ingredientNames]
      .join(' ')
      .toLowerCase();

    for (const { term, reason } of allBlocked) {
      if (fullText.includes(term) && !conflicts.some(c => c.ingredient === term)) {
        conflicts.push({ ingredient: term, reason });
      }
    }
  }

  if (conflicts.length === 0) return undefined;

  const conflictLines = conflicts.map(c => {
    const sub = getSafeSubstitute(c.ingredient);
    const subNote = sub !== 'a suitable alternative'
      ? `substitute with ${sub}`
      : `find the closest appropriate alternative that preserves the dish`;
    return `• "${c.ingredient}" (${c.reason}) → ${subNote}`;
  });

  const blockedList = conflicts.map(c => `"${c.ingredient}"`).join(', ');

  return [
    `INGREDIENT CONFLICT RESOLUTION — TARGETED SUBSTITUTION REQUIRED:`,
    `The previous response included ingredients that conflict with this user's dietary profile.`,
    ``,
    `Conflicts detected:`,
    ...conflictLines,
    ``,
    `MANDATORY FOR THIS RETRY:`,
    `❌ Do NOT include any of these ingredients in ANY form: ${blockedList}`,
    `✅ Substitute ONLY the conflicting ingredients — keep everything else unchanged`,
    `✅ PRESERVE DISH IDENTITY: All 3 options must remain recognizable as "${dishFamily}"`,
    `✅ Do NOT change the dish category, cuisine, or format — only swap the blocked ingredient(s)`,
    `✅ If an avoidance is a specific cut (e.g. "chicken thighs"), substitute with another cut of the same protein (e.g. chicken breast, chicken tenderloin)`,
    ``,
    `Generate 3 options that are clearly "${dishFamily}" with the conflicting ingredients substituted.`,
  ].join('\n');
}

/** Build the hierarchy-enforcing prompt for the variety engine */
function buildCuisineGroundingBlock(
  cuisine: string,
  createDishContract?: import("./createDish/dishContract").CreateDishContract,
): string {
  if (createDishContract) {
    return `\nCUISINE GUIDANCE — CREATE A DISH:
The user requested "${createDishContract.requestedDish}" with ${cuisine} cuisine.
Keep the named dish's defining ingredient and physical form. Adapt compatible seasonings, herbs, aromatics, sauces, dressings and preparation using genuine ${cuisine} ingredients where safe.
Do not replace the requested dish with a different ${cuisine} dish or claim an adaptation is a traditional dish when it is not.
All allergy, dietary, clinical, provider, and food safety constraints still apply.\n`;
  }
  return `\n🌍 CULTURAL GROUNDING — CUISINE OVERRIDE ACTIVE:
Cuisine: ${cuisine}

BEFORE GENERATING EACH OPTION, determine all four of the following:
1. EATING PATTERN — What do people in ${cuisine} cuisine actually eat at the requested meal time? Do NOT default to Western breakfast/lunch/dinner patterns (no scrambles, oatmeal, wraps, sandwiches). Identify the real-world eating pattern for this culture.
2. DISH FORMAT — What is the culturally appropriate dish structure? (e.g., rice bowl, soup, grilled plate, stir-fry, porridge, flatbread with sides) — must match how this cuisine is actually served.
3. CORE INGREDIENT SET — What proteins, starches, and vegetables are typical in ${cuisine} cuisine? Prefer culturally authentic ingredients; only substitute when required by dietary/allergy constraints.
4. FLAVOR SYSTEM — What defines the flavor architecture of this cuisine? Apply this flavor system — not a generic "exotic spice" approximation.

GENERATION RULES:
- Build each option ONLY from the cultural framework above
- Do NOT take a Western meal template and add cultural elements on top
- Prefer culturally authentic proteins, starches, and vegetables
- If constraints require substitution, find the nearest culturally plausible compliant alternative — NEVER default to a Western substitute. Adapt the dish inside the cuisine: keep the flavor profile, adjust only the non-compliant components. Examples of correct adaptation: Vietnamese diabetic vegan → Gỏi Chay (tofu/herb salad with fish sauce substitute + lime) instead of pho; Ethiopian diabetic → smaller injera portion with extra Misir Wat and Gomen; Japanese diabetic → half-portion rice with extra protein and seaweed. The output must still feel like the cuisine to someone who grew up eating it.

REJECTION RULE: If any option resembles a Western template (scramble, wrap, sandwich, yogurt bowl, quinoa bowl, oatmeal) with minor cultural additions — DISCARD it and rebuild from the cultural framework.

STRUCTURAL ENFORCEMENT RULE: The dish format for each option MUST match a real, commonly consumed meal structure within ${cuisine} cuisine at the requested meal time. Do NOT assume a format common in nearby cuisines is automatically correct for ${cuisine}. Ask: do people in ${cuisine} actually eat this dish format at this meal time? If the answer is no or uncertain — REJECT the format and rebuild using a structure that is genuinely typical for ${cuisine} at this meal time.

FORMAT AUTHENTICITY RULE: Do NOT default to globally generic formats such as "salad", "bowl", "wrap", or "balanced plate" unless those formats are clearly and commonly part of ${cuisine} cuisine specifically. These are universal AI fallbacks — they signal the AI is unsure and reached for a safe container instead of thinking culturally. If the format is globally common but not culturally specific to ${cuisine}, treat it as invalid and rebuild using a format distinctly found in ${cuisine} food traditions.

INGREDIENT AUTHENTICITY RULE: Avoid generic "healthy" vegetables (broccoli, red bell pepper, kale, spinach, zucchini) UNLESS they are commonly used in ${cuisine} cuisine. These ingredients signal a generic health-food default. Prefer vegetables, herbs, proteins, and starches genuinely found in ${cuisine} home cooking. When in doubt, choose the more culturally specific ingredient.

FLAVOR COMPLETENESS RULE: Ensure the core flavor components of ${cuisine} cuisine are present in the meal. Do NOT strip out foundational condiments, sauces, or seasoning agents in an attempt to "clean up" a dish — these are the flavor identity of the cuisine. Examples of non-negotiable flavor elements that MUST be included when the dish calls for them: Vietnamese dishes require fish sauce and citrus (lime); Japanese dishes require dashi, soy sauce, or mirin as appropriate; Ethiopian dishes require berbere and/or niter kibbeh; Cambodian dishes require fish sauce, lemongrass, and galangal; Mexican dishes require chiles and lime. If the dish you are generating traditionally includes these elements, they MUST appear in the ingredients — omitting them produces an inauthentic, flavorless version of the dish.

DISH CONTEXT RULE: If referencing a known or named cultural dish (e.g., Amok, Pho, Injera, Rendang, Bobotie, Mole, etc.), that dish MUST be used in the correct cultural context — the meal type must match how that dish is typically consumed in ${cuisine} culture. Do NOT borrow a real cultural dish name and apply it to a different meal time or format (e.g., Amok is a Cambodian lunch/dinner dish, NOT a breakfast preparation). If a named dish does not genuinely fit the requested meal time, DO NOT use it — generate a different culturally appropriate meal instead.

DISH COMPOSITION RULE: If a known or named cultural dish is being generated, preserve its traditional composition exactly. Do NOT modify core ingredients or add new primary components to satisfy fitness or nutritional goals (e.g., adding chicken breast to Firfir, adding quinoa to a traditional stew, adding lean protein to a dish that does not traditionally contain it). Nutritional goals MUST be achieved through portioning or the dish's existing ingredients only — NOT by altering the dish's fundamental identity. The dish must remain what it is, not what the AI decides it should be. Additionally, preserve the traditional protein type, cut, and preparation method exactly — this is a hard requirement, not a suggestion. Do NOT substitute bone-in cuts with boneless, do NOT swap traditional cuts for "lean" alternatives (e.g., chicken breast in place of bone-in thighs/drumsticks in Doro Wat), do NOT replace fatty or skin-on cuts with trimmed versions. The protein cut is part of the dish's cultural identity. If the dish traditionally uses bone-in chicken, you MUST use bone-in chicken — fitness goals do not override this.

STRICT DISH EXECUTION RULE: When a known cultural dish is being generated (e.g., Firfir, Doro Wat, Pho, Rendang, Injera-based dish), generate it exactly as it is traditionally prepared. Do NOT modify it, reinterpret it, "enhance" it, or create a variation of it. Do NOT add new primary ingredients, create a wrap version, bowl version, or "twist." If the output deviates from the traditional form in any way — REJECT it and rebuild the dish exactly as it is known. Creativity is NOT permitted when executing a named traditional dish. Do NOT describe known cultural dishes using modern nutrition language — words like "healthy", "balanced", "nutritious", "light", "clean", or "twist" are BANNED when describing a named traditional dish. Present the dish as it is traditionally understood, not as a nutrition-app product. Do NOT assign Western meal-time labels (breakfast, lunch, dinner) to a dish unless that label is culturally accurate for how the dish is actually eaten in its cuisine of origin. Many traditional dishes are not meal-time-specific — do not force them into a Western eating structure.

CUISINE BOUNDARY RULE: All ingredients, dishes, and preparations must originate from or be commonly used within ${cuisine} cuisine. Do NOT combine elements from different cuisines (e.g., Egyptian ful medames with Ethiopian injera, Japanese miso with Indian roti). Do NOT introduce globally common dishes unless they are also genuinely part of ${cuisine} cuisine specifically. If any component does not belong to the selected cuisine — REJECT and rebuild using only ingredients and preparations authentic to ${cuisine}.

DISH IDENTITY PRESERVATION RULE (highest priority — overrides all cuisine rules above):
If the user has explicitly requested a named dish format (e.g., cheesecake, tacos, pizza, sushi, soup, burger, pasta, stir-fry, curry, smoothie, milkshake), PRESERVE that dish format without exception.
Cultural grounding adapts the ingredients, flavors, spices, and techniques WITHIN that dish — it does NOT replace the dish with a different category or format.
- A cheesecake request → produce cheesecake variations (perhaps using ricotta, labne, goat cheese, or local dairy — but still cheesecake in structure: creamy filling on a crust or as a mousse)
- A taco request → produce tacos, not rice bowls or flatbreads
- A smoothie request → produce smoothies, not salads or grain bowls
The dish identity is set by the user's request. Cuisine preference is the lens through which the dish is interpreted — NOT permission to replace the dish with something else.
If a named dish format is genuinely incompatible with the cuisine AND with the user's dietary constraints, adapt the closest culturally equivalent dessert/snack/meal within the same dish category rather than switching to an unrelated format.

SERVING CONTEXT RULE: Meals must reflect how they are traditionally served and consumed in ${cuisine} cuisine. If a dish is typically served with a specific base or delivery medium, that element MUST be included — Doro Wat requires injera, sushi requires rice, tacos require tortillas. Do NOT reinterpret meals as generic "main + sides" if the cuisine does not follow that plating structure. Prefer authentic serving formats: shared platters, layered dishes, wrapped preparations, or communal formats as appropriate. If the serving structure is incomplete or wrong, reject and rebuild.

DISH NAMING COMMITMENT RULE: When the generated meal clearly corresponds to a known or widely recognized dish within ${cuisine} cuisine, use the authentic dish name. Optionally include a short English descriptor in parentheses if helpful (e.g., "Gỏi Gà (Vietnamese Chicken Salad)", "Doro Wat (Ethiopian Chicken Stew) with Injera"). Do NOT default to generic descriptive names like "Herb Salad", "Flatbread Plate", or "Fish Rice Meal" when a specific dish identity is apparent. Commit to the real name. NEVER use hedging qualifiers such as "inspired", "style", "influenced", or "based" (e.g., "Ethiopian-Inspired Stew" is WRONG — if it is Doro Wat, name it Doro Wat).

ALL 3 options must be authentically ${cuisine} preparations, with culturally correct formats, ingredients, AND flavor systems.\n`;
}

const VARIETY_EMPTY_FAILURE_KIND_SYMBOL = Symbol("varietyEmptyFailureKind");

const TECHNICAL_FORMAT_REJECTION_KEYS = new Set([
  "generated_measurements_invalid",
  "individual_serving_quantities_implausible",
  "ingredient_specification_incomplete",
  "recipe_preparation_inconsistent",
  "multi_hub_nutrition_missing",
  "multi_hub_nutrition_inconsistent",
]);

/** Tells a repair attempt how to satisfy a refused food rule. The rule is unchanged. */
function protocolRepairInstruction(violation: { term: string; category?: string; reason?: string }): string {
  const term = violation.term;
  const fix = String(violation.category).startsWith("allergy")
    ? `Leave "${term}" and every form of it out of the ingredients and directions.`
    : violation.category === "whole-food-standard"
    ? `No ingredient line may name "${term}": make that component from permitted whole ingredients, list each by its own name, and write "${term}-style" in the directions.`
    : `Never write "${term}" by itself in the name, ingredients or directions. A permitted version must be ` +
      `qualified every time it appears (for example "plant-based cheese" or "turkey pepperoni-style").`;
  return `Do not use "${term}": ${violation.reason ?? ""} ${fix} Keep the requested dish.`;
}

function isPureTechnicalFormatRejection(rejections: Record<string, number>): boolean {
  const keys = Object.keys(rejections);
  if (keys.length === 0) return false;
  return keys.every(
    (key) => TECHNICAL_FORMAT_REJECTION_KEYS.has(key) || key.startsWith("spec:"),
  );
}

/** Only measurement, specification or nutrition-figure problems; no food-rule conflict. */
function isRepairableRejection(rejections: Record<string, number>): boolean {
  const keys = Object.keys(rejections);
  return keys.length > 0 && keys.every(key => key === "nutrition_inconsistent" ||
    TECHNICAL_FORMAT_REJECTION_KEYS.has(key) || key.startsWith("spec:"));
}

/**
 * Inspects an empty array returned by generateCravingMealOptions() to distinguish
 * pure AI output-formatting/specification failures from genuine dietary or clinical
 * constraint conflicts without changing the return type for any caller.
 */
export function getVarietyEmptyFailureKind(
  options: readonly unknown[] | null | undefined,
): "generation_format_error" | "nutrition_unreconciled" | null {
  if (!options || !Array.isArray(options) || options.length > 0) return null;
  const kind = (options as any)[VARIETY_EMPTY_FAILURE_KIND_SYMBOL];
  return kind === "generation_format_error" || kind === "nutrition_unreconciled" ? kind : null;
}

/** Creator-specific contract; do not change other generators' measurement rules. */
function buildVarietyMeasurementPrompt(system: MeasurementSystem): string {
  const shared = getMeasurementPromptBlock(system)
    .replace(/- Eggs[^\n]*/g,
      '- Fresh eggs may use "each" ONLY with an explicit size in the name (for example "large eggs" or "large egg whites").')
    .replace(/"name": "eggs"/g, '"name": "large eggs"')
    .replace("- Scale output for the requested servings exactly",
      "- Output ingredients and nutrition for exactly ONE individual serving; the server scales the requested recipe yield.");
  return `${shared}

CREATOR INGREDIENT CONTRACT — applies to EVERY option and every retry:
- ALL ingredient quantities AND nutrition describe exactly ONE customary individual serving, not a whole batch. For muffins, do not list a dozen-muffin batch and report one muffin's nutrition. The server alone multiplies ingredients and nutrition for the selected number of people.
- Supply a positive numeric quantity and a supported unit for EVERY ingredient, including salt, spices and toppings. Never use "to taste", pinch, dash, handful, serving, piece, or unit.
- "each" is ONLY for fresh eggs with their size explicitly included in the ingredient NAME, including egg whites/yolks. Do not omit the size or hide it only in preparation notes. Alternatively use a supported mass or volume for eggs.
- Tortillas, bread slices, fruit and other non-egg foods need measured mass or volume in the selected measurement system, NOT "each", count, or pieces. Preserve their real identity; do not rename an ingredient to evade validation.
- Explicitly state the preparation form of staple ingredients in the ingredient name or notes matching how the recipe measures them: dry vs. cooked for pasta, spaghetti, noodles, rice, grains, oats, beans, and lentils; raw vs. cooked weight basis for meat, poultry, and fish (for example, "raw boneless skinless chicken breast" when weighed before cooking, or "cooked shredded chicken breast" when using pre-cooked meat — never blindly label pre-cooked meat as raw); and lean/fat percentage or fat level for ground meat and dairy (for example, "dry spaghetti", "93% lean raw ground beef", "full-fat cream cheese").
- Include complete, explicit finite non-negative numeric nutrition values for EVERY option ("calories", "protein", "carbs", "starchyCarbs", "fibrousCarbs", "fat") faithfully computed for that single serving, with "carbs" equal to "starchyCarbs" + "fibrousCarbs". Never omit, null, or leave non-numeric placeholders.
- Measurement-only examples, not mandatory ingredients: ${system === "metric"
    ? '{"name":"low-carb tortilla","quantity":"28","unit":"g"}'
    : '{"name":"low-carb tortilla","quantity":"1","unit":"oz"}'}; {"name":"large eggs","quantity":"1","unit":"each"}. Never output {"name":"tortilla","quantity":"1","unit":"each"} or {"name":"eggs","quantity":"1","unit":"each"}.
- Use quantity OR amount consistently. If both appear, they must describe the same numeric quantity.
- Keep ingredient ratios, cooking instructions, and nutrition consistent for that one serving. Preserve the requested dish, any signature cooking techniques, and every allergy, dietary and clinical protection. Do not invent a conversion for an unknown source quantity.
- Protein/supplement powders retain their scoop exception above.`;
}

function buildVarietyPrompt(
  cravingInput: string,
  validMealType: string,
  category: string,
  dishFamily: string,
  dietBlock: string,
  dietRestrictions: string[],
  excludeClause: string,
  allergyBlock: string = '',
  strictMode: boolean = false,
  avoidanceBlock: string = '',
  cuisineGroundingBlock: string = '',
  measurementSystem: MeasurementSystem = 'imperial',
  createDishContract?: import("./createDish/dishContract").CreateDishContract,
  cravingSelection?: CravingSelection,
): string {
  const hasHardCreateDishIntent = cravingInput.includes(
    "[CREATE A DISH — HARD CULINARY INTENT]",
  );
  const primaryDiet = getPrimaryDiet(dietRestrictions);
  const dietLine = primaryDiet
    ? `USER DIET: ${primaryDiet.toUpperCase()} — ALL 3 options must comply fully. Zero exceptions.`
    : `USER DIET: None set — generate standard (non-vegan, non-restricted) food.`;

  // Dish-format words that need the same hard-lock treatment as "dessert".
  // When a user asks for "soup", they must get soup — not a balanced plate of chicken + rice + veg.
  const FORMAT_LOCK_DISHES: Record<string, string> = {
    soup:       'ALL 3 options MUST be soups. Every option must have a broth, stock, bisque, chowder, or purée as its primary base. Do NOT generate rice plates, salads, grilled proteins, stir-fries, or any non-soup format.',
    salad:      'ALL 3 options MUST be salads. Every option must be built on a leafy green or grain base with tossed toppings and dressing. Do NOT generate soups, wraps, grilled plates, or non-salad formats.',
    sandwich:   'ALL 3 options MUST be sandwiches. Every option must be served between two slices of bread, in a roll, hoagie, sub, or bun. Do NOT generate salads, bowls, soups, or non-sandwich formats.',
    wrap:       'ALL 3 options MUST be wraps. Every option must be enclosed in a tortilla, flatbread, lavash, or collard leaf. Do NOT generate sandwiches, bowls, plates, or non-wrap formats.',
    bowl:       'ALL 3 options MUST be bowls. Every option must be a grain bowl, noodle bowl, or protein bowl with a base, toppings, and sauce. Do NOT generate soups, sandwiches, or non-bowl formats.',
    pasta:      'ALL 3 options MUST be pasta dishes. Every option must feature pasta as the main component. Do NOT generate rice dishes, grain bowls, soups, or non-pasta formats.',
    'stir-fry': 'ALL 3 options MUST be stir-fries. Every option must be wok-cooked or pan-tossed at high heat with a sauce. Do NOT generate soups, baked dishes, salads, or non-stir-fry formats.',
    curry:      'ALL 3 options MUST be curries. Every option must have a spiced sauce or gravy as the base. Do NOT generate stir-fries, dry-rub plates, soups, or non-curry formats.',
    risotto:    'ALL 3 options MUST be risottos. Every option must use Arborio or similar short-grain rice cooked into a creamy texture. Do NOT generate pasta, pilaf, or non-risotto formats.',
    taco:       'ALL 3 options MUST be tacos. Every option must be served in tortillas (corn or flour). Do NOT generate burritos, bowls, wraps without tortillas, or non-taco formats.',
    burrito:    'ALL 3 options MUST be burritos. Every option must be a large stuffed flour tortilla, fully wrapped. Do NOT generate tacos, bowls, or non-burrito formats.',
    pizza:      'ALL 3 options MUST be pizzas. Every option must feature a dough base with sauce and toppings. Do NOT generate flatbreads without sauce, grain bowls, or non-pizza formats.',
    burger:     'ALL 3 options MUST be burgers. Every option must be a patty served in a bun. Do NOT generate sandwiches without patties, wraps, salads, or non-burger formats.',
    omelette:   'ALL 3 options MUST be omelettes. Every option must be egg-based, folded or rolled around a filling. Do NOT generate scrambles, frittatas, or non-omelette formats.',
  };

  const formatLockText = createDishContract?.namedFamily === "salad"
    ? `ALL 3 options MUST be recognizable variations of "${createDishContract.requestedDish}". Preserve the named salad's defining core and composed salad format; do NOT require a leafy-green or grain base solely because the broad family is salad.`
    : createDishContract?.leafVessel
      ? `ALL 3 options MUST be lettuce wraps: use actual lettuce leaves as the vessel enclosing the filling, not a tortilla with lettuce garnish.`
      : FORMAT_LOCK_DISHES[dishFamily];
  const dessertNote = cravingSelection
    ? `\n${buildCravingSelectionPrompt(cravingSelection)}`
    : category === "dessert"
    ? `\nCATEGORY LOCK: This is a DESSERT request. ALL 3 options must be desserts. Never generate savory meals, wraps, salads, or non-dessert items.`
    : category === "beverage"
    ? `\nCATEGORY LOCK: This is a BEVERAGE request. ALL 3 options must be drinks. Never generate solid food.`
    : formatLockText
    ? `\nCATEGORY LOCK — DISH FORMAT ENFORCED: ${formatLockText}`
    : `\nCATEGORY LOCK: This is a ${category.toUpperCase()} request. Stay within this food category.`;

  return `You are a precision chef AI. Your ONLY job is to generate 3 ${cravingSelection ? "meaningfully distinct dishes satisfying the selected culinary intent" : "distinct variations of the same dish type"}.
${allergyBlock ? allergyBlock + '\n' : ''}${avoidanceBlock ? avoidanceBlock + '\n' : ''}${cuisineGroundingBlock}
═══════════════════════════════════════
HIERARCHY (follow in this EXACT order):
═══════════════════════════════════════
1. DIET COMPLIANCE (non-negotiable)
   ${dietLine}
   ${dietBlock ? dietBlock : ''}

2. CATEGORY LOCK (non-negotiable)${dessertNote}

3. DISH FAMILY LOCK (non-negotiable)
   The user asked for: "${cravingInput}"
   Treat that request as the food to satisfy, not as inspiration for a different balanced meal.
    ${cravingSelection
      ? `Preserve ${cravingSelection.explicitCraving ? `the explicit food "${cravingSelection.explicitCraving}" and compatible category intent` : "the selected category's food experience, with different suitable dish forms/preparations"}. Neither diet nor cuisine permits substituting unrelated generic meals. Protein-only swaps do NOT count as distinct options.`
      : `Core dish to stay within: "${createDishContract?.requestedDish ?? dishFamily}" (broad family: "${dishFamily}")
    ALL 3 options must be variations of "${dishFamily}"${hasHardCreateDishIntent ? " while preserving every fixed Create a Dish form/cut, texture, and flavor requirement" : " — different preparations, textures, flavors, or proteins"}.`}
   Example: "soup" → Chicken Noodle Soup, Lentil Tomato Soup, Creamy Broccoli Soup.
   Example: "cheesecake" → Classic Baked Cheesecake, No-Bake Cheesecake, Cheesecake Parfait.
   NEVER drift to a completely different dish type. A rice plate is not a soup. A grilled protein is not a salad.

4. VARIATION (apply last, within constraints above)
   Each option must differ meaningfully:
   ${hasHardCreateDishIntent
     ? "- Vary only unconstrained side pairings, vegetables, garnishes, plating, and other dimensions not fixed by the Create a Dish intent."
     : "- Different preparation method, texture or format, and flavor accent."}
   ${hasHardCreateDishIntent
     ? "- Never vary away from a selected form/cut, texture, or flavor."
     : "- Use genuinely distinct preparations rather than minor wording changes."}
   NO minor wording changes — make each option genuinely distinct.

5. CUSTOMARY INDIVIDUAL SERVING
   Each option represents one reasonable, customary individual serving of the requested food or dish.
   Preserve real-world recipe ratios and serving forms. Do not make the food artificially small merely because it is a craving.
   Do not add unrelated sides or convert a substantial craving into a generic balanced meal unless those components were explicitly requested.
   Existing allergy, dietary, clinical, GLP-1, remaining-nutrition, and starch requirements remain authoritative.

${excludeClause}

═══════════════════════════════════════
OUTPUT FORMAT — ONLY valid JSON, no markdown:
The instructions field MUST be an array of ordered strings; each element is one cooking action, not a numbered paragraph.
═══════════════════════════════════════
{
  "options": [
    {
      "name": "Specific variation name",
      "description": "Appetizing 1-2 sentence description matching the dish and diet",
      "ingredients": [
        {"name": "raw boneless skinless chicken breast", "quantity": "5", "unit": "oz", "notes": ""},
        {"name": "dry penne pasta", "quantity": "2", "unit": "oz", "notes": ""}
      ],
      "instructions": ["Prepare the ingredients.", "Cook and finish the dish."],
      "calories": 400,
      "protein": 35,
      "carbs": 35,
      "starchyCarbs": 30,
      "fibrousCarbs": 5,
      "fat": 12,
      "cookingTime": "20 minutes",
      "evidence": {
        "cuisine": "The cuisine this finished recipe actually expresses, or null",
        "cuisineIntensity": "subtle, balanced, authentic, or null",
        "heat": "none, mild, medium, hot, very-hot, or null",
        "seasoningIntensity": "light, balanced, strong, or null",
        "broadFlavor": "The dominant finished flavor, or null",
        "flavorStyle": "The finished flavor style, or null",
        "dishIdentityPreserved": true
      }
    },
    {},
    {}
  ]
}

${buildVarietyMeasurementPrompt(measurementSystem)}
MEAL TYPE context: ${validMealType}
 EVIDENCE RULE: Report only what the finished recipe actually demonstrates. Never copy a requested cuisine or flavor into evidence unless the ingredients, preparation, and resulting dish support it. Use null when unsupported.
${strictMode ? `\n${buildStrictModeBlock(cravingInput)}` : ""}`;
}

/** Recipe Mode prompt — culinary-ratio-first, not macro-first */
function buildRecipeVarietyPrompt(
  cravingInput: string,
  validMealType: string,
  dishFamily: string,
  dietBlock: string,
  dietRestrictions: string[],
  excludeClause: string,
  allergyBlock: string = '',
  strictMode: boolean = false,
  avoidanceBlock: string = '',
  cuisineGroundingBlock: string = '',
  measurementSystem: MeasurementSystem = 'imperial',
  createDishContract?: import("./createDish/dishContract").CreateDishContract,
): string {
  const hasHardCreateDishIntent = cravingInput.includes(
    "[CREATE A DISH — HARD CULINARY INTENT]",
  );
  const primaryDiet = getPrimaryDiet(dietRestrictions);
  const dietLine = primaryDiet
    ? `DIET: ${primaryDiet.toUpperCase()} — ALL 3 options must comply. Zero exceptions.`
    : `DIET: None set.`;

  return `You are a professional chef generating real-world recipes. Think like a cook, NOT a nutrition calculator.
${allergyBlock ? '\n' + allergyBlock + '\n' : ''}${avoidanceBlock ? avoidanceBlock + '\n' : ''}${cuisineGroundingBlock}
═══════════════════════════════════════
RECIPE MODE — CULINARY-FIRST RULES:
═══════════════════════════════════════

PRIORITY 1 — CULINARY ACCURACY (non-negotiable):
  - Use REALISTIC ingredient ratios for this type of dish
  - Do NOT scale ingredients by macro targets
  - Eggs: most dishes use 2–4 eggs. Never exceed what a real recipe requires.
  - Flour/butter/sugar: follow standard baking/cooking proportions for the dish
  - Serving size must be realistic (a dinner roll is a roll, not a macro-portioned block)
  - Scale by RECIPE LOGIC, not nutrition math
  - One option represents one reasonable, customary individual serving of the requested food or dish
  - Do not make the food artificially small merely because it is a craving
  - Do not add unrelated sides or convert the request into a generic balanced meal unless those components were explicitly requested

PRIORITY 2 — ALLERGEN SAFETY & DIET (non-negotiable):
  ${dietLine}
  ${dietBlock ? dietBlock : ''}
PRIORITY 3 — DISH VARIETY:
  The user requested: "${cravingInput}"
  Treat that request as the food to satisfy, not as inspiration for a different dish.
  Core dish: "${createDishContract?.requestedDish ?? dishFamily}" (broad family: "${dishFamily}")
  ${hasHardCreateDishIntent
    ? "Generate 3 distinct variations while preserving every fixed Create a Dish form/cut, texture, and flavor requirement. Vary only unconstrained side pairings, vegetables, garnishes, plating, or other unselected dimensions."
    : `Generate 3 distinct variations using different:
  - Preparation methods (baked vs pan-fried vs stovetop)
  - Flavor profiles (classic vs herbed vs spiced)
  - Textures or formats`}

${excludeClause}

═══════════════════════════════════════
OUTPUT FORMAT — ONLY valid JSON, no markdown:
The instructions field MUST be an array of ordered strings; each element is one cooking action, not a numbered paragraph.
═══════════════════════════════════════
{
  "options": [
    {
      "name": "Specific recipe name",
      "description": "1-2 sentence appetizing description",
      "ingredients": [
        {"name": "dry rolled oats", "quantity": "0.5", "unit": "cup", "notes": ""},
        {"name": "raw boneless skinless chicken breast", "quantity": "4", "unit": "oz", "notes": ""}
      ],
      "instructions": ["Prepare the ingredients.", "Cook and finish the dish."],
      "calories": 350,
      "protein": 8,
      "carbs": 43,
      "starchyCarbs": 40,
      "fibrousCarbs": 3,
      "fat": 12,
       "cookingTime": "25 minutes",
       "evidence": {
         "cuisine": "The cuisine this finished recipe actually expresses, or null",
         "cuisineIntensity": "subtle, balanced, authentic, or null",
         "heat": "none, mild, medium, hot, very-hot, or null",
         "seasoningIntensity": "light, balanced, strong, or null",
         "broadFlavor": "The dominant finished flavor, or null",
         "flavorStyle": "The finished flavor style, or null",
         "dishIdentityPreserved": true
       }
    },
    {},
    {}
  ]
}

${buildVarietyMeasurementPrompt(measurementSystem)}
CRITICAL SANITY CHECK: Before outputting, verify your ingredient counts are physically realistic for ${cravingInput}. A dozen rolls does not require 5 dozen eggs.
MEAL TYPE context: ${validMealType}
 EVIDENCE RULE: Report only what the finished recipe actually demonstrates. Never copy a requested cuisine or flavor into evidence unless the ingredients, preparation, and resulting dish support it. Use null when unsupported.
${strictMode ? `\n${buildStrictModeBlock(cravingInput)}` : ""}`;
}

/** Parse raw AI content into options array */
function parseVarietyContent(content: string): any[] {
  let jsonStr = content;
  const jsonMatch = content.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (jsonMatch) jsonStr = jsonMatch[1];
  const parsed = JSON.parse(jsonStr.trim());
  return parsed.options || (Array.isArray(parsed) ? parsed : [parsed]);
}

/** Map a raw AI option object into a UnifiedMeal */
export function mapToUnifiedMeal(opt: any, idx: number, cravingInput: string, validMealType: string): UnifiedMeal {
  const starchyCarbs = opt.starchyCarbs ?? 0;
  const fibrousCarbs = opt.fibrousCarbs ?? 0;
  const totalCarbs = resolveAICarbsStrict(opt);
  const raw: UnifiedMeal = {
    id: `variety-ai-${Date.now()}-${idx}-${Math.random().toString(36).substr(2, 9)}`,
    name: opt.name || `${cravingInput} Option ${idx + 1}`,
    description: opt.description || `A delicious ${validMealType} inspired by ${cravingInput}`,
    ingredients: normalizeIngredients(opt.ingredients || [], true),
    instructions: parseGeneratedRecipeSteps(opt.instructions),
    calories: requireGeneratedMacro(opt.calories, opt.recipePreview === true),
    protein: requireGeneratedMacro(opt.protein, opt.recipePreview === true),
    carbs: totalCarbs,
    starchyCarbs,
    fibrousCarbs,
    fat: requireGeneratedMacro(opt.fat, opt.recipePreview === true),
    cookingTime: opt.cookingTime || '25 minutes',
    difficulty: 'Easy',
    imageUrl: '',
    medicalBadges: [],
    source: 'ai',
    evidence: normalizeGeneratedFoodIdentityEvidence(opt.evidence),
    nutritionVerification: opt.nutritionVerification,
    ...(opt.recipePreview ? { recipePreview: true } : {}),
  };
  return enforceCarbs(raw);
}

// ─── MAIN VARIETY ENGINE ────────────────────────────────────────────────────

export async function generateCravingMealOptions(
  cravingInput: string,
  mealType: string,
  userId?: string,
  dietaryRestrictionsOverride?: string[],
  excludeMeals?: string[],
  strictMode: boolean = false,
  generationMode: 'meal' | 'recipe' | 'auto' = 'auto',
  cuisineOverride?: string,
  glp1Targets?: ResolvedGLP1Targets,
  overriddenAllergens?: string[],
  /** Dish Adaptation Layer directive — when provided, its adaptationBlock is
   *  injected into every generation attempt so the model adapts the requested
   *  dish instead of replacing it. Built via getDishAdaptationDirective(). */
  dishDirective?: import("./dishAdaptation/types").DishAdaptationDirective | null,
  /** When true (Try 3 More / skipImages path), use gpt-4o-mini + fewer tokens
   *  for a faster response. Image URLs are already skipped by the caller; this
   *  trims the text-generation cost too. Quality is still adequate for variety
   *  cards since the initial capture already anchored the dish concept. */
  fastMode: boolean = false,
  humanFoodExecutionState?: import("./humanFoodContext/requestExecutionState").HumanFoodRequestExecutionState,
  overriddenAvoidances?: string[],
  overriddenDietaryIdentities?: string[],
  /** Clean request text used only for category/dish classification. Generation
   * still receives the fully augmented cravingInput with all safety directives. */
  classificationInput?: string,
  createDishContract?: import("./createDish/dishContract").CreateDishContract,
  /** Optional request-local deadline for Create a Dish replacement generation. */
  refillSignal?: AbortSignal,
  /** One request-frozen diabetes authority for glucose-aware creator flows. */
  diabetesAttempt?: DiabetesGenerationAttempt,
  /** Craving-only request authority, retained for every attempt and refill. */
  cravingSelection?: CravingSelection,
  /** Optional focused-completion controls used by single-concept Menu handoffs. */
  varietyOptions?: {
    singleOption?: boolean;
    preloadedEnvelope?: UserProtocolEnvelope;
    allowRecipePreview?: boolean;
  },
): Promise<UnifiedMeal[]> {
  const singleOption = varietyOptions?.singleOption === true;
  const validMealType = normalizeMealType(mealType);
  const cleanClassificationInput = resolveVarietyClassificationInput(
    cravingInput,
    classificationInput,
  );
  const classificationText = cravingSelection?.explicitCraving ?? cleanClassificationInput;
  const category = !classificationText && cravingSelection?.category === "sweet" ? "dessert"
    : !classificationText && cravingSelection?.category === "shakes-smoothies" ? "beverage"
    : inferCravingCategory(classificationText, validMealType);
  const dishFamily = cravingSelection && !classificationText ? "" : extractDishFamily(classificationText);
  console.log(`🎲 [VARIETY ENGINE] category=${category}; dish=${dishFamily}; classificationSource=${classificationInput ? "clean" : "generation"}`);

  // Fix B: Fetch dietary restrictions, allergies, AND health conditions from the user profile
  let dietRestrictions: string[] = [];
  let allergyBlock = '';
  let avoidanceBlock = '';
  let proceduralBlock = '';
  // Medical/specialty protocol block — BGL guidance, cardiac, thyroid, anti-inflammatory,
  // and all other conditionGuidanceBlocks. Populated from the protocol envelope below.
  let specialtyMedicalBlock = '';
  let varietyMultiHubBlock = '';
  let _varietyEffectiveEnvelope: UserProtocolEnvelope | null = null;
  let varietyMultiHub: ResolvedMultiHubCoupling = {
    primaryHubType: null,
    primaryCoupling: null,
    activeHubTypes: [],
    couplings: [],
    constraintIntersection: { blockedIngredients: [], advisoryNotes: [] },
    conflicts: [],
    combinedPromptFragment: null,
  };
  // Capture presentation once for this variety operation, including retries.
  // The full protocol block contains language, but this path deliberately
  // extracts only selected safety layers from it.
  let varietyLanguageInstruction = getLanguageInstruction(undefined);
  let varietySpecificationLanguage: 'en' | 'es' = resolveRequestLanguagePreference(undefined) === 'es' ? 'es' : 'en';
  let ingredientSpecificationBlock = buildIngredientSpecificationPromptBlock({
    sourceType: "generated_recipe",
    language: varietySpecificationLanguage,
  });
  // Oncology fields fetched from DB — declared outside try so they're in scope for the overlay check below
  let _varietySpecialtyCondition: string | null = null;
  let _varietySpecialtyConditions: string[] = [];
  let _varietyOncologyCtx: OncologySupportContext | null = null;
  let varietyMeasurementSystem: MeasurementSystem = "imperial";
  // Stored at outer scope so buildIngredientConflictHint() can access them in the retry block
  let _varietyAllergies: string[] = [];
  let _varietyAvoidances: string[] = [];

  if (userId) {
    try {
      const [u] = await db.select({
        dietaryRestrictions: users.dietaryRestrictions,
        allergies: users.allergies,
        healthConditions: users.healthConditions,
        dislikedFoods: users.dislikedFoods,
        avoidedFoods: users.avoidedFoods,
        specialtyCondition: users.specialtyCondition,
        specialtyConditions: users.specialtyConditions,
        oncologySupportContext: users.oncologySupportContext,
        measurementSystem: users.measurementSystem,
        countryCode: users.countryCode,
      }).from(users).where(eq(users.id, userId)).limit(1);

      dietRestrictions = (u?.dietaryRestrictions as string[]) || [];
      if (overriddenDietaryIdentities?.length) {
        const ignoredDiets = new Set(overriddenDietaryIdentities.map(value => value.trim().toLowerCase()));
        dietRestrictions = dietRestrictions.filter(value => !ignoredDiets.has(value.trim().toLowerCase()));
      }
      varietyMeasurementSystem = resolveMeasurementSystem(u?.measurementSystem, u?.countryCode);

      // Store oncology fields for the activation check below
      _varietySpecialtyCondition = u?.specialtyCondition ?? null;
      _varietySpecialtyConditions = (u?.specialtyConditions as string[]) || (_varietySpecialtyCondition ? [_varietySpecialtyCondition] : []);
      _varietyOncologyCtx = (u?.oncologySupportContext as OncologySupportContext | null) ?? null;

      const allergies: string[] = (u?.allergies as string[]) || [];
      _varietyAllergies = allergies;
      // Remove explicitly authorized override allergen from the block sent to OpenAI.
      // The override is request-scoped only — it does not modify the stored profile.
      const enforcedAllergies = overriddenAllergens?.length
        ? allergies.filter(a => !overriddenAllergens.some(oa =>
            a.toLowerCase().includes(oa.toLowerCase()) || oa.toLowerCase().includes(a.toLowerCase())
          ))
        : allergies;
      if (enforcedAllergies.length > 0) {
        allergyBlock = `\n🚨 ALLERGEN BLOCK — ABSOLUTE MEDICAL SAFETY REQUIREMENT:\nThis user has confirmed allergies to: ${enforcedAllergies.join(', ')}.\nDo NOT include these ingredients or any derivative/hidden form in ANY of the 3 options. This overrides all other instructions.`;
        console.log(`[VARIETY ENGINE] Allergy block active for user ${userId}: ${enforcedAllergies.length} items enforced` + (overriddenAllergens?.length ? ` (${overriddenAllergens.join(', ')} overridden by user consent)` : ''));
      } else if (allergies.length > 0 && overriddenAllergens?.length) {
        console.log(`[VARIETY ENGINE] All allergies overridden by user consent for user ${userId}: ${overriddenAllergens.join(', ')}`);
      }

      const healthConditions: string[] = (u?.healthConditions as string[]) || [];
      if (healthConditions.length > 0) {
        console.log(`[VARIETY ENGINE] Health conditions active for user ${userId}: ${healthConditions.length} items`);
      }

      // Merge dislikedFoods + avoidedFoods into a single avoidance list
      const rawAvoidances: string[] = [
        ...((u?.dislikedFoods as string[]) || []),
        ...((u?.avoidedFoods as string[]) || []),
      ].flatMap(value => value.split(",")).map(value => value.trim()).filter(Boolean);
      const normalizedOverrides = new Set(
        (overriddenAvoidances ?? []).map(value => value.trim().toLowerCase()),
      );
      const enforcedAvoidances = rawAvoidances.filter(
        value => !normalizedOverrides.has(value.toLowerCase()),
      );
      _varietyAvoidances = enforcedAvoidances;
      if (enforcedAvoidances.length > 0) {
        avoidanceBlock = buildVarietyAvoidanceBlock(enforcedAvoidances);
        console.log(`[VARIETY ENGINE] Avoidance block active for user ${userId}: ${enforcedAvoidances.length} items`);
      }
    } catch (err) {
      console.warn("[VARIETY ENGINE] Could not fetch user profile:", err);
    }

    // ── Protocol enforcement block (medical + specialty + procedural) ─────────
    // Load the full protocol envelope and extract:
    //   • medicalHardLimits — BGL guidance, cardiac, thyroid, anti-inflammatory,
    //     and every other specialty-condition block (conditionGuidanceBlocks).
    //     This is the layer the Create-with-Chef path includes but the variety
    //     engine previously omitted, causing specialty conditions to be silently
    //     ignored by Recipe Maker.
    //   • procedural — preparation, equipment, and forbidden-instruction rules.
    // Both are injected into every generation attempt so Recipe Maker is
    // governed by the same complete Nutrition Life Plan as all other builders.
    const envelope = varietyOptions?.preloadedEnvelope ?? await loadGenerationProtocolEnvelope(userId, diabetesAttempt);
    _varietyOncologyCtx = envelope.oncologySupportContext ?? null;
    varietyLanguageInstruction = getLanguageInstruction(envelope.preferredLanguage);
    varietySpecificationLanguage = resolveRequestLanguagePreference(envelope.preferredLanguage) === 'es' ? 'es' : 'en';
    varietyMultiHub = await resolveMultiHubCoupling({
      userId,
      mealType: validMealType,
      envelope,
      diabetesAttempt,
    });
    if (varietyMultiHub.combinedPromptFragment) {
      varietyMultiHubBlock = [
        varietyMultiHub.combinedPromptFragment.systemPrompt,
        varietyMultiHub.combinedPromptFragment.userPromptAddition,
      ].filter(Boolean).join("\n");
    }
    try {
        const effectiveEnvelope = overriddenDietaryIdentities?.length
          ? (() => {
              const ignoredDiets = new Set(overriddenDietaryIdentities.map(value => value.trim().toLowerCase()));
              const dietaryIdentity = envelope.dietaryIdentity.filter(
                value => !ignoredDiets.has(value.trim().toLowerCase()),
              );
              return {
                ...envelope,
                dietaryIdentity,
                procedural: deriveProcedureRules(dietaryIdentity),
              };
            })()
          : envelope;
        _varietyEffectiveEnvelope = effectiveEnvelope;
        const promptBlock = enforceBeforeGenerate(effectiveEnvelope, {
          userInput: cravingInput,
          generatorName: 'craving_creator',
          ingredientSpecification: { sourceType: 'generated_recipe' },
          actorId: userId,
        });
        ingredientSpecificationBlock = promptBlock.layers.ingredientSpecification ||
          buildIngredientSpecificationPromptBlock({
            sourceType: "generated_recipe",
            language: varietySpecificationLanguage,
          });
        if (promptBlock.layers.medicalHardLimits) {
          specialtyMedicalBlock = promptBlock.layers.medicalHardLimits;
          console.log(
            `[VARIETY ENGINE] Medical/specialty protocol active for user ${userId}` +
            (envelope.diabeticGlucoseState ? ` | BGL state: ${envelope.diabeticGlucoseState}` : '') +
            (envelope.conditionGuidanceBlocks?.length ? ` | ${envelope.conditionGuidanceBlocks.length} specialty condition(s)` : ''),
          );
        }
        if (promptBlock.layers.procedural) {
          proceduralBlock = promptBlock.layers.procedural;
          console.log(`[VARIETY ENGINE] Procedural enforcement active for user ${userId} (${effectiveEnvelope.dietaryIdentity.join(', ')})`);
        }
    } catch (err) {
      console.warn("[VARIETY ENGINE] Could not resolve protocol block:", err);
      throw new ProtocolContextUnavailableError();
    }
  }
  if (dietaryRestrictionsOverride && dietaryRestrictionsOverride.length > 0) {
    // REPLACEMENT semantics: the override is a builder-level diet selection that
    // REPLACES the profile diet for this one generation. A vegan profile + keto
    // override must generate keto — not a conflicting vegan+keto mix.
    // Hard restrictions (allergies, medical, specialty) are enforced separately
    // via the protocol envelope and are never affected by this replacement.
    dietRestrictions = [...dietaryRestrictionsOverride];
    console.log(`🔀 [VARIETY ENGINE] Diet override replaces profile diet — effective: [${dietRestrictions.join(", ")}]`);
  }
  let dietBlock = buildDietPromptBlock(dietRestrictions);
  // Kosher category intent: inject DAIRY/MEAT/PAREVE block so the AI
  // never auto-converts explicit dairy (butter, milk) to pareve/coconut milk.
  const varietyKosherIntent = detectKosherCategoryIntent(dietRestrictions, cravingInput);
  if (varietyKosherIntent) {
    dietBlock += (dietBlock ? '\n' : '') + buildKosherCategoryBlock(varietyKosherIntent);
    console.log(`🕍 [VARIETY ENGINE] Kosher category intent: ${varietyKosherIntent}`);
  }

  // ── Oncology overlay for variety engine ──────────────────────────────────
  // Activation: specialtyCondition === 'oncology-support' (self-selected) OR
  //             oncologySupportContext.enabled === true (physician-assigned) OR
  //             craving text explicitly mentions oncology/cancer protocol.
  // NOTE: dietRestrictions.includes('oncology-support') was the original check
  // but oncology is stored in specialtyCondition — NOT dietaryRestrictions — so
  // that check was structurally impossible and never activated. Fixed here.
  const _cravingMentionsOncology = /oncolog|cancer[\s\-]?support|cancer[\s\-]?protocol/i.test(cravingInput);
  console.log(`🧬 [VARIETY ENGINE] Oncology check — active: ${_varietySpecialtyConditions.includes('oncology-support')}, oncologyCtx.enabled: ${_varietyOncologyCtx?.enabled ?? null}, cravingTextMatch: ${_cravingMentionsOncology}`);
  const isVarietyOncology =
    _varietySpecialtyCondition === 'oncology-support' ||
    _varietySpecialtyConditions.includes('oncology-support') ||
    _varietyOncologyCtx?.enabled === true ||
    dietRestrictions.includes('oncology-support') ||
    _cravingMentionsOncology;

  if (isVarietyOncology) {
    const _oncologyTrigger = _varietyOncologyCtx?.enabled ? 'DB (physician)' : (_varietySpecialtyCondition === 'oncology-support' || _varietySpecialtyConditions.includes('oncology-support')) ? 'specialtyConditions' : dietRestrictions.includes('oncology-support') ? 'route-injection' : 'text intent';
    const oncologyVarietyOverlay = buildOncologySupportPrompt(
      _varietyOncologyCtx?.enabled
        ? _varietyOncologyCtx
        : {
            enabled: true,
            symptoms: [],
            emphasis: { highProteinNutrientDensity: true },
            source: "self",
            updatedBy: null,
            updatedAt: null,
          }
    ) + "\\nPreserve the explicitly requested permissible dish across all options. Optimize preparation, portions, and compatible accompaniments. Mandatory clinical restrictions remain authoritative.\\n";
    dietBlock += oncologyVarietyOverlay;
    console.log(`🧬 [VARIETY ENGINE] Oncology hard-block overlay injected (trigger: ${_oncologyTrigger})`);
  }

  // ── GLP-1 prompt constraint injection ────────────────────────────────────
  // When personalized targets are available, append a clinical constraint block
  // to dietBlock so EVERY variety-engine prompt carries the GLP-1 rules.
  // Placed after all other diet blocks so GLP-1 overrides rather than merges.
  if (glp1Targets) {
    const t = glp1Targets;
    // The resolver owns snack allocation. Prompts and validation consume the
    // same allowance without applying a second reduction or rounding it upward.
    const promptFatCeiling = getGLP1FatCeiling(t, validMealType === "snack");
    const glp1PromptBlock = [
      ``,
      `═══ GLP-1 MEDICATION PROTOCOL — HARD CONSTRAINTS (ALL OPTIONS) ═══`,
      `This user is on GLP-1 medication. All ${3} options MUST comply with these clinical rules.`,
      `Treatment phase: ${t.treatmentPhase ?? "active"}`,
      ``,
      `MACRO CEILINGS (per ${validMealType === "snack" ? "snack" : "meal"} — hard limits, not guidelines):`,
      `• Calories: ≤ ${validMealType === "snack" ? t.resolvedSnackCalories : t.resolvedMealCalories} kcal`,
      `• Fat: ≤ ${promptFatCeiling} g — evaluate actual quantities and per-serving composition, not creamy/buttery/crispy names`,
      `• Protein: ≥ ${t.targetProteinGrams} g  — lean protein MUST anchor every option`,
      ``,
      `Avoid fried or deep-fried preparation and any recipe that pushes fat > ${promptFatCeiling}g.`,
      `Pastry, butter, cream, and sugar are not universal exclusions. Consider portion size, added sugar, protein, and individual tolerability.`,
      `Keep a requested Napoleon/mille-feuille recognizable: layered pastry and filling, not an unrelated protein bowl.`,
      ``,
      `PORTION RULE: GLP-1 medications reduce appetite and slow gastric emptying.`,
      validMealType === "snack"
        ? `Keep this a small snack or dessert in its requested format, not a dinner plate with extra sides.`
        : `Keep portions small (1-1.5 cups total plate volume). Do NOT generate large, heavy plates.`,
      ``,
      `STARCH RULE: Starchy sides (rice, pasta, bread, potato) are OPTIONAL and must appear as`,
      `controlled portions (≤ ¼ cup / 2 oz). Non-starchy vegetables are PREFERRED as volume.`,
      ``,
      `CONCEPT TRANSFORMATION RULE (critical):`,
      `If the requested dish CANNOT naturally achieve ≥${t.targetProteinGrams}g protein and ≤${promptFatCeiling}g fat`,
      `in its traditional form (e.g. apple pie, cream pie, pasta carbonara, cheesecake),`,
      `you MUST adapt ingredients and portions while preserving the requested dish's recognizable format.`,
      `Preserve the FLAVOR PROFILE and DISH IDENTITY. Incorporate lean protein into the filling or other defining components.`,
      `Correct transformation examples:`,
      `  • "Apple Pie" → a small apple pie with a thin compliant crust and a lean protein-supporting filling`,
      `  • "Chocolate Cream Pie" → a small chocolate cream pie with a compliant crust and lean cocoa filling`,
      `  • "Pasta Carbonara" → "Zucchini Carbonara with Turkey & Egg White Sauce"`,
      `  • "Cheesecake" → "Lemon Protein Cheesecake Cups" (cottage cheese, protein powder, lemon zest)`,
      `Name the dish to reflect the transformation — never name it after the original if it isn't that dish.`,
      `═══════════════════════════════════════════════════════════════════`,
    ].join('\n');
    dietBlock += glp1PromptBlock;
    console.log(
      `💊 [VARIETY ENGINE] GLP-1 hard-constraint block injected ` +
      `[${t.resolvedMealCalories}kcal / ≥${t.targetProteinGrams}g prot / ≤${t.maximumToleratedFatGrams}g fat]`,
    );
  }

  const hasHardCreateDishIntent = cravingInput.includes(
    "[CREATE A DISH — HARD CULINARY INTENT]",
  );
  const excludeClause = excludeMeals && excludeMeals.length > 0
    ? hasHardCreateDishIntent
      ? `ANTI-REPETITION: Do NOT repeat these recently seen options: ${excludeMeals.join(", ")}. Preserve every fixed Create a Dish requirement and vary only unconstrained dimensions.`
      : `ANTI-REPETITION: Do NOT generate anything resembling these recently seen options — vary the primary ingredient, preparation, and concept: ${excludeMeals.join(", ")}`
    : "";

  const openai = getOpenAI();

  // Auto-routing: detect culinary-ratio-sensitive dishes automatically.
  // 'auto' (default) → check the dish name and pick the right engine.
  // 'recipe' → force culinary-ratio engine (for pro/debug use).
  // 'meal' → force nutrition-first engine.
  const isRecipeMode = generationMode === 'recipe'
    || (generationMode === 'auto' && isRecipeSensitiveDish(cravingSelection ? classificationText : cravingInput));
  if (isRecipeMode) {
    const trigger = generationMode === 'recipe' ? 'explicit' : 'auto-detected';
    console.log(`🍳 [RECIPE MODE] Using culinary-ratio prompt for "${cravingInput}" (${trigger})`);
  }

  proceduralBlock = [proceduralBlock, fromScratchComponentGuidance(classificationInput ?? cravingInput, [...dietRestrictions, ...(_varietyEffectiveEnvelope?.dietaryIdentity ?? [])])]
    .filter(Boolean).join('\n\n');

  const cuisineGroundingBlock = cuisineOverride && cuisineOverride.trim()
    ? buildCuisineGroundingBlock(cuisineOverride.trim(), createDishContract)
    : '';

  if (cuisineGroundingBlock) {
    console.log(`🌍 [VARIETY ENGINE] Cultural grounding active: ${cuisineOverride}`);
  }

  /** One attempt at calling AI and parsing result */
  let refillModelCalls = 0;
  let preparationIssues: string[] = [];
  /** Candidates that passed every other check but whose nutrition did not. */
  let nutritionOnlyFailures: any[] = [];
  let lastAttemptRejections: Record<string, number> = {};
  const attempt = async (stricterMode: boolean, violationHint?: string, accepted: any[] = []): Promise<any[]> => {
    if (refillSignal?.aborted) throw new Error("Create a Dish refill time budget exceeded");
    if (refillSignal && ++refillModelCalls > 1) {
      throw new Error("Create a Dish refill model-call budget exceeded");
    }
    const prompt = isRecipeMode
      ? buildRecipeVarietyPrompt(cravingInput, validMealType, dishFamily, dietBlock, dietRestrictions, excludeClause, allergyBlock, strictMode, avoidanceBlock, cuisineGroundingBlock, varietyMeasurementSystem, createDishContract)
      : buildVarietyPrompt(cravingInput, validMealType, category, dishFamily, dietBlock, dietRestrictions, excludeClause, allergyBlock, strictMode, avoidanceBlock, cuisineGroundingBlock, varietyMeasurementSystem, createDishContract, cravingSelection);
    const stricter = stricterMode
      ? cravingSelection
        ? "\n\nSECOND ATTEMPT — STRICT MODE: Honor the unchanged selected category, actual cooking method and meaningful variety; do not substitute unrelated dishes. Mandatory safety protections remain active."
        : `\n\nSECOND ATTEMPT — STRICT MODE: The previous response drifted from the dish family. You MUST generate 3 options that are clearly recognizable variations of "${dishFamily}". No exceptions.`
      : "";
    const hintAddendum = violationHint ? `\n\n${violationHint}` : "";
    const dedupedPreparationIssues = Array.from(new Set(preparationIssues)).slice(0, 8);
    const preparationCorrection = dedupedPreparationIssues.length
      ? `\n\nCorrect the previous ingredient-form/preparation/nutrition issues without changing the requested dish, its signature cooking techniques, or its protections:\n${dedupedPreparationIssues.join("\n")}`
      : "";
    // Dish Adaptation Layer: identity anchor + explicit guardrail adaptations
    // prepended so every attempt adapts the dish rather than replacing it.
    const dalBlock = dishDirective?.adaptationBlock ? dishDirective.adaptationBlock + '\n\n' : '';
    const contractBlock = createDishContract
      ? (await import("./createDish/dishContract")).buildCreateDishContractPrompt(createDishContract) + '\n\n'
      : '';
    const selectionBlock = cravingSelection ? buildCravingSelectionPrompt(cravingSelection) + '\n\n' : '';
    const measurementUnitsBlock =
      "\n\nMEASUREMENT, PREPARATION-STATE & NUTRITION REQUIREMENTS: Every ingredient MUST have a positive numeric quantity and an explicit measured unit " +
      "(oz, lb, g, kg, cup, tbsp, tsp, ml, l, fl oz; cloves for garlic or whole cloves; whole or sized counts for recognized fresh produce; pods for cardamom; sticks for cinnamon; leaves for bay leaves; sprigs for fresh herbs; " +
      'named-size "each" for eggs only). NEVER use "to taste", "pinch", "dash", "slice", "medium", or vague counts. ' +
      'Explicitly state dry vs. cooked for pasta, spaghetti, noodles, rice, grains, oats, beans, and lentils; raw vs. cooked weight basis for meat, poultry, and fish matching how the recipe measures them; and lean/fat level for ground meats and dairy. ' +
      'Every option MUST include finite non-negative numeric calories, protein, carbs, starchyCarbs, fibrousCarbs, and fat for one individual serving with carbs = starchyCarbs + fibrousCarbs (never omit or null).';
    const singleOptionBlock = singleOption
      ? "\n\n[SINGLE RECIPE MODE — OVERRIDE COUNT]\nReturn EXACTLY 1 complete recipe object inside the \"options\" array (options.length === 1), NOT 3 options. Put all detail into that single selected dish."
      : "";
    if (refillSignal?.aborted) throw new Error("Create a Dish refill time budget exceeded");
    const response = await openai.chat.completions.create({
      // fastMode (Try 3 More / skipImages path): use gpt-4o-mini — it's ~3x
      // faster and still produces solid variety-card suggestions. The initial
      // image-scan already anchored the dish concept, so full gpt-4o quality
      // isn't needed for subsequent swipes.
      model: fastMode ? "gpt-4o-mini" : "gpt-4o",
      messages: [{ role: "user", content: (varietyLanguageInstruction ? varietyLanguageInstruction + '\n\n' : '') + contractBlock + dalBlock + selectionBlock + (specialtyMedicalBlock ? specialtyMedicalBlock + '\n\n' : '') + (varietyMultiHubBlock ? varietyMultiHubBlock + '\n\n' : '') + (proceduralBlock ? proceduralBlock + '\n\n' : '') + (ingredientSpecificationBlock ? ingredientSpecificationBlock + '\n\n' : '') + prompt + stricter + hintAddendum + '\n\n' + RECIPE_PREPARATION_GUIDANCE + measurementUnitsBlock + preparationCorrection + singleOptionBlock }],
      temperature: stricterMode ? 0.6 : singleOption ? 0.55 : 0.85,
      // Three complete from-scratch recipes do not fit in the shorter card limit.
      max_tokens: singleOption ? 1300 : fastMode ? 1500 : isRecipeMode ? 5000 : 2500,
      response_format: { type: "json_object" },
    }, refillSignal ? { signal: refillSignal } : undefined);
    const content = response.choices[0]?.message?.content;
    if (!content) throw new Error("Empty AI response from variety engine");
    const parsed = parseVarietyContent(content);
    preparationIssues = [];
    const rejections: Record<string, number> = {};
    const prepared = parsed.filter(candidate => {
      if (candidate && Array.isArray(candidate.ingredients)) {
        candidate.ingredients = normalizeGeneratedIngredientRows(candidate.ingredients);
      }
      const measured = validateGeneratedIngredientMeasurements(candidate?.ingredients);
      const plausible = measured && checkIngredientSanity([candidate], 1, cravingInput);
      if (!measured || !plausible) {
        // Report every formatting problem at once so one repair can fix them all.
        preparationIssues.push(...validateIngredientSpecifications(
          (Array.isArray(candidate?.ingredients) ? candidate.ingredients : []).map((item: any) =>
            typeof item === "string" ? { name: item } : { ...item, name: item?.name || item?.item || "" }),
          { sourceType: "generated_recipe", language: varietySpecificationLanguage },
        ).map(finding => 'Ingredient "' + finding.ingredientName + '": ' + finding.repairHint));
        const reason = !measured ? "generated_measurements_invalid" : "individual_serving_quantities_implausible";
        rejections[reason] = (rejections[reason] ?? 0) + 1;
        preparationIssues.push(
          "Rebuild ingredient quantities AND nutrition for exactly ONE individual serving, not a full batch. " +
          "Use explicit positive quantities and supported mass/volume units for tortillas and other non-egg foods; " +
          'only fresh eggs with a named size (for example "large eggs") may use "each". ' +
          "Do not use to taste, pinch, dash, count or pieces. " +
          "Preserve the requested dish and all active dietary and clinical protections."
        );
        if (Array.isArray(candidate?.ingredients)) {
          candidate.ingredients.forEach((row: any, index: number) => {
            if (!validateGeneratedIngredientMeasurements([row])) {
              preparationIssues.push(
                `Ingredient row ${index + 1}, ${JSON.stringify(String(row?.name ?? "").slice(0, 80))}, ` +
                `failed with quantity ${JSON.stringify(String(row?.quantity ?? row?.amount ?? "").slice(0, 24))} ` +
                `and unit ${JSON.stringify(String(row?.unit ?? "").slice(0, 24))}. ` +
                'Regenerate a positive measured mass/volume in the chosen units; for fresh eggs counted as "each", explicitly name their size. ' +
                "Do not omit the ingredient or alter its identity to evade the check."
              );
            }
          });
        }
        return false;
      }
      const specificationFindings = validateIngredientSpecifications(
        candidate.ingredients.map((item: any) =>
          typeof item === "string"
            ? { name: item }
            : {
                name: item.name || item.item || "",
                quantity: item.quantity,
                amount: item.amount,
                unit: item.unit,
                notes: item.notes,
                preparationNote: item.preparationNote,
              }
        ),
        {
          sourceType: "generated_recipe",
          language: varietySpecificationLanguage,
        }
      );

      if (specificationFindings.length > 0) {
        rejections.ingredient_specification_incomplete =
          (rejections.ingredient_specification_incomplete ?? 0) + 1;
        for (const finding of specificationFindings) {
          const codeKey = `spec:${finding.code}`;
          rejections[codeKey] = (rejections[codeKey] ?? 0) + 1;
        }
        preparationIssues.push(
          ...specificationFindings.map(finding =>
            `Ingredient "${finding.ingredientName}": ${finding.repairHint} Put this specification directly in the ingredient's "name" or "notes" field.`
          )
        );
        return false;
      }

      const check = validateRecipePreparation(candidate, { strictIngredientForms: true });
      preparationIssues.push(...check.errors);
      if (!check.isValid) {
        rejections.recipe_preparation_inconsistent =
          (rejections.recipe_preparation_inconsistent ?? 0) + 1;
        return false;
      }

      // Independent per-option ProtocolEnvelope scan (bilingual allergens,
      // dietary identity, clinical safety, context-aware directions):
      if (_varietyEffectiveEnvelope) {
        const protocolScan = scanGeneratedOutput(
          {
            name: String(candidate?.name ?? ""),
            description: String(candidate?.description ?? ""),
            ingredients: Array.isArray(candidate?.ingredients) ? candidate.ingredients : [],
            instructions: Array.isArray(candidate?.instructions) ? candidate.instructions : [],
          },
          _varietyEffectiveEnvelope,
          {
            generatorName: "craving_variety_candidate",
            overriddenAllergens,
          },
        );
        if (!protocolScan.passed) {
          rejections.protocol_envelope_violation = (rejections.protocol_envelope_violation ?? 0) + 1;
          // Tell the repair what was refused so it can adapt the dish. The scan
          // itself is unchanged and runs again on the repaired recipe.
          for (const violation of (protocolScan.violations ?? []).slice(0, 3) as any[]) {
            preparationIssues.push(protocolRepairInstruction(violation));
          }
          return false;
        }
      }

      // Independent per-option multi-hub clinical enforcement for Create a Dish:
      // never accept an incompatible option merely to pad to 3 meal choices.
      if (varietyMultiHub.couplings.length > 0) {
        const requiresNumeric = varietyMultiHub.couplings.some(({ coupling }) => {
          const g = coupling.guardrails;
          return Boolean(
            g?.carbCeiling !== undefined ||
            g?.portionCap !== undefined ||
            g?.proteinFloor !== undefined ||
            g?.fatCeiling !== undefined,
          );
        });
        const calories = safeMacroValue(candidate?.calories) ?? safeMacroValue(candidate?.nutrition?.calories);
        const protein = safeMacroValue(candidate?.protein) ?? safeMacroValue(candidate?.nutrition?.protein);
        const fat = safeMacroValue(candidate?.fat) ?? safeMacroValue(candidate?.nutrition?.fat);
        const directCarbs = safeMacroValue(candidate?.carbs) ?? safeMacroValue(candidate?.nutrition?.carbs);
        const starchyCarbs = safeMacroValue(candidate?.starchyCarbs) ?? safeMacroValue(candidate?.nutrition?.starchyCarbs);
        const fibrousCarbs = safeMacroValue(candidate?.fibrousCarbs) ?? safeMacroValue(candidate?.nutrition?.fibrousCarbs);
        if (
          directCarbs !== null &&
          starchyCarbs !== null &&
          fibrousCarbs !== null &&
          Math.abs(directCarbs - (starchyCarbs + fibrousCarbs)) > 1
        ) {
          rejections.multi_hub_nutrition_inconsistent =
            (rejections.multi_hub_nutrition_inconsistent ?? 0) + 1;
          preparationIssues.push(
            `Option "${String(candidate?.name ?? "recipe").slice(0, 80)}" had inconsistent carbohydrates (carbs=${directCarbs} vs starchyCarbs=${starchyCarbs} + fibrousCarbs=${fibrousCarbs}). ` +
            "Ensure carbs equals starchyCarbs + fibrousCarbs as finite non-negative numbers matching the single-serving ingredients."
          );
          return false;
        }
        const carbs = resolveAICarbsStrict({
          carbs: directCarbs,
          starchyCarbs,
          fibrousCarbs,
        });
        if (
          requiresNumeric &&
          (calories === null || protein === null || carbs === null || fat === null)
        ) {
          rejections.multi_hub_nutrition_missing = (rejections.multi_hub_nutrition_missing ?? 0) + 1;
          const missingFields = [
            calories === null ? "calories" : null,
            protein === null ? "protein" : null,
            carbs === null ? "carbs (or both starchyCarbs and fibrousCarbs)" : null,
            fat === null ? "fat" : null,
          ].filter(Boolean).join(", ");
          preparationIssues.push(
            `Option "${String(candidate?.name ?? "recipe").slice(0, 80)}" omitted required numeric nutrition field(s): ${missingFields}. ` +
            "Provide explicit finite non-negative numeric values for calories, protein, carbs, starchyCarbs, fibrousCarbs, and fat matching the single-serving ingredients; do not omit or null them."
          );
          return false;
        }
        const hubCheck = validateMealForActiveHubs(
          {
            id: "variety-candidate",
            name: String(candidate?.name ?? ""),
            description: String(candidate?.description ?? ""),
            ingredients: Array.isArray(candidate?.ingredients)
              ? candidate.ingredients.map((i: any) =>
                  typeof i === "string" ? { name: i, quantity: "", unit: "" } : { name: String(i?.name ?? i?.item ?? ""), quantity: String(i?.quantity ?? ""), unit: String(i?.unit ?? "") },
                )
              : [],
            instructions: Array.isArray(candidate?.instructions) ? candidate.instructions : [],
            calories: calories ?? 0,
            protein: protein ?? 0,
            carbs: carbs ?? 0,
            fat: fat ?? 0,
            servings: 1,
          } as unknown as UnifiedMeal,
          varietyMultiHub.couplings,
        );
        if (!hubCheck.isValid) {
          rejections.multi_hub_clinical_violation = (rejections.multi_hub_clinical_violation ?? 0) + 1;
          if (hubCheck.combinedFixHint) {
            preparationIssues.push(hubCheck.combinedFixHint);
          }
          return false;
        }
      }

      return true;
    });
    // Settle nutrition against ingredients before any clinical validation reads it.
    const reconciled = await Promise.all(prepared.map(candidate =>
      applyNutritionReconciliation(candidate, 1, { context: { description: cravingInput } })));
    const consistent = prepared.filter((_, index) => {
      const result = reconciled[index];
      if (result.ok) return true;
      rejections.nutrition_inconsistent = (rejections.nutrition_inconsistent ?? 0) + 1;
      preparationIssues.push(result.hint + " The ingredient quantities must make exactly ONE serving: " +
        "scale down dough, sauce and other batch ingredients to match the per-serving nutrition.");
      nutritionOnlyFailures.push(prepared[index]);
      return false;
    });
    lastAttemptRejections = { ...rejections };
    if (Object.keys(rejections).length) {
      // Aggregate reason codes only: never log photo text, ingredients, or profile data.
      console.warn("[VARIETY ENGINE] Candidate preflight", {
        attempt: stricterMode ? "strict" : "initial",
        received: parsed.length, accepted: consistent.length, rejections,
      });
    }
    // Keep valid candidates; existing bounded strict/refill attempts handle a
    // short set. No extra retry loop or provider call is introduced here.
    return cravingSelection
      ? filterCravingSelectionCandidates(openai, consistent, cravingSelection, accepted, refillSignal)
      : consistent;
  };

  let rawOptions: any[];
  try {
    rawOptions = await attempt(false);
  } catch (e) {
    console.error("[VARIETY ENGINE] JSON parse failed on first attempt, retrying…");
    rawOptions = await attempt(true);
  }

  // Recipe Mode: post-generation sanity check for unrealistic ingredient quantities
  if (isRecipeMode && !checkIngredientSanity(rawOptions, 1, cravingInput)) {
    console.warn("[RECIPE MODE] Sanity check failed — regenerating with stricter culinary constraints");
    try {
      rawOptions = await attempt(true);
    } catch (sanityRetryErr) {
      console.error("[RECIPE MODE] Sanity retry failed:", sanityRetryErr);
    }
  }

  // Server-side validation — check category, dish family, diet for each option
  const optionLimit = singleOption ? 1 : 3;
  const minValidOptions = singleOption ? 1 : 2;
  const valid = rawOptions.slice(0, optionLimit).filter(opt =>
    validateVarietyOption(opt, category, dishFamily, dietRestrictions)
  );

  // If majority fail validation, regenerate once with stricter, targeted prompt
  // A shortfall caused only by nutrition figures never buys another AI request.
  const nutritionExplainsShortfall = (usable: number, wanted: number) =>
    nutritionOnlyFailures.length > 0 && usable + nutritionOnlyFailures.length >= wanted;
  if (valid.length < minValidOptions && !nutritionExplainsShortfall(valid.length, minValidOptions)) {
    const previousRawOptions = rawOptions;
    console.warn(`[VARIETY ENGINE] Only ${valid.length}/3 options passed validation — regenerating with strict prompt`);

    // Build targeted hints for known violation types — each covers a distinct failure mode
    const kosherHint = buildKosherViolationHint(rawOptions, dietRestrictions, varietyKosherIntent);
    const conflictHint = buildIngredientConflictHint(
      rawOptions, _varietyAvoidances, _varietyAllergies, dietRestrictions, dishFamily
    );

    if (kosherHint) {
      console.warn(`[VARIETY ENGINE] Kosher dairy violation detected — injecting targeted correction into retry`);
    }
    if (conflictHint) {
      console.warn(`[VARIETY ENGINE] Ingredient conflict detected — injecting targeted substitution hint into retry`);
    }

    // Merge all hints; undefined if none apply (falls back to generic strict mode)
    const hints = [kosherHint, conflictHint].filter(Boolean);
    const violationHint = hints.length > 0 ? hints.join('\n\n') : undefined;

    try {
      rawOptions = await attempt(true, violationHint);
      const strictValid = rawOptions.slice(0, 3).filter(opt =>
        validateVarietyOption(opt, category, dishFamily, dietRestrictions)
      );
      // Use the better result
      if (strictValid.length >= valid.length) {
        rawOptions = rawOptions.slice(0, 3);
      } else if (cravingSelection) {
        // A failed refill must not discard already verified category choices.
        rawOptions = previousRawOptions;
      }
    } catch (retryErr) {
      console.error("[VARIETY ENGINE] Strict retry also failed:", retryErr);
    }
  }

  // One more bounded repair when nothing is usable and an ingredient was refused.
  // Wrong nutrition figures alone never trigger it. Formatting-only exhaustion keeps
  // the existing two-attempt limit.
  const { protocol_envelope_violation: _refused, ...otherRejections } = lastAttemptRejections;
  if (rawOptions.length === 0 && !refillSignal &&
      lastAttemptRejections.protocol_envelope_violation &&
      (Object.keys(otherRejections).length === 0 || isRepairableRejection(otherRejections))) {
    try {
      rawOptions = await attempt(true);
    } catch (repairErr) {
      console.error("[VARIETY ENGINE] Final repair attempt failed:", repairErr);
    }
  }
  if (rawOptions.length === 0 && nutritionOnlyFailures.length > 0 && !cravingSelection &&
      recipePreviewPermitted({
        accepted: varietyOptions?.allowRecipePreview === true,
        envelope: _varietyEffectiveEnvelope,
        numericClinicalAuthority: Boolean(glp1Targets || diabetesAttempt || varietyMultiHub?.couplings.length ||
          _varietySpecialtyConditions.length),
      })) {
    rawOptions = [{ ...nutritionOnlyFailures[nutritionOnlyFailures.length - 1], recipePreview: true }];
  }

  // ── Excluded-name filter (Try 3 More guarantee) ──────────────────────────
  // Applied BEFORE slicing to 3 so the full raw pool is available for selection.
  // Primary enforcement is the ANTI-REPETITION clause in the prompt; this is the
  // code-level guarantee that an AI that ignores it still never re-serves a meal.
  // Normalised comparison (see normalizeForExclusion) catches minor renames like
  // "Herb-Roasted Chicken Thighs" re-served as "Herb Roasted Chicken Thighs".
  let rawFiltered = (excludeMeals && excludeMeals.length > 0)
    ? filterExcludedMealNames(rawOptions, excludeMeals)
    : rawOptions;

  if (excludeMeals && excludeMeals.length > 0 && rawFiltered.length < rawOptions.length) {
    console.warn(
      `[VARIETY ENGINE] ${rawOptions.length - rawFiltered.length} raw option(s) matched ` +
      `excludeMeals — ${rawFiltered.length} remain`
    );
  }

  // If the exclusion filter reduced the pool below 3, do one bounded retry to
  // attempt to fill the missing slots.  Best-effort: if the retry also returns
  // excluded names or fails, the surviving options (1-2) are returned as-is.
  // The caller (route) returns a 422 only when rawFiltered is entirely empty.
  if ((cravingSelection || (excludeMeals && excludeMeals.length > 0)) && rawFiltered.length < 3 &&
      !nutritionExplainsShortfall(rawFiltered.length, 3)) {
    const missing = 3 - rawFiltered.length;
    console.warn(`[VARIETY ENGINE] excludeMeals: only ${rawFiltered.length}/3 options survive — retrying to fill ${missing} slot(s)`);
    try {
      const retryRaw = await attempt(false, undefined, rawFiltered);
      const retryFiltered = filterExcludedMealNames(retryRaw, excludeMeals ?? []);
      for (const opt of retryFiltered) {
        if (rawFiltered.length >= 3) break;
        // De-duplicate against already accepted options
        const optNorm = normalizeForExclusion(opt.name ?? '');
        const isDupe = rawFiltered.some(
          (o: any) => normalizeForExclusion(o.name ?? '') === optNorm
        );
        if (!isDupe) rawFiltered.push(opt);
      }
      console.log(
        `[VARIETY ENGINE] excludeMeals refill: ${rawFiltered.length} options after retry`
      );
    } catch (retryErr) {
      console.warn('[VARIETY ENGINE] excludeMeals refill retry failed — serving partial result:', retryErr);
    }
  }

  let finalOptions = rawFiltered.slice(0, 3);

  // ── Oncology post-generation filter ──────────────────────────────────────
  // Second line of defense: after all retries, scan each variety card for
  // hard-blocked ingredients. Any option containing a blocked item is dropped.
  // If this leaves < 2 options, we serve what passed rather than blocking the user.
  if (isVarietyOncology && finalOptions.length > 0) {
    const beforeCount = finalOptions.length;
    finalOptions = filterOncologySafeMeals(finalOptions, _varietyOncologyCtx?.enabled ? _varietyOncologyCtx.symptoms ?? [] : []);
    if (finalOptions.length < beforeCount) {
      console.warn(`🧬 [VARIETY ENGINE ONCOLOGY] ${beforeCount - finalOptions.length} option(s) rejected by oncology hard-block validator — serving ${finalOptions.length} clean option(s)`);
    }
  }

  // ── Hard starch stacking filter (vegetarian / vegan) ─────────────────────
  // Server-side enforcement: drops any variety card where legume + grain coexist
  // OR where more than 1 starch source is present. Prompts alone are insufficient —
  // this is the code-level enforcement the AI cannot bypass.
  finalOptions = filterByStarchStructure(finalOptions, dietRestrictions);

  // ── GLP-1 post-generation validation — fail closed ───────────────────────
  // Filter out any option that fails GLP-1 targets. Do NOT mutate nutrition
  // fields — relabeling macros without changing ingredients is clinically wrong.
  // Validator module errors also exclude the option (fail closed).
  if (glp1Targets) {
    const glp1Violations = new Set<string>();
    let glp1ValidationUnavailable = false;
    try {
      const { validateMealForDiet } = await import("./guardrails/index");
      const isSnack = validMealType === "snack";
      const beforeCount = finalOptions.length;
      finalOptions = finalOptions.filter((opt: any) => {
        try {
          const ingList = ((opt as any).ingredients || []).map((i: any) => ({
            name: typeof i === "string" ? i : (i?.name ?? i?.item ?? ""),
            quantity: typeof i === "string" ? undefined : (i?.quantity ?? (i?.amount ? String(i.amount) : undefined)),
            unit: typeof i === "string" ? undefined : i?.unit,
          }));
          const macros = {
            calories: (opt as any).calories ?? (opt as any).nutrition?.calories,
            protein:  (opt as any).protein  ?? (opt as any).nutrition?.protein,
            fat:      (opt as any).fat      ?? (opt as any).nutrition?.fat,
            carbs:    resolveAICarbsStrict({
              carbs: (opt as any).carbs ?? (opt as any).nutrition?.carbs,
              starchyCarbs: (opt as any).starchyCarbs ?? (opt as any).nutrition?.starchyCarbs,
              fibrousCarbs: (opt as any).fibrousCarbs ?? (opt as any).nutrition?.fibrousCarbs,
            }) ?? undefined,
            addedSugar: (opt as any).addedSugar ?? (opt as any).nutrition?.addedSugar,
          };
          const vr = validateMealForDiet(
            { name: (opt as any).name, ingredients: ingList, instructions: (opt as any).instructions, macros },
            "glp1", undefined, isSnack, glp1Targets!,
          );
          if (!vr.isValid) {
            vr.violations.forEach((violation) => glp1Violations.add(String(violation)));
            console.warn(`💊 [VARIETY ENGINE] Excluding "${(opt as any).name}" — GLP-1 violations:`, vr.violations);
          }
          return vr.isValid;
        } catch {
          glp1ValidationUnavailable = true;
          console.warn(`⚠️ [VARIETY ENGINE] Validator error for "${(opt as any).name}" — excluding (fail closed)`);
          return false;
        }
      });
      if (finalOptions.length < beforeCount) {
        console.log(`💊 [VARIETY ENGINE] ${beforeCount - finalOptions.length} option(s) excluded by GLP-1 post-validation`);
      }

      // ── GLP-1 concept-transformation retry ───────────────────────────────
      // When ALL options fail post-validation the normal dish concept is
      // fundamentally incompatible with the targets (e.g. apple pie at 15g fat
      // ceiling / 80g protein).  Rather than surfacing a hard error, retry once
      // with an explicit adaptation hint that preserves the requested dish.
      if (finalOptions.length === 0 && beforeCount > 0) {
        console.warn(`💊 [VARIETY ENGINE] All options eliminated by GLP-1 — attempting concept-transformation retry`);
        try {
          if (humanFoodExecutionState) {
            const { recordRejectedHumanFoodCandidate } = await import("./humanFoodContext/requestExecutionState");
            rawFiltered.slice(0, 3).forEach((candidate: any) =>
              recordRejectedHumanFoodCandidate(humanFoodExecutionState, candidate)
            );
          }
          const rejectedCandidatePrompt = humanFoodExecutionState
            ? (await import("./humanFoodContext/requestExecutionState"))
                .buildRejectedCandidatePrompt(humanFoodExecutionState)
            : "";
          const retryFatCeiling = getGLP1FatCeiling(glp1Targets!, validMealType === "snack");
          const transformHint = [
            `CRITICAL — CLINICAL ADAPTATION REQUIRED:`,
            `Every previous option failed GLP-1 compliance. The traditional form of this dish`,
            `cannot meet ≥${glp1Targets!.targetProteinGrams}g protein / ≤${retryFatCeiling}g fat.`,
            ``,
            `You MUST adapt the requested dish while keeping it recognizable — never replace it with an unrelated generic meal:`,
            `  • Desserts/pastries → a smaller, leaner version of the same dessert or pastry with a protein-supporting filling`,
            `  • Cream sauces → cottage cheese or silken-tofu base with the same aromatics`,
            `  • Buttery crusts → a thinner compliant crust or reduced-fat crumble that preserves the requested format`,
            `  • Sugary fillings → moderate added sugar or use a lighter compatible filling without losing the requested identity`,
            `  • Sushi, gumbo, noodles, and other named dishes must remain visibly and textually recognizable as that dish`,
            ``,
            `Preserve the original craving, cuisine, dietary identity, allergy exclusions, seasoning and flavor profile,`,
            `daily nutrition limits, starch constraints, and named-dish identity carried in the original request.`,
            rejectedCandidatePrompt,
            `Every option MUST have ≥${glp1Targets!.targetProteinGrams}g protein and ≤${retryFatCeiling}g fat. No exceptions.`,
          ].join('\n');

          const retryRaw = await attempt(true, transformHint);
          const { validateMealForDiet: validateForRetry } = await import("./guardrails/index");
          const isSnackRetry = validMealType === "snack";
          const retryValid = retryRaw.slice(0, 3).filter((opt: any) => {
            try {
              const ingList = ((opt as any).ingredients || []).map((i: any) => ({
                name: typeof i === "string" ? i : (i?.name ?? i?.item ?? ""),
                quantity: typeof i === "string" ? undefined : (i?.quantity ?? (i?.amount ? String(i.amount) : undefined)),
                unit: typeof i === "string" ? undefined : i?.unit,
              }));
              const macros = {
                calories: (opt as any).calories ?? (opt as any).nutrition?.calories,
                protein:  (opt as any).protein  ?? (opt as any).nutrition?.protein,
                fat:      (opt as any).fat      ?? (opt as any).nutrition?.fat,
                carbs:    resolveAICarbsStrict({
                  carbs: (opt as any).carbs ?? (opt as any).nutrition?.carbs,
                  starchyCarbs: (opt as any).starchyCarbs ?? (opt as any).nutrition?.starchyCarbs,
                  fibrousCarbs: (opt as any).fibrousCarbs ?? (opt as any).nutrition?.fibrousCarbs,
                }) ?? undefined,
                addedSugar: (opt as any).addedSugar ?? (opt as any).nutrition?.addedSugar,
              };
              const vr = validateForRetry(
                { name: (opt as any).name, ingredients: ingList, instructions: (opt as any).instructions, macros },
                "glp1", undefined, isSnackRetry, glp1Targets!,
              );
              if (!vr.isValid) {
                vr.violations.forEach((violation) => glp1Violations.add(String(violation)));
                console.warn(`💊 [VARIETY ENGINE/Transform] Still failing "${(opt as any).name}":`, vr.violations);
              }
              return vr.isValid;
            } catch { glp1ValidationUnavailable = true; return false; }
          });
          console.log(`💊 [VARIETY ENGINE] Concept-transformation retry: ${retryValid.length}/3 options passed GLP-1`);
          if (retryValid.length > 0) finalOptions = retryValid;
        } catch (transformErr) {
          console.warn("💊 [VARIETY ENGINE] Concept-transformation retry failed:", transformErr);
        }
      }
    } catch (err) {
      // Fail closed: module load error — clear all options rather than serving unvalidated meals.
      console.warn("⚠️ [VARIETY ENGINE] GLP-1 validation module error — clearing all options (fail closed):", err);
      finalOptions = [];
      glp1ValidationUnavailable = true;
    }
    if (finalOptions.length === 0 && glp1ValidationUnavailable) {
      throw Object.assign(new Error("We couldn't verify the GLP-1 requirements. Please try again shortly."), {
        status: 503,
        code: "glp1_validation_unavailable",
        retryable: true,
      });
    }
    if (finalOptions.length === 0 && glp1Violations.size > 0) {
      // The existing, bounded concept-preserving retry has already run.
      // Retain its actual failed requirements instead of an empty-array hint.
      throw new GLP1ComplianceRetryExhaustedError(
        validMealType === "snack" ? "snack" : "meal",
        [...glp1Violations],
        2,
      );
    }
  }

  console.log(`✅ [VARIETY ENGINE] ${finalOptions.length} options: ${finalOptions.map((o: any) => o?.name).join(" | ")}`);
  const verifiedOptions = finalOptions.filter(isPreparedRecipe).map((opt, idx) => {
    const meal = mapToUnifiedMeal(opt, idx, cravingInput, validMealType);
    if (cuisineOverride) meal.name = culturalNameTransform(meal.name, cuisineOverride);
    meal.description = withSubstitutionNotice(meal, classificationInput ?? cravingInput, varietySpecificationLanguage);
    return meal;
  }).filter(isPreparedRecipe).filter(meal =>
    validateIngredientSpecifications(meal.ingredients, {
      sourceType: "generated_recipe",
      language: varietySpecificationLanguage,
    }).length === 0
  );
  const emptyKind = isPureTechnicalFormatRejection(lastAttemptRejections) ? "generation_format_error"
    : isRepairableRejection(lastAttemptRejections) ? "nutrition_unreconciled" : null;
  if (verifiedOptions.length === 0 && emptyKind) {
    Object.defineProperty(verifiedOptions, VARIETY_EMPTY_FAILURE_KIND_SYMBOL, {
      value: emptyKind,
      enumerable: false,
    });
  }
  // Tells the route how much of a shortfall came from nutrition figures.
  Object.defineProperty(verifiedOptions, "nutritionRejectedCount", {
    value: nutritionOnlyFailures.length,
    enumerable: false,
  });
  return verifiedOptions;
}

/** Recheck the actual final/scaled recipes, including fallback and refill output.
 * Reuses the Chef client; safety clearance remains owned by the existing route gates. */
export async function verifyCravingMealOptions<T extends { name?: string; ingredients?: unknown[]; instructions?: unknown }>(
  meals: T[], selection: CravingSelection, accepted: T[] = [], signal?: AbortSignal,
): Promise<T[]> {
  return filterCravingSelectionCandidates(getOpenAI(), meals, selection, accepted, signal);
}

/**
 * Emergency fallback: generate a single guaranteed-compliant meal when the
 * variety engine AND its retry both produce options that fail protocol scanning.
 * Uses a maximum-constraint single-option prompt at temperature 0.3.
 */
export async function generateSingleCompliantFallback(
  cravingInput: string,
  mealType: string,
  dietaryIdentity: string[],
  options?: {
    /** Allergens the user has authenticated-overridden for this request.
     *  These are removed from the allergy prohibition block so the fallback
     *  does not re-block an ingredient the user explicitly unlocked. */
    overriddenAllergens?: string[];
    /** Full stored allergy list from the protocol envelope. Used to build an
     *  explicit allergy block in the fallback prompt (the first-pass generator
     *  builds this itself; the fallback must do the same). */
    storedAllergies?: string[];
    /** Dish Adaptation Layer directive built with callContext 'fallback' —
     *  carries MORE explicit identity language than the first pass, including
     *  the "do not return a different dish" line. The fallback must be more
     *  specific about the requested dish, never less. */
    dishDirective?: import("./dishAdaptation/types").DishAdaptationDirective | null;
    /** Presentation only; never replaces the dietary identity or safety inputs. */
    preferredLanguage?: string | null;
  },
): Promise<UnifiedMeal | null> {
  const validMealType = normalizeMealType(mealType);
  const kosherIntent = detectKosherCategoryIntent(dietaryIdentity, cravingInput);
  const dietBlock = buildDietPromptBlock(dietaryIdentity);
  const kosherBlock = kosherIntent ? buildKosherCategoryBlock(kosherIntent) : '';

  const meatDairyGuard = kosherIntent === 'meat' ? [
    `ABSOLUTE KOSHER MEAT REQUIREMENT:`,
    `❌ ZERO dairy: no butter, ghee, cream, heavy cream, half-and-half, cheese, feta,`,
    `   parmesan, mozzarella, cheddar, goat cheese, ricotta, milk, yogurt, or sour cream`,
    `✅ COOKING FAT: olive oil or avocado oil ONLY`,
    `✅ CREAMINESS: use reduced meat stock, pureed vegetables, or tahini — never cream`,
    `✅ Every single ingredient must be dairy-free. No exceptions.`,
  ].join('\n') : '';

  // Build an allergy block that respects any authenticated override for this request.
  // Without this the fallback would silently re-block an ingredient the user unlocked.
  // Exact canonical-key matching only — never substring ("fish" ≠ "shellfish").
  const overridden = options?.overriddenAllergens ?? [];
  const enforcedAllergies = (options?.storedAllergies ?? []).filter(
    a => !overridden.some(o => allergenKeysMatch(a, o))
  );
  const allergyBlock = enforcedAllergies.length > 0
    ? `ALLERGEN BLOCK — This user has confirmed allergies to: ${enforcedAllergies.join(', ')}. Do NOT include these ingredients or any derivative/hidden form in the meal.`
    : '';

  const prompt = [
    getLanguageInstruction(options?.preferredLanguage),
    buildIngredientSpecificationPromptBlock({
      sourceType: "generated_recipe",
      language: resolveRequestLanguagePreference(options?.preferredLanguage) === "es" ? "es" : "en",
    }),
    `You are a precision dietary chef. Generate exactly ONE meal that strictly complies with all dietary rules below.`,
    options?.dishDirective?.adaptationBlock ?? '',
    dietBlock,
    allergyBlock,
    kosherBlock,
    meatDairyGuard,
    `The meal must be: ${cravingInput}`,
    `Keep it simple, compliant, and delicious.`,
    ``,
    `OUTPUT FORMAT — ONLY valid JSON, no markdown fences. Instructions MUST be an array with one cooking action per string:`,
    `{"name":"...","description":"One appetizing sentence.","ingredients":[{"name":"...","quantity":"...","unit":"..."}],"instructions":["Prepare the ingredients.","Cook and serve the dish."],"calories":400,"protein":30,"starchyCarbs":20,"fibrousCarbs":10,"fat":15,"cookingTime":"25 minutes"}`,
  ].filter(Boolean).join('\n');

  try {
    const openai = getOpenAI();
    const response = await openai.chat.completions.create({
      model: "gpt-4o",
      messages: [{ role: "user", content: prompt }],
      temperature: 0.3,
      max_tokens: 1200,
    });
    const content = response.choices[0]?.message?.content;
    if (!content) return null;
    const jsonMatch = content.match(/\{[\s\S]*\}/);
    if (!jsonMatch) return null;
    const opt = JSON.parse(jsonMatch[0]);
    console.log(`🛟 [FALLBACK] Generated compliant fallback: "${opt.name}"`);
    opt.ingredients = normalizeGeneratedIngredientRows(opt.ingredients);
    if (!validateGeneratedIngredientMeasurements(opt.ingredients)) return null;
    if (!(await applyNutritionReconciliation(opt, 1)).ok) return null;
    const meal = mapToUnifiedMeal(opt, 0, cravingInput, validMealType);
    if (!isPreparedRecipe(meal)) return null;
    if (validateIngredientSpecifications(meal.ingredients, {
      sourceType: "generated_recipe",
      language: resolveRequestLanguagePreference(options?.preferredLanguage) === "es" ? "es" : "en",
    }).length > 0) return null;
    return meal;
  } catch (err) {
    console.error('[FALLBACK GENERATION] Failed:', err);
    return null;
  }
}

/**
 * Generate multiple meals using fridge rescue
 * 
 * Flow: Cache → REAL Fridge Rescue AI Generator (same as Fridge Rescue page)
 * This is the UNIFIED approach - all meal generation uses the same stable system
 */
function fridgeServingFields(meal: any) {
  return meal.servings ? {
    servings: meal.servings, recipeYield: meal.recipeYield, shoppingRecipeYield: meal.shoppingRecipeYield,
    nutritionBasis: meal.nutritionBasis, shoppingQuantityBasis: meal.shoppingQuantityBasis,
    servingSize: meal.servingSize,
  } : {};
}

export async function generateFridgeRescueUnified(
  fridgeItems: string[],
  mealType: string,
  userId?: string,
  macroTargets?: MealGenerationRequest['macroTargets'],
  count: number = 3,
  useFallbackOnly: boolean = false,
  preferredLanguage?: string,
  /** Allergens authorized by a valid Safety PIN override for this request only. */
  overriddenAllergens?: string[]
): Promise<MealGenerationResponse> {
  const validMealType = normalizeMealType(mealType);
  const fridgeLanguage = resolveRequestLanguagePreference(preferredLanguage);
  const fridgeSpanish = fridgeLanguage === "es";

  // Fetch dietary restrictions FIRST to ensure diet-aware cache key
  let fridgeDietRestrictions: string[] = [];
  let fridgeSpecialtyCondition: string | null = null;
  let fridgeSpecialtyConditions: string[] = [];
  if (userId) {
    try {
      const [fridgeUser] = await db.select({ dietaryRestrictions: users.dietaryRestrictions, specialtyCondition: users.specialtyCondition, specialtyConditions: users.specialtyConditions })
        .from(users).where(eq(users.id, userId)).limit(1);
      fridgeDietRestrictions = (fridgeUser?.dietaryRestrictions as string[]) || [];
      fridgeSpecialtyCondition = (fridgeUser?.specialtyCondition as string | null) ?? null;
      fridgeSpecialtyConditions = (fridgeUser?.specialtyConditions as string[]) || (fridgeSpecialtyCondition ? [fridgeSpecialtyCondition] : []);
    } catch (err) {
      console.warn("[FRIDGE] Could not fetch dietary restrictions for cache key:", err);
    }
  }
  const fridgePrimaryDiet = getPrimaryDiet(fridgeDietRestrictions) || "none";

  // Detect oncology protocol early (before cache) so we can bypass stale cache.
  // Check dietaryRestrictions AND both specialtyCondition forms (single + array).
  const isOncologyFridge = (fridgePrimaryDiet as string) === 'oncology-support'
    || fridgeDietRestrictions.includes('oncology-support')
    || fridgeSpecialtyCondition === 'oncology-support'
    || fridgeSpecialtyConditions.includes('oncology-support');
  
  // Step 1: Check diet-aware cache (includes primaryDiet to prevent cross-diet contamination)
  // Oncology-support bypasses cache — enhancement logic must run fresh every time so
  // old non-enhanced cached meals don't reach oncology users.
  const signature = createIngredientSignature({
    ingredients: fridgeItems,
    mealType: validMealType,
    primaryDiet: fridgePrimaryDiet,
    policyVersion: `fridge-integrity-v2-serving-spec${INGREDIENT_SPEC_VERSION}-${fridgeLanguage}`
  });

  // ── Load protocol envelope (same pattern as create-with-chef / craving / snack) ─
  // Loaded BEFORE the cache check so cached meals are also post-scanned against
  // the user's CURRENT full protocol (allergies may have changed since caching).
  const _rawFridgeEnvelope = userId
    ? await loadGenerationProtocolEnvelope(userId)
    : buildGuestEnvelope();

  // Resolve ALL simultaneously active clinical hubs for Fridge Rescue — fails closed
  // if clinical hub discovery fails or mandatory restrictions conflict.
  let fridgeMultiHub: ResolvedMultiHubCoupling = {
    primaryHubType: null,
    primaryCoupling: null,
    activeHubTypes: [],
    couplings: [],
    constraintIntersection: { blockedIngredients: [], advisoryNotes: [] },
    conflicts: [],
    combinedPromptFragment: null,
  };
  if (userId) {
    try {
      fridgeMultiHub = await resolveMultiHubCoupling({
        userId,
        mealType: validMealType,
        envelope: _rawFridgeEnvelope,
      });
    } catch (err) {
      if (err instanceof ProtocolConflictError) {
        return { success: false, source: 'error', error: err.message };
      }
      console.error(`🚫 [FRIDGE/MULTI-HUB] Mandatory multi-hub validation unavailable — failing closed:`, err);
      return {
        success: false,
        source: 'error',
        error: "We couldn't verify these meals against your active clinical guardrails. Please try again shortly.",
      };
    }
  }

  // Post-generation safety scan applied to every meal this function returns —
  // cached or freshly generated. Scans against the FULL (unfiltered) envelope;
  // the overriddenAllergens context suppresses only the exact allergen(s) a
  // valid Safety PIN authorized (exact canonical-key matching inside
  // scanGeneratedOutput). All other allergies, protocol rules, and active clinical
  // hubs stay enforced simultaneously.
  const _fridgeScanMeals = (meals: UnifiedMeal[], label: string): UnifiedMeal[] => {
    const protocolFiltered = filterMealsByProtocol(meals, _rawFridgeEnvelope, {
      generatorName: `fridge_rescue_${label}`,
      overriddenAllergens: overriddenAllergens?.length ? overriddenAllergens : undefined,
    });
    if (fridgeMultiHub.couplings.length === 0) return protocolFiltered;
    return protocolFiltered.filter((meal) => {
      const hubResult = validateMealForActiveHubs(meal, fridgeMultiHub.couplings);
      if (!hubResult.isValid) {
        console.warn(`🚫 [FRIDGE/MULTI-HUB:${label}] Filtered out "${meal.name}": ${hubResult.violations.map(v => `[${v.hubType}] ${v.message}`).join('; ')}`);
      }
      return hubResult.isValid;
    });
  };

  const hasFridgeMealIntegrity = (m: {
    ingredients?: unknown;
    calories?: unknown;
    protein?: unknown;
    carbs?: unknown;
    fat?: unknown;
    starchyCarbs?: unknown;
    fibrousCarbs?: unknown;
  }): boolean => {
        if (!m) {
          return false;
        }

        const verifiedIngredients = verifyGeneratedIngredients(m.ingredients);
        if (!verifiedIngredients) {
          return false;
        }

        if (validateIngredientSpecifications(verifiedIngredients, {
          sourceType: "generated_recipe",
          language: fridgeLanguage === "es" ? "es" : "en",
        }).length > 0) {
          return false;
        }

        const values = [
          m.calories, m.protein, m.carbs, m.fat,
          m.starchyCarbs, m.fibrousCarbs
        ];

        if (!values.every(value =>
          typeof value === 'number' &&
          Number.isFinite(value) &&
          value >= 0
        )) {
          return false;
        }

        const split = Number(m.starchyCarbs) + Number(m.fibrousCarbs);

        return Number.isFinite(split) &&
          Math.abs(Number(m.carbs) - split) <= 0.1;
  };

  if (!isOncologyFridge) {
    const cached = await getCachedMeals(signature);
    if (cached && cached.meals.length >= count) {
      const hasValidData = cached.meals.slice(0, count).every(m =>
        typeof m?.imageUrl === 'string' &&
        Boolean(m.imageUrl.trim()) &&
        hasFridgeMealIntegrity(m)
      );
      if (hasValidData) {
        const _scannedCached = _fridgeScanMeals(cached.meals.slice(0, count), 'cache');
        if (_scannedCached.length >= count) {
          console.log(`🚀 Cache hit for fridge rescue: ${fridgeItems.join(', ')} (source: ${cached.source})`);
          return {
            success: true,
            meals: _scannedCached,
            meal: _scannedCached[0],
            source: _scannedCached[0].source === 'ai' ? 'ai' : 'catalog'
          };
        }
        console.log(`🚫 [FRIDGE/Unified] Cached meals failed the protocol scan (${_scannedCached.length}/${count} passed) — regenerating fresh.`);
      } else {
        console.log(`⚠️ Cache has stale entries without imageUrl/ingredients - regenerating: ${fridgeItems.join(', ')}`);
      }
    }
  } else {
    console.log(`🧬 [ONCOLOGY FRIDGE] Cache bypassed — oncology enhancement must run fresh.`);
  }

  // Step 2: Use the REAL Fridge Rescue generator (OpenAI-powered, proven stable)
  // This is the same system that works perfectly on Fridge Rescue page
  console.log(`🧊 Unified Pipeline: Using Fridge Rescue AI generator for: ${fridgeItems.join(', ')}`);
  // PIN allergen override — exclude only the exactly-matching authorized
  // allergen(s) (exact canonical-key matching via allergenKeysMatch — never
  // substring) so the generator's prompt block does not forbid the ingredient
  // the user just unlocked. All other allergies remain fully enforced.
  const fridgeEnvelope = (overriddenAllergens?.length ?? 0) > 0
    ? {
        ..._rawFridgeEnvelope,
        allergies: _rawFridgeEnvelope.allergies.filter(
          a => !overriddenAllergens!.some(oa => allergenKeysMatch(a, oa))
        ),
      }
    : _rawFridgeEnvelope;
  if (overriddenAllergens?.length) {
    console.log(`🔓 [FRIDGE/Unified] PIN allergen override active — [${overriddenAllergens.join(', ')}] excluded from enforcement envelope; all other allergies enforced`);
  }
  if (fridgeEnvelope.dietaryIdentity.length > 0) {
    console.log(`🔒 [FRIDGE/Unified] Envelope loaded: identity=[${fridgeEnvelope.dietaryIdentity.join(',')}]`);
  }

  // ── Oncology smart enhancement layer ──────────────────────────────────────────
  // Philosophy: "Use what they gave + intelligently support it"
  // Before generation we detect oncology-critical gaps in the user's ingredient list
  // and inject a mandatory builderBlock that instructs the AI to add those items.
  // This turns a "clean meal" into a therapeutically optimized oncology meal.
  let oncologyFridgeEnhancement: string | undefined;
  if (isOncologyFridge) {
    const fridgeText = fridgeItems.join(' ').toLowerCase();

    // Fiber anchor check — same terms as oncologyQualityScorer FIBER_ANCHOR_STRONG
    const FIBER_ANCHOR_TERMS = [
      'quinoa', 'oat', 'lentil', 'bean', 'chickpea', 'sweet potato',
      'brown rice', 'barley', 'farro', 'bulgur', 'edamame', 'pea',
    ];
    const hasFiberAnchor = FIBER_ANCHOR_TERMS.some(t => fridgeText.includes(t));

    // Therapeutic booster check — same terms as THERAPEUTIC_BOOSTERS in scorer
    const BOOSTER_TERMS = [
      'garlic', 'turmeric', 'ginger', 'herb', 'parsley', 'cilantro',
      'basil', 'thyme', 'rosemary', 'cumin', 'cinnamon', 'flax', 'chia',
      'green tea',
    ];
    const hasBooster = BOOSTER_TERMS.some(t => fridgeText.includes(t));

    const enhancements: string[] = [];

    if (!hasFiberAnchor) {
      enhancements.push(
        '• FIBER ANCHOR (REQUIRED): Add ½ cup cooked quinoa, lentils, or black beans to every meal. ' +
        'These are standard pantry staples. If quinoa is unavailable, use lentils or chickpeas. ' +
        'Do NOT skip this — meals without a fiber anchor fail the oncology quality gate.'
      );
    }

    if (!hasBooster) {
      enhancements.push(
        '• THERAPEUTIC BOOSTERS (REQUIRED): Add 1–2 minced garlic cloves AND ¼ tsp turmeric to every ' +
        'meal during cooking. Finish with fresh herbs (parsley, basil, or cilantro). ' +
        'These anti-inflammatory compounds are non-negotiable for oncology-support protocol.'
      );
    }

    if (enhancements.length > 0) {
      oncologyFridgeEnhancement = [
        '🧬 ONCOLOGY-SUPPORT SMART ENHANCEMENT (MANDATORY — DO NOT IGNORE):',
        'This user is on the Oncology Support medical protocol. You MUST add these therapeutic',
        'ingredients to every meal even if not in the fridge list — they are essential pantry staples:',
        '',
        ...enhancements,
        '',
        'Build meals around the user\'s listed ingredients FIRST, then layer in the above. The result',
        'should taste cohesive and complete — not like random additions. Every meal MUST include both',
        'a fiber anchor and a therapeutic booster to meet clinical quality standards.',
      ].join('\n');
      console.log(
        `🧬 [ONCOLOGY FRIDGE ENHANCE] Gaps detected — ${!hasFiberAnchor ? 'NO FIBER ANCHOR' : 'fiber ok'}` +
        ` / ${!hasBooster ? 'NO BOOSTER' : 'booster ok'}. Enhancement block injected.`
      );
    } else {
      console.log(`🧬 [ONCOLOGY FRIDGE ENHANCE] Fridge items already contain fiber anchor + booster — no injection needed.`);
    }
  }

  try {
    const fridgeRescueMeals = await generateFridgeRescueMeals({
      fridgeItems,
      macroTargets,
      protocolEnvelope: fridgeEnvelope,
      builderBlock: oncologyFridgeEnhancement,
      preferredLanguage: fridgeLanguage,
      // A premade or board meal is one serving.
      servings: 1,
    });
    
    // Convert verified meals without changing ingredient measurements
    const resultMeals: UnifiedMeal[] = fridgeRescueMeals.filter(hasFridgeMealIntegrity).slice(0, count).map(meal => ({
      id: meal.id,
      name: meal.name,
      description: meal.description,
      ingredients: meal.ingredients.map(ingredient => ({ ...ingredient })),
      instructions: meal.instructions,
      calories: meal.calories,
      protein: meal.protein,
      carbs: meal.carbs,
      starchyCarbs: meal.starchyCarbs,
      fibrousCarbs: meal.fibrousCarbs,
      fat: meal.fat,
      cookingTime: meal.cookingTime,
      difficulty: meal.difficulty,
      imageUrl: meal.imageUrl || getFallbackImage(validMealType),
      medicalBadges: meal.medicalBadges || [],
      source: 'ai' as const,
      nutritionVerification: meal.nutritionVerification,
      ...fridgeServingFields(meal),
    }));

    // ── Dietary identity validation (Step 4) ────────────────────────────────────
    // Reject and regenerate any meal that violates the user's diet (vegan, kosher, etc.)
    // Mirrors the compliance loop already in create-with-chef and craving paths.
    const fridgeDietIdentity: string[] = fridgeEnvelope.dietaryIdentity;
    if (fridgeDietIdentity.length > 0 && resultMeals.length > 0) {
      const cleanMeals: UnifiedMeal[] = [];
      const violatingMeals: UnifiedMeal[] = [];
      for (const meal of resultMeals) {
        const mealText = [
          meal.name,
          ...((meal.ingredients as any[]).map((i: any) => i.name || ''))
        ].join(' ');
        const { violates, reasons } = violatesDietaryConstraints(mealText, fridgeDietIdentity);
        if (violates) {
          console.warn(`⚠️ [FRIDGE/Compliance] "${meal.name}" violates ${fridgeDietIdentity.join('|')}: [${reasons.join(', ')}] — regenerating`);
          violatingMeals.push(meal);
        } else {
          cleanMeals.push(meal);
        }
      }
      if (violatingMeals.length > 0) {
        console.log(`🔄 [FRIDGE/Compliance] ${violatingMeals.length} violation(s) — running strict retry`);
        try {
          const retryMeals = await generateFridgeRescueMeals({
            fridgeItems,
            macroTargets,
            protocolEnvelope: fridgeEnvelope,
            strictMode: true,
            builderBlock: oncologyFridgeEnhancement,
            preferredLanguage: fridgeLanguage,
            servings: 1,
          });
          const retryConverted: UnifiedMeal[] = retryMeals.filter(hasFridgeMealIntegrity).slice(0, violatingMeals.length).map(meal => ({
            id: meal.id,
            name: meal.name,
            description: meal.description,
            ingredients: meal.ingredients.map(ingredient => ({ ...ingredient })),
            instructions: meal.instructions,
            calories: meal.calories,
            protein: meal.protein,
            carbs: meal.carbs,
            starchyCarbs: meal.starchyCarbs,
            fibrousCarbs: meal.fibrousCarbs,
            fat: meal.fat,
            cookingTime: meal.cookingTime,
            difficulty: meal.difficulty,
            imageUrl: meal.imageUrl || getFallbackImage(validMealType),
            medicalBadges: meal.medicalBadges || [],
            source: 'ai' as const
          }));
          // Accept only clean retries; discard any that still violate
          for (const retryMeal of retryConverted) {
            const mealText = [retryMeal.name, ...((retryMeal.ingredients as any[]).map((i: any) => i.name || ''))].join(' ');
            const { violates } = violatesDietaryConstraints(mealText, fridgeDietIdentity);
            if (!violates) cleanMeals.push(retryMeal);
            else console.warn(`⚠️ [FRIDGE/Compliance] Retry meal "${retryMeal.name}" still violates — discarded`);
          }
        } catch (retryErr) {
          console.warn('[FRIDGE/Compliance] Strict retry failed:', retryErr);
        }
        // Replace resultMeals with only validated clean meals
        resultMeals.length = 0;
        resultMeals.push(...cleanMeals);
        console.log(`✅ [FRIDGE/Compliance] ${resultMeals.length} clean meal(s) after validation`);
      }
    }

    console.log(`✅ Fridge Rescue AI generated ${resultMeals.length} complete meals`);

    // ── Oncology quality gate for fridge rescue ─────────────────────────────
    // Fridge rescue is ingredient-constrained (meals must use what the user has).
    // We score each meal and tag it — we don't hard-block or re-generate from scratch
    // because that would violate the fridge-rescue contract. However, we log every
    // meal's oncology quality so the team can see the distribution.
    if (fridgeEnvelope.dietaryIdentity.includes('oncology-support') || (fridgePrimaryDiet as string) === 'oncology-support') {
      for (let i = 0; i < resultMeals.length; i++) {
        const fridgeMealQuality = scoreOncologyMealQuality({
          name: resultMeals[i].name,
          ingredients: resultMeals[i].ingredients,
          description: resultMeals[i].description,
          protein: (resultMeals[i] as any).protein,
        } as any);
        const status = fridgeMealQuality.approvedForDisplay
          ? `premium_${fridgeMealQuality.total}`
          : `fridge_suboptimal_${fridgeMealQuality.total}`;
        (resultMeals[i] as any).qualityStatus = status;
        console.log(`🧬 [ONCOLOGY FRIDGE] Meal ${i + 1} "${resultMeals[i].name}" — Score: ${fridgeMealQuality.total}/100 — ${fridgeMealQuality.tier} — caps: [${fridgeMealQuality.breakdown.caps?.join(', ') ?? ''}]`);
      }
    }

    // ── Post-generation safety scan (full envelope + PIN override context) ──
    const _scannedResultMeals = _fridgeScanMeals(resultMeals.filter(hasFridgeMealIntegrity), 'generated');
    if (_scannedResultMeals.length === 0) {
      console.error(`🚫 [FRIDGE/Unified] All ${resultMeals.length} generated meals failed the post-generation protocol scan.`);
      return {
        success: false,
        source: 'error',
        error: fridgeSpanish
          ? 'Las comidas generadas no cumplen tus requisitos de seguridad alimentaria. Inténtalo de nuevo.'
          : 'Generated meals did not pass your dietary safety requirements. Please try again.',
      };
    }

    // Cache the results for future use (only cache clean meals)
    await cacheMeals(signature, _scannedResultMeals, validMealType, 'ai');
    
    return {
      success: true,
      meals: _scannedResultMeals,
      meal: _scannedResultMeals[0],
      source: 'ai'
    };
  } catch (error) {
    console.error('❌ Fridge Rescue AI generation failed:', error);
    if (isPregnancyRecommendationPause(error)) {
      return { success: false, source: "error", error: PREGNANCY_PAUSE_MESSAGE };
    }
    // Recipes refused for their numbers are never swapped for a stock meal.
    if (/^FRIDGE_RESCUE_(UNVERIFIED_NUTRITION|INVALID_NUTRITION|INCONSISTENT_CARBS)$/.test((error as Error)?.message)) {
      return { success: false, source: "error", error: unverifiedNutritionMessage(undefined, fridgeLanguage) };
    }
    
    // Catalog fallback recipes currently contain English-only content.
    if (fridgeSpanish) {
      return {
        success: false,
        source: 'error',
        error: 'No hay una receta alternativa verificada disponible en español. Inténtalo de nuevo.',
      };
    }

    // Fallback to deterministic templates only if AI fails
    console.log('⚠️ Falling back to deterministic templates...');
    let fallback: ReturnType<typeof getDeterministicFallback>;
    try {
      fallback = getDeterministicFallback(validMealType, fridgeItems, true);
    } catch (fallbackError) {
      if (fallbackError instanceof TemplateNutritionError) {
        return unavailableTemplateResponse(fridgeLanguage);
      }
      throw fallbackError;
    }
    const fallbackMeal: UnifiedMeal = {
      id: fallback.id,
      name: fallback.name,
      description: fallback.description,
      ingredients: fallback.ingredients,
      instructions: fallback.instructions,
      calories: fallback.calories,
      protein: fallback.protein,
      carbs: fallback.carbs,
      starchyCarbs: fallback.starchyCarbs,
      fibrousCarbs: fallback.fibrousCarbs,
      fat: fallback.fat,
      cookingTime: '15 minutes',
      difficulty: 'Easy' as const,
      imageUrl: fallback.imageUrl,
      medicalBadges: [],
      source: 'fallback' as const
    };

    // ── Post-scan the deterministic fallback too (full envelope + override) ──
    // The resilience path must never bypass safety: a fallback template can
    // contain a non-overridden allergen, avoidance, or dietary violation.
    if (!hasFridgeMealIntegrity(fallbackMeal)) {
      return unavailableTemplateResponse(fridgeLanguage);
    }

    const _scannedFallback = _fridgeScanMeals([fallbackMeal], 'fallback');
    if (_scannedFallback.length === 0) {
      console.error(`🚫 [FRIDGE/Unified] Deterministic fallback "${fallbackMeal.name}" failed the protocol scan — returning safe failure.`);
      return {
        success: false,
        source: 'error',
        error: fridgeSpanish
          ? 'No pudimos generar una comida que cumpla tus requisitos de seguridad alimentaria en este momento. Inténtalo de nuevo.'
          : 'We could not generate a meal that meets your dietary safety requirements right now. Please try again.',
      };
    }

    return {
      success: true,
      meals: _scannedFallback,
      meal: _scannedFallback[0],
      source: 'fallback'
    };
  }
}

/**
 * Generate a meal from a free-form description (Create With Chef)
 * Uses OpenAI to generate a complete recipe with ingredients, instructions, and image
 * Supports diet-specific guardrails for specialized builders
 * Supports Starch Game Plan for intelligent carb distribution
 */
function buildDiversityGuidance(
  diversityContext: { usedBases: Record<string, number>; usedTypes: Record<string, number> } | null | undefined
): string {
  if (!diversityContext) return "";

  const { usedBases, usedTypes } = diversityContext;

  const softAvoidBases = Object.entries(usedBases).filter(([, n]) => n >= 2 && n < 3).map(([b, n]) => `${b} (×${n})`);
  const hardAvoidBases = Object.entries(usedBases).filter(([, n]) => n >= 3).map(([b, n]) => `${b} (×${n})`);
  const softAvoidTypes = Object.entries(usedTypes).filter(([, n]) => n >= 2 && n < 3).map(([t, n]) => `${t} (×${n})`);
  const hardAvoidTypes = Object.entries(usedTypes).filter(([, n]) => n >= 3).map(([t, n]) => `${t} (×${n})`);

  if (
    softAvoidBases.length === 0 &&
    hardAvoidBases.length === 0 &&
    softAvoidTypes.length === 0 &&
    hardAvoidTypes.length === 0
  ) {
    return "";
  }

  const lines: string[] = ["🌈 MEAL DIVERSITY (important for weekly variety):"];

  if (hardAvoidBases.length > 0) {
    lines.push(`- STRONGLY avoid these overused main ingredients: ${hardAvoidBases.join(", ")}. Choose a completely different primary ingredient.`);
  }
  if (softAvoidBases.length > 0) {
    lines.push(`- Try to avoid these frequently used ingredients: ${softAvoidBases.join(", ")}. Prefer a different base if possible.`);
  }
  if (hardAvoidTypes.length > 0) {
    lines.push(`- STRONGLY avoid this meal format (used too often this week): ${hardAvoidTypes.join(", ")}. Choose a different structure (e.g. wrap, skillet, salad, soup, stir-fry).`);
  }
  if (softAvoidTypes.length > 0) {
    lines.push(`- Try to vary the meal format away from: ${softAvoidTypes.join(", ")}.`);
  }
  lines.push("- If dietary constraints make full variety difficult, prioritize meeting dietary rules over diversity.");

  return lines.join("\n");
}

// ── Beverage intent detection for Create With Chef ───────────────────────────
// Returns the beverage category if the description is a drink/beverage request,
// null if it is a solid food or meal request. User intent takes priority over
// slot context — "protein shake" in a breakfast slot → beverage pipeline.
function detectBeverageIntent(description: string): string | null {
  const t = description.toLowerCase();
  if (/smoothie/.test(t)) return "smoothie";
  if (/protein[\s-]shake|protein[\s-]smoothie|protein[\s-]drink|whey[\s-]shake|mass[\s-]gainer|post[\s-]workout[\s-]shake|pre[\s-]workout[\s-]shake|recovery[\s-]shake/.test(t)) return "protein-shake";
  if (/milkshake|milk[\s-]shake/.test(t)) return "milkshake";
  if (/\bshake\b/.test(t)) return "protein-shake";
  if (/latte|espresso|cold[\s-]brew|americano|cappuccino|macchiato|frappuccino/.test(t)) return "coffee";
  if (/matcha|chai|iced[\s-]tea|green[\s-]tea|herbal[\s-]tea/.test(t)) return "tea";
  if (/lemonade|electrolyte|sports[\s-]drink|kombucha|infused[\s-]water/.test(t)) return "hydration";
  if (/\bjuice\b/.test(t)) return "hydration";
  if (/frappe|slushie|slush|frozen[\s-]drink/.test(t)) return "frozen";
  if (/mocktail|virgin[\s-]drink|alcohol[\s-]free[\s-]drink/.test(t)) return "mocktail";
  if (/\bdrink\b|\bbeverage\b/.test(t)) return "frozen";
  return null;
}

// ── Inline beverage generation for Create With Chef ──────────────────────────
// Called when detectBeverageIntent() returns a non-null category.
// Reuses the same protocol envelope + GPT-4o model as the Beverage Creator,
// but runs entirely inline — no HTTP redirect, completely seamless to the user.
//
// Accepts the server-resolved starchContext and remainingMacros so the prompt
// enforces starch-slot and macro budget constraints even for drink requests.
async function generateBeverageFromDescription(
  description: string,
  beverageCategory: string,
  userId: string | undefined,
  dietType?: DietType,
  slotHint?: string,
  starchContext?: StarchContext,
  remainingMacros?: { protein?: number; carbs?: number; fat?: number; calories?: number },
  glp1Targets?: ResolvedGLP1Targets,
  preferredLanguage?: string,
  /** Allergens authorized by a valid Safety PIN override for this request only. */
  overriddenAllergens?: string[],
  diabetesAttempt?: DiabetesGenerationAttempt,
  protocolEnvelope?: UserProtocolEnvelope,
  diabetesSubjectScope?: MealGenerationRequest["diabetesSubjectScope"],
): Promise<MealGenerationResponse> {
  console.log(`🍹 [CREATE-WITH-CHEF/BEVERAGE] "${beverageCategory}" intent detected — routing to beverage pipeline`);

  const envelope = protocolEnvelope ?? (userId
    ? diabetesSubjectScope === "personal"
      ? await loadGenerationProtocolEnvelope(userId, diabetesAttempt, { personalSubject: true })
      : await loadGenerationProtocolEnvelope(userId, diabetesAttempt)
    : buildGuestEnvelope());
  // PIN allergen override — exclude only the exactly-matching authorized
  // allergen(s) from the PROMPT envelope (exact canonical-key matching via
  // allergenKeysMatch — never substring). The post-gen scan below still runs
  // against the FULL envelope with overriddenAllergens context.
  const _bevPromptEnvelope = (overriddenAllergens?.length ?? 0) > 0
    ? {
        ...envelope,
        allergies: envelope.allergies.filter(
          a => !overriddenAllergens!.some(oa => allergenKeysMatch(a, oa))
        ),
      }
    : envelope;
  if (overriddenAllergens?.length) {
    console.log(`🔓 [CREATE-WITH-CHEF/BEVERAGE] PIN allergen override active — [${overriddenAllergens.join(', ')}] excluded from prompt block; all other allergies enforced`);
  }
  const protocolBlock = enforceBeforeGenerate(_bevPromptEnvelope, { generatorName: 'create_with_chef_beverage' }).combined;

  const CATEGORY_RULES: Record<string, string> = {
    'smoothie': '- Prioritize whole fruits and natural sweetness\n- Include a liquid base (milk, juice, water, coconut water)\n- Blend until smooth; suggest add-ins (chia seeds, flax, protein powder)',
    'protein-shake': '- Prioritize macro balance and protein density\n- Include a protein source (whey, plant protein, Greek yogurt, cottage cheese, etc.)\n- Target at least 20g protein per serving\n- Keep ingredients practical and widely available',
    'milkshake': '- Rich, indulgent, and satisfying\n- Include ice cream or frozen yogurt base\n- Blend until thick and creamy',
    'coffee': '- Specify coffee type (espresso, cold brew, drip, etc.)\n- Include milk/cream choice with amounts\n- Include sweetener if applicable',
    'tea': '- Specify tea type (green, black, herbal, matcha, chai, etc.)\n- Include steeping time and temperature\n- Hot or iced guidance',
    'hydration': '- Focus on electrolytes and hydration\n- Use natural ingredients where possible\n- Include health benefit context',
    'frozen': '- Must be blended or frozen\n- Include ice quantities and blending steps',
    'mocktail': '- Must be completely alcohol-free\n- Use creative, sophisticated flavor combinations',
  };

  const slotContext = slotHint
    ? `\nThis drink is for the user's ${slotHint} slot — adjust flavor profile, caffeine level, and macros appropriately for ${slotHint}.`
    : '';

  // Daily goals, including starch, are optional planning guidance.
  const macroCeiling = remainingMacros
    ? [
        remainingMacros.calories != null ? `- CALORIES remaining goal: ${remainingMacros.calories} kcal` : '',
        remainingMacros.protein  != null ? `- PROTEIN remaining goal: ${remainingMacros.protein}g` : '',
        remainingMacros.carbs    != null ? `- TOTAL CARBS remaining goal: ${remainingMacros.carbs}g` : '',
        remainingMacros.fat      != null ? `- FAT remaining goal: ${remainingMacros.fat}g` : '',
      ].filter(Boolean).join('\n')
    : '';

  const budgetBlock = [
    buildStarchGuidance(normalizeMealType(slotHint ?? "snack"), starchContext),
    macroCeiling
      ? `ORDINARY MACRO GOALS (guidance, not rejection ceilings):\n${macroCeiling}\nAllow all daily goal overages, including starch. Preserve the requested drink and report honest nutrition. Independently established clinical restrictions still apply.`
      : '',
  ].filter(Boolean).join('\n\n');

  // Language instruction — same pattern as all other unified-pipeline paths.
  // Prepended to the prompt so the AI generates the beverage name, description,
  // ingredient names, and instructions in the user's preferred language.
  const beverageLangInstruction = getLanguageInstruction(preferredLanguage);

  const prompt = `${beverageLangInstruction ? beverageLangInstruction + "\n\n" : ""}You are a professional beverage chef inside the My Perfect Meals system.
Generate a complete, structured ${beverageCategory} recipe.
${protocolBlock ? `\n${protocolBlock}\n` : ''}
CRITICAL: The output MUST be a DRINK/BEVERAGE. Never generate solid food, meals, eggs, chicken, rice, or any non-drinkable item.
${budgetBlock ? `\n${budgetBlock}\n` : ''}
TASK: Create a ${beverageCategory} based on this user request: "${description}"${slotContext}

${CATEGORY_RULES[beverageCategory] ? `DRINK-SPECIFIC RULES:\n${CATEGORY_RULES[beverageCategory]}` : ''}

Return JSON ONLY (no extra text), following this exact schema:
{
  "name": "",
  "description": "",
  "ingredients": [{"name": "", "amount": "", "unit": ""}],
  "instructions": "",
  "nutrition": {"calories": 0, "protein": 0, "carbs": 0, "fat": 0, "starchyCarbs": 0, "fibrousCarbs": 0},
  "reasoning": ""
}

GENERATION RULES:
1. Output MUST be a DRINK — shake, smoothie, juice, coffee, etc.
2. Create the EXACT drink the user requested.
3. Instructions = clear step-by-step blending/mixing/brewing directions.
4. Nutrition must be realistic for the drink size.
5. Apply all dietary requirements strictly.
6. starchyCarbs = grams from starchy ingredients (oats, banana, dates, grains). fibrousCarbs = grams from fibrous ingredients (berries, leafy greens). Must sum to <= total carbs.
`;

  const OpenAI = (await import('openai')).default;
  const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });

  const completion = await openai.chat.completions.create({
    model: 'gpt-4o',
    messages: [{ role: 'user', content: prompt }],
    response_format: { type: 'json_object' },
  });

  const rawText = completion.choices[0]?.message?.content || '{}';
  let bev: any;
  try {
    bev = JSON.parse(rawText);
  } catch {
    throw new Error('[CREATE-WITH-CHEF/BEVERAGE] Failed to parse beverage JSON from GPT');
  }

  const ingredients = normalizeIngredients(bev.ingredients || []);

  const nutrition = bev.nutrition || {};

  // Use AI-returned starchyCarbs/fibrousCarbs when present; fall back to
  // splitting total carbs proportionally (beverages are typically fibrous-dominant).
  const totalCarbs   = Number(nutrition.carbs)       ?? 0;
  const starchyCarbs = Number(nutrition.starchyCarbs) || 0;
  const fibrousCarbs = Number(nutrition.fibrousCarbs) || Math.max(0, totalCarbs - starchyCarbs);

  const unifiedMeal: UnifiedMeal = {
    id: `chef-bev-${Date.now()}`,
    name: bev.name || description,
    description: bev.description || '',
    ingredients,
    instructions: bev.instructions || '',
    calories: Number(nutrition.calories) || 0,
    protein: Number(nutrition.protein) || 0,
    carbs: totalCarbs,
    starchyCarbs,
    fibrousCarbs,
    fat: Number(nutrition.fat) || 0,
    cookingTime: '5 minutes',
    difficulty: 'Easy',
    imageUrl: '/images/fallback/meal.svg',
    medicalBadges: [],
    source: 'ai',
    mealType: 'beverages',
  };
  // Ingredient evidence replaces the estimate before any clinical check reads it.
  applyIngredientNutritionWhenComplete(unifiedMeal);

  console.log(`✅ [CREATE-WITH-CHEF/BEVERAGE] Generated: ${unifiedMeal.name}`);

  // ── Post-generation protocol scan (full envelope + PIN override context) ──
  // Runs against the FULL envelope; overriddenAllergens suppresses only the
  // exact allergen(s) a valid Safety PIN authorized. All other allergies,
  // dietary rules, and avoidances remain enforced.
  const _bevScan = scanGeneratedOutput(unifiedMeal, envelope, {
    generatorName: 'create_with_chef_beverage',
    overriddenAllergens: overriddenAllergens?.length ? overriddenAllergens : undefined,
  });
  if (!_bevScan.passed) {
    console.error(`🚫 [CREATE-WITH-CHEF/BEVERAGE] Post-gen protocol scan FAILED — ${_bevScan.message}`);
    return {
      success: false,
      source: 'error',
      error: _bevScan.message || 'Generated beverage did not pass your dietary safety requirements. Please try again.',
    };
  }

  // ── GLP-1 post-generation macro validation ───────────────────────────────
  // Prompt-level guidance alone is not sufficient for clinical enforcement.
  // Validate the generated beverage against the patient's resolved fat ceiling,
  // calorie target, and protein floor before returning it.
  if (glp1Targets) {
    const glp1BevCheck = validateMealForDiet(
      {
        name: unifiedMeal.name,
        ingredients: unifiedMeal.ingredients.map(i => ({ name: i.name })),
        macros: {
          calories: unifiedMeal.calories,
          protein: unifiedMeal.protein,
          fat: unifiedMeal.fat,
          carbs: unifiedMeal.carbs ?? undefined,
        },
      },
      null,
      undefined,
      true, // beverages are snack-equivalent for GLP-1 sizing
      glp1Targets,
    );
    if (!glp1BevCheck.isValid) {
      console.error(
        `🚫 [CREATE-WITH-CHEF/BEVERAGE/GLP-1] Post-gen validation FAILED — ` +
        `${glp1BevCheck.violations.join('; ')} | ` +
        `${unifiedMeal.calories}kcal / ${unifiedMeal.protein}g prot / ${unifiedMeal.fat}g fat`
      );
      throw new Error(
        `[GLP-1] Generated beverage exceeds clinical limits: ${glp1BevCheck.violations.join('; ')}`
      );
    }
    console.log(
      `✅ [CREATE-WITH-CHEF/BEVERAGE/GLP-1] Post-gen validation PASSED — ` +
      `"${unifiedMeal.name}" ${unifiedMeal.calories}kcal / ${unifiedMeal.protein}g prot / ${unifiedMeal.fat}g fat`
    );
  }

  return {
    success: true,
    meal: unifiedMeal,
    meals: [unifiedMeal],
    source: 'ai',
  };
}

export async function generateFromDescriptionUnified(
  description: string,
  mealType: string,
  userId?: string,
  dietType?: DietType,
  starchContext?: StarchContext,
  nutritionStrategy?: NutritionStrategyContext,
  strictMode: boolean = false,
  skipImage: boolean = false,
  explicitOverride?: ExplicitOverride | null,
  diversityContext?: { usedBases: Record<string, number>; usedTypes: Record<string, number> } | null,
  dietPhase?: string,
  remainingMacros?: { protein?: number; carbs?: number; fat?: number; calories?: number },
  builderMode?: BuilderMode,
  performanceSessionContext?: {
    sessionType: string;
    sessionLabel: string;
    reasoning: string;
    starchyCarbs_g?: number;
    fibrousCarbs_g?: number;
  },
  generationContext?: string,
  glp1Targets?: ResolvedGLP1Targets,
  preferredLanguage?: string,
  dietaryRestrictionsOverride?: string[],
  servings?: number,
  clinicalGenerationContext?: string,
  /** Allergens authorized by a valid Safety PIN override for this request only.
   *  Excluded from the allergy prompt block and from post-gen re-blocking. */
  overriddenAllergens?: string[],
  humanFoodExecutionState?: import("./humanFoodContext/requestExecutionState").HumanFoodRequestExecutionState,
  protocolEnvelope?: UserProtocolEnvelope,
  diabetesAttempt?: DiabetesGenerationAttempt,
  diabetesSubjectScope?: MealGenerationRequest["diabetesSubjectScope"],
  requestedMacroTargets?: RequestedMealMacroTargets,
  chefFoodContext?: import("../../shared/humanFoodContext").HumanFoodContext,
  allowRecipePreview: boolean = false,
): Promise<MealGenerationResponse> {
  let requestedMacros: RequestedMealMacroConstraint[];
  try {
    requestedMacros = resolveRequestedMealMacros(requestedMacroTargets);
  } catch (error) {
    return {
      success: false,
      source: 'error',
      error: error instanceof Error ? error.message : "Invalid requested meal macros.",
    };
  }
  const requestedMacroPrompt = buildRequestedMealMacroPrompt(requestedMacros);
  // Ordinary daily macro goals must not reappear as hard ceilings in a
  // secondary guardrail or the beverage branch. Explicit recipe targets and
  // independently resolved clinical restrictions are still handled separately.
  const chefGuardrailBudget = remainingMacros;
  if (diabetesSubjectScope === "household") {
    if (diabetesAttempt || !protocolEnvelope) throw new ProtocolContextUnavailableError();
    userId = undefined;
  }
  const resolvedDiabetesAttempt = await getDiabetesAttemptForBuilder(
    userId,
    dietType,
    diabetesAttempt,
    diabetesSubjectScope,
  );
  const validMealType = normalizeMealType(mealType);
  const requestedServings = Math.max(1, Math.min(10, Math.round(servings ?? 1)));

  // Daily starch state is optional planning guidance, not an ingredient ban.

  // ── INTENT DETECTION: Is the user asking for a drink? ────────────────────
  // User intent takes absolute priority over slot context.
  // "Make me a protein shake" in the breakfast slot → beverage pipeline.
  // No redirect, no popup — completely seamless.
  const beverageIntent = detectBeverageIntent(description);
  if (beverageIntent) {
    const beverageResult = await generateBeverageFromDescription(
      requestedMacroPrompt ? `${description}\n\n${requestedMacroPrompt}` : description,
      beverageIntent,
      userId,
      dietType,
      mealType,
      starchContext,       // server-authoritative starch constraints (forceStarch already cleared above)
      chefGuardrailBudget, // ordinary goals; starch/clinical authority is separate
      glp1Targets,         // patient-specific clinical targets for post-gen validation
      preferredLanguage,   // language instruction so beverage name/description are in user's language
      overriddenAllergens, // Safety-PIN-authorized allergen(s) for this request only
      resolvedDiabetesAttempt,
      protocolEnvelope,
      diabetesSubjectScope,
    );
    if (beverageResult.success && requestedMacros.length) {
      const violations = validateRequestedMealMacros(beverageResult.meal ?? {}, requestedMacros);
      if (violations.length) {
        return { success: false, source: 'error', error: `The beverage could not meet your requested meal macros. ${violations.join(" ")}` };
      }
    }
    return resolvedDiabetesAttempt && userId
      ? validateAndStampDiabetesResult(beverageResult, userId, validMealType, resolvedDiabetesAttempt)
      : beverageResult;
  }

  // Auto-detect starchy foods in user's description and force starch if found
  // Uses shared STARCHY_KEYWORDS — same list the client uses for the indicator
  // The starch coaching system should NEVER override explicit user requests
  if (starchContext && !starchContext.forceStarch && !starchContext.forceFiberBased) {
    const descLower = description.toLowerCase();
    const userRequestedStarch = STARCHY_KEYWORDS.some(kw => descLower.includes(kw));
    if (userRequestedStarch) {
      starchContext = { ...starchContext, forceStarch: true };
      console.log(`🥔 [StarchOverride] User explicitly requested starchy food in "${description}" — forcing starch inclusion`);
    }
  }
  
  // Get starch placement decision
  const starchPlacement = determineStarchPlacement(validMealType, starchContext);
  const starchGuidance = buildStarchGuidance(validMealType, starchContext);
  // Gate: recipe-sensitive dishes (cakes, bread, pasta, confections) must not receive
  // vegetable strategy injection — spinach does not belong in strawberry cake.
  const isRecipeModeDish = isRecipeSensitiveDish(description);
  const vegetableStrategyGuidance = (!strictMode && nutritionStrategy && !isRecipeModeDish) ? buildVegetableStrategyPrompt(nutritionStrategy) : '';
  if (isRecipeModeDish && nutritionStrategy && !strictMode) {
    console.log(`🚫 [VegStrategy] Suppressed for recipe-sensitive dish: "${description.slice(0, 50)}"`);
  }
  
  console.log(`👨‍🍳 Create With Chef: Generating meal from description: "${description}" for ${validMealType}${dietType ? ` (diet: ${dietType})` : ''} | Starch: ${starchPlacement.shouldIncludeStarch ? 'YES' : 'NO'} (${starchPlacement.reason})${vegetableStrategyGuidance ? ' | 🥦 VegStrategy: ON' : ''}`);
  
  try {
    await ensureHubsRegistered();

    // ── Load protocol envelope FIRST (authoritative resolved nutritional identity) ──
    const chefEnvelope = protocolEnvelope ?? (userId
      ? diabetesSubjectScope === "personal"
        ? await loadGenerationProtocolEnvelope(userId, resolvedDiabetesAttempt, { personalSubject: true })
        : await loadGenerationProtocolEnvelope(userId, resolvedDiabetesAttempt)
      : buildGuestEnvelope());

    // ── Centralized multi-hub resolution: enforce ALL simultaneous active hubs ──
    // Selecting a different builder (e.g. general-nutrition, beachbody) may shape
    // presentation, but NEVER silently deactivates active mandatory clinical hubs.
    let multiHubCoupling: ResolvedMultiHubCoupling = {
      primaryHubType: null,
      primaryCoupling: null,
      activeHubTypes: [],
      couplings: [],
      constraintIntersection: { blockedIngredients: [], advisoryNotes: [] },
      conflicts: [],
      combinedPromptFragment: null,
    };
    let hubCoupling: HubCouplingResult | null = null;
    let effectiveHubType: HubType | null = null;

    if (userId) {
      try {
        multiHubCoupling = await resolveMultiHubCoupling({
          userId,
          mealType: validMealType,
          requestedDietType: dietType,
          envelope: chefEnvelope,
          diabetesAttempt: resolvedDiabetesAttempt,
        });
        effectiveHubType = multiHubCoupling.primaryHubType;
        hubCoupling = multiHubCoupling.primaryCoupling
          ? {
              ...multiHubCoupling.primaryCoupling,
              promptFragment: multiHubCoupling.combinedPromptFragment ?? multiHubCoupling.primaryCoupling.promptFragment,
            }
          : null;
        if (multiHubCoupling.activeHubTypes.length > 0) {
          console.log(`🔌 Multi-hub coupling loaded: [${multiHubCoupling.activeHubTypes.join(', ')}] (primary: ${effectiveHubType})`);
        }
      } catch (err) {
        if (err instanceof ProtocolConflictError) {
          return {
            success: false,
            source: 'error',
            error: err.message,
          };
        }
        if (err instanceof MultiHubResolutionUnavailableError || resolvedDiabetesAttempt) {
          throw new ProtocolContextUnavailableError();
        }
        console.error(`🚫 Failed to load multi-hub coupling — failing closed:`, err);
        throw new ProtocolContextUnavailableError();
      }
    }

    // Temporary diet override replaces the profile diet for this generation.
    // Hard restrictions (allergies, medical, procedural rules) always come from chefEnvelope unchanged.
    const chefDietRestrictions: string[] = (dietaryRestrictionsOverride && dietaryRestrictionsOverride.length > 0)
      ? dietaryRestrictionsOverride
      : chefEnvelope.dietaryIdentity;
    if (dietaryRestrictionsOverride?.length) {
      console.log(`🔀 [CREATE-WITH-CHEF] Diet override: [${dietaryRestrictionsOverride.join(', ')}] replaces profile diet [${chefEnvelope.dietaryIdentity.join(', ')}]`);
    }

    // Build the protocol block from the EFFECTIVE diet identity — not the raw profile envelope.
    // Without this, a vegan-profile + keto-override request emits a "vegan diet" instruction
    // block into the LLM prompt even though post-gen validation uses keto.
    // Only dietaryIdentity is substituted; allergies, medical, avoidances, and procedural
    // rules are preserved unchanged from the original chefEnvelope.
    const _effectiveChefEnvelope = (dietaryRestrictionsOverride && dietaryRestrictionsOverride.length > 0)
      ? { ...chefEnvelope, dietaryIdentity: dietaryRestrictionsOverride }
      : chefEnvelope;
    // PIN allergen override — remove the explicitly authorized allergen(s) from
    // the PROMPT envelope only, so the LLM is not instructed to exclude the
    // ingredient the user just unlocked. The post-gen scan still runs against
    // the full envelope with overriddenAllergens context, which suppresses only
    // the authorized allergen's derivatives — all other allergies stay enforced.
    // Exact canonical-key matching only (allergenKeysMatch) — never substring:
    // a "fish" override must not strip the distinct "shellfish" allergy.
    const _chefPromptEnvelope = (overriddenAllergens?.length ?? 0) > 0
      ? {
          ..._effectiveChefEnvelope,
          allergies: _effectiveChefEnvelope.allergies.filter(
            a => !overriddenAllergens!.some(oa => allergenKeysMatch(a, oa))
          ),
        }
      : _effectiveChefEnvelope;
    if (overriddenAllergens?.length) {
      console.log(`🔓 [CREATE-WITH-CHEF] PIN allergen override active — [${overriddenAllergens!.join(', ')}] excluded from prompt block; all other allergies enforced`);
    }
    const chefProtocolBlock = enforceBeforeGenerate(_chefPromptEnvelope, {
      generatorName: 'create_with_chef',
      ingredientSpecification: { sourceType: 'generated_recipe' },
      actorId: userId ?? undefined,
    }).combined;

    const descMeasurementSystem: MeasurementSystem = chefEnvelope.measurementSystem ?? "imperial";
    if (chefProtocolBlock) {
      console.log(`🥗 [CREATE-WITH-CHEF] Protocol enforcement active: ${chefDietRestrictions.join('|') || 'guest'}`);
    }

    // ── Load behavioral preference profile (soft hints — after protocol, before prompt) ─
    let behavioralMemorySection = "";
    if (userId) {
      try {
        const behavioralProfile = await derivePreferenceProfile(userId);
        if (behavioralProfile) {
          behavioralMemorySection = buildBehavioralMemoryPromptSection(behavioralProfile, {
            suppressHistoricalCuisines: Boolean(chefEnvelope.cuisinePreference),
            activeConstraints: chefEnvelope,
          });
          console.log(`🧠 [BehavioralMemory] Profile loaded — ${behavioralProfile.auditMeta.evidenceCount} signals | proteins: ${behavioralProfile.patterns.prefersProteins.join(", ") || "none"} | cuisines: ${chefEnvelope.cuisinePreference ? `suppressed (explicit=${chefEnvelope.cuisinePreference})` : (behavioralProfile.patterns.prefersCuisines.join(", ") || "none")}`);
        } else {
          console.log(`🧠 [BehavioralMemory] No preference history yet for user ${userId.slice(0, 8)}`);
        }
      } catch (err) {
        console.warn("⚠️ [BehavioralMemory] Could not derive preference profile:", err);
      }
    }

    // ── Load thyroid-support flag (additive modifier, separate from primary protocol) ─
    // Activates when user's specialtyCondition = 'thyroid-support'. Runs alongside
    // anti-inflammatory as a modifier, never overrides the primary protocol chain.
    let thyroidSupportActive = false;
    if (userId) {
      try {
        const [thyroidUser] = await db
          .select({ specialtyCondition: users.specialtyCondition, specialtyConditions: users.specialtyConditions })
          .from(users).where(eq(users.id, userId)).limit(1);
        const _thyroidSCs: string[] = (thyroidUser?.specialtyConditions as string[]) || (thyroidUser?.specialtyCondition ? [thyroidUser.specialtyCondition] : []);
        thyroidSupportActive = thyroidUser?.specialtyCondition === 'thyroid-support' || _thyroidSCs.includes('thyroid-support');
        if (thyroidSupportActive) {
          console.log(`🦋 [THYROID] Thyroid support modifier active for user ${userId.slice(0, 8)}`);
        }
      } catch {
        // Non-fatal — thyroid check degrades gracefully
      }
    }

    // ── Load oncology-support context if active ─────────────────────────────
    // Activation: dietType === 'oncology-support' OR description text mentions oncology/cancer protocol
    let oncologyCtx: OncologySupportContext | null = null;
    let oncologyPromptSection = "";
    const descriptionMentionsOncology = /oncolog|cancer[\s\-]?support|cancer[\s\-]?protocol/i.test(description || "");
    const oncologyTriggered = dietType === 'oncology-support' || descriptionMentionsOncology ||
      (oncologySymptomPriorityEnabled() && !!chefEnvelope.oncologySupportContext?.enabled);
    if (isOncologySupportEnabled() && oncologyTriggered && userId) {
      try {
        // Development uses the already-authorized nutrition subject, never a
        // second actor lookup that could overwrite a delegated client's symptoms.
        let rawCtx = chefEnvelope.oncologySupportContext as OncologySupportContext | null ?? null;
        if (!oncologySymptomPriorityEnabled()) {
          const [oncologyUser] = await db.select({ oncologySupportContext: users.oncologySupportContext })
            .from(users).where(eq(users.id, userId)).limit(1);
          rawCtx = oncologyUser?.oncologySupportContext as OncologySupportContext | null ?? null;
        }
        if (rawCtx?.enabled) {
          oncologyCtx = rawCtx;
          oncologyPromptSection = buildOncologySupportPrompt(rawCtx);
          const trigger = dietType === 'oncology-support' ? 'dietType' : 'text intent';
          console.log(`🔬 [CREATE-WITH-CHEF] Oncology-support context loaded (trigger: ${trigger})`);
        } else {
          // No DB context but oncology triggered: apply default hard-block
          oncologyPromptSection = buildOncologySupportPrompt({
            enabled: true,
            symptoms: [],
            emphasis: { highProteinNutrientDensity: true },
            source: "self",
            updatedBy: null,
            updatedAt: null,
          });
          console.log(`🔬 [CREATE-WITH-CHEF] Oncology-support active (default context — no DB record)`);
        }
      } catch (err) {
        console.warn("⚠️ [CREATE-WITH-CHEF] Could not load oncology context:", err);
      }
    }

    const OpenAI = (await import('openai')).default;
    const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
    
    const diversityGuidance = buildDiversityGuidance(diversityContext);
    if (diversityGuidance) {
      console.log(`🌈 [DiversityRule] Injecting diversity guidance into prompt`);
    }

    const oncologyTransformationRule = oncologyPromptSection
      ? `\nTRANSFORMATION RULE: If the requested dish is traditionally prepared with ingredients that violate the above constraints (e.g., added sugar, honey, brown sugar, processed meats), you MUST reinterpret it into a fully compliant version while preserving its cultural identity and spirit. The dish concept should remain recognizable — only non-compliant components are replaced with protocol-safe alternatives. Example: "soul food spareribs" → dry-rubbed oven-baked spareribs with turmeric-garlic spice rub, sweet potato wedges, and braised collard greens — no added sugar, no honey glaze.\n`
      : "";

    let basePrompt = `You are a professional chef creating a personalized meal recipe.
${chefProtocolBlock ? `\n${chefProtocolBlock}\n` : ""}${oncologyPromptSection ? `\n${oncologyPromptSection}\n` : ""}${oncologyTransformationRule}${behavioralMemorySection ? `\n${behavioralMemorySection}\n` : ""}
TASK: Create a complete ${validMealType} recipe for ${requestedServings} serving(s) based on this request: "${description}"

REQUIREMENTS:
- Create a delicious, well-balanced meal that matches the user's description
- Include realistic ingredients with precise quantities
- INGREDIENT FORM ACCURACY: Specify fresh, frozen, dried, canned, raw, cooked, or precooked whenever the form affects preparation, quantity, or nutrition. Examples: fresh sliced peaches versus canned peaches in juice (drained); dried lentils versus canned lentils (drained); uncooked rice versus cooked rice; raw chicken versus precooked chicken.
- PREPARATION CONSISTENCY: Instructions must match the ingredient forms and quantities. Dried beans and lentils require appropriate cooking with liquid and time; canned versions require draining or rinsing when appropriate. Do not instruct users to cook already-cooked ingredients as though they were raw.
- NUTRITION CONSISTENCY: Base nutritional estimates on the specified ingredient forms and actual quantities, including drained versus undrained canned ingredients. Preserve all dietary, allergy, and clinical requirements.
- Provide detailed step-by-step cooking instructions as an array of ordered strings, one cooking action per element (no embedded numbering or combined actions)
- Include accurate nutritional estimates with SEPARATE carb types
- Make the recipe achievable for home cooks
${starchGuidance}
${diversityGuidance ? `\n${diversityGuidance}\n` : ""}${vegetableStrategyGuidance ? `\n${vegetableStrategyGuidance}\n` : ''}
CARBOHYDRATE BREAKDOWN (CRITICAL):
- starchyCarbs: Carbs from rice, pasta, bread, potatoes, grains, beans, corn, oats
- fibrousCarbs: Carbs from vegetables, leafy greens, broccoli, peppers, onions, mushrooms
${hubCoupling?.promptFragment?.userPromptAddition || ''}
INGREDIENT MEASUREMENT RULES (NON-NEGOTIABLE):
Every ingredient MUST use a precise, measurable quantity. No vague units. No guessing.
${getMeasurementPromptBlock(descMeasurementSystem)}
FORBIDDEN VAGUE UNITS — NEVER use: "to taste", "as needed", "dash", "handful", "serving", "servings", "unit", "units", "knob", "inch", "slice", "slices", or count units ("each", "piece", "small", "medium", "large", "whole") for meats, seafood, cheeses, oils, fats, grains, pasta, nuts, or sweeteners.

${buildIngredientSpecificationPromptBlock({
  sourceType: "generated_recipe",
  language: resolveRequestLanguagePreference(preferredLanguage ?? chefEnvelope.preferredLanguage) === "es" ? "es" : "en",
})}

FORMAT: Return as JSON object:
{
  "name": "Creative meal name based on the description",
  "description": "Brief 1-2 sentence appetizing description",
  "ingredients": [
    {"name": "raw boneless skinless chicken breast", "quantity": "6", "unit": "oz"},
    {"name": "broccoli florets", "quantity": "2", "unit": "cup"},
    {"name": "olive oil", "quantity": "1", "unit": "tbsp"}
  ],
   "instructions": ["Prepare the ingredients.", "Cook the components.", "Finish and serve."],
  "calories": number (per-serving calories — total recipe = this × ${requestedServings}),
  "protein": number (grams),
  "starchyCarbs": number (grams from starches: rice, pasta, bread, potatoes, grains),
  "fibrousCarbs": number (grams from vegetables and fibrous sources),
  "fat": number (grams),
  "cookingTime": "X minutes",
  "difficulty": "Easy" or "Medium" or "Hard",
  "substitutionNotes": ["1-sentence explanation per substitution made due to nutrition strategy, e.g. Rice was replaced with cauliflower rice to match your low-starch plan. Omit this field entirely if no substitutions were made."]
}

Create the recipe for: "${description}"${requestedMacroPrompt ? `\n\n${requestedMacroPrompt}` : ""}

STRICT INGREDIENT MEASUREMENT UNITS (MANDATORY — recipes with unsupported units are rejected):
${INGREDIENT_MEASUREMENT_GUIDANCE}
- ADJUSTABLE PREPARATION QUANTITIES: When a dish uses an adjustable liquid, seasoning, or frying medium, ALWAYS provide an explicit positive numeric starting quantity and supported unit in the ingredient row (for example: "0.25" + "tsp" for seasoning, "0.5" + "cup" for dough/simmering liquid, "1.5" + "cup" for a deep-frying oil bath labeled "for deep frying" in "name"), and place any adjustment guidance (such as "adjust liquid for dough consistency" or "season to taste") in "instructions" — NEVER in "quantity" or "unit". Preserve strict measured quantities for calorie-dense, sodium-sensitive, and clinically restricted ingredients.
- Convert unsupported whole/aromatic/produce items to measured mass or volume (e.g. ginger -> "1 tbsp grated fresh ginger", flatbread/roti -> "2 oz whole wheat roti").`;

    // Apply diet-specific guardrails — skip dietary rules when strictMode is ON
    // (guardrails inject balance/wholefood rules that add unwanted ingredients).
    // GLP-1 is a mandatory medical protocol and is always injected regardless
    // of strictMode — it is not a dietary preference the user can override.
    let prompt: string;
    if (strictMode) {
      prompt = `${basePrompt}\n\n${buildStrictModeBlock(description)}`;
      console.log(`🔒 [StrictMode] Dietary guardrails skipped — user override active`);
    } else {
      const guardrailResult = applyGuardrails(
        basePrompt,
        dietType || null,
        validMealType,
        dietPhase as any,
        chefGuardrailBudget,
        builderMode,
        undefined,    // dailyProteinTarget — not used here
        glp1Targets   // personalized GLP-1 targets from canonical resolver
      );
      prompt = guardrailResult.modifiedPrompt;
      if (guardrailResult.appliedRules.length > 0) {
        console.log(`🛡️ Applied guardrails: ${guardrailResult.appliedRules.join(', ')}`);
      }
    }
    // GLP-1 medical overlay — applied AFTER the strict/non-strict block so it
    // is never skipped by strictMode.  The overlay is a no-op when glp1Targets
    // is undefined (non-GLP-1 user or resolver not yet loaded).
    if (glp1Targets && strictMode) {
      prompt = prompt + buildGLP1ConstraintOverlay(validMealType, glp1Targets);
      console.log(
        `💊 [StrictMode/GLP-1] Medical overlay injected: ` +
        `${glp1Targets.resolvedMealCalories}kcal / ${glp1Targets.maximumToleratedFatGrams}g fat-ceiling`
      );
    }

    // EXPLICIT OVERRIDE INJECTION: user confirmed a builder guardrail conflict
    // Must be appended AFTER guardrails so it takes final precedence in the prompt
    if (explicitOverride?.confirmed && explicitOverride.item) {
      const overrideInstruction = `\n\nEXPLICIT USER REQUEST — MANDATORY: The user has explicitly requested "${explicitOverride.item}". You MUST include it in this meal. Do NOT substitute or remove it. You may only adjust the portion size, cooking method, or sides to best fit the plan. Never say it is "not allowed" or omit it.`;
      prompt = prompt + overrideInstruction;
      console.log(`✅ [ExplicitOverride] Injected override for "${explicitOverride.item}"`);
    }

    // Canonical HFC and other request-scoped generation context must reach the
    // actual model prompt. Keep it below explicit request/override instructions
    // and above specialized Performance authority.
    if (generationContext) {
      prompt += `\n\n=== AUTHORITATIVE REQUEST AND HUMAN FOOD CONTEXT ===\n${generationContext}`;
    }
    const componentGuidance = fromScratchComponentGuidance(description, chefDietRestrictions);
    if (componentGuidance) prompt += `\n\n${componentGuidance}`;

    // PERFORMANCE SESSION COACHING INJECTION
    // Appended after HFC so the session type keeps final authority over ingredient
    // selection, portion size, and carb composition.
    if (performanceSessionContext) {
      const psc = performanceSessionContext;
      const carbLine = (psc.starchyCarbs_g != null && psc.fibrousCarbs_g != null)
        ? `\n- Starchy carb budget: ${psc.starchyCarbs_g}g (rice, oats, sweet potato, cream of rice, white potato)\n- Fibrous carb target: ${psc.fibrousCarbs_g}g (vegetables only — broccoli, spinach, asparagus, green beans, zucchini)`
        : psc.starchyCarbs_g != null
        ? `\n- Starchy carb budget: ${psc.starchyCarbs_g}g (glycogen-supporting carbs — rice, oats, sweet potato)`
        : '';
      const sessionBlock = `

=== PERFORMANCE COACHING CONTEXT (MANDATORY) ===
Today's training session: ${psc.sessionLabel} (${psc.sessionType})
${psc.reasoning}${carbLine}

This meal MUST reflect today's training demands:
- STRENGTH / POWER day → higher starchy carbs for glycogen replenishment, moderate fat, high protein
- ENDURANCE day → highest carb content, lean protein, minimal fat
- RECOVERY / REST day → reduced carbs, anti-inflammatory ingredients prioritized (omega-3 fish, turmeric, ginger, tart cherries, colorful vegetables), no heavy starchy carbs
- COMPETITION day → maximum carb availability, easily digestible foods, nothing new or unfamiliar
- OFF day → lean protein + vegetables, minimal starchy carbs

Do NOT generate a generic meal. Composition, portions, and ingredients must align with: ${psc.sessionLabel}.`;
      prompt = prompt + sessionBlock;
      console.log(`🏋️ [PerformanceSession] Injected session context: ${psc.sessionType} (${psc.sessionLabel})`);
    }

    // TRAINING-DAY GENERATION CONTEXT INJECTION
    // Appended after performanceSessionContext so both can coexist; generationContext
    // is a lighter-weight signal used when a full performanceSessionContext isn't available.
    if (generationContext && !performanceSessionContext) {
      const generationSignals = new Set(
        generationContext.split(/\r?\n/).map(value => value.trim()).filter(Boolean),
      );
      if (generationSignals.has('performance_training_day')) {
        prompt = prompt + `\n\n=== TRAINING DAY MEAL CONTEXT ===\nThis meal is being generated for an active training day. Prioritise complex carbohydrates for glycogen support (oats, sweet potato, rice, whole grains), lean high-quality protein for muscle repair, and moderate healthy fat. Avoid heavy, sluggish, or high-fat meals that would impair performance or recovery.`;
        console.log(`🏃 [GenerationContext] Injected training-day fuelling guidance`);
      } else if (generationSignals.has('rest_day')) {
        prompt = prompt + `\n\n=== REST DAY MEAL CONTEXT ===\nThis meal is being generated for a rest/recovery day. Reduce starchy carbohydrates relative to training days. Prioritise anti-inflammatory ingredients (omega-3 rich fish, leafy greens, colourful vegetables, turmeric, ginger), high protein for muscle repair, and healthy fats. Keep total carbs moderate.`;
        console.log(`🧘 [GenerationContext] Injected rest-day recovery guidance`);
      }
    }

    const messages: Array<{ role: 'system' | 'user'; content: string }> = [];
    const hubSystemPrompt = hubCoupling?.promptFragment?.systemPrompt;
    const fallbackSystemPrompt = getSystemPromptForDiet(dietType || null);
    const systemPrompt = hubSystemPrompt || fallbackSystemPrompt;
    if (systemPrompt) {
      messages.push({ role: 'system', content: systemPrompt });
    }
    // Language instruction — mirrors the craving path (line 832): if the user has selected a
    // non-English preferredLanguage, prepend the MANDATORY language requirement so the AI
    // generates meal names, descriptions, and instructions in the user's language.
    const chefLangInstruction = getLanguageInstruction(preferredLanguage);
    const chefPrompt = chefLangInstruction ? `${chefLangInstruction}\n\n${prompt}` : prompt;
    messages.push({ role: 'user', content: chefPrompt });

    // Pre-build a relaxed prompt for BeachBody — strips remaining macro ceilings so the AI
    // isn't trapped in an impossible constraint on the final retry attempt.
    // Respects all clean-eating and phase rules; only the remaining-budget block is omitted.
    let relaxedMessages: Array<{ role: 'system' | 'user'; content: string }> | null = null;
    if (dietType === 'beachbody' && remainingMacros && !strictMode) {
      const relaxedGuardrail = applyGuardrails(basePrompt, 'beachbody', validMealType, dietPhase as any, undefined);
      relaxedMessages = [];
      if (systemPrompt) relaxedMessages.push({ role: 'system', content: systemPrompt });
      const relaxedChefPrompt = chefLangInstruction ? `${chefLangInstruction}\n\n${relaxedGuardrail.modifiedPrompt}` : relaxedGuardrail.modifiedPrompt;
      relaxedMessages.push({ role: 'user', content: relaxedChefPrompt });
    }

    // Clinical adaptation contexts (diabetic carb ceiling / GLP-1 fat ceiling)
    // get extra attempts: naturally carb/fat-heavy dishes (gumbo, paella, pasta)
    // often need more than two passes to be adapted into the clinical envelope,
    // and the post-gen clinical gate in routes.ts hard-rejects non-compliant
    // results. The final attempt also receives a targeted adaptation pass below.
    //
    // Activation is driven by the SERVER-AUTHORITATIVE clinicalGenerationContext
    // (from the chef budget resolver) — not just client dietType — so a
    // profile-confirmed diabetic gets adaptation retries regardless of which
    // builder diet the client selected.
    const {
      active: clinicalAdaptationActive,
      diabeticActive: diabeticClinicalActive,
      glp1Active: glp1ClinicalActive,
    } = isClinicalAdaptationActive(clinicalGenerationContext, dietType, !!glp1Targets);
    const clinicalFatCeiling = glp1Targets?.maximumToleratedFatGrams;
    const MAX_REGENERATION_ATTEMPTS = clinicalAdaptationActive ? 4 : 2;
    let finalMealData: any = null;
    let requestedMacroNotice: string | undefined;
    let attemptCount = 0;
    let lastFixHint: string | null = null;
    let previousRejectedCandidate: UnifiedMeal | null = null;
    const rejectionTools = humanFoodExecutionState
      ? await import("./humanFoodContext/requestExecutionState")
      : null;
    let substitutionPassUsed = false;
    let specRepairUsed = false;
    type TargetedSpecRepairState = {
      baseMealJson: string;
      baseName: string;
      ingredientCount: number;
      baseQuantities: Array<{ quantity: string; unit: string }>;
      baseInstructions: string[];
      baseNutrition: {
        calories: unknown;
        protein: unknown;
        starchyCarbs: unknown;
        fibrousCarbs: unknown;
        fat: unknown;
      };
      repairLines: string[];
    };
    let pendingTargetedSpecRepair: TargetedSpecRepairState | null = null;
    const specLang: "en" | "es" =
      resolveRequestLanguagePreference(preferredLanguage ?? chefEnvelope.preferredLanguage) === "es" ? "es" : "en";
    const buildEarlySpecHint = (rawIngredients: unknown): string => {
      if (!Array.isArray(rawIngredients)) return "";
      const findings = validateIngredientSpecifications(
        rawIngredients.map((item: any) =>
          typeof item === "string"
            ? { name: item }
            : {
                name: item?.name || item?.item || "",
                quantity: item?.quantity,
                amount: item?.amount,
                unit: item?.unit,
                notes: item?.notes,
                preparationNote: item?.preparationNote,
              }
        ),
        { sourceType: "generated_recipe", language: specLang },
      );
      if (findings.length === 0) return "";
      return (
        " ALSO FIX INGREDIENT SPECIFICATIONS: " +
        findings
          .slice(0, 8)
          .map(f => `Ingredient "${f.ingredientName}": ${f.repairHint}`)
          .join(" ")
      );
    };
    // undefined = no validation context (non-vegan/vegetarian/pescatarian or legacy path)
    // true  = compliance confirmed   false = compliance failed / unresolvable
    let dietaryComplianceVerified: boolean | undefined = undefined;

    // One rule for both nutrition checks: a preview only where nothing needs a number.
    const previewPermitted = () => recipePreviewPermitted({
      accepted: allowRecipePreview,
      envelope: chefEnvelope,
      numericClinicalAuthority: Boolean(glp1Targets || resolvedDiabetesAttempt || clinicalGenerationContext ||
        multiHubCoupling.couplings.length || dietType === "diabetic" || dietType === "glp1"),
      requestedTargets: requestedMacros.length > 0,
    });
    while (attemptCount < MAX_REGENERATION_ATTEMPTS) {
      attemptCount++;
      const activeTargetedSpecRepair: TargetedSpecRepairState | null = pendingTargetedSpecRepair;
      pendingTargetedSpecRepair = null;
      if (!activeTargetedSpecRepair && previousRejectedCandidate && humanFoodExecutionState && rejectionTools) {
        rejectionTools.recordRejectedHumanFoodCandidate(
          humanFoodExecutionState,
          previousRejectedCandidate,
        );
        lastFixHint = [
          lastFixHint,
          rejectionTools.buildRejectedCandidatePrompt(humanFoodExecutionState),
        ].filter(Boolean).join(" ");
        previousRejectedCandidate = null;
      }

      // On the last retry for BeachBody with remaining macros: switch to the relaxed prompt
      // (no budget ceilings) so the AI can still produce a clean compliant meal even when
      // the remaining budget math would make the constraint unsolvable.
      const isLastAttempt = attemptCount === MAX_REGENERATION_ATTEMPTS;
      const useRelaxedPrompt = !activeTargetedSpecRepair && isLastAttempt && relaxedMessages !== null;
      const currentMessages = activeTargetedSpecRepair
        ? [
            ...(systemPrompt ? [{ role: 'system' as const, content: systemPrompt }] : []),
            {
              role: 'user' as const,
              content:
                `TARGETED INGREDIENT SPECIFICATION REPAIR (NO SUBSTITUTIONS, NO INVENTED ATTRIBUTES).\n` +
                `The following recipe already passed safety, dietary, clinical, measurement, and calorie checks, ` +
                `but specific ingredient labels need explicit form/cut/state qualifiers consistent with the recipe's own preparation steps.\n\n` +
                `RULES (MANDATORY):\n` +
                `- Return the SAME JSON object structure with the EXACT SAME ${activeTargetedSpecRepair.ingredientCount} ingredients in the same order.\n` +
                `- Do NOT substitute foods, add/remove ingredients, weaken any allergy/dietary/clinical rule, or invent attributes unsupported by the recipe's own instructions.\n` +
                `- Clarify ONLY the flagged ingredient "name" fields below so they match the recipe's actual preparation and nutrition.\n` +
                `- Keep all measurements in supported units and keep reported macros accurate to the clarified ingredients.\n\n` +
                `REQUIRED CLARIFICATIONS:\n` +
                activeTargetedSpecRepair.repairLines.join('\n') + `\n\n` +
                `CURRENT RECIPE JSON:\n${activeTargetedSpecRepair.baseMealJson}`,
            },
          ]
        : (useRelaxedPrompt ? [...relaxedMessages!] : [...messages]);

      if (activeTargetedSpecRepair) {
        console.log(`🔧 [CreateWithChef] Running 1 bounded targeted ingredient-specification repair pass`);
      } else if (useRelaxedPrompt) {
        console.log(`🔄 [BeachBody] Last attempt — remaining macro ceiling relaxed, applying clean-eating fallback`);
        if (lastFixHint) {
          currentMessages.push({ role: 'user', content: `IMPORTANT CORRECTION: ${lastFixHint} (Remaining macro budget constraints have been relaxed for this attempt — focus on phase rules and clean ingredients only.)` });
        }
      } else if (lastFixHint) {
        currentMessages.push({ role: 'user', content: `IMPORTANT CORRECTION REQUIRED: ${lastFixHint}` });
        console.log(`🔄 Regeneration attempt ${attemptCount} with fix hint`);
      }

      // ── Targeted clinical adaptation pass (diabetic / GLP-1, final attempt) ──
      // Instead of failing on carb/fat-heavy dishes, explicitly instruct the AI
      // to ADAPT the requested dish: strip the ceiling-violating components
      // (roux, heavy fat, white rice/pasta base) while preserving the dish's
      // identity, flavors, and protein.
      if (!activeTargetedSpecRepair && clinicalAdaptationActive && isLastAttempt && attemptCount > 1) {
        const ceilingLines: string[] = [];
        // Remaining daily carbs are not clinical authority. The independent
        // diabetes protocol remains responsible for glucose safety.
        if (glp1Targets) {
          ceilingLines.push(`- Total fat MUST be ≤ ${glp1Targets.maximumToleratedFatGrams}g, calories ~${glp1Targets.resolvedMealCalories} kcal (hard clinical ceiling).`);
        } else if (glp1ClinicalActive && clinicalFatCeiling != null) {
          ceilingLines.push(`- Total fat MUST be ≤ ${clinicalFatCeiling}g for this meal (hard clinical ceiling).`);
        }
        currentMessages.push({
          role: 'user',
          content:
            `CLINICAL ADAPTATION PASS — FINAL ATTEMPT. The previous versions of this dish exceeded the user's clinical nutrition limits. ` +
            `Do NOT reject or replace the dish — ADAPT it so it fits the limits while keeping its identity and flavors:\n` +
            ceilingLines.join('\n') + '\n' +
            `Adaptation techniques (apply aggressively):\n` +
            `- Replace white rice / pasta / bread bases with cauliflower rice, zucchini noodles, or extra non-starchy vegetables\n` +
            `- Eliminate or drastically reduce roux, butter, cream, heavy oils, and fried components; use broth-based or dry-heat techniques\n` +
            `- Shrink starchy and fatty portions; keep lean protein and non-starchy vegetables as the bulk of the meal\n` +
            `- Name the dish honestly as an adapted version (e.g. "Cauliflower-Rice Chicken Gumbo")\n` +
            `The reported macros MUST honestly reflect the final ingredients and MUST fit within the ceilings above.`,
        });
        console.log(`🏥 [ClinicalAdapt] Final-attempt adaptation pass injected (dietType=${dietType}, glp1=${!!glp1Targets})`);
      }

      const response = await openai.chat.completions.create({
        model: "gpt-4o",
        messages: currentMessages,
        response_format: { type: "json_object" },
        max_tokens: 1500,
      });
      
      const content = response.choices?.[0]?.message?.content;
      if (!content) {
        throw new Error("No content received from OpenAI");
      }
      
      const mealData = JSON.parse(content);
      if (activeTargetedSpecRepair) {
        const normText = (v: unknown) => String(v ?? "").trim().toLowerCase().replace(/\s+/g, " ");
        const sameName = normText(mealData?.name) === normText(activeTargetedSpecRepair.baseName);
        const sameCount =
          Array.isArray(mealData?.ingredients) &&
          mealData.ingredients.length === activeTargetedSpecRepair.ingredientCount;
        const sameQuantities =
          sameCount &&
          mealData.ingredients.every((ing: any, idx: number) => {
            const expected = activeTargetedSpecRepair.baseQuantities[idx];
            return (
              normText(ing?.quantity ?? ing?.amount) === expected.quantity &&
              normText(ing?.unit) === expected.unit
            );
          });
        const repairedInstructions = Array.isArray(mealData?.instructions)
          ? mealData.instructions.map((s: unknown) => normText(s))
          : [];
        const sameInstructions =
          repairedInstructions.length === activeTargetedSpecRepair.baseInstructions.length &&
          repairedInstructions.every((s: string, idx: number) => s === activeTargetedSpecRepair.baseInstructions[idx]);
        const bn: TargetedSpecRepairState["baseNutrition"] = activeTargetedSpecRepair.baseNutrition;
        const sameNutrition =
          mealData?.calories === bn.calories &&
          mealData?.protein === bn.protein &&
          mealData?.starchyCarbs === bn.starchyCarbs &&
          mealData?.fibrousCarbs === bn.fibrousCarbs &&
          mealData?.fat === bn.fat;

        if (!sameName || !sameCount || !sameQuantities || !sameInstructions || !sameNutrition) {
          console.warn(
            `⚠️ [CreateWithChef] Targeted specification repair altered protected fields ` +
            `(sameName=${sameName}, sameCount=${sameCount}, sameQuantities=${sameQuantities}, ` +
            `sameInstructions=${sameInstructions}, sameNutrition=${sameNutrition}) — failing closed`
          );
          return {
            success: false,
            source: "error",
            error: specLang === "es"
              ? "No pudimos verificar los detalles de los ingredientes. Inténtalo de nuevo."
              : "We couldn't verify the ingredient details. Please try again.",
          };
        }
      }
      // Normalize ordinary culinary formatting (e.g., unsized fresh egg counts)
      // before validating measurements and physical quantity sanity.
      const ingredientCheck = normalizeAndCheckMealIngredients(
        mealData?.ingredients,
        requestedServings,
        description,
      );
      if (mealData && Array.isArray(mealData.ingredients)) {
        mealData.ingredients = ingredientCheck.ingredients;
      }
      const { measurementsValid, sanityValid, offendingRows } = ingredientCheck;
      if (!measurementsValid || !sanityValid) {
        console.warn(
          `⚠️ [CreateWithChef] Ingredient validation failed (attempt ${attemptCount}/${MAX_REGENERATION_ATTEMPTS}): ` +
          `measurementsValid=${measurementsValid}, sanityValid=${sanityValid}` +
          (offendingRows.length > 0 ? `, offending=[${offendingRows.join(" | ")}]` : "")
        );
        if (attemptCount < MAX_REGENERATION_ATTEMPTS) {
          const earlySpecHint = buildEarlySpecHint(mealData?.ingredients);
          lastFixHint = !measurementsValid
            ? buildIngredientMeasurementRepairHint(offendingRows) + " " +
              earlySpecHint +
              " Preserve the requested dish and all active dietary and clinical protections."
            : `INGREDIENT QUANTITY ERROR: The recipe has unrealistic quantities for ${requestedServings} serving(s). ` +
              `For baked goods, oil/fat must not exceed ½ cup total, sugar ½ cup total, ` +
              `and flour ~1.5 cups per serving. Scale all ingredients to realistic culinary ratios ` +
              `for exactly ${requestedServings} serving(s).` +
              earlySpecHint;
          continue;
        }
        if (!measurementsValid) {
          throw Object.assign(
            new Error("Ingredient measurements remained unsupported after bounded regeneration."),
            { status: 422, code: "INGREDIENT_MEASUREMENT_RETRY_EXHAUSTED" },
          );
        }
        throw Object.assign(
          new Error("Ingredient quantities remained unsafe after bounded regeneration."),
          { status: 422, code: "INGREDIENT_SANITY_RETRY_EXHAUSTED" },
        );
      }

      let starchyCarbs = typeof mealData.starchyCarbs === 'number' ? mealData.starchyCarbs : 0;
      let fibrousCarbs = typeof mealData.fibrousCarbs === 'number' ? mealData.fibrousCarbs : 0;
      let totalCarbs = resolveAICarbsStrict(mealData);
      
      // Set only for this candidate, when a preview is allowed for it.
      let implausibleNutrition = false;
      let tempMeal: UnifiedMeal = {
        id: `chef-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
        name: culturalNameTransform(mealData.name, chefEnvelope.cuisinePreference ?? undefined),
        description: withSubstitutionNotice(mealData, description, preferredLanguage),
        ingredients: normalizeIngredients(mealData.ingredients || [], true),
        instructions: parseGeneratedRecipeSteps(mealData.instructions),
        calories: mealData.calories ?? 400,
        protein: mealData.protein ?? 25,
        carbs: totalCarbs,
        starchyCarbs,
        fibrousCarbs,
        fat: mealData.fat ?? 15,
        cookingTime: mealData.cookingTime || '25 minutes',
        difficulty: mealData.difficulty || 'Easy',
        imageUrl: '',
        medicalBadges: [],
        source: 'ai'
      };
      previousRejectedCandidate = tempMeal;

      // Physical quantity sanity already verified above on the normalized mealData.ingredients.

      // ── Nutrition plausibility & deterministic recalculation stage ────────
      // Compares LLM-reported calories against an ingredient-derived estimate.
      // When reported arithmetic is implausible but every ingredient has a
      // defensible reference weight, recalculate calories/macros deterministically
      // instead of discarding a valid meal and consuming an AI retry.
      {
        const plausibilityCtx = {
          instructions: Array.isArray(tempMeal.instructions)
            ? tempMeal.instructions
            : typeof tempMeal.instructions === "string"
              ? [tempMeal.instructions]
              : undefined,
          description,
        };
        const recalc = recalculateNutritionIfImplausible(
          tempMeal.ingredients,
          {
            calories: tempMeal.calories,
            protein: tempMeal.protein,
            carbs: tempMeal.carbs,
            starchyCarbs,
            fibrousCarbs,
            fat: tempMeal.fat,
          },
          requestedServings,
          plausibilityCtx,
        );
        if (recalc.recalculated) {
          console.log(
            `🔄 [NUTRITION RECALCULATED] ${tempMeal.calories} → ${recalc.nutrition.calories} kcal/serving ` +
            `(protein=${recalc.nutrition.protein}g, carbs=${recalc.nutrition.carbs ?? "null"}g, fat=${recalc.nutrition.fat}g)`
          );
          tempMeal = {
            ...tempMeal,
            calories: recalc.nutrition.calories,
            protein: recalc.nutrition.protein,
            carbs: recalc.nutrition.carbs,
            starchyCarbs: recalc.nutrition.starchyCarbs,
            fibrousCarbs: recalc.nutrition.fibrousCarbs,
            fat: recalc.nutrition.fat,
          };
          mealData.calories = recalc.nutrition.calories;
          mealData.protein = recalc.nutrition.protein;
          mealData.fat = recalc.nutrition.fat;
          mealData.starchyCarbs = recalc.nutrition.starchyCarbs;
          mealData.fibrousCarbs = recalc.nutrition.fibrousCarbs;
          starchyCarbs = recalc.nutrition.starchyCarbs;
          fibrousCarbs = recalc.nutrition.fibrousCarbs;
          totalCarbs = recalc.nutrition.carbs;
        }
        const plausibility = recalc.plausibility;
        const estPerServing = plausibility.estimatedPerServing;
        const repPerServing = plausibility.reportedPerServing;
        const ratio = plausibility.ratio;
        const plausible = plausibility.plausible;

        console.log(
          `[NUTRITION PLAUSIBILITY] reported=${repPerServing} kcal/serving | ` +
          `estimated=${Math.round(estPerServing)} kcal/serving` +
          (plausibility.hasCookingMediumOil
            ? ` (edibleBase=${Math.round(plausibility.baseFoodPerServing)}, fryingBath=${Math.round(plausibility.cookingMediumPerServing)})`
            : "") +
          ` | ratio=${ratio.toFixed(2)} | servings=${requestedServings} | outcome=${plausible ? 'PASS' : 'FAIL'}`
        );

        // USDA evidence for every ingredient replaces the estimate below, so the
        // heuristic comparison is moot. Otherwise a mismatch is final: it never
        // buys another AI request.
        const fullyCalculable = reconcileRecipeNutrition(
          { ...mealData, carbs: totalCarbs ?? undefined }, requestedServings,
          { context: { description } }).status === "ingredient_based";
        if (!plausible && !fullyCalculable && previewPermitted()) {
          implausibleNutrition = true;
        } else if (!plausible && !fullyCalculable) {
          console.error(
            `[NUTRITION PLAUSIBILITY] Mismatch without complete ingredient evidence — failing closed, no AI retry`
          );
          throw Object.assign(
            new Error("Nutrition evidence is implausible and cannot be calculated."),
            { status: 422, code: "NUTRITION_PLAUSIBILITY_RETRY_EXHAUSTED" },
          );
        }
      }

      // Runs after the existing plausibility stage and before clinical validation.
      const reconciliationInput = { ...mealData, carbs: totalCarbs ?? undefined };
      const nutritionCheck = await applyNutritionReconciliation(reconciliationInput, requestedServings, {
        context: { description },
      });
      const previewThisRecipe = implausibleNutrition || (!nutritionCheck.ok && previewPermitted());
      if (!nutritionCheck.ok && !previewThisRecipe) {
        console.warn(`[NUTRITION RECONCILIATION] chef: ${nutritionCheck.reasons!.join("; ")}; no USDA evidence for: ${nutritionCheck.unresolved?.join(", ") || "none"}`);
        // Say which evidence is missing; never fill it in or certify it.
        const missing = nutritionCheck.reasons!.find(reason => reason.startsWith("missing "));
        return {
          success: false,
          source: "error",
          error: [
            unverifiedNutritionMessage(nutritionCheck.unresolved, preferredLanguage),
            ...(missing ? validateRequestedMealMacros(reconciliationInput, requestedMacros) : []),
          ].join(" "),
          foodProfileViolations: missing
            ? missing.slice("missing ".length).split(", ").map(field => `verified_${field}_missing`)
            : ["verified_nutrition_inconsistent"],
        };
      }
      tempMeal.nutritionVerification = previewThisRecipe
        ? "unavailable" : (reconciliationInput as any).nutritionVerification;
      if (!previewThisRecipe && nutritionCheck.ok && nutritionCheck.recalculated) {
        const { calories, protein, carbs, fat, starchyCarbs: starch, fibrousCarbs: fibrous } = reconciliationInput;
        const values = { calories, protein, carbs, fat, starchyCarbs: starch, fibrousCarbs: fibrous };
        tempMeal = { ...tempMeal, ...values };
        Object.assign(mealData, values);
        starchyCarbs = starch;
        fibrousCarbs = fibrous;
        totalCarbs = carbs;
      }

      if (multiHubCoupling.couplings.length > 0) {
        const multiValidation = validateMealForActiveHubs(tempMeal, multiHubCoupling.couplings);
        if (!multiValidation.isValid) {
          console.warn(`🚨 Attempt ${attemptCount}: Multi-hub validation failed - ${multiValidation.violations.map(v => `[${v.hubType}] ${v.message}`).join(', ')}`);
          if (attemptCount < MAX_REGENERATION_ATTEMPTS) {
            lastFixHint = multiValidation.combinedFixHint;
            continue;
          } else {
            console.error(`❌ Multi-hub guardrails exhausted after ${attemptCount} attempts - failing closed`);
            throw new Error(`Hub validation failed after ${MAX_REGENERATION_ATTEMPTS} attempts`);
          }
        } else if (multiValidation.violations.length > 0) {
          console.warn(`⚠️ Multi-hub validation soft warnings: ${multiValidation.violations.map(v => `[${v.hubType}] ${v.message}`).join(', ')}`);
        }
      } else if (dietType && dietType !== 'glp1') {
        // Run primary non-GLP-1 diet validation here; GLP-1 macro ceilings are
        // enforced once by the dedicated authoritative GLP-1 block directly below.
        const mealForDietValidation = {
          ...tempMeal,
          macros: { calories: tempMeal.calories, protein: tempMeal.protein, fat: tempMeal.fat, carbs: tempMeal.carbs ?? undefined },
        };
        const validation = validateMealForDiet(mealForDietValidation, dietType, undefined, false, undefined);
        if (!validation.isValid) {
          console.warn(`⚠️ Meal has guardrail violations: ${validation.violations.join(', ')}`);
        }
      }

      // ── GLP-1 macro enforcement — always runs when targets are present ─────
      // Runs independently of the hub/diet branch so GLP-1 clinical constraints
      // are enforced even when hub guardrails are active (the hub validator does
      // not check GLP-1 macro ceilings).
      // Runs for ALL diet types including 'glp1' — the primary switch above only
      // logs warnings on exhaustion; this block throws when retries are exhausted.
      if (glp1Targets) {
        const mealForGLP1 = {
          name: tempMeal.name,
          ingredients: tempMeal.ingredients,
          instructions: tempMeal.instructions,
          macros: { calories: tempMeal.calories, protein: tempMeal.protein, fat: tempMeal.fat, carbs: tempMeal.carbs ?? undefined },
        };
        const glp1MacroCheck = validateMealForDiet(mealForGLP1, null, undefined, false, glp1Targets);
        if (!glp1MacroCheck.isValid) {
          if (attemptCount < MAX_REGENERATION_ATTEMPTS) {
            lastFixHint =
              `GLP-1 MACRO VIOLATION — regenerate with smaller, leaner meal:\n` +
              glp1MacroCheck.violations.join('; ') + '\n' +
              `Target: ~${glp1Targets.resolvedMealCalories} kcal, ` +
              `max ${glp1Targets.maximumToleratedFatGrams}g fat, ` +
              `min ${glp1Targets.targetProteinGrams}g protein.`;
            console.warn(
              `⚠️ [GLP-1] Macro ceiling exceeded (attempt ${attemptCount}): ` +
              glp1MacroCheck.violations.join(', ')
            );
            continue;
          }
          // Fail closed — return a clinical error rather than serving a meal
          // that violates the patient's fat ceiling or protein floor.
          throw new GLP1ComplianceRetryExhaustedError(
            "meal",
            glp1MacroCheck.violations,
            attemptCount,
          );
        } else {
          console.log(
            `✅ [GLP-1] Macro compliance verified: ` +
            `${tempMeal.calories}kcal / ${tempMeal.fat}g fat / ${tempMeal.protein}g prot`
          );
        }
      }

      // Remaining daily macros cannot trigger repair/retry. Genuine diabetes
      // safety is checked against the frozen protocol, not this budget.

      // POST-GENERATION dietary validation (vegan / vegetarian / pescatarian)
      // Order: validate → substitute (max 1 pass) → re-validate → regenerate (max 1 retry)
      const chefPrimaryDiet = getPrimaryDiet(chefDietRestrictions);
      if (chefPrimaryDiet && ['vegan', 'vegetarian', 'pescatarian'].includes(chefPrimaryDiet)) {
        let dietValidation = validateDietaryRestriction(
          { name: tempMeal.name, ingredients: tempMeal.ingredients },
          chefPrimaryDiet as DietaryMode,
        );

        if (!dietValidation.isValid || dietValidation.confidence === 'low') {
          // Step A: attempt automatic ingredient substitution (max 1 pass)
          if (!substitutionPassUsed && dietValidation.violations.length > 0) {
            substitutionPassUsed = true;
            const { substitutionsApplied } = applyDietarySubstitutions(
              tempMeal.ingredients,
              chefPrimaryDiet as any,
            );
            if (substitutionsApplied.length > 0) {
              console.log(`🔄 [DIET GUARD] Substitution pass for ${chefPrimaryDiet}: ${substitutionsApplied.map(s => `${s.original} → ${s.replacement}`).join(', ')}`);
              // Name-only substitutions are proposals, not completed recipes.
              // Reconcile the entire affected recipe before mandatory validation.
              if (attemptCount < MAX_REGENERATION_ATTEMPTS) {
                lastFixHint = [
                  "TARGETED DIETARY ADAPTATION REQUIRED.",
                  `Respect the user's mandatory ${chefPrimaryDiet} diet.`,
                  "Preserve the requested dish, cuisine, serving count and compatible ingredients.",
                  "Suggested substitutions (use only if compatible with all active restrictions): " +
                    substitutionsApplied.map(s => `${s.original} → ${s.replacement}`).join("; "),
                  "Resolve every remaining dietary violation: " +
                    dietValidation.violations.join("; "),
                  "Adjust only affected ingredient quantities and preparation steps.",
                  "Recalculate all nutritional estimates from the final recipe and serving count.",
                  "Remove incompatible ingredients from the name, description and instructions as well.",
                  "Preserve all allergy, physician, clinical, cultural and macro requirements.",
                  "Return the complete corrected recipe, not a different dish.",
                ].join(" ");
                continue;
              }
            }
          }

          // Step B: if still invalid, trigger AI regeneration (uses existing retry loop)
          if (!dietValidation.isValid || dietValidation.confidence === 'low') {
            const violationSummary = dietValidation.violations.join('; ');
            console.warn(`⚠️ [DIET GUARD] Create-With-Chef ${chefPrimaryDiet} violation — attempt ${attemptCount}: ${violationSummary}`);
            if (attemptCount < MAX_REGENERATION_ATTEMPTS) {
              const forbidden = (chefDietRestrictions[0] || chefPrimaryDiet).toUpperCase();
              lastFixHint = `DIETARY VIOLATION DETECTED. This user strictly follows a ${forbidden} diet. ` +
                `Violations found: ${violationSummary}. ` +
                `Regenerate a fully compliant recipe — every ingredient must be ${chefPrimaryDiet}-safe. ` +
                `FORBIDDEN: ${(RESTRICTION_EXPANSION[chefPrimaryDiet] || []).join(', ')}.`;
              continue;
            }
            // Exhausted retries — mandatory dietary identity violations must fail closed;
            // badge suppression is never a substitute for enforcing a mandatory diet.
            console.error(`❌ [DIET GUARD] ${chefPrimaryDiet} compliance unresolvable after ${attemptCount} attempts — failing closed`);
            return {
              success: false,
              source: 'error',
              error: `We couldn't generate a ${chefPrimaryDiet}-compliant meal for that request. Please try another option.`,
            };
          } else {
            console.log(`✅ [DIET GUARD] ${chefPrimaryDiet} compliance confirmed after substitution — confidence: ${dietValidation.confidence}`);
            dietaryComplianceVerified = true;
          }
        } else {
          console.log(`✅ [DIET GUARD] ${chefPrimaryDiet} compliance confirmed — confidence: ${dietValidation.confidence}`);
          dietaryComplianceVerified = true;
        }
      }

      // ── Hard starch stacking check (vegetarian / vegan) ──────────────────
      if (chefPrimaryDiet === 'vegetarian' || chefPrimaryDiet === 'vegan') {
        const starchCheck = validateStarchStructure(tempMeal, tempMeal.name);
        if (!starchCheck.valid && starchCheck.reason) {
          if (attemptCount < MAX_REGENERATION_ATTEMPTS) {
            lastFixHint = buildStarchFixHint(starchCheck, description || '');
            console.warn(`🥦 [STARCH GUARD] Stacking violation on attempt ${attemptCount} — regenerating with fix hint`);
            continue;
          }
          // Mandatory clinical carbohydrate restriction (diabetes / diabetic hub)
          // must fail closed on starch stacking exhaustion; non-clinical vegetarian/vegan
          // plating optimization remains advisory.
          const mandatoryClinicalCarbRestriction =
            multiHubCoupling.activeHubTypes.includes('diabetic') ||
            diabeticClinicalActive ||
            chefEnvelope.hasDiabetes;
          if (mandatoryClinicalCarbRestriction) {
            console.error(`❌ [STARCH GUARD] Mandatory clinical starch restriction unresolvable after ${attemptCount} attempts — failing closed`);
            return {
              success: false,
              source: 'error',
              error: "We couldn't balance the carbohydrates in this meal within your clinical starch restriction. Please try a lighter or lower-starch option.",
            };
          }
          console.warn(`⚠️ [STARCH GUARD] Advisory vegetarian/vegan starch stacking unresolvable after ${attemptCount} attempts — continuing as advisory`);
        }
      }

      // ── Post-gen protocol scan ────────────────────────────────────────────
      // Use _effectiveChefEnvelope (same as the prompt block) so keto-override
      // requests are scanned against keto rules — not the raw vegan profile.
      // Without this, cream cheese in a keto meal triggers a vegan violation
      // and causes a pointless retry loop when diet override is active.
      const chefScan = scanGeneratedOutput(tempMeal, _effectiveChefEnvelope, {
        generatorName: 'create_with_chef',
        overriddenAllergens: overriddenAllergens?.length ? overriddenAllergens : undefined,
      });
      if (!chefScan.passed) {
        console.log(`🚫 [CREATE-WITH-CHEF] Post-gen protocol violation (attempt ${attemptCount}): ${chefScan.message}`);
        if (attemptCount < MAX_REGENERATION_ATTEMPTS) {
          lastFixHint = `PROTOCOL VIOLATION: ${chefScan.message}. Regenerate a fully compliant recipe. ` +
            chefScan.violations.slice(0, 3).map(protocolRepairInstruction).join(" ");
          continue;
        }
        return {
          success: false,
          source: 'error',
          error: chefScan.message,
        };
      }

      // Report daily starch overages; never regenerate solely to erase them.

      // ── Thyroid support post-gen scan (additive modifier) ────────────────
      // Runs independently of oncology. Hard violations (kelp supplements, alcohol,
      // pseudoscientific claims) trigger regeneration. Advisory flags are logged only.
      if (thyroidSupportActive) {
        const thyroidValidation = validateThyroidSupportMeal({
          name: tempMeal.name,
          description: (tempMeal as any).description,
          ingredients: tempMeal.ingredients,
          instructions: (tempMeal as any).instructions,
        });
        if (!thyroidValidation.passed) {
          const hardViolations = thyroidValidation.violations.filter(v => !v.startsWith("Advisory"));
          console.warn(`🦋 [THYROID GUARD] Hard violation (attempt ${attemptCount}): ${hardViolations.join(', ')}`);
          if (attemptCount < MAX_REGENERATION_ATTEMPTS) {
            lastFixHint = `THYROID SUPPORT VIOLATION: The following are strictly forbidden: ${hardViolations.join(', ')}. ` +
              `Do NOT include iodine supplements (kelp/seaweed supplement), alcohol, energy drinks, deep-fried preparations, ` +
              `pseudoscientific claims like "thyroid detox" or "heal your thyroid", or soy protein isolate as a primary ingredient. ` +
              `Regenerate a clean, whole-food meal that is naturally anti-inflammatory and selenium/zinc-rich (e.g., eggs, Brazil nuts, ` +
              `wild salmon, pumpkin seeds, chickpeas, sweet potato).`;
            continue;
          }
          console.error(`❌ [THYROID GUARD] Could not resolve hard violations after ${attemptCount} attempts — rejecting`);
          return {
            success: false,
            source: 'error',
            error: `This meal still conflicts with your Thyroid Support safety rules (${hardViolations.join(', ')}). Please try a different request.`,
          };
        } else {
          if (thyroidValidation.violations.length > 0) {
            console.log(`🦋 [THYROID GUARD] Passed (${thyroidValidation.violations.length} advisory note(s)): ${thyroidValidation.violations.join(' | ')}`);
          } else {
            console.log(`✅ [THYROID GUARD] Passed — no violations`);
          }
        }
      }

      // ── Oncology hard-block post-gen scan ────────────────────────────────
      if (dietType === 'oncology-support' || (oncologySymptomPriorityEnabled() && oncologyCtx?.enabled)) {
        const oncologyValidation = validateOncologyMealSafety({
          name: tempMeal.name,
          ingredients: tempMeal.ingredients,
          ...(oncologySymptomPriorityEnabled() ? { description: tempMeal.description, instructions: tempMeal.instructions } : {}),
        }, oncologyCtx?.symptoms);
        if (!oncologyValidation.isValid) {
          console.warn(`🚨 [ONCOLOGY GUARD] Blocked ingredient detected (attempt ${attemptCount}): ${oncologyValidation.violations.join(', ')}`);
          if (attemptCount < MAX_REGENERATION_ATTEMPTS) {
            lastFixHint = `CANCER SUPPORT PROTOCOL VIOLATION: The following ingredients are strictly forbidden: ${oncologyValidation.violations.join(', ')}. ` +
              `These are processed/cured meats that are prohibited under this cancer nutrition protocol. ` +
              `Regenerate the meal using safe alternatives like wild salmon, chicken breast, eggs, legumes, or tofu. ` +
              `Do NOT include bacon, sausage, ham, deli meats, or any processed pork products.`;
            continue;
          }
          console.error(`❌ [ONCOLOGY GUARD] Unsafe meal could not be fixed after ${attemptCount} attempts — rejecting`);
          return {
            success: false,
            source: 'error',
            error: `This meal contains ingredients not permitted under the Cancer Support Nutrition protocol (${oncologyValidation.violations.join(', ')}). Please try a different description.`,
          };
        }
        console.log(`✅ [ONCOLOGY GUARD] Meal cleared — no blocked ingredients detected`);

        // ── Quality scoring ───────────────────────────────────────────────
        const qualityScore = scoreOncologyMealQuality({
          name: tempMeal.name,
          description: mealData.description,
          ingredients: tempMeal.ingredients,
        }, oncologyCtx?.symptoms);

        console.log(`📊 [ONCOLOGY QUALITY] Score: ${qualityScore.total}/100 (${qualityScore.tier}) — ${qualityScore.scoreLabel}`);

        // ── Protein gram minimum ──────────────────────────────────────────
        const mealProteinG = tempMeal.protein ?? 0;
        const ONCOLOGY_MIN_PROTEIN_G = 20;
        if (mealProteinG < ONCOLOGY_MIN_PROTEIN_G && attemptCount < MAX_REGENERATION_ATTEMPTS) {
          console.warn(`🔬 [ONCOLOGY PROTEIN] Only ${mealProteinG}g protein — minimum is ${ONCOLOGY_MIN_PROTEIN_G}g — regenerating`);
          lastFixHint = `PROTEIN MINIMUM NOT MET: This meal only has ${mealProteinG}g of protein. Cancer Support Protocol requires at least ${ONCOLOGY_MIN_PROTEIN_G}g of clean protein per meal. ` +
            `Adjust the portion of the requested protein or add compatible complementary protein while preserving the requested dish. ` +
            `Respect all existing clinical, allergy, dietary, symptom and macro constraints. Do not replace a permissible requested protein merely to improve its quality score.`;
          continue;
        }

        if (!qualityScore.approvedForDisplay) {
          // Advisory quality alone must not override requested food identity.
          // All remaining mandatory validation still applies.
          console.log(`[ONCOLOGY QUALITY] Advisory score ${qualityScore.total}/100 — continuing mandatory validation`);
          (tempMeal as any).qualityStatus = `advisory_${qualityScore.total}`;
        } else {
          (tempMeal as any).qualityStatus = `premium_${qualityScore.total}`;
        }
      }

      // The provider reports per-serving macros here, before image generation
      // and any downstream recipe-total formatting. Check its actual values,
      // not legacy defaults that could fabricate a requested macro match.
      const requestedMacroViolations = validateRequestedMealMacros({
        protein: mealData.protein,
        carbs: tempMeal.carbs,
        starchyCarbs: mealData.starchyCarbs,
        fibrousCarbs: mealData.fibrousCarbs,
        fat: mealData.fat,
      }, requestedMacros);
      if (requestedMacroViolations.length) {
        if (attemptCount < MAX_REGENERATION_ATTEMPTS) {
          lastFixHint = `REQUESTED MEAL MACROS NOT MET: ${requestedMacroViolations.join(" ")} Regenerate while preserving all existing safety and clinical constraints.`;
          continue;
        }
        if (requestedMacroViolations.some(violation => violation.includes("could not be checked"))) {
          return {
            success: false,
            source: "error",
            error: `Chef could not verify the requested nutrient estimates. ${requestedMacroViolations.join(" ")} No missing values were treated as zero.`,
          };
        }
        // A verified, safe recipe may be retained with honest request-matching
        // feedback. This never waives the ingredient/clinical checks below.
        requestedMacroNotice = `Chef could not reliably match every requested recipe target. ${requestedMacroViolations.join(" ")} These are estimates, not certified exact values. Keep this recipe or request another adjustment.`;
      }

      const substitutionNotes = Array.isArray(mealData.substitutionNotes) && mealData.substitutionNotes.length > 0
        ? mealData.substitutionNotes.filter((n: any) => typeof n === 'string' && n.trim().length > 0)
        : undefined;
      // Apply the SAME canonical person-fed check inside the bounded repair loop,
      // not only after a recipe and image have already been produced. Use raw
      // provider nutrition so legacy defaults cannot fabricate verified values.
      if (chefFoodContext) {
        const { validateChefCandidate } = await import("./humanFoodContext/chefCandidateValidation");
        const validation = validateChefCandidate({
          ...tempMeal,
          nutrition: {
            calories: mealData.calories,
            protein: mealData.protein,
            carbs: totalCarbs,
            fat: mealData.fat,
            starchyCarbs,
          },
        }, chefFoodContext);
        if (!validation.valid) {
          console.warn("[CREATE-WITH-CHEF] Canonical candidate rejected before image generation", {
            attempt: attemptCount,
            violations: validation.violations,
          });
          if (attemptCount < MAX_REGENERATION_ATTEMPTS) {
            lastFixHint = validation.repairHint;
            previousRejectedCandidate = tempMeal;
            continue;
          }
          return {
            success: false,
            source: "error",
            error: validation.error,
            foodProfileViolations: validation.violations,
          };
        }
      }
      const specificationFindings = validateIngredientSpecifications(
        tempMeal.ingredients.map((item: any) =>
          typeof item === "string"
            ? { name: item }
            : {
                name: item.name || item.item || "",
                quantity: item.quantity,
                amount: item.amount,
                unit: item.unit,
                notes: item.notes,
                preparationNote: item.preparationNote,
              }
        ),
        {
          sourceType: "generated_recipe",
          language: resolveRequestLanguagePreference(chefEnvelope.preferredLanguage) === "es" ? "es" : "en",
        }
      );

      if (specificationFindings.length > 0) {
        const { blocking: blockingSpecFindings, advisory: advisorySpecFindings } =
          splitSpecificationFindings(specificationFindings);
        console.warn(
          `⚠️ [CreateWithChef] Ingredient specification check (attempt ${attemptCount}/${MAX_REGENERATION_ATTEMPTS}, blocking=${blockingSpecFindings.length}, advisory=${advisorySpecFindings.length}): ` +
          specificationFindings
            .slice(0, 12)
            .map(finding => `${finding.code}:${finding.ingredientName}`)
            .join(" | ")
        );
        // Noncritical wording qualifiers alone must not burn full-meal AI retries
        // or abort a meal that already cleared every mandatory safety, clinical,
        // allergy, dietary, and nutrition check.
        if (blockingSpecFindings.length === 0) {
          console.log(
            `✅ [CreateWithChef] Proceeding with safe meal (${advisorySpecFindings.length} noncritical specification advisory note(s) recorded)`
          );
        } else {
          const groupedHints = new Map<string, string[]>();
          for (const finding of blockingSpecFindings) {
            const existing = groupedHints.get(finding.ingredientName) ?? [];
            if (!existing.includes(finding.repairHint)) {
              existing.push(finding.repairHint);
            }
            groupedHints.set(finding.ingredientName, existing);
          }
          const repairLines = [...groupedHints.entries()]
            .slice(0, 8)
            .map(([ingredientName, hints]) =>
              `Ingredient "${ingredientName}": ${hints.join(" ")} Put every required specification directly inside the ingredient's "name" field (for example: "raw trimmed beef sirloin steak", "solomillo de res crudo sin grasa externa", "dry whole wheat pasta", "nonfat plain Greek yogurt").`
            );
          if (attemptCount < MAX_REGENERATION_ATTEMPTS) {
            lastFixHint = [
              ...repairLines,
              INGREDIENT_MEASUREMENT_GUIDANCE,
            ].join("\n");
            continue;
          }
          if (!specRepairUsed && Array.isArray(mealData?.ingredients) && mealData.ingredients.length > 0) {
            specRepairUsed = true;
            const normField = (v: unknown) => String(v ?? "").trim().toLowerCase().replace(/\s+/g, " ");
            pendingTargetedSpecRepair = {
              baseMealJson: JSON.stringify({
                name: mealData.name,
                description: mealData.description,
                ingredients: mealData.ingredients,
                instructions: mealData.instructions,
                calories: mealData.calories,
                protein: mealData.protein,
                starchyCarbs: mealData.starchyCarbs,
                fibrousCarbs: mealData.fibrousCarbs,
                fat: mealData.fat,
                cookingTime: mealData.cookingTime,
                difficulty: mealData.difficulty,
                ...(Array.isArray(mealData.substitutionNotes) ? { substitutionNotes: mealData.substitutionNotes } : {}),
              }),
              baseName: String(mealData.name ?? ""),
              ingredientCount: mealData.ingredients.length,
              baseQuantities: mealData.ingredients.map((ing: any) => ({
                quantity: normField(ing?.quantity ?? ing?.amount),
                unit: normField(ing?.unit),
              })),
              baseInstructions: Array.isArray(mealData.instructions)
                ? mealData.instructions.map((s: unknown) => normField(s))
                : [],
              baseNutrition: {
                calories: mealData.calories,
                protein: mealData.protein,
                starchyCarbs: mealData.starchyCarbs,
                fibrousCarbs: mealData.fibrousCarbs,
                fat: mealData.fat,
              },
              repairLines,
            };
            attemptCount--;
            continue;
          }
          return {
            success: false,
            source: "error",
            error: specLang === "es"
              ? "No pudimos verificar los detalles de los ingredientes. Inténtalo de nuevo."
              : "We couldn't verify the ingredient details. Please try again.",
          };
        }
      }

      // IMPORTANT: use tempMeal.ingredients (not mealData.ingredients) so that any
      // dietary substitutions applied during validation are persisted to the response.
      finalMealData = { ...mealData, description: tempMeal.description, nutritionVerification: tempMeal.nutritionVerification, ingredients: tempMeal.ingredients, starchyCarbs, fibrousCarbs, totalCarbs, substitutionNotes, qualityStatus: (tempMeal as any).qualityStatus ?? undefined };
      break;
    }
    
    if (!finalMealData) {
      throw new Error("Failed to generate valid meal after regeneration attempts");
    }

    // Image generation — skipped when client handles it async (skipImage: true)
    let imageUrl: string | null = skipImage ? null : getFallbackImage(validMealType);
    if (!skipImage) {
      try {
        const generatedImage = await generateImageCached(
          finalMealData.name,
          finalMealData.ingredients?.map((ing: any) => ing.name) || [],
          'meal',
          'homemade',
        );
        if (generatedImage) {
          imageUrl = generatedImage;
          console.log(`🖼️ [create-with-chef] Image ready for: ${finalMealData.name}`);
        }
      } catch (imgError) {
        console.warn('⚠️ Image generation failed, using fallback:', imgError);
      }
    } else {
      console.log(`⚡ [create-with-chef] skipImage=true — returning text immediately, client handles image`);
      // PRE-WARM: fire image generation in the background so the DB cache is
      // primed before the client's /api/meals/generate-image request arrives.
      // The in-flight deduplication in generateMealImageUnified ensures the
      // client request joins this promise instead of spawning a second DALL-E call.
      generateMealImageUnified(
        finalMealData.name,
        (finalMealData.ingredients || []).map((ing: any) => ing.name || ing).filter(Boolean),
      ).then((url) => {
        if (url) console.log(`🔥 [create-with-chef] pre-warm complete: ${finalMealData.name}`);
      }).catch(() => {
        // silent — client will retry via /api/meals/generate-image
      });
    }
    
    const unifiedMeal: UnifiedMeal = {
      id: `chef-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
      name: finalMealData.name,
      description: finalMealData.description,
      ingredients: normalizeIngredients(finalMealData.ingredients || [], true),
      instructions: parseGeneratedRecipeSteps(finalMealData.instructions),
      calories: chefFoodContext ? Number(finalMealData.calories)
        : requireGeneratedMacro(finalMealData.calories, finalMealData.nutritionVerification === "unavailable"),
      protein: chefFoodContext
        ? finalMealData.protein == null || String(finalMealData.protein).trim() === ""
          ? NaN
          : Number(finalMealData.protein)
        : requireGeneratedMacro(finalMealData.protein, finalMealData.nutritionVerification === "unavailable"),
      carbs: finalMealData.totalCarbs,
      starchyCarbs: finalMealData.starchyCarbs,
      fibrousCarbs: finalMealData.fibrousCarbs,
      fat: chefFoodContext ? Number(finalMealData.fat)
        : requireGeneratedMacro(finalMealData.fat, finalMealData.nutritionVerification === "unavailable"),
      cookingTime: finalMealData.cookingTime || '25 minutes',
      difficulty: finalMealData.difficulty || 'Easy',
      imageUrl: imageUrl ?? '',
      substitutionNotes: finalMealData.substitutionNotes,
      medicalBadges: [],
      source: 'ai',
      dietaryComplianceVerified,
      nutritionVerification: finalMealData.nutritionVerification,
      ...(finalMealData.nutritionVerification === "unavailable" ? { recipePreview: true } : {}),
    };
    
    if (dietaryComplianceVerified) {
      console.log(`🌿 [DIET GUARD] ${getPrimaryDiet(chefDietRestrictions)} badge authorized for: ${unifiedMeal.name}`);
    }
    
    console.log(`✅ Create With Chef generated complete meal: ${unifiedMeal.name}`);
    
    const result: MealGenerationResponse = {
      success: true,
      meal: unifiedMeal,
      meals: [unifiedMeal],
      source: 'ai',
      requestedMacroNotice,
      ...(chefFoodContext ? { chefPersonFedValidated: true as const } : {}),
    };
    return resolvedDiabetesAttempt && userId
      ? validateAndStampDiabetesResult(result, userId, validMealType, resolvedDiabetesAttempt)
      : result;
    
  } catch (error: any) {
    console.error('❌ Create With Chef generation failed:', error);
    if (isPregnancyRecommendationPause(error)) {
      return { success: false, source: "error", error: PREGNANCY_PAUSE_MESSAGE };
    }
    // A canonical request must never turn a verification/provider exception
    // into an unrelated, unverified template. Preserve fail-closed behavior.
    if (
      chefFoodContext ||
      error?.code === "INGREDIENT_MEASUREMENT_RETRY_EXHAUSTED" ||
      error?.code === "INGREDIENT_SANITY_RETRY_EXHAUSTED" ||
      error?.code === "NUTRITION_PLAUSIBILITY_RETRY_EXHAUSTED" ||
      error?.code === "glp1_compliance_retry_exhausted"
    ) {
      return mealVerificationFailure(error, preferredLanguage);
    }
    
    // Fallback to deterministic template
    // Never manufacture nutrition to satisfy clinical targets.
    if (glp1Targets) {
      return unavailableTemplateResponse(preferredLanguage);
    }

    let fallback: ReturnType<typeof getDeterministicFallback>;
    try {
      fallback = getDeterministicFallback(validMealType, [description]);
    } catch (fallbackError) {
      if (fallbackError instanceof TemplateNutritionError) {
        return unavailableTemplateResponse(preferredLanguage);
      }
      throw fallbackError;
    }
    const CHEF_DIET_VALIDATION_REQUIRED = ['vegan', 'vegetarian', 'pescatarian'];
    const chefFallbackPrimaryDiet = dietType ? String(dietType).toLowerCase() : '';
    const fallbackMeal: UnifiedMeal = {
      id: fallback.id,
      name: fallback.name,
      description: fallback.description,
      ingredients: fallback.ingredients,
      instructions: fallback.instructions,
      calories: fallback.calories,
      protein: fallback.protein,
      carbs: fallback.carbs,
      starchyCarbs: 0,
      fibrousCarbs: 0,
      fat: fallback.fat,
      cookingTime: '20 minutes',
      difficulty: 'Easy',
      imageUrl: fallback.imageUrl,
      medicalBadges: [],
      source: 'fallback',
      // Hard guarantee: unverified fallbacks are never vegan/veg/pesc compliant
      dietaryComplianceVerified: CHEF_DIET_VALIDATION_REQUIRED.includes(chefFallbackPrimaryDiet) ? false : undefined,
    };

    // ── Post-scan the deterministic fallback (full envelope + PIN override) ──
    // The resilience path must never bypass safety enforcement.
    const _chefFallbackEnvelope = protocolEnvelope ?? (userId
      ? diabetesSubjectScope === "personal"
        ? await loadGenerationProtocolEnvelope(userId, resolvedDiabetesAttempt, { personalSubject: true })
        : await loadGenerationProtocolEnvelope(userId, resolvedDiabetesAttempt)
      : buildGuestEnvelope());
    const _chefFallbackScan = scanGeneratedOutput(fallbackMeal, _chefFallbackEnvelope, {
      generatorName: 'create_with_chef_fallback',
      overriddenAllergens: overriddenAllergens?.length ? overriddenAllergens : undefined,
    });
    if (!_chefFallbackScan.passed) {
      console.error(`🚫 [CREATE-WITH-CHEF] Deterministic fallback "${fallbackMeal.name}" failed the protocol scan — returning safe failure.`);
      return {
        success: false,
        source: 'error',
        error: 'We could not generate a meal that meets your dietary safety requirements right now. Please try again.',
      };
    }

    const requestedFallbackViolations = validateRequestedMealMacros(fallbackMeal, requestedMacros);
    if (requestedFallbackViolations.length) {
      return {
        success: false,
        source: 'error',
        error: `The fallback could not meet your requested meal macros. ${requestedFallbackViolations.join(" ")}`,
      };
    }

    const fallbackResult: MealGenerationResponse = {
      success: true,
      meal: fallbackMeal,
      meals: [fallbackMeal],
      source: 'fallback'
    };
    return resolvedDiabetesAttempt && userId
      ? validateAndStampDiabetesResult(fallbackResult, userId, validMealType, resolvedDiabetesAttempt)
      : fallbackResult;
  }
}
/**
 * Generate a snack from a craving description (Snack Creator)
 * Uses craving-to-healthy transformation logic with full meal card output
 * Outputs identical format to Create With Chef and Fridge Rescue
 * Supports diet-specific guardrails for specialized builders
 */
export async function generateSnackFromCravingUnified(
  cravingDescription: string,
  userId?: string,
  dietType?: DietType,
  strictMode: boolean = false,
  explicitOverride?: ExplicitOverride | null,
  glp1Targets?: ResolvedGLP1Targets,
  preferredLanguage?: string,
  /** Allergens authorized by a valid Safety PIN override for this request only. */
  overriddenAllergens?: string[],
  protocolEnvelope?: UserProtocolEnvelope,
  generationContext?: string,
  diabetesAttempt?: DiabetesGenerationAttempt,
  diabetesSubjectScope?: MealGenerationRequest["diabetesSubjectScope"],
): Promise<MealGenerationResponse> {
  if (diabetesSubjectScope === "household") {
    if (diabetesAttempt || !protocolEnvelope) throw new ProtocolContextUnavailableError();
    userId = undefined;
  }
  const resolvedDiabetesAttempt = await getDiabetesAttemptForBuilder(
    userId,
    dietType,
    diabetesAttempt,
    diabetesSubjectScope,
  );
  // Only the explicit request defines protected food identity. Canonical HFC may
  // adapt ingredients, but soft profile context must never turn an unrelated
  // request into a liked dessert or another saved food.
  const requestedIdentityText = cravingDescription;
  const requestedFoodIdentity = classifyFoodIdentity(requestedIdentityText);
  const protectedIdentity = protectedFoodIdentityLabel(requestedIdentityText);
  console.log(`🍪 Snack Creator: Generating snack for eating occasion: "${cravingDescription}"${dietType ? ` (diet: ${dietType})` : ''}`);
  
  try {
    await ensureHubsRegistered();

    // ── Load protocol envelope FIRST (authoritative resolved nutritional identity) ──
    const snackEnvelope = protocolEnvelope ?? (userId
      ? diabetesSubjectScope === "personal"
        ? await loadGenerationProtocolEnvelope(userId, resolvedDiabetesAttempt, { personalSubject: true })
        : await loadGenerationProtocolEnvelope(userId, resolvedDiabetesAttempt)
      : buildGuestEnvelope());

    // ── Centralized multi-hub resolution for snacks ───────────────────────────
    let snackMultiHubCoupling: ResolvedMultiHubCoupling = {
      primaryHubType: null,
      primaryCoupling: null,
      activeHubTypes: [],
      couplings: [],
      constraintIntersection: { blockedIngredients: [], advisoryNotes: [] },
      conflicts: [],
      combinedPromptFragment: null,
    };
    let snackHubCoupling: HubCouplingResult | null = null;
    let snackEffectiveHubType: HubType | null = null;

    if (userId) {
      try {
        snackMultiHubCoupling = await resolveMultiHubCoupling({
          userId,
          mealType: 'snack',
          requestedDietType: dietType,
          envelope: snackEnvelope,
          diabetesAttempt: resolvedDiabetesAttempt,
        });
        snackEffectiveHubType = snackMultiHubCoupling.primaryHubType;
        snackHubCoupling = snackMultiHubCoupling.primaryCoupling
          ? {
              ...snackMultiHubCoupling.primaryCoupling,
              promptFragment: snackMultiHubCoupling.combinedPromptFragment ?? snackMultiHubCoupling.primaryCoupling.promptFragment,
            }
          : null;
        if (snackMultiHubCoupling.activeHubTypes.length > 0) {
          console.log(`🔌 Snack multi-hub coupling loaded: [${snackMultiHubCoupling.activeHubTypes.join(', ')}] (primary: ${snackEffectiveHubType})`);
        }
      } catch (err) {
        if (err instanceof ProtocolConflictError) {
          return {
            success: false,
            source: 'error',
            error: err.message,
          };
        }
        if (err instanceof MultiHubResolutionUnavailableError || resolvedDiabetesAttempt) {
          throw new ProtocolContextUnavailableError();
        }
        console.error(`🚫 Failed to load multi-hub coupling for snack — failing closed:`, err);
        throw new ProtocolContextUnavailableError();
      }
    }

    // PIN allergen override — exclude only the exactly-matching authorized
    // allergen(s) from the PROMPT envelope (exact canonical-key matching via
    // allergenKeysMatch — never substring). Post-gen scan still runs against
    // the full envelope with overriddenAllergens context.
    const _snackPromptEnvelope = (overriddenAllergens?.length ?? 0) > 0
      ? {
          ...snackEnvelope,
          allergies: snackEnvelope.allergies.filter(
            a => !overriddenAllergens!.some(oa => allergenKeysMatch(a, oa))
          ),
        }
      : snackEnvelope;
    if (overriddenAllergens?.length) {
      console.log(`🔓 [SNACK] PIN allergen override active — [${overriddenAllergens.join(', ')}] excluded from prompt block; all other allergies enforced`);
    }
    const snackProtocolBlock = enforceBeforeGenerate(_snackPromptEnvelope, {
      generatorName: 'snack_creator',
      ingredientSpecification: { sourceType: 'generated_recipe' },
    }).combined;

    // Use envelope's dietaryIdentity for vegan/vegetarian/pescatarian compliance loop
    const snackDietRestrictions: string[] = snackEnvelope.dietaryIdentity;
    if (snackProtocolBlock) {
      console.log(`🥗 [SNACK] Protocol enforcement active: ${snackDietRestrictions.join('|') || 'guest'}`);
    }

    const OpenAI = (await import('openai')).default;
    const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
    
    let basePrompt = `You create personalized food for a snack eating occasion.

TASK: Create the requested snack: "${cravingDescription}"

SNACK PRODUCT DEFINITION:
- A snack is an eating occasion, not a narrow food category.
- Valid snacks may be savory, sweet, dessert-style, baked, chilled or frozen, fruit-based, dairy or dairy-alternative, grain-based, protein-oriented, or another recognizable snack food.
- Dessert is a legitimate snack family. Do not treat a requested dessert as a problem to escape.
- Preserve the requested food identity. A cookie remains a cookie, a brownie remains a brownie, cheesecake remains cheesecake, pudding remains pudding, and ice cream remains a recognizable frozen dessert.
- Adapt ingredients, ratios, preparation, sweetener choice, composition, or serving amount only when the supplied person-specific context requires it. Serving amount is one possible variable, not the default solution.
- Do not equate healthier with smaller. Do not invent a universal ounce, gram, calorie, protein, or fiber rule, and do not make a normal food token-sized merely to label it appropriate.
- Every ingredient, description, and instruction must comply with the active dietary protocol; do not describe or instruct the use of an ingredient that was replaced
- Make the result recognizable, satisfying, and appropriate to the person-fed context.

REQUIREMENTS:
- Create a satisfying individual eating occasion that addresses the request
- Include realistic ingredients with precise quantities
- INGREDIENT FORM ACCURACY: Specify fresh, frozen, dried, canned, raw, cooked, or precooked whenever the form affects preparation, quantity, or nutrition. Examples: fresh sliced peaches versus canned peaches in juice (drained); dried lentils versus canned lentils (drained); uncooked rice versus cooked rice; raw chicken versus precooked chicken.
- PREPARATION CONSISTENCY: Instructions must match the ingredient forms and quantities. Dried beans and lentils require appropriate cooking with liquid and time; canned versions require draining or rinsing when appropriate. Do not instruct users to cook already-cooked ingredients as though they were raw.
- NUTRITION CONSISTENCY: Base nutritional estimates on the specified ingredient forms and actual quantities, including drained versus undrained canned ingredients. Preserve all dietary, allergy, and clinical requirements.
- Provide clear preparation instructions as an array of ordered strings, one action per element (even for simple snacks)
- Include accurate nutritional estimates with SEPARATE carb types
- Keep preparation practical for the requested food; do not force a complex dessert under an arbitrary time limit

CARBOHYDRATE BREAKDOWN (CRITICAL):
- starchyCarbs: Carbs from rice, pasta, bread, potatoes, grains, beans, corn, oats, crackers
- fibrousCarbs: Carbs from vegetables, leafy greens, fruits, berries, INCLUDING their natural sugars. This is NOT the dietary fiber amount.
- carbs: TOTAL carbohydrate, including natural and added sugars. calories must agree with 4*protein + 4*carbs + 9*fat
${snackProtocolBlock ? `${snackProtocolBlock}\n` : ''}${snackHubCoupling?.promptFragment?.userPromptAddition || ''}
INGREDIENT MEASUREMENT RULES (NON-NEGOTIABLE):
Every ingredient MUST use a precise, measurable quantity:
- Proteins: ALWAYS oz — e.g. "4 oz turkey slices"
- Eggs: MUST include size — e.g. "2 large eggs" (NEVER just "2 eggs")
- Garlic: ALWAYS cloves — e.g. "2 cloves garlic" (NEVER "units", "each", "medium")
- Onions / shallots: ALWAYS cup — e.g. "0.5 cup diced onion" (NEVER "1 medium onion")
- Nuts/seeds: oz or tbsp — e.g. "1 oz almonds", "2 tbsp sunflower seeds"
- Fruits: cup or oz — e.g. "1 cup berries", "5 oz apple slices" (NEVER "1 apple")
- Vegetables: cup — e.g. "1 cup carrot sticks"
- Yogurt/dairy alternatives: cup or oz — e.g. "1 cup coconut yogurt"
- Oils/dressings: tbsp or tsp — e.g. "1 tbsp almond butter"
- Liquids: cup or fl oz — e.g. "8 fl oz almond milk"
FORBIDDEN: "each", "piece", "serving", "handful", "unit", "units", "medium", "large", "small" as units
"unit" is the bare measure only ("cup", "oz", "tbsp"). Put words like sliced, diced or chopped in "name" — write "sliced banana" with unit "cup", never unit "cup slices".

FORMAT: Return as JSON object:
{
  "name": "Creative snack name that sounds appetizing",
  "description": "Brief 1-2 sentence appetizing description explaining how this satisfies the craving",
  "ingredients": [
    {"name": "coconut yogurt", "quantity": "1", "unit": "cup"},
    {"name": "mixed berries", "quantity": "1/2", "unit": "cup"},
    {"name": "almonds", "quantity": "1", "unit": "oz"}
  ],
  "instructions": ["Prepare the ingredients.", "Assemble and serve the snack."],
  "calories": number (realistic for the food and supplied person-specific context),
  "protein": number (grams),
  "carbs": number (grams of TOTAL carbohydrate per serving, including sugars),
  "starchyCarbs": number (grams from starches: crackers, oats, bread, granola),
  "fibrousCarbs": number (grams from vegetables, fruits, berries),
  "fat": number (grams),
  "cookingTime": "X minutes",
  "difficulty": "Easy"
}

REQUESTED FOOD IDENTITY: ${JSON.stringify(requestedFoodIdentity)}
${protectedIdentity ? `PROTECTED RECOGNIZABLE IDENTITY: ${protectedIdentity}. Failure to preserve it must be repaired or returned as an explicit failure, never replaced with an unrelated snack. Use the requested title as "name"; do not rename it (for example to "Delight" or "Bliss").` : ""}
${generationContext ? `AUTHORITATIVE REQUEST AND HUMAN FOOD CONTEXT:\n${generationContext}` : ""}

Create the personalized snack for: "${cravingDescription}"`;

    // Apply diet-specific guardrails to the prompt
    const guardrailResult = applyGuardrails(basePrompt, dietType || null, 'snack',
      undefined, undefined, undefined, undefined, glp1Targets);
    let guardrailedPrompt = guardrailResult.modifiedPrompt;
    if (dietType === "heart-failure") {
      guardrailedPrompt += `\n\n${CARDIAC_DESSERT_ADAPTATION}`;
    }
    
    if (guardrailResult.appliedRules.length > 0) {
      console.log(`🛡️ Applied snack guardrails: ${guardrailResult.appliedRules.join(', ')}`);
    }

    // EXPLICIT OVERRIDE INJECTION: user confirmed a builder guardrail conflict for snack
    if (explicitOverride?.confirmed && explicitOverride.item) {
      const overrideInstruction = `\n\nEXPLICIT USER REQUEST — MANDATORY: The user has explicitly requested "${explicitOverride.item}". You MUST include it in this snack. Do NOT substitute or remove it. You may only adjust the portion size, cooking method, or accompaniments to best fit the plan.`;
      guardrailedPrompt = guardrailedPrompt + overrideInstruction;
      console.log(`✅ [ExplicitOverride] Injected snack override for "${explicitOverride.item}"`);
    }

    // Apply Keep It Simple — same block as Create with Chef, no variation
    const prompt = strictMode
      ? `${guardrailedPrompt}\n\n${buildStrictModeBlock(cravingDescription)}`
      : guardrailedPrompt;

    if (strictMode) {
      console.log(`🔒 [KeepItSimple] Snack Creator strict mode ON — no extra ingredients`);
    }

    const messages: Array<{ role: 'system' | 'user'; content: string }> = [];
    const snackHubSystemPrompt = snackHubCoupling?.promptFragment?.systemPrompt;
    const snackFallbackSystemPrompt = getSystemPromptForDiet(dietType || null);
    const systemPrompt = snackHubSystemPrompt || snackFallbackSystemPrompt;
    if (systemPrompt) {
      messages.push({ role: 'system', content: systemPrompt });
    }
    // Language instruction — same pattern as craving and create-with-chef paths: if the user
    // has selected a non-English preferredLanguage, prepend the MANDATORY language requirement
    // so the snack description and ingredient names are generated in the user's language.
    const snackLangInstruction = getLanguageInstruction(preferredLanguage);
    const snackPrompt = snackLangInstruction ? `${snackLangInstruction}\n\n${prompt}` : prompt;
    messages.push({ role: 'user', content: snackPrompt });

    const SNACK_MAX_REGENERATION_ATTEMPTS = 2;
    let finalSnackData: any = null;
    let snackAttemptCount = 0;
    let snackLastFixHint: string | null = null;
    let snackSubstitutionPassUsed = false;
    // undefined = no validation context (non-vegan/vegetarian/pescatarian or legacy path)
    // true  = compliance confirmed   false = compliance failed / unresolvable
    let snackDietaryComplianceVerified: boolean | undefined = undefined;

    while (snackAttemptCount < SNACK_MAX_REGENERATION_ATTEMPTS) {
      snackAttemptCount++;
      
      const currentMessages = [...messages];
      if (snackLastFixHint) {
        currentMessages.push({ role: 'user', content: `IMPORTANT CORRECTION REQUIRED: ${snackLastFixHint}` });
        console.log(`🔄 Snack regeneration attempt ${snackAttemptCount} with fix hint`);
      }

      const response = await openai.chat.completions.create({
        model: "gpt-4o",
        messages: currentMessages,
        response_format: { type: "json_object" },
        max_tokens: 1500,
      });
      
      const content = response.choices?.[0]?.message?.content;
      if (!content) {
        throw new Error("No content received from OpenAI");
      }
      
      const snackData = JSON.parse(content);
      // Normalize ordinary culinary formatting before validating measurements and sanity.
      if (snackData && Array.isArray(snackData.ingredients)) {
        snackData.ingredients = normalizeGeneratedIngredientRows(snackData.ingredients);
      }
      const snackMeasurementsValid = validateGeneratedIngredientMeasurements(snackData?.ingredients);
      const snackSanityValid = snackMeasurementsValid
        ? checkIngredientSanity([{ ingredients: snackData.ingredients }], 1)
        : false;
      if (!snackMeasurementsValid || !snackSanityValid) {
        console.warn(`[SNACK QUANTITY] attempt ${snackAttemptCount}: ${snackMeasurementsValid ? "implausible quantity" : "unsupported measurement"}`,
          JSON.stringify((snackData?.ingredients ?? []).filter((row: any) => !snackMeasurementsValid && !validateGeneratedIngredientMeasurements([row])).map((row: any) => row?.unit ?? null)));
        if (snackAttemptCount < SNACK_MAX_REGENERATION_ATTEMPTS) {
          snackLastFixHint = !snackMeasurementsValid
            ? buildIngredientMeasurementRepairHint(
                Array.isArray(snackData?.ingredients)
                  ? snackData.ingredients
                      .filter((row: any) => !validateGeneratedIngredientMeasurements([row]))
                      .slice(0, 6)
                      .map((row: any) => `${String(row?.quantity ?? row?.amount ?? "?")} ${String(row?.unit ?? "?")} ${String(row?.name ?? "?")}`)
                  : [],
              )
            : "INGREDIENT QUANTITY ERROR: Correct unrealistic ingredient quantities for one serving. Preserve the requested snack and all active safety restrictions. Reconcile instructions and nutrition.";
          continue;
        }
        if (!snackMeasurementsValid) {
          throw Object.assign(
            new Error("Ingredient measurements remained unsupported after bounded regeneration."),
            { status: 422, code: "INGREDIENT_MEASUREMENT_RETRY_EXHAUSTED" },
          );
        }
        throw Object.assign(
          new Error("Ingredient quantities remained unsafe after bounded regeneration."),
          { status: 422, code: "INGREDIENT_SANITY_RETRY_EXHAUSTED" },
        );
      }

      const snackNutritionCheck = await applyNutritionReconciliation(snackData, 1);
      if (!snackNutritionCheck.ok) {
        console.warn(`[NUTRITION RECONCILIATION] snack: ${snackNutritionCheck.reasons!.join("; ")}; no USDA evidence for: ${snackNutritionCheck.unresolved?.join(", ") || "none"}`);
        // Never buy another AI request to argue about numbers.
        throw Object.assign(
          new Error("Nutrition evidence is inconsistent and cannot be calculated."),
          { status: 422, code: "NUTRITION_PLAUSIBILITY_RETRY_EXHAUSTED" },
        );
      }

      const snackStarchyCarbs = typeof snackData.starchyCarbs === 'number' ? snackData.starchyCarbs : 0;
      const snackFibrousCarbs = typeof snackData.fibrousCarbs === 'number' ? snackData.fibrousCarbs : 0;
      const snackTotalCarbs = resolveAICarbsStrict(snackData);
      
      let tempSnack: UnifiedMeal = {
        nutritionVerification: snackData.nutritionVerification,
        id: `snack-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
        name: snackData.name,
        description: snackData.description,
        ingredients: normalizeIngredients(snackData.ingredients || [], true),
        instructions: parseGeneratedRecipeSteps(snackData.instructions),
        calories: requireGeneratedMacro(snackData.calories),
        protein: requireGeneratedMacro(snackData.protein),
        carbs: snackTotalCarbs,
        starchyCarbs: snackStarchyCarbs,
        fibrousCarbs: snackFibrousCarbs,
        fat: requireGeneratedMacro(snackData.fat),
        cookingTime: snackData.cookingTime || '5 minutes',
        difficulty: 'Easy',
        imageUrl: '',
        medicalBadges: [],
        source: 'ai'
      };

      if (snackMultiHubCoupling.couplings.length > 0) {
        const snackMultiValidation = validateMealForActiveHubs(tempSnack, snackMultiHubCoupling.couplings);
        if (!snackMultiValidation.isValid) {
          console.warn(`🚨 Snack attempt ${snackAttemptCount}: Multi-hub validation failed - ${snackMultiValidation.violations.map(v => `[${v.hubType}] ${v.message}`).join(', ')}`);
          if (snackAttemptCount < SNACK_MAX_REGENERATION_ATTEMPTS) {
            snackLastFixHint = snackMultiValidation.combinedFixHint;
            continue;
          } else {
            console.error(`❌ Snack multi-hub guardrails exhausted after ${snackAttemptCount} attempts - failing closed`);
            throw new Error(`Snack hub validation failed after ${SNACK_MAX_REGENERATION_ATTEMPTS} attempts`);
          }
        } else if (snackMultiValidation.violations.length > 0) {
          console.warn(`⚠️ Snack multi-hub validation soft warnings: ${snackMultiValidation.violations.map(v => `[${v.hubType}] ${v.message}`).join(', ')}`);
        }
      } else if (dietType) {
        // Run primary-diet validation for non-hub, non-GLP-1-only paths.
        // Populate macros from top-level UnifiedMeal fields so the GLP-1
        // validator's macro branch actually fires.
        const snackForDietValidation = {
          ...tempSnack,
          macros: {
            calories: tempSnack.calories,
            protein: tempSnack.protein,
            fat: tempSnack.fat,
            ...(tempSnack.carbs === null ? {} : { carbs: tempSnack.carbs }),
          },
        };
        const validation = validateMealForDiet(snackForDietValidation, dietType, undefined, true, glp1Targets,
          { developmentSnackRepair: true });
        if (!validation.isValid) {
          const issues = validation.issues ?? validation.violations.map(message => ({
            source: dietType, ruleId: `${dietType}:compatibility`, message,
          }));
          if (snackAttemptCount < SNACK_MAX_REGENERATION_ATTEMPTS) {
            snackLastFixHint = `COMPATIBILITY REPAIR — preserve the requested food and every active protocol:\n` +
              issues.map(issue => `[${issue.source}/${issue.ruleId}] ${issue.message}`).join("\n") +
              (dietType === "heart-failure" ? `\n${CARDIAC_DESSERT_ADAPTATION}` : "");
            continue;
          }
          throw new SnackCompatibilityError(issues, snackAttemptCount);
        }
      }

      // ── GLP-1 macro enforcement for snacks — always runs when targets are present ──
      // Runs independently of hub/diet branch so hub-routed users also get
      // GLP-1 macro validation and regeneration when violations are found.
      if (glp1Targets) {
        const snackForGLP1 = {
          name: tempSnack.name,
          ingredients: tempSnack.ingredients,
          instructions: tempSnack.instructions,
          macros: { calories: tempSnack.calories, protein: tempSnack.protein, fat: tempSnack.fat, carbs: tempSnack.carbs ?? undefined },
        };
        const glp1MacroCheck = validateMealForDiet(snackForGLP1, null, undefined, true, glp1Targets);
        if (!glp1MacroCheck.isValid) {
          if (snackAttemptCount < SNACK_MAX_REGENERATION_ATTEMPTS) {
            snackLastFixHint =
              `GLP-1 MACRO VIOLATION — regenerate with smaller, leaner snack:\n` +
              glp1MacroCheck.violations.join('; ') + '\n' +
              `Target: ~${glp1Targets.resolvedSnackCalories} kcal, ` +
              `max ${getGLP1FatCeiling(glp1Targets, true)}g fat, ` +
              `min ${Math.round(glp1Targets.minimumProteinFloor * 0.5)}g protein.`;
            console.warn(
              `⚠️ [GLP-1] Snack macro ceiling exceeded (attempt ${snackAttemptCount}): ` +
              glp1MacroCheck.violations.join(', ')
            );
            continue;
          }
          // Fail closed — return a clinical error rather than serving a snack
          // that violates the patient's fat ceiling or protein floor.
          throw new GLP1ComplianceRetryExhaustedError(
            "snack",
            glp1MacroCheck.violations,
            snackAttemptCount,
          );
        } else {
          console.log(
            `✅ [GLP-1] Snack macro compliance verified: ` +
            `${tempSnack.calories}kcal / ${tempSnack.fat}g fat / ${tempSnack.protein}g prot`
          );
        }
      }

      // POST-GENERATION dietary validation for snacks (vegan / vegetarian / pescatarian)
      const snackPrimaryDiet = getPrimaryDiet(snackDietRestrictions);
      if (snackPrimaryDiet && ['vegan', 'vegetarian', 'pescatarian'].includes(snackPrimaryDiet)) {
        let snackDietValidation = validateDietaryRestriction(
          { name: tempSnack.name, ingredients: tempSnack.ingredients },
          snackPrimaryDiet as DietaryMode,
        );

        if (!snackDietValidation.isValid || snackDietValidation.confidence === 'low') {
          if (!snackSubstitutionPassUsed && snackDietValidation.violations.length > 0) {
            snackSubstitutionPassUsed = true;
            const { ingredients: subIngredients, substitutionsApplied } = applyDietarySubstitutions(
              tempSnack.ingredients,
              snackPrimaryDiet as any,
            );
            if (substitutionsApplied.length > 0) {
              console.log(`🔄 [DIET GUARD] Snack substitution pass for ${snackPrimaryDiet}: ${substitutionsApplied.map(s => `${s.original} → ${s.replacement}`).join(', ')}`);
              tempSnack = { ...tempSnack, ingredients: subIngredients };
              snackDietValidation = validateDietaryRestriction(
                { name: tempSnack.name, ingredients: tempSnack.ingredients },
                snackPrimaryDiet as any,
              );
            }
          }

          if (!snackDietValidation.isValid || snackDietValidation.confidence === 'low') {
            const snackViolationSummary = snackDietValidation.violations.join('; ');
            console.warn(`⚠️ [DIET GUARD] Snack ${snackPrimaryDiet} violation — attempt ${snackAttemptCount}: ${snackViolationSummary}`);
            if (snackAttemptCount < SNACK_MAX_REGENERATION_ATTEMPTS) {
              snackLastFixHint = `DIETARY VIOLATION DETECTED. This user strictly follows a ${snackPrimaryDiet.toUpperCase()} diet. ` +
                `Violations: ${snackViolationSummary}. ` +
                `Regenerate a fully ${snackPrimaryDiet}-compliant snack. ` +
                `FORBIDDEN: ${(RESTRICTION_EXPANSION[snackPrimaryDiet] || []).join(', ')}.`;
              continue;
            }
            console.error(`❌ [DIET GUARD] Snack ${snackPrimaryDiet} compliance unresolvable — failing closed`);
            return {
              success: false,
              source: 'error',
              error: `We couldn't generate a ${snackPrimaryDiet}-compliant snack for that request. Please try another option.`,
            };
          } else {
            console.log(`✅ [DIET GUARD] Snack ${snackPrimaryDiet} compliance confirmed after substitution — confidence: ${snackDietValidation.confidence}`);
            snackDietaryComplianceVerified = true;
          }
        } else {
          console.log(`✅ [DIET GUARD] Snack ${snackPrimaryDiet} compliance confirmed — confidence: ${snackDietValidation.confidence}`);
          snackDietaryComplianceVerified = true;
        }
      }

      // ── Post-gen protocol scan ────────────────────────────────────────────
      const snackScan = scanGeneratedOutput(tempSnack, snackEnvelope, {
        generatorName: 'snack_creator',
        overriddenAllergens: overriddenAllergens?.length ? overriddenAllergens : undefined,
      });
      if (!snackScan.passed) {
        console.log(`🚫 [SNACK] Post-gen protocol violation (attempt ${snackAttemptCount}): ${snackScan.message}`);
        if (snackAttemptCount < SNACK_MAX_REGENERATION_ATTEMPTS) {
          snackLastFixHint = `PROTOCOL VIOLATION: ${snackScan.message}. Regenerate a fully compliant snack.`;
          continue;
        }
        // Exhausted retries — surface the violation
        return {
          success: false,
          source: 'error',
          error: snackScan.message,
        };
      }

      if (protectedIdentity && !keepsSelectedFrozenDessert(menuSelectedTitle(generationContext), tempSnack)) {
        const identityCheck = validateDishIdentity(protectedIdentity, tempSnack);
        if (!identityCheck.passed) {
          const identityFailure = identityCheck.failures.join("; ");
          console.warn(`[SNACK IDENTITY] attempt ${snackAttemptCount}: ${identityFailure}`);
          if (snackAttemptCount < SNACK_MAX_REGENERATION_ATTEMPTS) {
            snackLastFixHint = `FOOD IDENTITY VIOLATION: preserve recognizable ${protectedIdentity} identity. ${identityFailure}`;
            continue;
          }
          return {
            success: false,
            source: "error",
            error: `We couldn't safely preserve the requested ${protectedIdentity} identity. Please try again.`,
          };
        }
      }

      // ── Oncology snack safety + quality gate ──────────────────────────────
      // Applies when user is on the Cancer Support protocol.
      // Step 1 (MANDATORY): Hard-blocked oncology ingredients must never pass.
      // Step 2 (ADVISORY): Quality score threshold 70+ (safe-but-suboptimal snacks
      // that passed Step 1 may still be served with snack_fallback_safe status).
      const isOncologySnack =
        dietType === 'oncology-support' ||
        Boolean(snackEnvelope.oncologySupportContext?.enabled) ||
        snackEnvelope.dietaryIdentity.includes('oncology-support') ||
        snackEnvelope.medicalHardLimits.some(c => /oncology|cancer/i.test(c));

      if (isOncologySnack) {
        const snackOncologySafety = validateOncologyMealSafety(
          {
            name: tempSnack.name,
            description: tempSnack.description,
            ingredients: tempSnack.ingredients,
            instructions: tempSnack.instructions,
          },
          snackEnvelope.oncologySupportContext?.symptoms ?? [],
        );
        if (!snackOncologySafety.isValid) {
          console.warn(`🚨 [ONCOLOGY SNACK GUARD] Blocked ingredient detected (attempt ${snackAttemptCount}): ${snackOncologySafety.violations.join(', ')}`);
          if (snackAttemptCount < SNACK_MAX_REGENERATION_ATTEMPTS) {
            snackLastFixHint = `CANCER SUPPORT PROTOCOL VIOLATION: The following ingredients are strictly forbidden: ${snackOncologySafety.violations.join(', ')}. Regenerate a safe oncology-compliant snack.`;
            continue;
          }
          console.error(`❌ [ONCOLOGY SNACK GUARD] Unsafe snack could not be fixed after ${snackAttemptCount} attempts — rejecting`);
          return {
            success: false,
            source: 'error',
            error: "This snack contains an ingredient restricted by your Cancer Support protocol. Please try another option.",
          };
        }

        const snackQuality = scoreOncologySnackQuality({
          name: tempSnack.name,
          ingredients: tempSnack.ingredients,
          description: tempSnack.description,
          protein: tempSnack.protein,
        });

        console.log(`🧬 [ONCOLOGY SNACK] Score: ${snackQuality.total}/100 — tier: ${snackQuality.tier} — caps: [${snackQuality.breakdown.caps.join(', ') || 'none'}]`);

        if (!snackQuality.approvedForDisplay && snackAttemptCount < SNACK_MAX_REGENERATION_ATTEMPTS) {
          snackLastFixHint = snackQuality.regenerationHint ||
            "CANCER SUPPORT SNACK: Include a clean protein (Greek yogurt/nuts/seeds/hummus), an anti-inflammatory ingredient (berries/dark chocolate/turmeric), and a healthy fat/fiber source (almonds/chia/avocado). Avoid processed foods.";
          console.warn(`🔄 [ONCOLOGY SNACK] Score ${snackQuality.total}/100 — regenerating with quality hint`);
          continue;
        }

        if (!snackQuality.approvedForDisplay) {
          console.warn(`⚠️ [ONCOLOGY SNACK] Score ${snackQuality.total}/100 after ${snackAttemptCount} attempts — serving as-is (safe but suboptimal)`);
          (tempSnack as any).qualityStatus = "snack_fallback_safe";
        } else {
          (tempSnack as any).qualityStatus = `snack_approved_${snackQuality.total}`;
        }
      }

      const specificationFindings = validateIngredientSpecifications(
        tempSnack.ingredients.map((item: any) =>
          typeof item === "string"
            ? { name: item }
            : {
                name: item.name || item.item || "",
                quantity: item.quantity,
                amount: item.amount,
                unit: item.unit,
                notes: item.notes,
                preparationNote: item.preparationNote,
              }
        ),
        {
          sourceType: "generated_recipe",
          language: resolveRequestLanguagePreference(snackEnvelope.preferredLanguage) === "es" ? "es" : "en",
        }
      );

      if (specificationFindings.length > 0) {
        if (snackAttemptCount < SNACK_MAX_REGENERATION_ATTEMPTS) {
          snackLastFixHint = specificationFindings
            .slice(0, 6)
            .map(finding => `Ingredient "${finding.ingredientName}": ${finding.repairHint} Put this specification directly in the ingredient's "name" or "notes" field.`)
            .join("\n");
          continue;
        }
        return {
          success: false,
          source: "error",
          error: resolveRequestLanguagePreference(preferredLanguage) === "es"
            ? "No pudimos verificar los detalles de los ingredientes. Inténtalo de nuevo."
            : "We couldn't verify the ingredient details. Please try again.",
        };
      }

      finalSnackData = { ...snackData, snackStarchyCarbs, snackFibrousCarbs, snackTotalCarbs, tempSnackIngredients: tempSnack.ingredients, qualityStatus: (tempSnack as any).qualityStatus ?? undefined };
      break;
    }
    
    if (!finalSnackData) {
      throw new Error("Failed to generate valid snack after regeneration attempts");
    }

    let imageUrl = getFallbackImage('snack');
    try {
      const generatedImage = await generateMealImageUnified(
        finalSnackData.name,
        finalSnackData.ingredients || [],
        'snack'
      );

      if (generatedImage) {
        imageUrl = generatedImage;
        console.log(`🖼️ [snack-creator] Image ready for: ${finalSnackData.name}`);
      }
    } catch (imgError) {
      console.warn('⚠️ Image generation failed for snack, using fallback:', imgError);
    }
    
    const snackIngredients = finalSnackData.tempSnackIngredients || normalizeIngredients(finalSnackData.ingredients || [], true);

    const unifiedSnack: UnifiedMeal = {
      id: `snack-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
      name: selectedRecipeName(menuSelectedTitle(generationContext), finalSnackData),
      description: finalSnackData.description,
      ingredients: snackIngredients,
      instructions: parseGeneratedRecipeSteps(finalSnackData.instructions),
      calories: requireGeneratedMacro(finalSnackData.calories),
      protein: requireGeneratedMacro(finalSnackData.protein),
      carbs: finalSnackData.snackTotalCarbs,
      starchyCarbs: finalSnackData.snackStarchyCarbs,
      fibrousCarbs: finalSnackData.snackFibrousCarbs,
      fat: requireGeneratedMacro(finalSnackData.fat),
      cookingTime: finalSnackData.cookingTime || '5 minutes',
      difficulty: 'Easy',
      imageUrl,
      medicalBadges: [],
      source: 'ai',
      dietaryComplianceVerified: snackDietaryComplianceVerified,
    };
    
    if (snackDietaryComplianceVerified) {
      console.log(`🌿 [DIET GUARD] ${getPrimaryDiet(snackDietRestrictions)} snack badge authorized for: ${unifiedSnack.name}`);
    }
    
    console.log(`✅ Snack Creator generated complete snack: ${unifiedSnack.name}`);
    
    const snackResult: MealGenerationResponse = {
      success: true,
      meal: unifiedSnack,
      meals: [unifiedSnack],
      source: 'ai'
    };
    return resolvedDiabetesAttempt && userId
      ? validateAndStampDiabetesResult(snackResult, userId, "snack", resolvedDiabetesAttempt)
      : snackResult;
    
  } catch (error: any) {
    console.error('❌ Snack Creator generation failed:', error);
    if (isPregnancyRecommendationPause(error)) {
      return { success: false, source: "error", error: PREGNANCY_PAUSE_MESSAGE };
    }
    if (["INGREDIENT_MEASUREMENT_RETRY_EXHAUSTED", "INGREDIENT_SANITY_RETRY_EXHAUSTED",
      "NUTRITION_PLAUSIBILITY_RETRY_EXHAUSTED"].includes((error as any)?.code)) {
      return mealVerificationFailure(error, preferredLanguage);
    }

    if (error instanceof SnackCompatibilityError ||
      error instanceof GLP1ComplianceRetryExhaustedError) {
      return { success: false, source: "error", error: error.message };
    }
    if (protectedIdentity) {
      return {
        success: false,
        source: "error",
        error: `We couldn't finish creating the requested ${protectedIdentity} on this attempt. No replacement food was returned. Please try again.`,
      };
    }
    
    // Fallback to deterministic template for snacks
    // Never manufacture nutrition to satisfy clinical targets.
    if (glp1Targets) {
      return unavailableTemplateResponse(preferredLanguage);
    }

    let fallback: ReturnType<typeof getDeterministicFallback>;
    try {
      fallback = getDeterministicFallback('snack', [cravingDescription]);
    } catch (fallbackError) {
      if (fallbackError instanceof TemplateNutritionError) {
        return unavailableTemplateResponse(preferredLanguage);
      }
      throw fallbackError;
    }
    const SNACK_DIET_VALIDATION_REQUIRED = ['vegan', 'vegetarian', 'pescatarian'];
    const snackFallbackPrimaryDiet = dietType ? String(dietType).toLowerCase() : '';
    const fallbackSnack: UnifiedMeal = {
      id: fallback.id,
      name: fallback.name,
      description: fallback.description,
      ingredients: fallback.ingredients,
      instructions: fallback.instructions,
      calories: fallback.calories,
      protein: fallback.protein,
      carbs: fallback.carbs,
      starchyCarbs: 0,
      fibrousCarbs: 0,
      fat: fallback.fat,
      cookingTime: '5 minutes',
      difficulty: 'Easy',
      imageUrl: fallback.imageUrl,
      medicalBadges: [],
      source: 'fallback',
      // Hard guarantee: unverified fallbacks are never vegan/veg/pesc compliant
      dietaryComplianceVerified: snackFallbackPrimaryDiet && SNACK_DIET_VALIDATION_REQUIRED.includes(snackFallbackPrimaryDiet) ? false : undefined,
    };

    // ── Post-scan the deterministic fallback (full envelope + PIN override) ──
    // The resilience path must never bypass safety enforcement.
    const _snackFallbackEnvelope = protocolEnvelope ?? (userId
      ? diabetesSubjectScope === "personal"
        ? await loadGenerationProtocolEnvelope(userId, resolvedDiabetesAttempt, { personalSubject: true })
        : await loadGenerationProtocolEnvelope(userId, resolvedDiabetesAttempt)
      : buildGuestEnvelope());
    const _snackFallbackScan = scanGeneratedOutput(fallbackSnack, _snackFallbackEnvelope, {
      generatorName: 'snack_creator_fallback',
      overriddenAllergens: overriddenAllergens?.length ? overriddenAllergens : undefined,
    });
    if (!_snackFallbackScan.passed) {
      console.error(`🚫 [SNACK] Deterministic fallback "${fallbackSnack.name}" failed the protocol scan — returning safe failure.`);
      return {
        success: false,
        source: 'error',
        error: 'We could not generate a snack that meets your dietary safety requirements right now. Please try again.',
      };
    }

    const fallbackResult: MealGenerationResponse = {
      success: true,
      meal: fallbackSnack,
      meals: [fallbackSnack],
      source: 'fallback'
    };
    return resolvedDiabetesAttempt && userId
      ? validateAndStampDiabetesResult(fallbackResult, userId, "snack", resolvedDiabetesAttempt)
      : fallbackResult;
  }
}

/**
 * Main unified generation function - routes to appropriate generator
 */
export async function generateMealUnified(
  request: MealGenerationRequest
): Promise<MealGenerationResponse> {
  const quotaFailuresBefore = aiQuotaFailureCount();
  const result = await generateMealForRequest(request);
  // A template or a food-rule message must not stand in for a provider outage.
  return aiQuotaFailureCount() > quotaFailuresBefore && (!result.success || result.source !== "ai")
    ? mealVerificationFailure({ code: "AI_SERVICE_UNAVAILABLE" }, request.preferredLanguage)
    : declareSingleServing(result, request);
}

/**
 * A one-serving snack or Chef recipe says so, so its card does not ask for a
 * serving-basis review. Larger yields and other recipe types keep their own
 * declaration; nothing is assumed for them.
 */
export function declareSingleServing<T extends MealGenerationResponse>(
  result: T,
  request: Pick<MealGenerationRequest, "type" | "servings">,
): T {
  if (!result.success || (request.type !== "snack-creator" && request.type !== "create-with-chef") ||
      Number(request.servings ?? 1) !== 1) return result;
  for (const meal of [result.meal, ...(result.meals ?? [])] as any[]) {
    if (meal && meal.servings == null && meal.recipeServings == null && meal.nutritionBasis == null) {
      meal.servings = 1;
      meal.nutritionBasis = "per-serving";
    }
  }
  return result;
}

async function generateMealForRequest(
  request: MealGenerationRequest
): Promise<MealGenerationResponse> {
  if (request.diabetesSubjectScope === "household") {
    if (request.diabetesAttempt || !request.protocolEnvelope) {
      throw new ProtocolContextUnavailableError();
    }
    // The household envelope and subject are authoritative. Do not allow an
    // accidentally retained account ID to activate owner profile or glucose
    // reads anywhere in the downstream generation path.
    request = { ...request, userId: undefined };
  }
  console.log(`🔄 Unified pipeline processing ${request.type} request for ${request.mealType}`);

  // 🚨 SAFETY INTELLIGENCE LAYER: Pre-generation enforcement
  // This MUST run before ANY AI generation to protect users with allergies
  // Skip the duplicate intent check if the route already performed it.
  if (request.userId && !request.safetyAlreadyChecked) {
    const inputText = Array.isArray(request.input) ? request.input.join(' ') : request.input;
    const safetyCheck = await enforceSafetyProfile(request.userId,
      { kind: 'food_intent', requestedDish: Array.isArray(request.input) ? '' : inputText,
        explicitIngredients: Array.isArray(request.input) ? request.input : [] },
      `unified-${request.type}`, { correlationId: request.correlationId });
    
    if (safetyCheck.result === 'BLOCKED') {
      console.log(`🚫 [SAFETY] Blocked request for user ${request.userId}: ${safetyCheck.blockedTerms.join(', ')}`);
      return {
        success: false,
        source: 'error',
        error: safetyCheck.message,
        safetyBlocked: true,
        blockedTerms: safetyCheck.blockedTerms,
        suggestion: safetyCheck.suggestion
      };
    }
    
    if (safetyCheck.result === 'AMBIGUOUS') {
      console.log(`⚠️ [SAFETY] Ambiguous request for user ${request.userId}: ${safetyCheck.ambiguousTerms.join(', ')}`);
      // For ambiguous dishes (like jambalaya, pad thai), return warning to user
      return {
        success: false,
        source: 'error',
        error: safetyCheck.message,
        safetyAmbiguous: true,
        ambiguousTerms: safetyCheck.ambiguousTerms,
        suggestion: safetyCheck.suggestion
      };
    }
  } else if (request.safetyAlreadyChecked) {
    console.log(`✅ [SAFETY] Skipping internal check - already verified at route level with override token`);
  }

  const diabetesBuilderTypes = new Set<MealGenerationRequest["type"]>([
    "create-with-chef",
    "premade",
    "snack-creator",
  ]);
  const diabetesAttempt = diabetesBuilderTypes.has(request.type) &&
    (request.dietType === "diabetic" || !!request.diabetesAttempt)
    ? await getDiabetesAttemptForBuilder(
        request.userId, request.dietType, request.diabetesAttempt, request.diabetesSubjectScope,
      )
    : undefined;
  if (request.diabetesAttempt && !diabetesAttempt) {
    throw new Error("Diabetes generation context is not valid for this builder operation");
  }

  // Generate the meal
  let result: MealGenerationResponse;
  switch (request.type) {
    case 'craving':
      const cravingInput = Array.isArray(request.input) 
        ? request.input.join(', ') 
        : request.input;
      result = await generateCravingMealUnified(cravingInput, request.mealType, request.userId, undefined, request.strictMode === true, request.starchContext, request.glp1Targets, request.preferredLanguage, request.overriddenAllergens);
      break;

    case 'create-with-chef':
      const chefDescription = Array.isArray(request.input) 
        ? request.input.join(', ') 
        : request.input;
      result = await generateFromDescriptionUnified(
        chefDescription,
        request.mealType,
        request.userId,
        request.dietType,
        request.starchContext,
        request.nutritionStrategy,
        request.strictMode === true,
        request.skipImage === true,
        request.explicitOverride,
        request.diversityContext,
        request.dietPhase,
        request.remainingMacros,
        request.builderMode,
        request.performanceSessionContext,
        request.generationContext,
        request.glp1Targets,
        request.preferredLanguage,
        request.dietaryRestrictionsOverride,
        request.servings,
        request.clinicalGenerationContext,
        request.overriddenAllergens,
        request.humanFoodExecutionState,
        request.protocolEnvelope,
        diabetesAttempt,
        request.diabetesSubjectScope,
        request.macroTargets,
        request.chefFoodContext,
        request.allowRecipePreview === true,
      );
      break;

    case 'snack-creator':
      const snackCraving = Array.isArray(request.input) 
        ? request.input.join(', ') 
        : request.input;
      result = await generateSnackFromCravingUnified(snackCraving, request.userId, request.dietType, request.strictMode === true, request.explicitOverride, request.glp1Targets, request.preferredLanguage, request.overriddenAllergens, request.protocolEnvelope, request.generationContext, diabetesAttempt, request.diabetesSubjectScope);
      break;

    case 'fridge-rescue':
    case 'premade':
      const fridgeItems = Array.isArray(request.input) 
        ? request.input 
        : request.input.split(',').map(s => s.trim());
      const useFallbackOnly = request.type === 'premade';
      if (request.type === "premade" && diabetesAttempt && request.userId) {
        const selectedIngredients = fridgeItems.join(", ");
        result = await generateFromDescriptionUnified(
          `Create a complete Diabetic AI Premade meal using these selected ingredients and quantities: ${selectedIngredients}. Preserve their identity unless a diabetic protocol rule requires a safer adaptation.`,
          request.mealType,
          request.userId,
          request.dietType ?? "diabetic",
          request.starchContext,
          request.nutritionStrategy,
          request.strictMode === true,
          request.skipImage === true,
          request.explicitOverride,
          request.diversityContext,
          request.dietPhase,
          request.remainingMacros,
          request.builderMode,
          request.performanceSessionContext,
          request.generationContext,
          request.glp1Targets,
          request.preferredLanguage,
          request.dietaryRestrictionsOverride,
          request.servings,
          request.clinicalGenerationContext,
          request.overriddenAllergens,
          request.humanFoodExecutionState,
          request.protocolEnvelope,
          diabetesAttempt,
          request.diabetesSubjectScope,
        );
      } else {
        result = await generateFridgeRescueUnified(
          fridgeItems,
          request.mealType,
          request.userId,
          request.macroTargets,
          request.count || 1,
          useFallbackOnly,
          request.preferredLanguage,
          request.overriddenAllergens
        );
      }
      break;

    default:
      return {
        success: false,
        source: 'fallback',
        error: `Unknown generation type: ${request.type}`
      };
  }

  // Revalidate the actual returned food, including cached/template responses.
  // The subject-authorized envelope takes precedence over the acting account.
  // Native Builders without an explicit optional opt-in are unchanged.
  if (request.userId && result.success) {
    const finalEnvelope = request.protocolEnvelope ??
      await loadGenerationProtocolEnvelope(request.userId, diabetesAttempt);
    if (finalEnvelope.antiInflammatoryAuthorityActive ?? finalEnvelope.personalAntiInflammatorySupport) {
      const returned = result.meals?.length ? result.meals : result.meal ? [result.meal] : [];
      const accepted = filterMealsByProtocol(returned, finalEnvelope, {
        generatorName: "optional_anti_inflammatory_final",
        overriddenAllergens: request.overriddenAllergens,
      });
      if (!accepted.length) {
        return { success: false, source: "error", safetyBlocked: true,
          error: "The recipe could not satisfy your optional Anti-Inflammatory ingredient guidance together with your existing restrictions. Please try a compatible adaptation." };
      }
      if (result.meals) result.meals = accepted;
      if (result.meal) result.meal = accepted.find(meal => meal.name === result.meal?.name) ?? accepted[0];
    }
  }

  // All generation types may exceed ordinary daily targets. The safety checks
  // below still inspect actual ingredients and independently established rules.

  // A completed precheck never substitutes for inspection of the actual recipe.
  if (request.userId && result.success) {
    const { loadSafetyProfile, validateGeneratedMeal: validateMeal } = await import('./safetyProfileService');
    const loadedProfile = await loadSafetyProfile(request.userId);
    if (!loadedProfile) {
      return { success: false, source: 'error', error: 'Your food safety profile could not be verified.' };
    }
    const profile = {
      ...loadedProfile,
      allergies: loadedProfile.allergies.filter(allergy =>
        !request.overriddenAllergens?.some(authorized => allergenKeysMatch(allergy, authorized))),
    };
    
    if (profile) {
      // Helper to validate a single meal
      const validateSingleMeal = (meal: UnifiedMeal) => {
        const mealForValidation = {
          name: meal.name,
          description: meal.description,
          ingredients: meal.ingredients,
          instructions: Array.isArray(meal.instructions) 
            ? meal.instructions 
            : meal.instructions ? [meal.instructions] : []
        };
        return validateMeal(mealForValidation, profile);
      };
      
      // Validate single meal
      if (result.meal) {
        const validation = validateSingleMeal(result.meal);
        if (validation.result === 'BLOCKED') {
          console.log(`🚫 [POST-GENERATION] Blocked meal "${result.meal.name}" for user ${request.userId}: ${validation.blockedTerms.join(', ')}`);
          return {
            success: false,
            source: 'error',
            error: `Generated meal contains ${validation.blockedTerms[0]} which conflicts with your allergy profile. Please try a different request.`,
            safetyBlocked: true,
            blockedTerms: validation.blockedTerms,
            suggestion: validation.suggestion
          };
        }
      }
      
      // Validate array of meals (weekly plans, batch generation)
      if (result.meals && result.meals.length > 0) {
        const safeMeals: UnifiedMeal[] = [];
        const blockedMeals: string[] = [];
        
        for (const meal of result.meals) {
          const validation = validateSingleMeal(meal);
          if (validation.result === 'BLOCKED') {
            console.log(`🚫 [POST-GENERATION] Filtered out meal "${meal.name}" for user ${request.userId}: ${validation.blockedTerms.join(', ')}`);
            blockedMeals.push(meal.name);
          } else {
            safeMeals.push(meal);
          }
        }
        
        // If all meals were blocked, return error
        if (safeMeals.length === 0) {
          return {
            success: false,
            source: 'error',
            error: `All generated meals contained ingredients that conflict with your allergy profile. Please try a different request.`,
            safetyBlocked: true
          };
        }
        
        // Return only safe meals (silently filter out blocked ones)
        result.meals = safeMeals;
        if (blockedMeals.length > 0) {
          console.log(`⚠️ [POST-GENERATION] Filtered ${blockedMeals.length} unsafe meals for user ${request.userId}`);
        }
      }
    }
  }

  // Fridge Rescue is explicitly outside this preparation-consistency task.
  return request.type === "fridge-rescue" ? result : filterPreparedMealResponse(result);
}
