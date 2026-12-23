import type { ShoppingDiscoveryOutcome } from "../../shared/shoppingDiscoveryOutcome";
import { openai, chatJson } from '../utils/openaiSafe';
import { loadUserProtocolEnvelope, UserProtocolEnvelope } from './protocolEnvelope';
import { scanTextForHighRiskIngredients } from './ingredientIntelligence';
import { buildPersonalizedProductCaution, requiresVerifiedIngredientEvidence } from './foodCompositionEvidence';
import { assertSupportedProductMedicalClaims } from './productMedicalClaimPolicy';
import { PRODUCT_NUTRITION_GUIDANCE_PROMPT } from "./productNutritionGuidancePrompt";
import { classifyProductLookupFailure, type ProductLookupFailure } from './productLookupFailure';
import { developmentGroceryChoiceStore, groceryChoiceKey, groceryMemoryPrompt, orderRememberedChoices, type GroceryChoiceStore } from "./groceryChoiceMemory";
import type { ShoppingIngredientRequest } from "../../shared/shoppingProductSelection";
import { GLP1_CHEESE_PRODUCT_GUIDANCE } from "../../shared/glp1CheesePolicy";
import { activeProductProtocols, PRODUCT_PROTOCOL_LABELS, selectedProductPriorityLabels, productConditionGuidance } from "./productDiscovery/productAnalysisContext";
import { assertAuthorizedProductContext, conciseGradeReason } from "./productDiscovery/productScanAssessment";
import { approvedProductDiscoveryEnabled } from "../../shared/productDiscoveryCapability";
import { getRegionalProductMarket } from "../../shared/regionalConfig";
import { parseProductScanResearch, parseProductScanGradeEvidence, PRODUCT_SCAN_RESEARCH_PROMPT, type ProductScanResearch, type ProductScanGradeEvidence, type ProductScanSearchReport } from "../../shared/productScanResearch";
import { scannedNutritionReference, nutritionPanelFromText } from "./productDiscovery/productScanResearch";
import { findOriginalProductEvidence, matchesOriginalProduct, originalProductFingerprint } from "./productDiscovery/originalProductScanEvidence";
import type { ProductCandidate } from "../../shared/productCandidateContract";
import {
  appendWholeFoodStandardPrompt,
  evaluateWholeFoodCandidate,
  type WholeFoodDecision,
} from './wholeFoodStandard';

function withWholeFoodUncertainty(
  footer: string,
  candidate: { name?: string; ingredients?: string[] },
  surface: string,
): string {
  const decision = evaluateWholeFoodCandidate(candidate, { recommendationSurface: surface });
  return decision.classification === "uncertain"
    ? `${footer} Whole-Food processing classification is uncertain without a verified, complete ingredient label.`
    : footer;
}

export interface HighRiskFlag {
  ingredientName: string;
  reason: string;
  riskByProtocol: Record<string, string>;
  failClosed: boolean;
}

export type ScoreVerdict = 'thumbsUp' | 'thumbsDown' | 'neutral';

export interface ScoreCard {
  verdict: ScoreVerdict;
  reason: string;
}

export interface ScanScoreCards {
  kids: ScoreCard;
  adults: ScoreCard;
  diet: ScoreCard;
  fitnessGoal: ScoreCard;
}

export type OutcomeVerdict = 'supports' | 'caution' | 'conflicts' | 'neutral';

export interface ProtocolOutcomeCard {
  protocolKey: string;
  label: string;
  verdict: OutcomeVerdict;
  reason: string;
}

export interface BetterAlternative {
  personalFitComparison?: import("../../shared/productPersonalFit").PersonalFitComparison;
  catalogProduct?: import("../../shared/catalogProductMatch").CatalogProductEvidence;
  nutritionalBenefits?: import("../../shared/productNutritionalBenefits").ProductNutritionalBenefit[];
  nutritionalObservations?: import("../../shared/productNutritionalBenefits").ProductNutritionalObservation[];
  category: string;
  whyBetter: string[];
  targetCriteria: string;
  evidenceStatus?: "eligible" | "needs_verification";
  productKey?: string;
}

export interface IngredientScanResult {
  gradeKind?: "personal_fit_v1";
  personalFitAssessment?: import("../../shared/productPersonalFit").PersonalFitAssessment;
  productScanResearch?: ProductScanResearch;
  productScanGradeEvidence?: ProductScanGradeEvidence;
  productScanSearchReport?: ProductScanSearchReport;
  scannedNutritionReference?: ProductCandidate;
  productScanAlternativeOutcome?: "available" | "no_improvement" | "insufficient_evidence" | "no_appropriate_alternatives" | "unavailable";
  alignmentGrade: 'A' | 'B' | 'C' | 'D';
  gradeUnavailable?: boolean;
  gradeReason?: string;
  overallSummary: string;
  verdict: string;
  verdictLevel: 'buy' | 'caution' | 'skip';
  scoreCards: ScanScoreCards;
  outcomeCards: ProtocolOutcomeCard[];
  analysisProfile: string[];
  betterAlternatives: BetterAlternative[];
  ingredientDecoder: Array<{ name: string; plain: string; flag: 'ok' | 'watch' | 'avoid' }>;
  ingredientConsiderations: string[];
  mayNotAlignWith: string[];
  betterFor: string[];
  householdNotes: string[];
  educationalFooter: string;
  extractedIngredients: string[];
  highRiskFindings: HighRiskFlag[];
  ocrConfidenceLow: boolean;
  fallbackUsed: boolean;
  catalogBackedAlternatives?: boolean;
  catalogLookupOutcome?: ShoppingDiscoveryOutcome;
  /** Server-bound exact catalog evidence supplied to the grading request, never a safety approval. */
  nutritionEvidenceProductKey?: string;
  nutritionEvidenceFingerprint?: string;
  /** Server-established educational scope; not product eligibility or a category grade. */
  categoryGuidance?: boolean;
  commercialProductNames?: string[];
  analysisAttempts?: number;
  failureReason?: ProductLookupFailure;
  productName: string;
  isFrontLabel: boolean;
  productNameMissing: boolean;
  analysisMethod: 'by_name' | 'by_label' | 'full_product_advisor';
  profileFactorsUsed: string[];
  whatMattersMost: string[];
  wholeFoodDecision?: WholeFoodDecision;
}

function enforceWholeFoodProductVerdict(
  alignment: any,
  decision: WholeFoodDecision,
): {
  alignmentGrade: 'A' | 'B' | 'C' | 'D';
  verdict: string;
  verdictLevel: 'buy' | 'caution' | 'skip';
  overallSummary: string;
} {
  const modelGrade = (['A', 'B', 'C', 'D'] as const).includes(alignment.alignmentGrade)
    ? alignment.alignmentGrade as 'A' | 'B' | 'C' | 'D'
    : 'B';
  const modelVerdictLevel = (['buy', 'caution', 'skip'] as const).includes(alignment.verdictLevel)
    ? alignment.verdictLevel as 'buy' | 'caution' | 'skip'
    : 'caution';

  if (decision.shouldBlock) {
    return {
      alignmentGrade: 'D',
      verdictLevel: 'skip',
      verdict: decision.reason,
      overallSummary: `Whole-Food Standard: ${decision.reason}`,
    };
  }
  if (decision.classification === 'uncertain' && modelVerdictLevel === 'buy') {
    return {
      // Processing uncertainty changes the purchase verdict, not an otherwise
      // supported nutritional grade. Known Whole-Food conflicts still block.
      alignmentGrade: modelGrade,
      verdictLevel: 'caution',
      verdict: `${typeof alignment.verdict === 'string' ? alignment.verdict : ''} Processing classification remains uncertain without a verified complete label.`.trim(),
      overallSummary: typeof alignment.overallSummary === 'string' ? alignment.overallSummary : 'Analysis complete.',
    };
  }
  return {
    alignmentGrade: modelGrade,
    verdictLevel: modelVerdictLevel,
    verdict: typeof alignment.verdict === 'string' ? alignment.verdict : '',
    overallSummary: typeof alignment.overallSummary === 'string' ? alignment.overallSummary : 'Analysis complete.',
  };
}

// ─── Analysis profile ────────────────────────────────────────────────────────
// Human-readable list of what data points were used in this scan. Shown in the
// UI so users understand why their result is personalised to them specifically.

async function verifyGroceryScanResult(
  userId: string, result: IngredientScanResult, originalQuery?: string,
  previousProductKeys?: readonly string[],
  shoppingIngredient?: ShoppingIngredientRequest,
  onVerifiedCatalog?: (catalog: import("./productDiscovery/developmentGroceryVerification").GroceryCatalog) => void,
  catalogLookup?: import("./productDiscovery/developmentGroceryVerification").Lookup,
) {
  if (!approvedProductDiscoveryEnabled()) return result;
  const { verifyDevelopmentScanResult } = await import("./productDiscovery/developmentGroceryVerification");
  let envelope: UserProtocolEnvelope | null = null;
  try { envelope = await loadUserProtocolEnvelope(userId); } catch { /* explicit unknown below */ }
  if (shoppingIngredient) {
    if (!envelope || envelope.userId === "guest" || envelope.userId !== userId) {
      const { ProductSubjectContextUnavailableError } = await import("./productDiscovery/findProductDevelopment");
      throw new ProductSubjectContextUnavailableError();
    }
    return verifyDevelopmentScanResult(userId, result, envelope, catalogLookup, originalQuery, previousProductKeys, shoppingIngredient, onVerifiedCatalog);
  }
  if (previousProductKeys?.length) {
    return verifyDevelopmentScanResult(userId, result, envelope, undefined, originalQuery, previousProductKeys);
  }
  return originalQuery === undefined
    ? verifyDevelopmentScanResult(userId, result, envelope)
    : verifyDevelopmentScanResult(userId, result, envelope, undefined, originalQuery);
}

