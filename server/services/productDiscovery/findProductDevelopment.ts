import type { ProductCandidate, ProductSearchIntent } from "../../../shared/productCandidateContract";
import { scanMealsForAllergenViolations, buildSafetyGuardrails, scanForViolations } from "../allergyGuardrails";
import { findForbiddenIdentityTerm, type SavedGroceryItemSlim } from "../savedGroceryCompliance";
import { discoverProductCandidates } from "./discoverProductCandidates";
import { createProductDiscoveryDiagnosticCollector, productDiscoveryDiagnosticsEnabled } from "./productDiscoveryDiagnostics";
import type { ProductEvidenceAdapter } from "./productEvidenceAdapters";
import type { ProductSubjectSnapshot, ProductSubjectSources } from "./subjectAuthority";
import { existingProductSubjectSources } from "./subjectAuthority";
import { createUsdaBrandedAdapter } from "./usdaBrandedAdapter";
import { resolveProductMarketCountry, type SupportedCountryCode } from "../../../shared/regionalConfig";
import { createOpenFoodFactsSearchAdapter } from "./openFoodFactsSearchAdapter";
import { interpretCatalogProduct } from "./catalogProductInterpretation";
import { DEVELOPMENT_CATALOG_IDENTITY_POLICY } from "./ruleEvidenceRegistry";
import { canonicalShoppingIngredient, type ShoppingIngredientRequest, type ShoppingCatalogDecision } from "../../../shared/shoppingProductSelection";
import { shoppingSelectionBridge } from "./shoppingSelectionBridge";
import { shoppingCatalogPresentation, shoppingCatalogTip } from "./shoppingCatalogGuidance";
import { shoppingEvidenceAdapter, type ShoppingStageTimer } from "./shoppingEvidenceAdapter";
import { shoppingRecommendationIdentityMatches } from "./shoppingRecommendationIdentity";
import { shoppingReferenceBridge } from "./shoppingReferenceBridge";
import { shoppingRecommendationNamesProduct } from "../../../shared/shoppingRecommendationName";
import { shoppingCatalogPreservesIntent } from "./shoppingCatalogIntent";
import { catalogProviderFetch } from "./catalogProviderFetch";
import type { ShoppingProductReference } from "../../../shared/shoppingProductSelection";
import { practicalSelectionEnabled, catalogSearchVocabulary, catalogDeclarationContradictsFood, productWholeFoodPreferenceScore, productPersonalPreferenceScore, productNutritionalEvidenceCoverage } from "./practicalProductSelection";
import { buildProductNutritionalObservations } from "./productNutritionalBenefits";
import type { ProductNutritionalBenefit, ProductNutritionalObservation } from "../../../shared/productNutritionalBenefits";
import { canonicalGtin } from "./productEvidenceAdapters";
import { approvedProductDiscoveryEnabled } from "../../../shared/productDiscoveryCapability";
import {
  expandFoodRecognitionTerms,
  containsFoodRecognitionTerm,
} from "../../../shared/bilingualFoodRecognition";

import { assessProductDietaryGuidance } from "./productDietaryGuidance";
import { authorizedScanSubstitutions, buildProductScanBenefits, productScanSearchIntent, productScanSearchPaths, scanAlternativeFormCompatible, type ProductScanDiscovery } from "./productScanResearch";
import type { ProductDietaryGuidance } from "../../../shared/productDietaryGuidance";

export interface DevelopmentProductMatch {
  dietaryGuidance?: ProductDietaryGuidance[];
  category?: string;
  nutritionalBenefits?: ProductNutritionalBenefit[];
  nutritionalObservations?: ProductNutritionalObservation[];
  shoppingSelection?: ShoppingCatalogDecision;
  shoppingDisplay?: "selectable" | "label_review" | "hidden";
  shoppingCaution?: string;
  mandatorySafetyUnresolved?: boolean;
  productKey: string;
  name: string;
  brand: string;
  barcode: string | null;
  ingredients: string | null;
  serving: string | null;
  catalogDate: string | null;
  source: "USDA FoodData Central" | "Open Food Facts";
  sourceRecordId: string;
  evidenceStatus: "eligible" | "needs_verification";
  /** A Development-only catalog recommendation, not the shared engine's eligibility verdict. */
  recommendationStatus: "profile_matched_pick" | "review";
  /** Relative source-backed preference, separate from eligibility and health grades. */
  nutritionalAdvantageObserved?: boolean;
  verificationMessage: string;
  needsProfileReview: boolean;
  policyUnresolved: boolean;
  research: readonly { source: string; result: string }[];
  nutrition: readonly { statement: string; source: string }[];
  allergenInformation: readonly { statement: string; source: string }[];
  profileInsight?: string;
  recommendationExplanation?: { whyBetter: string[]; targetCriteria: string };
  recommendationLead?: string;
  recommendationIdentityVerified?: boolean;
  variant?: string;
  packageSize?: string;
  shoppingReference?: ShoppingProductReference;
  scanRationale?: readonly string[];
}

export class ProductSubjectContextUnavailableError extends Error {
  constructor(message = "Your current food profile could not be resolved for this search.") {
    super(message);
    this.name = "ProductSubjectContextUnavailableError";
  }
}

type EvaluatedProduct = Awaited<ReturnType<typeof discoverProductCandidates>>["evaluatedCandidates"][number];

/** Relevance only, never an identity/evidence approval or a semantic substitution. */
export function shoppingRecommendationMatches(lead: string, candidate: ProductCandidate): boolean {
  const words = (value: string): string[] => value.toLowerCase().normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "").match(/[a-z0-9]+/g) ?? [];
  const terms = words(lead);
  const brand = new Set(words(candidate.identity.brand));
  const identity = new Set(words(`${candidate.identity.brand} ${candidate.identity.name} ${candidate.identity.variant}`));
  return terms.filter(term => term.length > 2).length >= 2 &&
    terms.some(term => term.length > 2 && !brand.has(term)) &&
    terms.every(term => identity.has(term));
}