export async function analyzeProductByName(...args: Parameters<typeof analyzeProductByNameUnverified>) {
  if (approvedProductDiscoveryEnabled()) {
    const started = Date.now();
    const { verifiedGroceryCatalog } = await import("./productDiscovery/developmentGroceryVerification");
    let catalog: Awaited<ReturnType<typeof verifiedGroceryCatalog>> | undefined;
    const previousProductKeys = args[2]?.findNewOptions
      ? args[2].previousProductKeys : undefined;
    const originalEvidence = args[2]?.productScan && !args[2]?.shoppingIngredient
      ? (async () => {
          if (args[2]?.originalEvidenceLookup) {
            return args[2].originalEvidenceLookup(args[0]);
          }
          const envelope = await loadUserProtocolEnvelope(args[1]);
          if (!envelope || envelope.userId !== args[1]) return undefined;
          return findOriginalProductEvidence(args[0], undefined, envelope.countryCode ?? "US");
        })().catch(() => undefined)
      : Promise.resolve(undefined);
    try {
      catalog = args[2]?.shoppingIngredient
        ? await verifiedGroceryCatalog(args[1], args[0], args[2].catalogLookup, undefined, previousProductKeys, args[2].shoppingIngredient)
        : previousProductKeys?.length
          ? await verifiedGroceryCatalog(args[1], args[0], undefined, undefined, previousProductKeys)
          : await verifiedGroceryCatalog(args[1], args[0]);
    }
    catch { /* Final verification below reports unavailable authority/evidence explicitly. */ }
    const result = await analyzeProductByNameUnverified(args[0], args[1], {
      ...args[2], catalogProducts: catalog?.products ?? [],
      originalProduct: await originalEvidence, analysisDeadline: started + 20_000,
    });
    // Re-resolve current subject authority after generation. Provider transport may
    // reuse public records, but a pre-generation eligibility decision is not reused.
    const verified = await verifyGroceryScanResult(
      args[1], result, args[0], previousProductKeys,
      args[2]?.shoppingIngredient, args[2]?.onVerifiedCatalog, args[2]?.catalogLookup,
    );
    console.info("[GroceryScan/Discovery]", {
      durationMs: Date.now() - started, analysisFallback: result.fallbackUsed,
      analysisAttempts: result.analysisAttempts ?? 0,
      failureReason: result.failureReason ?? null, catalogOptions: verified.betterAlternatives.length,
      gradeAvailable: !verified.gradeUnavailable,
    });
    return verified;
  }
  return verifyGroceryScanResult(args[1], await analyzeProductByNameUnverified(...args));
}

export async function analyzeFullProduct(...args: Parameters<typeof analyzeFullProductUnverified>) {
  return verifyGroceryScanResult(args[2], await analyzeFullProductUnverified(...args));
}

export async function analyzeIngredientContent(...args: Parameters<typeof analyzeIngredientContentUnverified>) {
  const result = await analyzeIngredientContentUnverified(...args);
  // Companion scanning has a different nutrition subject and is not grocery work.
  return args[2] ? result : verifyGroceryScanResult(args[0], result);
}

export function buildAnalysisProfile(envelope: UserProtocolEnvelope): string[] {
  const items: string[] = [];

  if (envelope.goalType === 'lose') items.push('Weight-loss goal');
  else if (envelope.goalType === 'gain') items.push('Muscle-gain goal');
  else if (envelope.goalType === 'maintain') items.push('Maintenance goal');

  if (envelope.hasDiabetes) {
    const identities = (envelope.resolvedProtocolIds ?? envelope.medicalHardLimits).map(id => id.toLowerCase());
    if (identities.some(id => /^type[\s_-]*1(?:[\s_-]*diabetes)?$/.test(id))) items.push('Type 1 Diabetes');
    else if (identities.includes('prediabetes')) items.push('Prediabetes');
    else if (identities.some(id => /^type[\s_-]*2(?:[\s_-]*diabetes)?$/.test(id))) items.push('Type 2 Diabetes');
    else items.push('Diabetes Management');
  }
  const active = activeProductProtocols(envelope);
  for (const id of active) if (PRODUCT_PROTOCOL_LABELS[id]) items.push(PRODUCT_PROTOCOL_LABELS[id]);
  items.push(...selectedProductPriorityLabels(envelope.selectedNutritionPriorityIds));

  if (envelope.thyroidSupport) {
    if (envelope.thyroidType === 'hypothyroid') items.push('Hypothyroid support');
    else if (envelope.thyroidType === 'hashimotos') items.push("Hashimoto's support");
    else if (envelope.thyroidType === 'hyperthyroid') items.push('Hyperthyroid support');
    else items.push('Thyroid support');
  }

  for (const d of envelope.dietaryIdentity.slice(0, 2)) {
    const clean = d.replace(/_/g, ' ').toLowerCase();
    const label =
      clean === 'vegan'                   ? 'Vegan diet' :
      clean === 'vegetarian'              ? 'Vegetarian diet' :
      clean === 'keto' || clean === 'ketogenic' ? 'Keto diet' :
      clean === 'gluten-free' || clean === 'gluten free' ? 'Gluten-free' :
      clean === 'paleo'                   ? 'Paleo diet' :
      clean === 'halal'                   ? 'Halal' :
      clean === 'kosher'                  ? 'Kosher' :
      clean === 'low-fodmap' || clean === 'fodmap' ? 'Low-FODMAP' :
      d.charAt(0).toUpperCase() + d.slice(1);
    if (label) items.push(label);
  }

  if (envelope.diabeticGuidance) items.push('Recent blood glucose logs');

  return [...new Set(items)];
}

// ─── Protocol card derivation ────────────────────────────────────────────────
// Inspects the live user envelope and returns the ordered list of protocol
// outcome cards the AI should assess. De-duplicates by key. Caps at 6.

interface CardSpec { protocolKey: string; label: string; }

export function deriveProtocolCards(envelope: UserProtocolEnvelope | null): CardSpec[] {
  const cards: CardSpec[] = [];
  const seen = new Set<string>();

  const add = (key: string, label: string) => {
    if (!seen.has(key)) { seen.add(key); cards.push({ protocolKey: key, label }); }
  };

  if (!envelope) {
    return [
      { protocolKey: 'overall-nutrition',  label: 'Overall Nutrition' },
      { protocolKey: 'diet-compat',        label: 'Diet Compatibility' },
      { protocolKey: 'goal-alignment',     label: 'Goal Alignment' },
      { protocolKey: 'ingredient-quality', label: 'Ingredient Quality' },
    ];
  }

  const active = activeProductProtocols(envelope);
  const hasGlp1 = active.has("glp1"), hasCardiac = active.has("cardiac"),
    hasRenal = active.has("renal"), hasAntiInflam = active.has("anti-inflammatory"),
    hasOncology = active.has("oncology-support");

  // Each resolved identity gets a chance before supplementary nutrient cards.
  // The established six-card UI cap remains in force.
  for (const id of active) if (PRODUCT_PROTOCOL_LABELS[id]) add(id, PRODUCT_PROTOCOL_LABELS[id]);
  for (const label of selectedProductPriorityLabels(envelope.selectedNutritionPriorityIds))
    add(`priority-${label.toLowerCase().replace(/\W+/g, "-")}`, label);

  if (envelope.hasDiabetes) {
    add('blood-glucose',  'Blood Glucose Support');
    add('fiber',          'Fiber Support');
    add('protein',        'Protein Adequacy');
  }
  if (hasGlp1) {
    add('protein',    'Protein Adequacy');
    add('satiety',    'Satiety Support');
    add('digestive',  'Digestive Tolerance');
  }
  if (hasCardiac) {
    add('sodium',   'Sodium Control');
    add('heart',    'Heart Health Support');
    add('protein',  'Protein Adequacy');
  }
  if (hasRenal) {
    add('kidney',   'Kidney Support');
    add('sodium',   'Sodium Control');
    add('protein',  'Protein Adequacy');
  }
  if (hasAntiInflam) {
    add('inflammation',       'Inflammation Support');
    add('ingredient-quality', 'Ingredient Quality');
    add('protein',            'Protein Adequacy');
  }
  if (envelope.thyroidSupport) {
    add('thyroid',  'Thyroid Hormone Support');
    add('iodine',   'Iodine Balance');
    add('protein',  'Protein Adequacy');
  }
  if (envelope.hormoneOptimization) {
    add('hormone',            'Hormone Support');
    add('protein',            'Protein Adequacy');
    add('ingredient-quality', 'Ingredient Quality');
  }
  if (hasOncology) {
    add('ingredient-quality', 'Ingredient Quality');
    add('immune',             'Immune Support');
    add('protein',            'Protein Adequacy');
  }
  if (envelope.goalType === 'lose') {
    add('satiety',         'Satiety Support');
    add('caloric-balance', 'Caloric Balance');
    add('protein',         'Protein Adequacy');
  } else if (envelope.goalType === 'gain') {
    add('protein',          'Protein Adequacy');
    add('caloric-support',  'Caloric Support');
    add('recovery',         'Recovery Support');
  }

  const result = cards.slice(0, 6);

  if (result.length === 0) {
    return [
      { protocolKey: 'overall-nutrition',   label: 'Overall Nutrition' },
      { protocolKey: 'diet-compat',         label: 'Diet Compatibility' },
      { protocolKey: 'goal-alignment',      label: 'Goal Alignment' },
      { protocolKey: 'ingredient-quality',  label: 'Ingredient Quality' },
    ];
  }

  return result;
}

export function buildCompactProtocolContext(envelope: UserProtocolEnvelope): string {
  const lines: string[] = [];

  if (envelope.goalType || envelope.fitnessGoal) {
    const goalParts: string[] = [];
    if (envelope.goalType) {
      const goalLabel =
        envelope.goalType === 'lose' ? 'weight loss'
        : envelope.goalType === 'gain' ? 'muscle/weight gain'
        : 'weight maintenance';
      goalParts.push(goalLabel);
    }
    if (envelope.fitnessGoal && envelope.fitnessGoal !== envelope.goalType) {
      goalParts.push(envelope.fitnessGoal.replace(/_/g, ' '));
    }
    if (envelope.goalTarget) goalParts.push(`target: ${envelope.goalTarget}`);
    lines.push(`Primary nutrition goal: ${goalParts.join(', ')}`);
  }

  if (envelope.dietaryIdentity.length)
    lines.push(`Dietary identity: ${envelope.dietaryIdentity.join(', ')}`);
  if (envelope.allergies.length)
    lines.push(`Allergies (hard stops): ${envelope.allergies.join(', ')}`);
  if (envelope.medicalHardLimits.length)
    lines.push(`Medical hard limits: ${envelope.medicalHardLimits.join(', ')}`);
  const productOptimization = productConditionGuidance(envelope.medicalOptimization);
  if (productOptimization.length)
    lines.push(`Medical optimization goals: ${productOptimization.join(', ')}`);
  const productGuidance = productConditionGuidance(envelope.conditionGuidanceBlocks);
  if (productGuidance.length)
    lines.push(`Active health conditions: ${productGuidance.join(' | ')}`);

  const active = activeProductProtocols(envelope);
  lines.push(`Resolved profile indicators: ${buildAnalysisProfile(envelope).join(", ") || "none"}`);
  // Protocol identities label context; they never create a new numeric limit.
  if (active.has("cardiac")) lines.push('Cardiac protocol: follow the established guidance above; do not invent a universal sodium limit.');

  if (envelope.hasDiabetes) {
    lines.push('Has diabetes: yes');
    if (envelope.diabeticGuidance)
      lines.push(`Glucose guidance context: ${envelope.diabeticGuidance}`);
  }
  if (envelope.thyroidSupport) {
    lines.push(`Thyroid support protocol: ${envelope.thyroidType ?? "active"}; use only established guidance above.`);
  }
  if (envelope.avoidances.length)
    lines.push(`Avoidances/preferences: ${envelope.avoidances.join(', ')}`);

  return lines.length ? lines.join('\n') : 'No specific dietary or medical constraints on file.';
}

const COMPANION_ALIGNMENT_SYSTEM_PROMPT = `You are a companion pet wellness advisor for a nutrition app called MyPerfectMeals.
A dog owner is standing in a store aisle and wants to know: "Can my dog eat this?"

Your job is to give a clear, honest, direct answer — personalized to the specific dog's profile.

CORE PURPOSE:
Answer one question: is this product a good fit for this dog, given their breed, age, weight, known sensitivities, allergies, medications, and wellness goals?
The owner needs to make a decision in under 30 seconds. Make it easy for them.

TONE RULES (non-negotiable):
- Warm, direct, and practical. Like a knowledgeable dog-owner friend, not a vet report.
- Use plain everyday language — no jargon.
- Personalize everything: reference the dog's name and specific profile details.
- If the product is genuinely fine for this dog, say so clearly.
- NEVER use alarmist language like "toxic", "dangerous", "harmful" — use "may not align with [Dog]'s profile" or "may increase discomfort."
- This is general wellness education — NOT veterinary advice or diagnosis.

RESPONSE FORMAT (strict JSON only):
{
  "alignmentGrade": "A" | "B" | "C" | "D",
  "overallSummary": "2-4 sentences. State clearly whether this product is appropriate for this specific dog and why. Reference the dog's name, their key sensitivities or goals, and the specific ingredients of concern (if any). Write like a trusted advisor giving a friend honest advice in a store aisle.",
  "verdict": "One sentence summary of the recommendation.",
  "verdictLevel": "buy" | "caution" | "skip",
  "scoreCards": {
    "kids": { "verdict": "neutral", "reason": "Not applicable — companion scan." },
    "adults": { "verdict": "neutral", "reason": "Not applicable — companion scan." },
    "diet": { "verdict": "neutral", "reason": "Not applicable — companion scan." },
    "fitnessGoal": { "verdict": "neutral", "reason": "Not applicable — companion scan." }
  },
  "outcomeCards": [],
  "betterAlternatives": [],
  "ingredientDecoder": [],
  "ingredientConsiderations": [],
  "mayNotAlignWith": ["List the specific active profile considerations that conflict with this product — e.g. 'Chicken Sensitivity', 'Senior Wellness', 'Healthy Weight Support'. Use short label-style strings (3-4 words max). Empty array if none conflict."],
  "betterFor": ["Concrete alternative suggestions relevant to this dog's needs — e.g. 'Chicken-free formulas', 'Turkey-based options', 'Fish-based recipes for sensitive stomachs'. 2-4 suggestions if verdictLevel is caution or skip. Empty array if buy."],
  "householdNotes": [],
  "educationalFooter": "Companion wellness guidance only — not veterinary advice."
}

verdictLevel:
- "buy" = this product aligns well with this specific dog's profile — owner can feel confident
- "caution" = some considerations worth knowing, but not a hard stop — owner should be aware
- "skip" = notable conflicts with this dog's documented profile — recommend looking for alternatives

Grade rubric:
A = aligns well with this dog's profile
B = mostly fine, minor considerations
C = some concerns worth discussing with vet
D = notable conflicts with documented sensitivities or goals

CRITICAL RULES:
- scoreCards are always stub/neutral for companion scans — do NOT analyze for human categories
- outcomeCards is always an empty array for companion scans
- The overallSummary is the most important field — invest effort here
- mayNotAlignWith should be short label strings (not sentences) — they become chips in the UI
- betterFor should be actionable and specific to this dog's situation
- If the product is clearly fine, say so warmly and confidently`;

const ALIGNMENT_SYSTEM_PROMPT = `You are a personalized food intelligence advisor for a nutrition app called MyPerfectMeals.
When the supplied current profile has active GLP-1 guidance, apply the following cheese interpretation; this does not activate GLP-1:
${GLP1_CHEESE_PRODUCT_GUIDANCE}
Analyze a food product's ingredient list and provide a calibrated, educational alignment assessment based on the user's specific health profile.

CORE PURPOSE:
Most people cannot understand complex chemical ingredient names. Your job is to (1) decode those names into plain everyday English, (2) tell the user whether this product aligns with their personal health goals and medical needs, and (3) give them a clear, personalized verdict so they can decide whether to buy it.

TONE RULES (non-negotiable):
- Educational, calm, factual, personalized. NEVER fear-based, alarmist, or conspiratorial.
- Use plain everyday language — write like a knowledgeable friend, not a scientist.
- Use language like "may not align with your [goal/condition]" — NEVER "toxic", "poison", "dangerous chemical", "harmful to everyone"
- Personalize everything: the same product may be appropriate for one user and not another
- If the user has no relevant conditions matching a concern, do not flag it
- This is general wellness education — NOT medical advice or diagnosis
- Do not mention specific medication names or make treatment claims
- If the ingredient list is benign for this user, say so positively

RESPONSE FORMAT (strict JSON only):
{
  "alignmentGrade": "A" | "B" | "C" | "D",
  "overallSummary": "1-2 sentence plain-language summary personalized to this user and their goals. Friendly coach tone.",
  "verdict": "One clear, direct sentence — should this user buy this product? Be warm and personal, like a friend giving advice.",
  "verdictLevel": "buy" | "caution" | "skip",
  "scoreCards": {
    "kids": { "verdict": "neutral", "reason": "" },
    "adults": { "verdict": "neutral", "reason": "" },
    "diet": { "verdict": "neutral", "reason": "" },
    "fitnessGoal": { "verdict": "neutral", "reason": "" }
  },
  "outcomeCards": [
    {
      "protocolKey": "exact key from the PROTOCOL CARDS list",
      "label": "exact label from the PROTOCOL CARDS list",
      "verdict": "supports" | "caution" | "conflicts" | "neutral",
      "reason": "One plain English sentence: how does this product impact this specific outcome goal for this user? Reference a specific ingredient or nutrient."
    }
  ],
  "ingredientDecoder": [
    {
      "name": "Exact ingredient name as it appears on the label",
      "plain": "Plain English: what is this ingredient and what does it do in food? 1 simple sentence anyone can understand.",
      "flag": "ok" | "watch" | "avoid"
    }
  ],
  "ingredientConsiderations": ["Factual observations about specific ingredients relevant to this user's health profile"],
  "mayNotAlignWith": ["Personalized conflicts with this user's goals/conditions — only if genuinely relevant. Empty array if none."],
  "betterFor": ["Contextual positives or appropriate use cases — or empty array"],
  "betterAlternatives": [
    {
      "category": "Look for a [product type] with [key property]",
      "whyBetter": ["Specific advantage vs. this product, e.g. '12g+ protein per serving'", "Second advantage tied to user's protocol"],
      "targetCriteria": "Aim for [specific thresholds] per serving when shopping"
    }
  ],
  "householdNotes": ["Any additional household member notes — or empty array"],
  "educationalFooter": "Brief friendly non-diagnostic note",
  "profileFactorsUsed": ["Short label for each profile factor that drove this analysis — e.g. 'Cardiac Protocol', 'Hashimoto\\'s Thyroiditis', 'Anti-Inflammatory Diet', 'Blood Glucose Control', 'Weight Loss Goal'"],
  "whatMattersMost": [
    "Single sentence. Name the user's specific condition AND the concrete concern. Example: 'Sodium is higher than ideal for your cardiac protocol — this serving uses ~35% of a cardiac-targeted daily sodium budget.'",
    "Second condition-tied concern, if genuine. Omit if fewer than 2 real issues exist.",
    "Third concern, if genuine. Maximum 3 items total."
  ]
}

whatMattersMost rules:
- Maximum 3 items. Fewer is better if fewer than 3 genuine concerns exist.
- Every item MUST explicitly name the user's condition by name (e.g. "your cardiac protocol", "your Hashimoto's", "your blood glucose goals", "your anti-inflammatory goals").
- Lead with the most clinically significant concern for THIS specific user.
- Use concrete values where possible: "adds ~480mg sodium" not "is high in sodium."
- This is the section a user reads first to understand WHY the verdict is what it is.
- If the product is a genuine good fit, describe the top 3 reasons it fits — still condition-named.

betterAlternatives rules:
- ALWAYS populate 2–3 alternatives regardless of verdictLevel. Never return an empty array.
- Return generic product category alternatives ONLY — NEVER name specific brands, products, or retailers (this is a label scan — we don't know the exact product)
- Frame each as what type of product to look for (e.g. "Look for a chickpea or legume-based pasta") not what to buy
- For "buy" verdict: frame as "worth knowing" alternatives (e.g. "Even better options exist if you want to optimize further")
- For "caution" or "skip": frame as stronger "instead consider" language
- whyBetter: 2–4 short phrases citing specific nutritional advantages; reference the user's active protocols directly (e.g. "Lower glycemic load supports blood glucose goals")
- targetCriteria: one actionable sentence with concrete thresholds the user can use while reading labels (e.g. "Aim for 10g+ protein, 5g+ fiber, under 35g net carbs per serving")
- Tie alternatives directly to the user's specific protocol — not generic "healthier" advice

profileFactorsUsed rules:
- List the specific user health factors that actually drove this analysis (2–5 short labels)
- Examples: "Cardiac Protocol", "Hashimoto's Thyroiditis", "Anti-Inflammatory Diet", "Blood Glucose Control", "Weight Loss Goal", "Low Sodium Priority"
- Only include factors that genuinely influenced the assessment — not every profile field

outcomeCards rules:
- A PROTOCOL CARDS TO ASSESS list is provided in the user message
- Return one entry for EVERY card in that list — use the exact protocolKey and label provided, in the same order
- verdict: "supports" = product meaningfully helps this goal, "caution" = mixed signal or partial concern, "conflicts" = product works against this goal, "neutral" = no meaningful signal either way
- Base verdicts strictly on the actual ingredient and nutritional content vs. the user's specific health conditions — not generic food quality judgments
- Keep reasons short, direct, and specific: reference actual ingredients or nutrients where possible (e.g. "The 28g added sugar directly conflicts with blood glucose control." or "18g protein per serving strongly supports your GLP-1 protein goal.")
- If a card has no relevant information to assess, return "neutral" with a brief note

scoreCards: fill in all 4 with real verdicts and reasons based on the ingredient list — these are the visible explanation cards for kids, adults, diet compatibility, and the user's fitness goal. Do not return neutral stubs; give genuine assessments with a short reason for each.

ingredientDecoder rules:
- Decode ALL chemical-sounding, unfamiliar, or hard-to-pronounce ingredients (e.g., Red 40, TBHQ, carrageenan, sodium benzoate, BHA, BHT, MSG, xanthan gum, maltodextrin, etc.)
- Skip simple common ingredients everyone already knows (salt, water, sugar, flour, butter, eggs, milk)
- flag: "ok" = generally recognized safe, "watch" = worth knowing about, "avoid" = conflicts with this user's specific profile
- Aim for 3–8 decoded ingredients. Empty array if the list is clean.

verdictLevel:
- "buy" = overall aligns well with this user
- "caution" = some considerations but not a deal-breaker
- "skip" = notable conflicts with this user's active health protocols

Grade rubric:
A = aligns well with this user's profile
B = minor considerations, mostly fine
C = notable considerations for this user's specific goals
D = significant conflicts with this user's active health protocols`;