function recommendationStatus(
  item: EvaluatedProduct,
  subject: ProductSubjectSnapshot,
  unresolved: readonly { id: string; classification: string }[],
): DevelopmentProductMatch["recommendationStatus"] {
  const { candidate, decision } = item;
  // Eligibility is not proof of a nutritional advantage over other products.
  // Assignment 2 does not promote catalog retrieval into personalized praise.
  if (practicalSelectionEnabled()) return "review";
  const identity = candidate.identity;
  const source = identity.provenance;
  const observed = Date.parse(source.observedAt);
  const now = Date.parse(decision.evaluatedAt);
  // The shared reducer checks identity only after policy resolution. Repeat its
  // identity gate here; a context_unavailable decision cannot prove identity.
  if (subject.status !== "resolved" || decision.status === "rejected" ||
      !identity.key || !identity.name || !identity.brand || !identity.variant ||
      identity.match !== "exact_variant" || !identity.barcode ||
      source.barcode !== identity.barcode || source.identityKey !== identity.key ||
      !source.exactVariantMatch || !source.sourceRecordId.trim() ||
      !["usda_branded", "open_food_facts"].includes(source.source) ||
      !Number.isFinite(observed) || observed > now ||
      now - observed > 86_400_000 ||
      !candidate.facts.some((fact) => fact.kind === "ingredients" && fact.statement.trim() &&
        fact.provenance.identityKey === identity.key) ||
      !candidate.facts.some((fact) => fact.kind === "nutrition" && fact.statement.trim() &&
        fact.provenance.identityKey === identity.key) ||
      decision.reasons.some((reason) => reason.code !== "context_unavailable")) {
    return "review";
  }
  // A missing reviewed package rule for an otherwise assessable allergy or
  // avoidance does not itself prove a conflict. Do not bypass unresolved
  // clinical authority, unknown dietary rules, or any other policy gap.
  const ordinaryDiet = /^(low[_ -]?carb|keto|vegan|vegetarian|pescatarian|dairy[_ -]?free|gluten[_ -]?free|halal|kosher)$/i;
  if (unresolved.some((issue) => issue.classification !== "support_context" &&
      !issue.id.startsWith("allergy:") &&
      !issue.id.startsWith("explicit_avoidance:") &&
      !(issue.id.startsWith("dietary_identity:") &&
        ordinaryDiet.test(issue.id.slice("dietary_identity:".length))))) return "review";
  return "profile_matched_pick";
}

function brandKey(brand: string, productName: string): string | null {
  const normalize = (value: string) => value.toLowerCase().normalize("NFKD")
    .replace(/\b(incorporated|inc|llc|ltd)\b/g, "")
    .replace(/&/g, " and ").replace(/[^a-z0-9]+/g, " ").trim();
  const parts = brand.split(",").map(normalize).filter(Boolean);
  const key = parts.sort((a, b) => a.length - b.length)[0] ?? "";
  // Catalogs occasionally put the generic product description in "brand".
  return key && key !== normalize(productName) ? key : null;
}

function comparableCarbohydrates(candidate: ProductCandidate): number | null {
  const fact = candidate.facts.find((item) =>
    item.kind === "nutrition" && item.target === "carbs_g_per_100g" &&
    item.nutritionMeasurement?.basis === "per_100g" &&
    item.nutritionMeasurement.unit.toLowerCase() === "g" &&
    Number.isFinite(item.nutritionMeasurement.value) && item.nutritionMeasurement.value >= 0);
  return fact?.nutritionMeasurement?.value ?? null;
}

function selectDistinctProducts(
  products: readonly EvaluatedProduct[],
  subject: ProductSubjectSnapshot,
  unresolved: readonly { id: string; classification: string }[],
): EvaluatedProduct[] {
  const chosen: EvaluatedProduct[] = [];
  const seenBrands = new Set<string>();
  const lowCarb = subject.dietaryIdentity.some((diet) => /low.?carb|keto/i.test(diet));
  if (practicalSelectionEnabled()) {
    const pool = products.map(item => ({
      item,
      completeness: Number(item.candidate.facts.some(f => f.kind === "ingredients")) +
        Number(item.candidate.facts.some(f => f.kind === "nutrition")),
      // Independent preferences do not establish nutritional superiority.
      nutritionalEvidenceCoverage: productNutritionalEvidenceCoverage(item.candidate, subject),
      wholeFoodPreference: productWholeFoodPreferenceScore(item.candidate),
      personalPreference: productPersonalPreferenceScore(item.candidate, subject),
    }));
    while (pool.length && chosen.length < 3) {
      pool.sort((a, b) => b.completeness - a.completeness ||
        b.nutritionalEvidenceCoverage - a.nutritionalEvidenceCoverage ||
        b.wholeFoodPreference - a.wholeFoodPreference ||
        b.personalPreference - a.personalPreference ||
        Number(!brandKey(a.item.candidate.identity.brand, a.item.candidate.identity.name) ||
          seenBrands.has(brandKey(a.item.candidate.identity.brand, a.item.candidate.identity.name)!)) -
        Number(!brandKey(b.item.candidate.identity.brand, b.item.candidate.identity.name) ||
          seenBrands.has(brandKey(b.item.candidate.identity.brand, b.item.candidate.identity.name)!)));
      const next = pool.shift()!.item;
      chosen.push(next);
      const key = brandKey(next.candidate.identity.brand, next.candidate.identity.name);
      if (key) seenBrands.add(key);
    }
    return chosen;
  }
  for (const distinct of [true, false]) {
    for (const status of ["profile_matched_pick", "review"] as const) {
      const sameStatus = products.filter((item) =>
        recommendationStatus(item, subject, unresolved) === status)
        .sort((a, b) => {
          const completeness = (item: EvaluatedProduct) =>
            Number(item.candidate.facts.some((f) => f.kind === "ingredients")) +
            Number(item.candidate.facts.some((f) => f.kind === "nutrition"));
          const evidenceDifference = completeness(b) - completeness(a);
          if (evidenceDifference) return evidenceDifference;
          // Relative comparison among like-for-like catalog measurements, not
          // an intrinsic low-carb cutoff or a substitute for daily allocation.
          return lowCarb
            ? (comparableCarbohydrates(a.candidate) ?? Infinity) -
              (comparableCarbohydrates(b.candidate) ?? Infinity)
            : 0;
        });
      for (const item of sameStatus) {
        const key = brandKey(item.candidate.identity.brand, item.candidate.identity.name);
        if (chosen.includes(item) || (distinct && (!key || seenBrands.has(key)))) continue;
        chosen.push(item);
        if (key) seenBrands.add(key);
        if (chosen.length === 3) return chosen;
      }
    }
  }
  return chosen;
}