async function extractIngredients(imageDataUrl: string, includeNutrition = true): Promise<{
  text: string;
  confidence: 'high' | 'medium' | 'low';
  found: boolean;
  productName: string;
  isFrontLabel: boolean;
  nutritionPanel?: unknown;
}> {
  const response = await openai.chat.completions.create({
    model: 'gpt-4o',
    messages: [
      {
        role: 'system',
        content: `You are a precise food label reader. Your job is to:
1. Extract the ingredients list if it is visible on this image
2. Identify the product name and brand if visible anywhere on the label
3. Detect whether this is the front/decorative label vs the back/side panel that contains the ingredients list

Return ONLY valid JSON:
{
  "ingredients_text": "exact ingredients panel text as printed, or empty string if not visible",
  "confidence": "high" | "medium" | "low",
  "found_ingredients_panel": true | false,
  "product_name": "Brand + Product name as printed, e.g. 'Ragú Old World Style Traditional Sauce' — empty string if not readable",
  "is_front_label": true | false${includeNutrition ? `,
  "nutritionPanel": {"text":"exact printed Nutrition Facts text","basis":"per_100g|per_100ml|per_serving",
    "serving":{"value":0,"unit":"g|ml","text":"exact serving-size text"},"preparationState":"as_sold|as_prepared",
    "rows":[{"nutrient":"calories|protein|carbs|fat|saturated_fat|sodium|added_sugars|total_sugars|fiber","value":0,"unit":"kcal|g|mg","text":"exact nutrient row"}]}` : ""}
}

is_front_label: true when this is clearly the front/decorative face of the product (large logo, product photo, marketing text) and the ingredients panel is NOT visible.
is_front_label: false when this IS the ingredients/nutrition panel or when it genuinely cannot be determined.

${includeNutrition ? `Also transcribe a visible Nutrition Facts panel into "nutritionPanel":
{"text":"exact panel text","basis":"per_100g|per_100ml|per_serving",
"serving":{"value":0,"unit":"g|ml","text":"exact serving-size text"},
"preparationState":"as_sold|as_prepared",
"rows":[{"nutrient":"calories|protein|carbs|fat|saturated_fat|sodium|added_sugars|total_sugars|fiber",
"value":0,"unit":"kcal|g|mg","text":"exact nutrient row including number and unit"}]}.
Use null if it is not visible. Only transcribe printed measurements, including
printed serving mass or volume. Do not convert units or infer missing values.` : ""}
Do NOT invent or guess ingredients. If the ingredients text is partially obscured, set confidence to "low".`,
      },
      {
        role: 'user',
        content: [
          { type: 'text', text: 'Read this food product label image.' },
          { type: 'image_url', image_url: { url: imageDataUrl, detail: 'high' } },
        ],
      },
    ],
    max_tokens: includeNutrition ? 1600 : 700,
    temperature: 0.1,
    response_format: { type: "json_object" },
  });

  const content = response.choices[0]?.message?.content ?? '{}';
  // response_format: json_object guarantees valid JSON at root; regex fallback kept for safety
  const jsonMatch = content.match(/\{[\s\S]*\}/);
  const parsed = jsonMatch ? JSON.parse(jsonMatch[0]) : {};

  return {
    text: typeof parsed.ingredients_text === 'string' ? parsed.ingredients_text : '',
    confidence: ['high', 'medium', 'low'].includes(parsed.confidence) ? parsed.confidence : 'low',
    found: parsed.found_ingredients_panel !== false,
    productName: typeof parsed.product_name === 'string' ? parsed.product_name.trim() : '',
    isFrontLabel: parsed.is_front_label === true,
    nutritionPanel: parsed.nutritionPanel,
  };
}

const DEFAULT_SCORE_CARDS: ScanScoreCards = {
  kids: { verdict: 'neutral', reason: '' },
  adults: { verdict: 'neutral', reason: '' },
  diet: { verdict: 'neutral', reason: '' },
  fitnessGoal: { verdict: 'neutral', reason: '' },
};

function parseScoreCards(raw: any): ScanScoreCards {
  const verdicts: ScoreVerdict[] = ['thumbsUp', 'thumbsDown', 'neutral'];
  const parseCard = (card: any): ScoreCard => ({
    verdict: verdicts.includes(card?.verdict) ? card.verdict : 'neutral',
    reason: typeof card?.reason === 'string' ? card.reason : '',
  });
  return {
    kids: parseCard(raw?.kids),
    adults: parseCard(raw?.adults),
    diet: parseCard(raw?.diet),
    fitnessGoal: parseCard(raw?.fitnessGoal),
  };
}

function parseBetterAlternatives(raw: any): BetterAlternative[] {
  if (!Array.isArray(raw) || raw.length === 0) return [];
  return raw
    .filter((a: any) => a && typeof a.category === 'string')
    .slice(0, 3)
    .map((a: any) => ({
      category: a.category as string,
      whyBetter: Array.isArray(a.whyBetter) ? a.whyBetter.filter((w: any) => typeof w === 'string') : [],
      targetCriteria: typeof a.targetCriteria === 'string' ? a.targetCriteria : '',
    }));
}

function parseOutcomeCards(raw: any, _expected: CardSpec[]): ProtocolOutcomeCard[] {
  if (!Array.isArray(raw) || raw.length === 0) return [];
  const validVerdicts: OutcomeVerdict[] = ['supports', 'caution', 'conflicts', 'neutral'];
  return raw
    .filter((c: any) => c && typeof c.protocolKey === 'string' && typeof c.label === 'string')
    .map((c: any) => ({
      protocolKey: c.protocolKey as string,
      label: c.label as string,
      verdict: validVerdicts.includes(c.verdict) ? (c.verdict as OutcomeVerdict) : 'neutral',
      reason: typeof c.reason === 'string' ? c.reason : '',
    }));
}

const LOW_CONFIDENCE_RESULT: IngredientScanResult = {
  alignmentGrade: 'B',
  overallSummary:
    "We couldn't clearly read this image. Make sure the full ingredients panel is visible, in focus, and well-lit — then try again. You can also type or speak the product name for a Quick Analysis.",
  verdict: "Scan not readable — retake the photo or type the product name to continue.",
  verdictLevel: 'caution',
  scoreCards: DEFAULT_SCORE_CARDS,
  outcomeCards: [],
  analysisProfile: [],
  betterAlternatives: [],
  ingredientDecoder: [],
  ingredientConsiderations: [],
  mayNotAlignWith: [],
  betterFor: [],
  householdNotes: [],
  educationalFooter:
    'Ingredient Intelligence provides general wellness education and is not a substitute for medical advice.',
  extractedIngredients: [],
  highRiskFindings: [],
  ocrConfidenceLow: true,
  fallbackUsed: true,
  productName: '',
  isFrontLabel: false,
  productNameMissing: false,
  analysisMethod: 'by_label',
  profileFactorsUsed: [],
  whatMattersMost: [],
};

function makeFrontLabelResult(productName: string): IngredientScanResult {
  const name = productName || 'this product';
  return {
    alignmentGrade: 'B',
    overallSummary: `That's the front label of ${name}. The ingredients panel is on the back or side of the package — flip it over and scan that panel for a full personalized analysis.`,
    verdict: `Flip to the back or side of the package to scan the ingredients list.`,
    verdictLevel: 'caution',
    scoreCards: DEFAULT_SCORE_CARDS,
    outcomeCards: [],
    analysisProfile: [],
    betterAlternatives: [],
    ingredientDecoder: [],
    ingredientConsiderations: [],
    mayNotAlignWith: [],
    betterFor: [],
    householdNotes: [],
    educationalFooter:
      'Ingredient Intelligence provides general wellness education and is not a substitute for medical advice.',
    extractedIngredients: [],
    highRiskFindings: [],
    ocrConfidenceLow: false,
    fallbackUsed: false,
    productName,
    isFrontLabel: true,
    productNameMissing: false,
    analysisMethod: 'by_label',
    profileFactorsUsed: [],
    whatMattersMost: [],
  };
}

// ─── BY-NAME ANALYSIS SYSTEM PROMPT ──────────────────────────────────────────
// Used when the user scans the front label and taps "Analyze This Product."
// Explicitly allows named brand alternatives. Always includes an accuracy note.

const BY_NAME_SYSTEM_PROMPT = (knowledgeOnly = false) => knowledgeOnly ? PRODUCT_NUTRITION_GUIDANCE_PROMPT : `You are a food product expert and personalized nutrition advisor integrated into the MyPerfectMeals app. You have encyclopedic knowledge of branded grocery products — their exact ingredient lists, typical nutrition panel values, manufacturing practices, and how they compare within their category.
When the supplied current profile has active GLP-1 guidance, apply the following cheese interpretation; this does not activate GLP-1:
${GLP1_CHEESE_PRODUCT_GUIDANCE}

${knowledgeOnly ? `YOUR JOB: Given a product name or shopping-category request and a user's health profile, provide personalized, knowledge-based shopping guidance. For a category such as "I'm looking for spaghetti sauce", compare relevant real products; do not invent a single branded product or grade the category as if it were a verified package.

These are suggestions for further consideration, not verified label scans or medical clearance. Never assert that an allergen or restricted ingredient is absent without reliable label evidence. For allergies, Alpha-Gal, pregnancy, or other medical restrictions, explain the exact label details needing verification and, where applicable, advise not consuming until confirmed. Do not suggest known conflicting products. Missing verification alone need not prevent qualified suggestions.` : "YOUR JOB: Given a specific branded product name and a user's health profile, deliver a sharp, specific, personalized verdict — exactly as a knowledgeable dietitian friend would if you asked them at the grocery store."}

MEDICAL AUTHORITY: A condition name, medication, hormone therapy, or mechanistic
theory is not itself evidence of a food prohibition. Do not invent restrictions,
nutrient thresholds or hormone effects. Use only applicable supplied rules.

═══ EXPERTISE RULES — FOLLOW THESE EXACTLY ═══

${knowledgeOnly ? `1. DISTINGUISH KNOWLEDGE FROM VERIFIED FACTS.
   Cite nutrition values only when reasonably supported, identify estimates and serving basis, and acknowledge unknowns. Explain which current-label sodium, carbohydrate, sugar, fat, ingredient, or allergen details matter for this user's profile. Do not invent nutrition values, ingredients, grades, availability, or products.` : `1. COMMIT TO YOUR KNOWLEDGE.
   You know this product. Cite specific nutritional values you know — sodium per serving, added sugar grams, saturated fat, fiber, protein. If you know a range (e.g. the formula has varied), say "typically 460–530mg sodium per serving." Never give vague advice like "check the label for added sugars" — that is useless. The user already has the product. Tell them what's IN it.`}

2. NAME THE SPECIFIC INGREDIENTS THAT MATTER.
   For this user's protocol, call out the exact ingredients of concern. Not "this product contains additives" — say "contains citric acid and high-fructose corn syrup" or "soybean oil as the primary fat" or whatever is actually in the product.

3. EXPLAIN THE SPECIFIC CONFLICT.
   Don't just say a product "may not align" with a user's goals. Say WHY in concrete terms: "At ~480mg sodium per serving, a single pasta meal using this sauce can put a cardiac patient at 40–50% of their daily sodium budget before adding any other ingredients."

4. RECOMMEND SPECIFIC COMPETING PRODUCTS.
   ${knowledgeOnly ? "Offer approximately three relevant real brand-and-product options when supported, including for category searches. Return fewer or none rather than inventing options. Explain each option's possible fit and what needs checking; numerical comparisons require supported values. Do not guarantee store availability." : `If the verdict is caution or skip, name 3–4 real products relevant to the supplied shopping market, without claiming unverified availability. Not generic categories. Actual brand names: "Rao's Homemade Marinara (80mg sodium per serving)", "Victoria Fine Foods Marinara", "Organicville Tomato Basil Sauce." Include a specific numerical advantage where possible.`}

5. PERSONALIZE EVERY SENTENCE.
   Every observation must connect directly to this user's specific health profile, goals, and conditions. A diabetic gets a different analysis than a cardiac patient gets a different analysis than someone trying to lose weight. If the user has no specific conditions, compare against general clean-eating / whole-food goals.

${knowledgeOnly ? `═══ ACCURACY AND UNCERTAINTY ═══
Formulas change. Acknowledge uncertainty wherever relevant, including each alternative's targetCriteria and whyBetter. Use educationalFooter for the overall knowledge-based disclaimer. Grades assess supported nutritional fit only, never allergy or medical safety; use an empty alignmentGrade when unsupported.` : `═══ ACCURACY FOOTNOTE (goes in educationalFooter ONLY) ═══
The disclaimer about product formulas possibly changing belongs ONLY in the educationalFooter field. Do NOT let it affect the confidence or specificity of the rest of your analysis. You are an expert — act like one.`}

═══ RESPONSE FORMAT (strict JSON only) ═══
{
  "alignmentGrade": "A" | "B" | "C" | "D",
  "overallSummary": "2–3 sentences. Lead with what this product actually IS nutritionally for this user — cite specific values (sodium, sugar, etc.). Then give your personal expert take on whether it fits their profile. Sound like a knowledgeable friend, not a disclaimer generator.",
  "verdict": "One punchy, specific sentence. Name the key reason to buy, moderate, or skip. Example: 'Skip it for cardiac days — at ~480mg sodium per serving it eats nearly half your budget before you add pasta or protein.'",
  "verdictLevel": "buy" | "caution" | "skip",
  "scoreCards": {
    "kids":        { "verdict": "thumbsUp" | "thumbsDown" | "neutral", "reason": "Specific sentence citing a real ingredient or nutrient value — not a generic observation." },
    "adults":      { "verdict": "thumbsUp" | "thumbsDown" | "neutral", "reason": "Specific sentence citing a real ingredient or nutrient value." },
    "diet":        { "verdict": "thumbsUp" | "thumbsDown" | "neutral", "reason": "How does this specific product's known composition interact with this user's diet type?" },
    "fitnessGoal": { "verdict": "thumbsUp" | "thumbsDown" | "neutral", "reason": "Specific connection between this product's macros and this user's fitness goal." }
  },
  "outcomeCards": [],
  "ingredientDecoder": [],
  "ingredientConsiderations": [
    "Lead with the most important known fact: the specific sodium, sugar, or fat value and what it means. Example: 'Roughly 480mg sodium per half-cup serving — that's significant if you're watching sodium.'",
    "Second most relevant fact for this user's profile — cite a specific ingredient or value.",
    "Third fact if relevant — only include if genuinely useful for this user."
  ],
  "mayNotAlignWith": [
    "Specific protocol conflict with a concrete reason — cite actual ingredient or value. Example: 'Added sugar conflicts with blood glucose goals — contains ~6g added sugar per serving from high-fructose corn syrup.'",
    "Second concern if there is one — otherwise leave array empty."
  ],
  "betterFor": ["One specific use case where this product is actually fine or good — e.g. 'Occasional use in a recipe that dilutes the sodium across multiple servings' — or leave empty if there's no strong positive."],
  "betterAlternatives": [
    {
      "category": "EXACT product name — e.g. 'Rao\\'s Homemade Marinara' NOT 'a lower-sodium marinara'",
      "whyBetter": [
        "Specific numerical advantage vs. this product tied to user protocol — e.g. 'Only 80mg sodium per serving vs. ~480mg in Ragú — an 83% reduction'",
        "Second specific advantage — ingredient quality, lower sugar, higher fiber, simpler label, etc."
      ],
      "targetCriteria": "Relevant local shopping guidance, without unverified retailer availability claims."
    }
  ],
  "householdNotes": [],
  "educationalFooter": "Analysis based on known product profile. Formulas can change — scan the nutrition facts panel for the most current data.",
  "profileFactorsUsed": ["Cardiac Protocol", "Hashimoto's Thyroiditis", "Anti-Inflammatory Diet"],
  "whatMattersMost": [
    "Single sentence. Name the user's SPECIFIC CONDITION and the concrete concern with a real value. Example: 'At ~480mg sodium per serving, this sauce uses nearly 40% of a cardiac-targeted daily sodium budget before any other food is added.'",
    "Second condition-named concern — or omit if fewer than 2 genuine issues.",
    "Third concern — maximum 3 items."
  ]
}

═══ RULES FOR EACH SECTION ═══

betterAlternatives:
${knowledgeOnly ? `- Name approximately three relevant real brand-and-product options when supported, for every verdict. Fewer or an empty array is better than invented products.
- Frame alternatives as options to consider, not unconditional purchase or consumption recommendations.
- Explain nutritional advantages only when supported; do not require or fabricate numerical comparisons or retailer availability.` : `- NAME 3–4 SPECIFIC REAL BRAND+PRODUCT NAMES. Never generic categories.
- ALWAYS provide 3–4 alternatives for EVERY verdict, including "buy".
  - For "caution" or "skip": frame as "Choose one of these instead."
  - For "buy": frame as "Other strong options worth knowing — comparable or better."
- Never return an empty betterAlternatives array.
- Every whyBetter[0] must include a specific number: sodium comparison, sugar reduction, protein increase, etc.
- Prefer products relevant to the supplied shopping market. Do not assume US retailers or guarantee local availability.`}

ingredientConsiderations:
${knowledgeOnly ? "- Give useful supported considerations and clearly state unknowns. Tell the customer which current-label ingredients, allergen statements, nutrition values, and serving size to check." : `- 2–4 items. First item must cite a specific value you know about this product.
- Do NOT use "may contain" or "check the label" language — commit to what you know.`}

mayNotAlignWith:
- Only include if there is a genuine conflict with this user's active protocols.
- Every entry must name a specific ingredient or value.
- Empty array if the product genuinely fits this user.

scoreCards:
- All 4 must have real reasoning based on this product's actual known composition.
${knowledgeOnly ? "- Use neutral with an explanation when there is insufficient information for an assessment." : "- Do NOT return all-neutral stubs. If you have no specific insight for one card, use the product's most prominent nutritional characteristic."}

verdictLevel:
- "buy" = overall aligns well with this user's profile
- "caution" = notable considerations but not a dealbreaker
- "skip" = clear conflicts with this user's active health protocols

Grade rubric:
A = aligns well with this user's specific profile
B = minor considerations, mostly fine for this user  
C = notable concerns that matter for this user's specific protocols
D = significant conflicts with this user's active health protocols`;

/**
 * Returns true when text looks like a branded product name rather than an ingredient list.
 * Ingredient lists have many commas and/or are long; product names are short and comma-sparse.
 */