function explainCatalogChoice(
  candidate: ProductCandidate,
  subject: ProductSubjectSnapshot,
  status: DevelopmentProductMatch["recommendationStatus"],
): string {
  const lowCarb = subject.dietaryIdentity.some((diet) => /low.?carb|keto/i.test(diet));
  const carbohydrate = candidate.facts.find((fact) =>
    fact.kind === "nutrition" && /carbohydrate|carbs/i.test(fact.statement));
  const nutrition = carbohydrate ?? candidate.facts.find((fact) => fact.kind === "nutrition");
  const factor = subject.profileFactors[0] || subject.dietaryIdentity[0] ||
    subject.medicalOptimizationNames[0];
  const context = lowCarb ? "your low-carb pattern" : factor ? `your ${factor.toLowerCase()}` : "your food search";
  const carbohydrateAmount = comparableCarbohydrates(candidate);
  const fact = lowCarb && carbohydrateAmount !== null
    ? `the catalog lists about ${carbohydrateAmount.toFixed(1)} g carbohydrate per 100 g`
    : nutrition
      ? `the catalog lists ${nutrition.statement}`
    : candidate.facts.some((item) => item.kind === "ingredients")
      ? "the catalog has an ingredient declaration, but no comparable nutrition"
      : "the catalog lacks enough ingredients and nutrition to compare";
  const dailyFit = lowCarb
    ? "Serving and today's meals still determine low-carb fit. " : "";
  if (practicalSelectionEnabled()) return `${dailyFit}This is a catalog product option, not an allergen or product-policy clearance; check the current label.`;
  return status === "profile_matched_pick"
    ? `For ${context}, ${fact}. ${dailyFit}Based on the available product information, this is a profile-matched pick; check the current label for allergens and ingredient changes.`
    : `For ${context}, ${fact}. ${dailyFit}This is a profile-guided comparison, not an allergen or product-policy clearance; see the review note below.`;
}

function unresolvedReason(id: string, reason: string): string {
  if (id === "dietary_identity:low_carb" || id === "dietary_identity:low carb") {
    return `${id}: Low-carb fit depends on the day's carbohydrate and food-source allocation; catalog carbohydrates alone do not establish it.`;
  }
  if (id.startsWith("allergy:")) {
    return `${id}: Catalog declarations cannot establish current-package ingredients and cross-contact absence.`;
  }
  if (id.startsWith("explicit_avoidance:")) {
    return `${id}: A catalog ingredient list cannot prove that the current package omits this food.`;
  }
  return `${id}: ${reason}`;
}

function buildIntent(query: string, subject: ProductSubjectSnapshot): ProductSearchIntent {
  const food = query.trim();
  const categories = [practicalSelectionEnabled() ? catalogSearchVocabulary(food) : food];
  const milkRequest = /^(?:dairy\s+)?milk$/i.test(food);
  const dairyConflict = subject.dietaryIdentity.some((diet) =>
    /vegan|dairy.free|lactose.free/i.test(diet)) ||
    subject.allergies.some((allergy) => /milk|dairy|lactose/i.test(allergy)) ||
    subject.explicitAvoidances.some((avoid) => /^(milk|dairy)$/i.test(avoid.trim()));
  if (milkRequest && dairyConflict) {
    // These are search categories, NOT automatic substitutions or proof of
    // suitability. Evaluate each exact package against the complete profile.
    for (const [term, conflict] of [
      ["oat milk", /oat|gluten|celiac/i],
      ["soy milk", /soy/i],
      ["almond milk", /almond|tree nut/i],
      ["coconut milk", /coconut/i],
    ] as const) {
      if (![...subject.allergies, ...subject.explicitAvoidances]
        .some((value) => conflict.test(value))) categories.push(term);
    }
  }
  return {
    requestedFood: food, purpose: milkRequest ? "drink" : "unknown",
    searchCategories: categories.slice(0, 4).map((category) => ({
      category, preservesPurpose: true, adaptationReasonRequirementIds: [],
    })),
  };
}