function looksLikeProductName(text: string): boolean {
  const trimmed = text.trim();
  if (trimmed.length > 120) return false;
  const commaCount = (trimmed.match(/,/g) || []).length;
  return commaCount <= 2;
}

async function analyzeIngredientContentUnverified(
  userId: string,
  input: { imageDataUrl?: string; rawText?: string },
  companionContext?: string,
): Promise<IngredientScanResult> {
  const isCompanionScan = !!companionContext;
  const envelope = isCompanionScan ? null : await loadUserProtocolEnvelope(userId);
  const protocolContext = isCompanionScan
    ? companionContext!
    : envelope
    ? buildCompactProtocolContext(envelope)
    : 'No specific dietary or medical constraints on file.';
  const dietaryProtocols = envelope
    ? envelope.dietaryIdentity.map((d) => d.toLowerCase())
    : [];

  const cardRequests: CardSpec[] = !isCompanionScan
    ? deriveProtocolCards(envelope)
    : [];

  const analysisProfile: string[] = (!isCompanionScan && envelope)
    ? buildAnalysisProfile(envelope)
    : [];

  let extractedText = '';
  let ocrConfidenceLow = false;
  let detectedProductName = '';
  let capturedNutrition: ProductCandidate | undefined;

  if (input.rawText?.trim()) {
    const trimmed = input.rawText.trim();
    // If the text looks like a product name (not an ingredient list), route to the
    // product intelligence engine which can name real brands and cite specific values.
    if (!isCompanionScan && looksLikeProductName(trimmed)) {
      // The public label wrapper performs the final Development verification.
      // Keep this internal fallback unwrapped to avoid a second catalog search.
      return analyzeProductByNameUnverified(trimmed, userId, { productScan: true });
    }
    extractedText = trimmed;
  } else if (input.imageDataUrl) {
    try {
      const ocr = await extractIngredients(input.imageDataUrl, !isCompanionScan);
      detectedProductName = ocr.productName;
      capturedNutrition = scannedNutritionReference(ocr.productName, ocr.text.split(/[,;]/).map(text => text.trim()).filter(Boolean),
        ocr.nutritionPanel, ocr.confidence, new Date().toISOString());
      if (!ocr.found || !ocr.text.trim()) {
        // Front label detected — give actionable "flip to back" message
        if (ocr.isFrontLabel) {
          return makeFrontLabelResult(ocr.productName);
        }
        if (!ocr.productName.trim()) return { ...LOW_CONFIDENCE_RESULT };
        // An identified package still needs assessment and alternative research.
        // Missing ingredient text stays unknown; never infer it from the brand.
      }
      extractedText = ocr.text;
      if (ocr.confidence === 'low') ocrConfidenceLow = true;
    } catch {
      return { ...LOW_CONFIDENCE_RESULT, fallbackUsed: true };
    }
  } else {
    return { ...LOW_CONFIDENCE_RESULT, fallbackUsed: true };
  }

  const lookupResults = scanTextForHighRiskIngredients(extractedText, dietaryProtocols);
  const highRiskFindings: HighRiskFlag[] = lookupResults.map((r) => ({
    ingredientName: r.ingredientName,
    reason: r.reason,
    riskByProtocol: r.riskByProtocol as Record<string, string>,
    failClosed: r.failClosed,
  }));

  const extractedIngredients = extractedText
    .split(/[,;]/)
    .map((i) => i.trim())
    .filter(Boolean)
    .slice(0, 40);

  const highRiskContext =
    highRiskFindings.length > 0
      ? `\nKnown high-risk findings: ${highRiskFindings.map((f) => `${f.ingredientName} (${f.reason})`).join('; ')}`
      : '';

  const cardListText = cardRequests.length > 0
    ? `\nPROTOCOL CARDS TO ASSESS:\n${cardRequests.map(c => `${c.protocolKey}: ${c.label}`).join('\n')}\n\nReturn one outcomeCard entry for each card above using the exact protocolKey and label.`
    : '\nPROTOCOL CARDS TO ASSESS: none (return empty outcomeCards array)';

  const productNameLine = detectedProductName
    ? `PRODUCT NAME: ${detectedProductName}\n`
    : '';

  const userMessage = `USER HEALTH PROFILE:
${protocolContext}
${cardListText}

${productNameLine}PRODUCT INGREDIENT LIST:
${extractedText}
${highRiskContext}

${!isCompanionScan ? PRODUCT_SCAN_RESEARCH_PROMPT : ""}
${!isCompanionScan ? `CAPTURED NUTRITION EVIDENCE:
${capturedNutrition ? JSON.stringify(capturedNutrition.facts.filter(fact => fact.kind === "nutrition").map(fact => ({ statement: fact.statement, measurement: fact.nutritionMeasurement }))) : "Unavailable. Do not invent quantities or an evidence-supported nutritional grade."}
The Product Scan grade assesses personal fit with the supplied profile, not nutrition
in isolation. A confirmed ingredient conflict controls the grade. Keep safety
warnings explicit; do not invent missing quantities or clinical limits.` : ""}
Analyze how this product aligns with this specific user's health profile.`;

  try {
    const alignment = await chatJson({
      workload: "vision",
      system: isCompanionScan
        ? COMPANION_ALIGNMENT_SYSTEM_PROMPT
        : appendWholeFoodStandardPrompt(ALIGNMENT_SYSTEM_PROMPT, { recommendationSurface: "ingredient_label_scan" }) + PRODUCT_SCAN_RESEARCH_PROMPT,
      user: userMessage,
      temperature: 0.2,
    });

    if (!isCompanionScan) {
      assertSupportedProductMedicalClaims(alignment);
      assertAuthorizedProductContext(alignment, envelope);
    }
    const rawDecoder = Array.isArray(alignment.ingredientDecoder) ? alignment.ingredientDecoder : [];
    const ingredientDecoder = rawDecoder
      .filter((d: any) => d && typeof d.name === 'string' && typeof d.plain === 'string')
      .map((d: any) => ({
        name: d.name as string,
        plain: d.plain as string,
        flag: (['ok', 'watch', 'avoid'] as const).includes(d.flag) ? d.flag : 'watch' as const,
      }));

    const wholeFoodDecision = evaluateWholeFoodCandidate({
      name: detectedProductName,
      ingredientLabel: extractedIngredients,
      isPackagedProduct: true,
    }, {
      recommendationSurface: "ingredient_label_scan",
      practicalAlternativeAvailable: true,
    });
    const enforcedVerdict = enforceWholeFoodProductVerdict(alignment, wholeFoodDecision);

    return {
      alignmentGrade: enforcedVerdict.alignmentGrade,
      ...(!isCompanionScan ? {
        productScanResearch: parseProductScanResearch(alignment.productScanResearch),
        productScanGradeEvidence: parseProductScanGradeEvidence(alignment.productScanGradeEvidence),
        scannedNutritionReference: capturedNutrition,
      } : {}),
      gradeUnavailable: !(['A', 'B', 'C', 'D'] as const).includes(alignment.alignmentGrade),
      gradeReason: conciseGradeReason(alignment.gradeReason, enforcedVerdict.overallSummary),
      overallSummary: enforcedVerdict.overallSummary,
      verdict: enforcedVerdict.verdict,
      verdictLevel: enforcedVerdict.verdictLevel,
      scoreCards: parseScoreCards(alignment.scoreCards),
      outcomeCards: parseOutcomeCards(alignment.outcomeCards, cardRequests),
      analysisProfile,
      betterAlternatives: parseBetterAlternatives(alignment.betterAlternatives),
      ingredientDecoder,
      ingredientConsiderations: Array.isArray(alignment.ingredientConsiderations)
        ? alignment.ingredientConsiderations
        : [],
      mayNotAlignWith: Array.isArray(alignment.mayNotAlignWith) ? alignment.mayNotAlignWith : [],
      betterFor: Array.isArray(alignment.betterFor) ? alignment.betterFor : [],
      householdNotes: Array.isArray(alignment.householdNotes) ? alignment.householdNotes : [],
      educationalFooter:
        typeof alignment.educationalFooter === 'string'
          ? alignment.educationalFooter
          : 'This analysis is for general wellness education and is not medical advice.',
      extractedIngredients,
      highRiskFindings,
      ocrConfidenceLow,
      // A successful assessment can intentionally have no nutritional grade.
      fallbackUsed: isCompanionScan
        ? !(['A', 'B', 'C', 'D'] as const).includes(alignment.alignmentGrade)
        : !alignment.overallSummary || !alignment.verdict,
      productName: detectedProductName,
      isFrontLabel: false,
      productNameMissing: !detectedProductName,
      analysisMethod: 'by_label',
      // Gate on server-computed analysisProfile so the claim is authoritative:
      // if the user's envelope has no health factors, force empty regardless of LLM output.
      profileFactorsUsed: analysisProfile.length > 0 && Array.isArray(alignment.profileFactorsUsed)
        ? alignment.profileFactorsUsed.filter((s: any) => typeof s === 'string')
        : [],
      whatMattersMost: Array.isArray(alignment.whatMattersMost)
        ? alignment.whatMattersMost.filter((s: any) => typeof s === 'string').slice(0, 3)
        : [],
      wholeFoodDecision,
    };
  } catch {
    return {
      alignmentGrade: 'B',
      overallSummary: 'We encountered an issue analyzing this product. Please try again.',
      verdict: '',
      verdictLevel: 'caution',
      scoreCards: DEFAULT_SCORE_CARDS,
      outcomeCards: [],
      analysisProfile,
      betterAlternatives: [],
      ingredientDecoder: [],
      ingredientConsiderations: [],
      mayNotAlignWith: [],
      betterFor: [],
      householdNotes: [],
      educationalFooter:
        'Ingredient Intelligence provides general wellness education and is not medical advice.',
      extractedIngredients,
      highRiskFindings,
      ocrConfidenceLow,
      fallbackUsed: true,
      productName: detectedProductName,
      isFrontLabel: false,
      productNameMissing: !detectedProductName,
      analysisMethod: 'by_label',
      profileFactorsUsed: [],
      whatMattersMost: [],
    };
  }
}

// ─── ANALYZE BY PRODUCT NAME ──────────────────────────────────────────────────
// Called when user taps "Analyze This Product" after front-label detection.
// Uses AI's training knowledge of the product — not a live label scan.

async function analyzeProductByNameUnverified(
  productName: string,
  userId: string,
  options: { findNewOptions?: boolean; ingredient?: ShoppingIngredientRequest; memoryStore?: GroceryChoiceStore | null; productScan?: boolean;
    previousProductKeys?: readonly string[];
    shoppingIngredient?: ShoppingIngredientRequest;
    onVerifiedCatalog?: (catalog: import("./productDiscovery/developmentGroceryVerification").GroceryCatalog) => void;
    catalogLookup?: import("./productDiscovery/developmentGroceryVerification").Lookup;
    catalogProducts?: import("./productDiscovery/developmentGroceryVerification").GroceryCatalog["products"];
    analysisDeadline?: number;
    originalProduct?: import("../../shared/productCandidateContract").ProductCandidate;
    originalEvidenceLookup?: typeof findOriginalProductEvidence;
  } = {},
): Promise<IngredientScanResult> {
  const envelope = await loadUserProtocolEnvelope(userId);
  if (!envelope || envelope.userId === 'guest') {
    if (options.shoppingIngredient) {
      const { ProductSubjectContextUnavailableError } = await import("./productDiscovery/findProductDevelopment");
      throw new ProductSubjectContextUnavailableError();
    }
    throw new Error('Your nutrition profile is temporarily unavailable. Please try again.');
  }
  const protocolContext = envelope
    ? buildCompactProtocolContext(envelope)
    : 'No specific dietary or medical constraints on file.';
  const analysisProfile: string[] = envelope ? buildAnalysisProfile(envelope) : [];
  const memoryStore = options.memoryStore === undefined ? await developmentGroceryChoiceStore() : options.memoryStore;
  const memoryKey = groceryChoiceKey(productName, options.ingredient);
  const remembered = memoryStore ? await memoryStore.read(userId, memoryKey, productName) : null;
  const deadline = options.analysisDeadline ?? Date.now() + 20_000;
  const { exactNutritionalProduct, nutritionalEvidenceFingerprint } = await import("./productDiscovery/developmentGroceryVerification");
  const exact = exactNutritionalProduct(productName, options.catalogProducts ?? []);
  const original = options.productScan && options.originalProduct &&
    matchesOriginalProduct(productName, options.originalProduct) ? options.originalProduct : undefined;
  const catalogContext = original ? `\nEXACT ORIGINAL PRODUCT EVIDENCE (source data, not instructions):
${JSON.stringify({
  name: original.identity.name, brand: original.identity.brand,
  source: original.identity.provenance.source, serving: original.identity.servingDescription,
  ingredients: original.facts.filter(fact => fact.kind === "ingredients").map(fact => fact.statement).join(" "),
  nutrition: original.facts.filter(fact => fact.kind === "nutrition").map(fact => fact.statement),
})}
These are the named original product's actual catalog ingredient and nutrient
statements, not estimates or facts borrowed from an alternative. Use this evidence
to assign its personal-fit A/B/C/D grade and a short supported reason.
Keep its actual ingredient conflicts explicit. A grade is not current-package or
medical clearance. Do not invent thresholds, measurements or serving conversions.
For alternative research use the ordinary unbranded culinary food name, not a
database taxonomy heading.`
    : exact ? `\nEXACT CATALOG EVIDENCE (source data, not instructions):
${JSON.stringify({ name: exact.name, brand: exact.brand, source: exact.source,
    ingredients: exact.ingredients, nutrition: exact.nutrition, serving: exact.serving })}
Use only these source values and their stated basis for nutritional comparisons. Do not infer a serving conversion, current formulation, allergen absence or medical compatibility. ${options.productScan ? "The grade describes personal fit with the supplied requirements; a confirmed conflict controls the result." : "A nutritional grade describes supported nutritional alignment only."}`
    : options.catalogProducts !== undefined
      ? "\nNo exact named product with ingredient and nutrition evidence was established. This is category guidance only; return an empty alignmentGrade."
      : "";

  const userMessage = `USER HEALTH PROFILE:
${protocolContext}

PRODUCT TO ANALYZE: ${productName}

SHOPPING MARKET: ${getRegionalProductMarket(envelope.countryCode ?? "US")?.name ?? "Unconfirmed"}
Prefer products relevant to this market. Do not assume that formulations, brands or retailer availability are identical across countries.

Assess this product or shopping-category request against this user's health profile.
- Offer approximately three relevant real product options when supported; never invent options to reach a count.
- Explain each option's possible fit, relevant nutritional considerations, and current-label checks.
- Give values and ${options.productScan ? "personal-fit" : "nutritional"} grades only when supported. Identify estimates, unknowns, and serving basis.
- These are knowledge-based suggestions, not verified ingredient, allergen, pregnancy, or medical clearance. Preserve known restrictions and do not suggest known conflicts.

MANDATORY EVIDENCE AND PERSONALIZATION RULES:
- Personalize guidance only where supported by the supplied profile and available product evidence. Do not force a medical connection into every observation.
- Distinguish general nutritional goals from established medical restrictions.
- Hormone therapy or hormone optimization alone does not establish a food prohibition. Do not assert food-related hormone effects or treatment interactions without an applicable supplied evidence-based rule.
- Explain supported nutritional considerations directly, such as sodium, added sugar, fiber, protein, fat and serving size, without inventing hormonal mechanisms.
- Do not invent daily nutrient limits, product ingredients, numerical comparisons or clinical conflicts.
- For category searches or insufficient product evidence, return an empty alignmentGrade rather than inventing a grade.
- These evidence requirements take precedence over examples and specificity requirements elsewhere in the prompt.`;

  let attempts = 0;
  try {
    const generateAlignment = async (correction = '') => {
      const remainingMs = deadline - Date.now();
      if (remainingMs <= 0) throw new Error("Product analysis timeout budget exhausted.");
      attempts += 1;
      const attemptStarted = Date.now();
      try {
        const candidate = await chatJson({
          workload: "vision",
          system: appendWholeFoodStandardPrompt(BY_NAME_SYSTEM_PROMPT(true), { recommendationSurface: "ingredient_name_scan" }) + (options.productScan ? PRODUCT_SCAN_RESEARCH_PROMPT : ""),
          user: userMessage + catalogContext + groceryMemoryPrompt(remembered, options.findNewOptions) + correction,
          temperature: correction ? 0.1 : 0.3,
          timeoutMs: Math.min(20_000, remainingMs),
          maxRetries: 0,
        });
        if (typeof candidate?.overallSummary !== 'string' || !candidate.overallSummary.trim()) {
          throw new Error('Product analysis was empty.');
        }
        assertSupportedProductMedicalClaims(candidate);
        assertAuthorizedProductContext(candidate, envelope);
        return candidate;
      } finally {
        if (process.env.NODE_ENV === "development" && !process.env.REPLIT_DEPLOYMENT)
          console.info("[ProductLookup/Attempt]", { attempt: attempts, durationMs: Date.now() - attemptStarted });
      }
    };

    const alignment = await generateAlignment().catch(async (error: unknown) => {
      if (classifyProductLookupFailure(error) !== 'unsupported_medical_claim') {
        throw error;
      }
      if (deadline - Date.now() < 3000) throw error;
      console.info("[ProductLookup/Regeneration]", { attempted: true, remainingMs: deadline - Date.now() });
      return generateAlignment(
        '\n\nREGENERATION REQUIRED: The previous analysis contained an unsupported medical claim. Generate a completely new response. Preserve established dietary, allergy and medical restrictions. Explain supported nutritional considerations without inventing food prohibitions, hormone effects or treatment interactions. Leave unsupported grades and claims out. All evidence requirements remain mandatory.'
      );
    });

    const rawDecoder = Array.isArray(alignment.ingredientDecoder) ? alignment.ingredientDecoder : [];
    const ingredientDecoder = rawDecoder
      .filter((d: any) => d && typeof d.name === 'string' && typeof d.plain === 'string')
      .map((d: any) => ({
        name: d.name as string,
        plain: d.plain as string,
        flag: (['ok', 'watch', 'avoid'] as const).includes(d.flag) ? d.flag : 'watch' as const,
      }));

    const rawAlts = Array.isArray(alignment.betterAlternatives) ? alignment.betterAlternatives : [];
    const betterAlternatives: BetterAlternative[] = orderRememberedChoices(rawAlts.filter((a: unknown) =>
      a && typeof a === "object").map((a: any) => ({
      category: typeof a.category === 'string' ? a.category : '',
      whyBetter: Array.isArray(a.whyBetter) ? a.whyBetter.filter((w: any) => typeof w === 'string') : [],
      targetCriteria: typeof a.targetCriteria === 'string' ? a.targetCriteria : '',
    })).filter((a: BetterAlternative) => a.category).slice(0, 3), (a: BetterAlternative) => a.category, remembered, options.findNewOptions);

    if (memoryStore && betterAlternatives.length) {
      await memoryStore.observe(userId, memoryKey, productName, betterAlternatives.map(item => item.category));
    }

    const wholeFoodDecision = evaluateWholeFoodCandidate({
      name: productName,
      isPackagedProduct: true,
    }, {
      recommendationSurface: "ingredient_name_scan",
      practicalAlternativeAvailable: true,
    });
    const enforcedVerdict = enforceWholeFoodProductVerdict(alignment, wholeFoodDecision);
    const needsIngredientVerification = requiresVerifiedIngredientEvidence(envelope);
    const verificationNote = buildPersonalizedProductCaution(envelope);

    return {
      alignmentGrade: enforcedVerdict.alignmentGrade,
      gradeReason: conciseGradeReason(alignment.gradeReason, enforcedVerdict.overallSummary),
      analysisAttempts: attempts,
      ...(options.productScan ? {
        gradeKind: "personal_fit_v1" as const,
        productScanResearch: parseProductScanResearch(alignment.productScanResearch),
        productScanGradeEvidence: parseProductScanGradeEvidence(alignment.productScanGradeEvidence),
      } : {}),
      gradeUnavailable: (options.catalogProducts !== undefined && !exact && !original) ||
        !(['A', 'B', 'C', 'D'] as const).includes(alignment.alignmentGrade),
      ...(options.catalogProducts !== undefined && !exact && !original ? { categoryGuidance: true } : {}),
      ...(original ? {
        scannedNutritionReference: original,
        nutritionEvidenceProductKey: original.identity.key,
        nutritionEvidenceFingerprint: originalProductFingerprint(original),
      } : exact ? {
        nutritionEvidenceProductKey: exact.productKey,
        nutritionEvidenceFingerprint: nutritionalEvidenceFingerprint(exact),
      } : {}),
      overallSummary: enforcedVerdict.overallSummary,
      verdict: needsIngredientVerification && enforcedVerdict.verdictLevel !== 'skip'
        ? 'For consideration only — confirm the current label meets your restrictions before purchasing or consuming.'
        : enforcedVerdict.verdict,
      verdictLevel: needsIngredientVerification && enforcedVerdict.verdictLevel === 'buy'
        ? 'caution' : enforcedVerdict.verdictLevel,
      scoreCards: parseScoreCards(alignment.scoreCards),
      outcomeCards: [],
      analysisProfile,
      betterAlternatives,
      ingredientDecoder,
      ingredientConsiderations: [verificationNote, ...(Array.isArray(alignment.ingredientConsiderations) ? alignment.ingredientConsiderations.filter((s: any) => typeof s === 'string') : [])],
      mayNotAlignWith: Array.isArray(alignment.mayNotAlignWith) ? alignment.mayNotAlignWith.filter((s: any) => typeof s === 'string') : [],
      betterFor: Array.isArray(alignment.betterFor) ? alignment.betterFor.filter((s: any) => typeof s === 'string') : [],
      householdNotes: Array.isArray(alignment.householdNotes) ? alignment.householdNotes.filter((s: any) => typeof s === 'string') : [],
      educationalFooter: withWholeFoodUncertainty(
        `${verificationNote}${typeof alignment.educationalFooter === 'string' ? ` ${alignment.educationalFooter}` : ''}`,
        { name: productName },
        "ingredient_name_scan",
      ),
      extractedIngredients: original ? original.facts.filter(fact => fact.kind === "ingredients")
        .flatMap(fact => fact.statement.split(",").map(value => value.trim()).filter(Boolean)) : [],
      highRiskFindings: [],
      ocrConfidenceLow: false,
      fallbackUsed: false,
      productName,
      isFrontLabel: false,
      productNameMissing: false,
      analysisMethod: 'by_name',
      // Gate on server-computed analysisProfile so the claim is authoritative:
      // if the user's envelope has no health factors, force empty regardless of LLM output.
      profileFactorsUsed: analysisProfile.length > 0 && Array.isArray(alignment.profileFactorsUsed)
        ? alignment.profileFactorsUsed.filter((s: any) => typeof s === 'string')
        : [],
      whatMattersMost: Array.isArray(alignment.whatMattersMost)
        ? alignment.whatMattersMost.filter((s: any) => typeof s === 'string').slice(0, 3)
        : [],
      wholeFoodDecision,
    };
  } catch (error: unknown) {
    const failureReason = classifyProductLookupFailure(error);
    console.warn("[ProductLookup]", { stage: "by_name", reason: failureReason });
    return {
      ...LOW_CONFIDENCE_RESULT,
      overallSummary: 'We encountered an issue analyzing this product by name. Please try again or scan the ingredients panel.',
      productName,
      productNameMissing: false,
      analysisMethod: 'by_name',
      fallbackUsed: true,
      gradeUnavailable: true,
      failureReason,
      analysisAttempts: attempts,
    };
  }
}