/** Only an established *positive* conflict can discard a catalog record. */
function knownIngredientConflict(
  candidate: ProductCandidate,
  subject: ProductSubjectSnapshot,
): string | null {
  if (practicalSelectionEnabled() && catalogDeclarationContradictsFood(candidate)) {
    return "The catalog ingredient declaration describes a different food than the product title.";
  }
  const ingredients = candidate.facts
    .filter((fact) => fact.kind === "ingredients").map((fact) => fact.statement).join(", ");
  const declaredAllergens = candidate.facts
    .filter((fact) => fact.kind === "declared_allergens")
    .map((fact) => fact.statement.replace(/\ben:/g, "")).join(", ");
  const declaredTraces = candidate.facts
    .filter((fact) => fact.kind === "precautionary_allergens" &&
      fact.precautionaryStatus === "declared_present")
    .map((fact) => fact.statement.replace(/\ben:/g, "")).join(", ");
  if (!ingredients && !declaredAllergens && !declaredTraces) return null;
  const positiveDeclarations = [ingredients, declaredAllergens].filter(Boolean);
  const item: SavedGroceryItemSlim = {
    id: candidate.identity.key, productKey: candidate.identity.key,
    productName: candidate.identity.name, brand: candidate.identity.brand,
    category: null, nutritionJson: null, savedAt: new Date(0),
    ingredients: positiveDeclarations,
  };
  for (const identity of subject.dietaryIdentity) {
    const forbidden = findForbiddenIdentityTerm(item, identity, { bilingualRecognition: true }) ||
      // The existing saved-grocery vegan list omits plain "milk"; reuse its
      // established dairy-free evidence rule for this positive dairy conflict.
      (/vegan/i.test(identity) ? findForbiddenIdentityTerm(item, "dairy-free", { bilingualRecognition: true }) : null);
    if (forbidden) return `Contains ${forbidden}, conflicting with ${identity}.`;
    if (practicalSelectionEnabled() && /^(?:halal|kosher)$/i.test(identity.trim())) {
      const existing = buildSafetyGuardrails({ allergies: [], dietaryRestrictions: [identity] });
      const violations = scanForViolations({ ingredients: positiveDeclarations }, existing.forbiddenIngredients);
      if (violations.length) return `Contains ${violations[0]}, conflicting with ${identity}.`;
    }
  }
  const allergen = scanMealsForAllergenViolations(
    [{ name: "", ingredients: [...positiveDeclarations, declaredTraces].filter(Boolean) }], subject.allergies,
  );
  if (allergen.unsafe.length) return "Ingredient declaration conflicts with an allergy or intolerance.";
  for (const avoid of subject.explicitAvoidances) {
    const recognitionTerms = expandFoodRecognitionTerms([avoid.trim()]);
    if (recognitionTerms.some(term =>
      positiveDeclarations.some(declaration =>
        containsFoodRecognitionTerm(declaration, term)
      )
    )) {
      return `Ingredient declaration contains an explicitly avoided food: ${avoid}.`;
    }
  }
  return null;
}

/**
 * Read-only Development integration. An observed exact catalog identity is
 * distinct from evidence that today's package contains the same formulation.
 * Unreviewed hard product rules cannot be turned into approvals.
 */