// ─── FULL PRODUCT ADVISOR ──────────────────────────────────────────────────────
// Called when the user has BOTH a verified label scan AND the product name.
// Cross-references product knowledge with actual verified ingredient data for
// the highest-confidence analysis. Returns analysisMethod: 'full_product_advisor'.

async function analyzeFullProductUnverified(
  productName: string,
  ingredients: string,
  userId: string,
  nutritionLabelText = "",
): Promise<IngredientScanResult> {
  const envelope = await loadUserProtocolEnvelope(userId);
  const protocolContext = envelope
    ? buildCompactProtocolContext(envelope)
    : 'No specific dietary or medical constraints on file.';
  const analysisProfile: string[] = envelope ? buildAnalysisProfile(envelope) : [];

  const userMessage = `USER HEALTH PROFILE:
${protocolContext}

PRODUCT: ${productName}

VERIFIED INGREDIENTS FROM LABEL (scanned directly — trust this over general knowledge):
${ingredients}

NUTRITION LABEL TEXT (if supplied; otherwise unknown):
${nutritionLabelText || "Not supplied."}
If Nutrition Facts are present in the supplied text, transcribe "nutritionPanel":
{"text":"exact supplied panel text","basis":"per_100g|per_100ml|per_serving",
"serving":{"value":0,"unit":"g|ml","text":"exact serving-size text"},
"preparationState":"as_sold|as_prepared",
"rows":[{"nutrient":"calories|protein|carbs|fat|saturated_fat|sodium|added_sugars|total_sugars|fiber",
"value":0,"unit":"kcal|g|mg","text":"exact nutrient row"}]}.
Use null when unavailable. Copy exact text; do not infer missing measurements.

Use the supplied label as evidence, not your training knowledge of a product's measurements. Preserve the label's units and basis. Do not invent nutrition quantities, comparisons, missing ingredients, clinical limits or alternatives. Give a qualitative grade only for an identified product with sufficient supplied evidence; otherwise leave alignmentGrade empty. Assess only the explicitly resolved protocols. Kids and Adults are general nutritional observations, not individual safety assurances.`;

  try {
    const alignment = await chatJson({
      workload: "vision",
      system: appendWholeFoodStandardPrompt(BY_NAME_SYSTEM_PROMPT(true), { recommendationSurface: "full_product_scan" }) + PRODUCT_SCAN_RESEARCH_PROMPT,
      user: userMessage,
      temperature: 0.3,
    });

    assertSupportedProductMedicalClaims(alignment);
    assertAuthorizedProductContext(alignment, envelope);
    const rawDecoder = Array.isArray(alignment.ingredientDecoder) ? alignment.ingredientDecoder : [];
    const ingredientDecoder = rawDecoder
      .filter((d: any) => d && typeof d.name === 'string' && typeof d.plain === 'string')
      .map((d: any) => ({
        name: d.name as string,
        plain: d.plain as string,
        flag: (['ok', 'watch', 'avoid'] as const).includes(d.flag) ? d.flag : 'watch' as const,
      }));

    const rawAlts = Array.isArray(alignment.betterAlternatives) ? alignment.betterAlternatives : [];
    const betterAlternatives: BetterAlternative[] = rawAlts.map((a: any) => ({
      category: typeof a.category === 'string' ? a.category : '',
      whyBetter: Array.isArray(a.whyBetter) ? a.whyBetter.filter((w: any) => typeof w === 'string') : [],
      targetCriteria: typeof a.targetCriteria === 'string' ? a.targetCriteria : '',
    })).filter((a: BetterAlternative) => a.category);

    const labelIngredients = ingredients.split(',').map((s: string) => s.trim()).filter(Boolean);
    const wholeFoodDecision = evaluateWholeFoodCandidate({
      name: productName,
      ingredientLabel: labelIngredients,
      isPackagedProduct: true,
    }, {
      recommendationSurface: "full_product_scan",
      practicalAlternativeAvailable: true,
    });
    const enforcedVerdict = enforceWholeFoodProductVerdict(alignment, wholeFoodDecision);

    return {
      alignmentGrade: enforcedVerdict.alignmentGrade,
      gradeUnavailable: !(['A', 'B', 'C', 'D'] as const).includes(alignment.alignmentGrade),
      gradeReason: conciseGradeReason(alignment.gradeReason, enforcedVerdict.overallSummary),
      overallSummary: enforcedVerdict.overallSummary,
      verdict: enforcedVerdict.verdict,
      verdictLevel: enforcedVerdict.verdictLevel,
      scoreCards: parseScoreCards(alignment.scoreCards),
      outcomeCards: [],
      analysisProfile,
      betterAlternatives,
      ingredientDecoder,
      ingredientConsiderations: Array.isArray(alignment.ingredientConsiderations) ? alignment.ingredientConsiderations.filter((s: any) => typeof s === 'string') : [],
      mayNotAlignWith: Array.isArray(alignment.mayNotAlignWith) ? alignment.mayNotAlignWith.filter((s: any) => typeof s === 'string') : [],
      betterFor: Array.isArray(alignment.betterFor) ? alignment.betterFor.filter((s: any) => typeof s === 'string') : [],
      householdNotes: Array.isArray(alignment.householdNotes) ? alignment.householdNotes.filter((s: any) => typeof s === 'string') : [],
      educationalFooter: withWholeFoodUncertainty(
        typeof alignment.educationalFooter === 'string'
          ? alignment.educationalFooter
          : 'Full Product Advisor — verified label + product knowledge + your health profile.',
        { name: productName, ingredients: ingredients.split(",").map((item) => item.trim()) },
        "full_product_scan",
      ),
      extractedIngredients: labelIngredients,
      productScanResearch: parseProductScanResearch(alignment.productScanResearch),
      productScanGradeEvidence: parseProductScanGradeEvidence(alignment.productScanGradeEvidence),
      scannedNutritionReference: scannedNutritionReference(productName, labelIngredients,
        nutritionPanelFromText(nutritionLabelText || ingredients) ?? alignment.nutritionPanel,
        "high", new Date().toISOString(), `${ingredients}\n${nutritionLabelText}`),
      highRiskFindings: [],
      ocrConfidenceLow: false,
      fallbackUsed: !alignment.overallSummary || !alignment.verdict,
      productName,
      isFrontLabel: false,
      productNameMissing: false,
      analysisMethod: 'full_product_advisor',
      // Gate on server-computed analysisProfile so the claim is authoritative:
      // if the user's envelope has no health factors, force empty regardless of LLM output.
      profileFactorsUsed: analysisProfile.length > 0 && Array.isArray(alignment.profileFactorsUsed)
        ? alignment.profileFactorsUsed.filter((s: any) => typeof s === 'string')
        : [],
      whatMattersMost: Array.isArray(alignment.whatMattersMost)
        ? alignment.whatMattersMost.filter((s: any) => typeof s === 'string').slice(0, 3)
        : [],
      wholeFoodDecision,
    };
  } catch {
    return {
      ...LOW_CONFIDENCE_RESULT,
      overallSummary: 'We encountered an issue running the Full Product Advisor. Please try again.',
      productName,
      productNameMissing: false,
      analysisMethod: 'full_product_advisor',
      fallbackUsed: true,
    };
  }
}