export async function findProductDevelopment(
  userId: string,
  query: string,
  options: {
    /** Server-generated culinary hints and captured-label reference; never client evidence. */
    scanDiscovery?: ProductScanDiscovery;
    scanRequirementCheck?: import("./productScanResearch").ProductScanRequirementCheck;
    sources?: ProductSubjectSources;
    adapter?: ProductEvidenceAdapter;
    fallbackAdapter?: ProductEvidenceAdapter;
    interpret?: typeof interpretCatalogProduct;
    shoppingIngredient?: ShoppingIngredientRequest;
    /** Server-owned Find a Product leads; never accepted as package evidence. */
    recommendationLeads?: readonly string[];
    /** Development Shopping only: source-backed cards, not AI-name matching. */
    catalogFirstShopping?: boolean;
    /** Only scan verification supplies this; generic shopping never excludes itself. */
    scanIdentity?: { name: string; productKey?: string };
    previousProductKeys?: readonly string[];
    onStageTiming?: ShoppingStageTimer;
  } = {},
): Promise<{
  scannedProduct?: DevelopmentProductMatch;
  catalogMatches: DevelopmentProductMatch[];
  searched: number;
  rejected: number;
  excludedReasons: string[];
  /** Known conflicts must not return through the raw recommendation presentation. */
  excludedRecommendationLeads?: string[];
  sourceFailures: string[];
  catalogSearchAvailable: boolean;
  unresolved: string[];
  profileUsed: string[];
  shoppingTip?: string;
  discoveryDiagnostics: Awaited<ReturnType<typeof discoverProductCandidates>>["diagnostics"];
  providerFailures: Awaited<ReturnType<typeof discoverProductCandidates>>["sourceFailures"];
  scanSearchReport?: import("../../../shared/productScanResearch").ProductScanSearchReport;
}> {
  if (!approvedProductDiscoveryEnabled() && !options.shoppingIngredient) {
    throw new Error("Product discovery is not available.");
  }
  const food = query.trim();
  if (!food || food.length > 80) throw new Error("Enter a product category (up to 80 characters).");
  const shoppingIngredient = options.shoppingIngredient
    ? canonicalShoppingIngredient(options.shoppingIngredient) : undefined;
  if (shoppingIngredient && shoppingIngredient.originalName.trim() !== food) {
    throw new Error("Shopping lookup must preserve the original ingredient.");
  }
  const sources = options.sources ?? existingProductSubjectSources;
  let dateISO: string;
  let marketCountry: SupportedCountryCode | undefined = "US";
  if (options.sources) {
    // Injected tests supply their own exact subject context.
    dateISO = new Date().toISOString().slice(0, 10);
  } else {
    const { db } = await import("../../db");
    const { users } = await import("../../../shared/schema");
    const { eq } = await import("drizzle-orm");
    const [user] = await db.select({ timezone: users.timezone, countryCode: users.countryCode })
      .from(users).where(eq(users.id, userId)).limit(1);
    if (!user) throw new Error("Nutrition subject not found.");
    marketCountry = resolveProductMarketCountry(user.countryCode ?? "US");
    dateISO = new Intl.DateTimeFormat("en-CA", {
      timeZone: user.timezone || "UTC", year: "numeric", month: "2-digit", day: "2-digit",
    }).format(new Date());
  }
  // Resolve once to determine only functional search categories. The bounded
  // discovery re-resolves before assessing evidence; no stale profile is used.
  const { resolveProductSubjectAuthority } = await import("./subjectAuthority");
  const profileStarted = performance.now();
  const initial = await resolveProductSubjectAuthority({
    actorUserId: userId, subjectUserId: userId, subjectKind: "account",
    dateISO,
    ...((shoppingIngredient || practicalSelectionEnabled()) ? { includeShoppingGuidance: true } : {}),
  }, sources);
  options.onStageTiming?.("profile", performance.now() - profileStarted);
  if (initial.status !== "resolved") {
    throw new ProductSubjectContextUnavailableError();
  }
  // A model cannot manufacture the need for an allergy/diet substitution.
  // Culinary hints only broaden categories after the existing authoritative
  // positive-ingredient scanner establishes a conflict with this subject.
  const scanResearch = options.scanDiscovery?.research;
  const makeIntent = (subject: ProductSubjectSnapshot) => {
    if (scanResearch) return productScanSearchIntent(scanResearch, subject);
    const original = buildIntent(food, subject);
    // Broaden retrieval wording only, never the original ingredient identity.
    if (options.catalogFirstShopping && shoppingIngredient &&
        !options.recommendationLeads && original.searchCategories.length === 1) {
      const primary = original.searchCategories[0];
      const simplified = primary.category.replace(/^canned\s+/i, "").trim();
      if (simplified && simplified !== primary.category) {
        return {
          ...original,
          searchCategories: [
            primary,
            { ...primary, category: simplified },
          ],
        };
      }
    }
    return options.recommendationLeads ? {
      ...original,
      searchCategories: options.recommendationLeads.map(category => ({
        category, preservesPurpose: true, adaptationReasonRequirementIds: [],
      })),
    } : original;
  };
  if (options.recommendationLeads && (!shoppingIngredient ||
      !options.recommendationLeads.length || options.recommendationLeads.length > 3 ||
      options.recommendationLeads.some(term => !term.trim() || term.length > 80))) {
    throw new Error("Shopping recommendation leads must be bounded and preserve the original ingredient.");
  }
  const intent = makeIntent(initial);
  const scanPaths = scanResearch ? productScanSearchPaths(scanResearch, initial) : undefined;
  const identityText = (value: string) => value.toLowerCase().normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  const scanMatches = (candidate: ProductCandidate) => {
    const scan = options.scanIdentity;
    if (!scan) return false;
    if (scan.productKey === candidate.identity.key) return true;
    const name = identityText(scan.name), brand = identityText(candidate.identity.brand);
    return !!brand && ` ${name} `.includes(` ${brand} `) &&
      [candidate.identity.name, `${candidate.identity.brand} ${candidate.identity.name}`]
        .some(n => identityText(n) === name);
  };
  const scanPresentable = (items: readonly EvaluatedProduct[], subject: ProductSubjectSnapshot, unresolved: Parameters<typeof selectDistinctProducts>[2]) => {
    const labels = new Set<string>();
    return selectDistinctProducts(items.filter(({ candidate, decision }) => {
      if (decision.status === "rejected" || scanMatches(candidate)) return false;
      const label = `${candidate.identity.brand} ${candidate.identity.name}`.toLowerCase().trim();
      if (labels.has(label)) return false;
      labels.add(label);
      if (!shoppingIngredient) return true;
      const selection = shoppingSelectionBridge(candidate, decision, subject, unresolved, shoppingIngredient);
      return shoppingCatalogPresentation(candidate, decision, selection, shoppingIngredient).shoppingDisplay !== "hidden" &&
        (selection.eligible || !!shoppingReferenceBridge(candidate, decision, subject, shoppingIngredient, selection.reason || "Verification is incomplete."));
    }), subject, unresolved);
  };
  const catalogFirstShopping = options.catalogFirstShopping === true && !!shoppingIngredient;
  const adapters = options.adapter
    ? [options.adapter, ...(options.fallbackAdapter ? [options.fallbackAdapter] : [])]
    : [
      ...(marketCountry ? [
        createOpenFoodFactsSearchAdapter(catalogProviderFetch, options.recommendationLeads ? 1 : catalogFirstShopping ? 2 : intent.searchCategories.length === 1 ? 4 : 1,
          options.recommendationLeads ? 3 : 8, marketCountry),
      ] : []),
      ...(marketCountry === "US" ? [
        createUsdaBrandedAdapter(catalogProviderFetch, {
          broadenRetrieval: catalogFirstShopping && !options.recommendationLeads,
        }),
      ] : []),
    ];
  if (!adapters.length) {
    throw new Error("Product catalog is unavailable for this market.");
  }
  // Scan substitutions may span several categories. Reserve the bounded
  // request budget for exact USDA records before a rate-limited OFF provider.
  if (options.scanDiscovery && !options.adapter) adapters.reverse();
  const transports = options.recommendationLeads || catalogFirstShopping
    ? adapters.map(adapter => shoppingEvidenceAdapter(adapter, options.onStageTiming, catalogFirstShopping ? 8 : 3)) : [];
  const excludedRecommendationLeads = new Set<string>();
  const diagnosticCollector = productDiscoveryDiagnosticsEnabled() ? createProductDiscoveryDiagnosticCollector() : undefined;
  const scanAuditLabels = new Set<string>();
  const evaluated = await discoverProductCandidates({
    subject: {
      actorUserId: userId, subjectUserId: userId, subjectKind: "account",
      dateISO: initial.dateISO,
      ...((shoppingIngredient || practicalSelectionEnabled()) ? { includeShoppingGuidance: true } : {}),
    },
    sources,
    intent,
    registry: DEVELOPMENT_CATALOG_IDENTITY_POLICY,
    adapters: transports.length ? transports.map(transport => transport.adapter) : adapters,
    evaluatedAt: new Date().toISOString(),
    useCurrentEvaluationTime: true,
    // Explore beyond the first same-brand variants; keep source requests bounded.
    maxCandidates: options.recommendationLeads ? 18 : 40, maxPages: scanPaths ? Math.min(20, Math.max(6, scanPaths.length * adapters.length * 2)) : 6,
    targetCount: options.scanDiscovery ? 40 : options.recommendationLeads ? 3 : 9,
    maxEvaluatedCandidates: options.recommendationLeads ? 18 : scanPaths ? 40 : 24,
    ...(scanPaths ? {
      searchPasses: scanPaths,
      stopWhen: (result: Awaited<ReturnType<typeof discoverProductCandidates>>) => !!result.subject &&
        scanPresentable(result.evaluatedCandidates, result.subject, result.unresolved).length >= 3,
      presentationExclusion: ({ candidate, decision }: EvaluatedProduct, result: Awaited<ReturnType<typeof discoverProductCandidates>>) => {
        if (scanMatches(candidate)) return "original_scanned_product";
        if (shoppingIngredient && result.subject) {
          const selection = shoppingSelectionBridge(candidate, decision, result.subject, result.unresolved, shoppingIngredient);
          if (shoppingCatalogPresentation(candidate, decision, selection, shoppingIngredient).shoppingDisplay === "hidden" ||
              (!selection.eligible && !shoppingReferenceBridge(candidate, decision, result.subject, shoppingIngredient,
                selection.reason || "Verification is incomplete."))) return selection.reason || "insufficient_product_evidence";
        }
        const label = `${candidate.identity.brand} ${candidate.identity.name}`.toLowerCase().trim();
        if (scanAuditLabels.has(label)) return "duplicate_candidate";
        scanAuditLabels.add(label);
        return undefined;
      },
    } : {}),
    previousProductKeys: options.previousProductKeys,
    acceptCandidate: practicalSelectionEnabled() && !options.recommendationLeads
      ? candidate => (!scanResearch || scanAlternativeFormCompatible(candidate, scanResearch)) && !catalogDeclarationContradictsFood(candidate) &&
        (!catalogFirstShopping || (scanPaths ? scanPaths.flatMap(path => path.intent.searchCategories) : (options.recommendationLeads ? intent : buildIntent(food, initial)).searchCategories).some(category =>
          shoppingCatalogPreservesIntent(category.category, candidate.identity)))
      : catalogFirstShopping
      ? candidate => (!scanResearch || scanAlternativeFormCompatible(candidate, scanResearch)) && (scanPaths ? scanPaths.flatMap(path => path.intent.searchCategories) : (options.recommendationLeads ? intent : buildIntent(food, initial)).searchCategories).some(category =>
        shoppingCatalogPreservesIntent(category.category, candidate.identity))
      : options.recommendationLeads
      ? candidate => options.recommendationLeads!.some(lead => shoppingRecommendationMatches(lead, candidate))
      : undefined,
    onSubjectResolved: milliseconds => options.onStageTiming?.("profile", milliseconds),
    diagnosticSink: diagnosticCollector?.record,
    allowUnresolvedLeads: true,
    knownConflict: (candidate, subject) => {
        const scanConflict = options.scanRequirementCheck?.(candidate).knownConflict;
        if (scanConflict) return scanConflict;
        if (!shoppingIngredient) return knownIngredientConflict(candidate, subject);
        const conflict = knownIngredientConflict(candidate, {
          ...subject,
          // Reuse established dietary-conflict checks for explicit recipe requests.
          // Unknown qualifiers install no new rule and cannot establish a pass.
          dietaryIdentity: [
            ...subject.dietaryIdentity,
            ...shoppingIngredient.requirements.filter(r => r.origin !== "profile_guidance").map(r => r.value),
          ],
        });
        if (conflict) options.recommendationLeads?.forEach(lead => {
          if (shoppingRecommendationMatches(lead, candidate)) excludedRecommendationLeads.add(lead);
        });
        return conflict;
      },
    minimumEvidence: (candidate) => {
      const missing = [
        !candidate.facts.some((fact) => fact.kind === "ingredients" && fact.statement.trim()) && "ingredients",
        !candidate.facts.some((fact) => fact.kind === "nutrition" && fact.statement.trim()) && "nutrition",
      ].filter(Boolean);
      const scanReview = options.scanRequirementCheck?.(candidate).missingEvidence;
      if (!missing.length && scanReview) return scanReview;
      return missing.length
        ? `The exact catalog record is missing ${missing.join(" and ")} needed to describe this product. Check the current package label.`
        : options.recommendationLeads && !options.recommendationLeads.some(lead =>
          shoppingRecommendationIdentityMatches(lead, candidate))
          ? "The exact recommended product and variant could not be confirmed."
          : null;
    },
  }).finally(() => Promise.all(transports.map(transport => transport.drain())));
  if (diagnosticCollector) {
    try {
      console.info("[ProductDiscoveryTrace]", JSON.stringify(diagnosticCollector.snapshot()));
    } catch {
      // Diagnostic logging must never interrupt product discovery.
    }
  }
  if (evaluated.status === "authority_unresolved") {
    throw new ProductSubjectContextUnavailableError();
  }
  // HumanFoodContext fingerprints include a fresh generation-chain ID and
  // resolution timestamp. Two healthy reads of the same profile necessarily
  // differ. Only compare the search intent, which is the part built from the
  // initial snapshot; all safety decisions use the later resolved subject.
  if (!evaluated.subject || JSON.stringify(makeIntent(evaluated.subject)) !== JSON.stringify(intent) ||
      JSON.stringify(buildIntent(food, evaluated.subject)) !== JSON.stringify(buildIntent(food, initial))) {
    throw new ProductSubjectContextUnavailableError(
      "Your product search preferences changed during the search. Please try again.",
    );
  }
  evaluated.evaluatedCandidates.filter(item => item.decision.status === "rejected").forEach(({ candidate }) => {
    options.recommendationLeads?.forEach(lead => {
      if (shoppingRecommendationMatches(lead, candidate)) excludedRecommendationLeads.add(lead);
    });
  });
  // Smart Grocery must not surface rejected records as review-only choices.
  // The existing Grocery Coach ordering and behavior remain unchanged.
  let presentationCandidates = shoppingIngredient || practicalSelectionEnabled()
    ? evaluated.evaluatedCandidates.filter(item => item.decision.status !== "rejected")
    : evaluated.evaluatedCandidates;
  const identifiedScan = evaluated.evaluatedCandidates.find(item => scanMatches(item.candidate));
  // A rejected scan still identifies what NOT to recommend. Its facts/verdict
  // must not return as a usable primary product or a cross-provider alternative.
  const scanned = identifiedScan?.decision.status !== "rejected" ? identifiedScan : undefined;
  const scanReference = options.scanDiscovery?.reference ?? scanned?.candidate;
  const scanBenefits = (candidate: ProductCandidate) => options.scanDiscovery
    ? buildProductScanBenefits(candidate, scanReference, options.scanDiscovery.research, evaluated.subject!)
    : [];
  const scanSubstitutions = scanResearch
    ? authorizedScanSubstitutions(scanResearch, evaluated.subject!) : [];
  const scanGtin = identifiedScan?.candidate.identity.barcode ? canonicalGtin(identifiedScan.candidate.identity.barcode) : null;
  if (options.scanIdentity) presentationCandidates = presentationCandidates.filter(({ candidate }) =>
    !scanMatches(candidate) && !(scanGtin && candidate.identity.barcode &&
      canonicalGtin(candidate.identity.barcode) === scanGtin));
  // Product Scan accepts appropriate comparable alternatives. A numerical
  // advantage is an optional explanation, never an eligibility requirement.
  // A hidden record must never consume one of the three visible result slots.
  if (shoppingIngredient) presentationCandidates = presentationCandidates.filter(({ candidate, decision }) => {
    const selection = shoppingSelectionBridge(candidate, decision, evaluated.subject!, evaluated.unresolved, shoppingIngredient);
    return shoppingCatalogPresentation(candidate, decision, selection, shoppingIngredient).shoppingDisplay !== "hidden";
  });
  const namedReferencesEnabled = approvedProductDiscoveryEnabled();
  const isSelectable = (item: EvaluatedProduct) =>
    (!options.recommendationLeads || options.recommendationLeads.some(lead =>
      shoppingRecommendationIdentityMatches(lead, item.candidate))) && shoppingSelectionBridge(
    item.candidate, item.decision, evaluated.subject!, evaluated.unresolved, shoppingIngredient!,
  ).eligible;
  const isReferenceable = (item: EvaluatedProduct) =>
    !!shoppingIngredient && (catalogFirstShopping || !!options.recommendationLeads?.some(lead =>
      shoppingRecommendationIdentityMatches(lead, item.candidate) ||
      (namedReferencesEnabled && shoppingRecommendationNamesProduct(lead, item.candidate.identity)))) &&
    !!shoppingReferenceBridge(item.candidate, item.decision, evaluated.subject!, shoppingIngredient,
      shoppingSelectionBridge(item.candidate, item.decision, evaluated.subject!,
        evaluated.unresolved, shoppingIngredient).reason || "Product verification is incomplete.");
  const presentable = (options.recommendationLeads || catalogFirstShopping) && shoppingIngredient
    ? [
      ...selectDistinctProducts(presentationCandidates.filter(isSelectable), evaluated.subject, evaluated.unresolved),
      ...selectDistinctProducts(presentationCandidates.filter(item => !isSelectable(item) && isReferenceable(item)), evaluated.subject, evaluated.unresolved),
      ...selectDistinctProducts(presentationCandidates.filter(item => !isSelectable(item) && !isReferenceable(item)), evaluated.subject, evaluated.unresolved),
    ].slice(0, 3)
    : selectDistinctProducts(presentationCandidates, evaluated.subject, evaluated.unresolved);
  const unresolvedHard = evaluated.unresolved.filter((issue) => issue.classification !== "support_context");
  const toMatch = (item: EvaluatedProduct): DevelopmentProductMatch => {
    const { candidate, decision } = item;
    const recommendation = recommendationStatus(item, evaluated.subject!, evaluated.unresolved);
    let shoppingSelection = shoppingIngredient
      ? shoppingSelectionBridge(candidate, decision, evaluated.subject!, evaluated.unresolved, shoppingIngredient)
      : undefined;
    const recommendationLead = options.recommendationLeads?.find(lead =>
      shoppingRecommendationIdentityMatches(lead, candidate)) ??
      (namedReferencesEnabled ? options.recommendationLeads?.find(lead =>
        shoppingRecommendationNamesProduct(lead, candidate.identity)) : undefined) ??
      options.recommendationLeads?.find(lead => shoppingRecommendationMatches(lead, candidate));
    const recommendationIdentityVerified = !!recommendationLead &&
      shoppingRecommendationIdentityMatches(recommendationLead, candidate);
    if (options.recommendationLeads && shoppingSelection && !recommendationIdentityVerified) {
      shoppingSelection = {
        eligible: false,
        reason: "The exact recommended product and variant could not be confirmed. " +
          (shoppingSelection.eligible ? "This catalog candidate is for review only." : shoppingSelection.reason),
      };
    }
    return {
      productKey: candidate.identity.key,
      category: candidate.identity.category,
      nutritionalBenefits: options.scanDiscovery ? scanBenefits(candidate) : [],
      ...(options.scanDiscovery ? { scanRationale: [
        ...(scanSubstitutions.length ? [
          `Functional alternative to review for your ${[...new Set(scanSubstitutions.map(option => option.substitutionFor))].join(", ")} requirement. Check the current ingredients, allergen and cross-contact statements; this is not safety clearance.`,
        ] : []),
        ...scanBenefits(candidate).map(benefit =>
          `${benefit.direction === "lower" ? "Lower" : "Higher"} ${benefit.nutrient.replace(/_/g, " ")} than the scanned product, relevant to ${benefit.priority.origins?.map(origin => origin.label).join(", ") || benefit.priority.guidance}.`),
        ...(!scanSubstitutions.length && !scanBenefits(candidate).length ? [
          `Another ${options.scanDiscovery.research.category} option to review${evaluated.subject!.dietaryIdentity.length ? ` for your ${evaluated.subject!.dietaryIdentity.join(", ")} preferences` : ""}. No nutritional superiority is claimed. ${decision.status === "eligible" ? "The current evidence passed the recorded product checks." : "Review the current label; available evidence does not establish full compatibility."}`,
        ] : []),
      ] } : {}),
      // Individual verified measurements remain available without comparisons.
      nutritionalObservations: buildProductNutritionalObservations(candidate, evaluated.subject!),
      dietaryGuidance: evaluated.subject!.status === "resolved"
        ? assessProductDietaryGuidance(candidate, evaluated.subject!.dietaryIdentity)
        : [],
      ...(options.recommendationLeads ? {
        recommendationLead, recommendationIdentityVerified,
        variant: candidate.identity.variant, packageSize: candidate.identity.packageSize,
      } : {}),
      // Shopping intent never inherits medical eligibility. Only a source
      // record with the SAME product name can supply a reference in Development;
      // a related sauce or mayonnaise must never replace the displayed oil.
      ...(shoppingIngredient && shoppingSelection && !shoppingSelection.eligible &&
        (catalogFirstShopping || recommendationIdentityVerified || (
          namedReferencesEnabled && !!recommendationLead &&
          shoppingRecommendationNamesProduct(recommendationLead, candidate.identity)
        ))
        ? (() => {
          const reference = shoppingReferenceBridge(candidate, decision, evaluated.subject!,
            shoppingIngredient, shoppingSelection.reason || "Product verification is incomplete.");
          return reference ? { shoppingReference: reference } : {};
        })() : {}),
      name: candidate.identity.name,
      brand: candidate.identity.brand,
      barcode: candidate.identity.barcode ?? null,
      ingredients: candidate.facts.find((fact) => fact.kind === "ingredients")?.statement ?? null,
      serving: candidate.identity.servingDescription ?? null,
      catalogDate: candidate.identity.provenance.observedAt || null,
      source: candidate.identity.provenance.source === "open_food_facts"
        ? "Open Food Facts" : "USDA FoodData Central",
      sourceRecordId: candidate.identity.provenance.sourceRecordId,
      evidenceStatus: decision.status === "eligible" ? "eligible" : "needs_verification",
       recommendationStatus: recommendation,
       ...(practicalSelectionEnabled() ? {
         nutritionalAdvantageObserved: false,
       } : {}),
       needsProfileReview: evaluated.subject!.status !== "resolved",
       policyUnresolved: decision.status !== "eligible" && unresolvedHard.length > 0,
      research: candidate.research ?? [],
      nutrition: candidate.facts.filter((fact) => fact.kind === "nutrition")
        .map((fact) => ({ statement: fact.statement, source: fact.provenance.source })),
      allergenInformation: candidate.facts.filter((fact) =>
        fact.kind === "declared_allergens" || fact.kind === "precautionary_allergens")
        .map((fact) => ({ statement: fact.statement, source: fact.provenance.source })),
        profileInsight: explainCatalogChoice(candidate, evaluated.subject!, recommendation),
       verificationMessage: recommendation === "profile_matched_pick"
         ? "Based on your resolved MPM profile and available catalog information, this appears to fit compared with available options. This is not verification of the physical package or a guarantee of allergen or medical safety."
        : unresolvedHard.length
           ? `Product eligibility is not cleared: ${unresolvedHard.map((issue) =>
             unresolvedReason(issue.id, issue.reason)).join(" ")} Your saved profile was resolved; this is a product-policy gap. A package label alone may not resolve it.`
          : decision.reasons.map((reason) => reason.detail).join(" ") ||
            "This exact catalog product passed the existing Shopping selection checks. This is not verification of the physical package or a guarantee of allergen or medical safety.",
        ...(shoppingIngredient && shoppingSelection ? {
          shoppingSelection,
          ...shoppingCatalogPresentation(candidate, decision, shoppingSelection, shoppingIngredient, unresolvedHard.length),
       } : {}),
    };
  };
  const catalogMatches = presentable.map(toMatch);
  // Shopping uses existing deterministic commentary: no extra interpretation/AI call.
  if (!practicalSelectionEnabled() && !shoppingIngredient && (!options.sources || options.interpret) && evaluated.subject) {
     await Promise.all(presentable.map(async ({ candidate, decision }, index) => {
      if (decision.status !== "eligible") return;
      catalogMatches[index].profileInsight =
         await (options.interpret ?? interpretCatalogProduct)(userId, evaluated.subject!, candidate, decision) ??
           catalogMatches[index].profileInsight;
    }));
  }
  return {
    catalogMatches,
    ...(scanned ? { scannedProduct: toMatch(scanned) } : {}),
    ...(options.recommendationLeads ? { excludedRecommendationLeads: [...excludedRecommendationLeads] } : {}),
    ...(shoppingIngredient ? { shoppingTip: shoppingCatalogTip(shoppingIngredient, evaluated.subject) } : {}),
    searched: evaluated.inspectedCount,
    rejected: evaluated.rejectedCount,
    excludedReasons: evaluated.knownConflicts.map((conflict) => conflict.reason),
    sourceFailures: evaluated.sourceFailures.map((failure) => failure.reason),
    providerFailures: evaluated.sourceFailures,
    ...(scanPaths ? { scanSearchReport: {
      target: 3 as const, returned: presentable.length,
      attempts: evaluated.searchAttempts ?? [],
      stopReason: (presentable.length >= 3 ? "target_reached" :
        evaluated.searchAttempts?.some(attempt => /budget/.test(attempt.stopReason)) ? "budget_exhausted" :
          evaluated.sourceFailures.some(failure => failure.stage === "search") ? "provider_unavailable" : "paths_exhausted") as import("../../../shared/productScanResearch").ProductScanSearchReport["stopReason"],
      unattemptedPaths: scanPaths.flatMap(path => adapters
        .filter(adapter => !evaluated.searchAttempts?.some(attempt =>
          attempt.category === path.category && attempt.provider === adapter.source))
        .map(adapter => `${path.category} (${adapter.source})`)),
    } } : {}),
    discoveryDiagnostics: evaluated.diagnostics,
    catalogSearchAvailable: evaluated.successfulSearchPages > 0 &&
      (evaluated.diagnostics.references === 0 || evaluated.diagnostics.retrieved > 0 ||
        !evaluated.sourceFailures.some(failure => failure.stage === "exact" &&
          ["timeout", "rate_limited", "unavailable", "invalid_response"].includes(failure.kind ?? ""))),
    unresolved: evaluated.unresolved.map((issue) => issue.id),
     profileUsed: [
       ...evaluated.subject.profileFactors,
       ...evaluated.subject.allergies.map((value) => `Allergy: ${value}`),
       ...evaluated.subject.explicitAvoidances.map((value) => `Avoid: ${value}`),
     ],
  };
}