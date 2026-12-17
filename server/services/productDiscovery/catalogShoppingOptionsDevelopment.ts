import type { ShoppingIngredientRequest } from "../../../shared/shoppingProductSelection";
import type { ShoppingRecommendationVerification } from "../../../shared/shoppingRecommendationVerification";
import { productCategoryNutrientProfile } from "../../../shared/catalogFoodCategories";
import { findProductDevelopment, type DevelopmentProductMatch } from "./findProductDevelopment";
import { shoppingDiscoveryOutcome, shoppingDiscoveryNotice } from "./shoppingDiscoveryOutcome";
import { catalogProviderTransport } from "./catalogProviderFetch";

type DiscoveryOptions = Pick<NonNullable<Parameters<typeof findProductDevelopment>[2]>,
  "sources" | "adapter" | "fallbackAdapter" | "scanIdentity" | "previousProductKeys" | "scanDiscovery" | "scanRequirementCheck">;

function activeProfileSummary(profileUsed?: readonly string[]): string | null {
  if (!profileUsed?.length) return null;
  // Only cite actual active medical protocols or dietary identities — omit
  // generic fitness/maintenance goals and never imply allergen clearance.
  const factors = profileUsed
    .map(item => item.trim())
    .filter(item =>
      item &&
      !/^(?:Allergy|Avoid):/i.test(item) &&
      !/\b(?:maintenance|weight\s*loss|fat\s*loss|muscle\s*gain|general\s*health|fitness)\s*goal\b/i.test(item)
    )
    .slice(0, 2);
  if (!factors.length) return null;
  return factors.join(" & ");
}

/**
 * Concise, plain-English, evidence-backed highlight from verified catalog facts
 * and the user's actual active medical/dietary profile. Never fabricates
 * comparative advantages or medical/allergen clearance.
 */
export function buildConciseCatalogReasons(
  match: DevelopmentProductMatch,
  profileUsed?: readonly string[],
): string[] {
  const ingredients = match.ingredients?.trim() ?? "";
  const isSingleIngredient = Boolean(
    ingredients &&
    !/[,;()\[\]]/.test(ingredients) &&
    ingredients.length <= 80 &&
    !/\b(?:and|with|contains)\b/i.test(ingredients),
  );

  const profile = productCategoryNutrientProfile(match.category, match.name);
  const parseNumeric = (pattern: RegExp): number | null => {
    for (const fact of match.nutrition) {
      const m = fact.statement.match(pattern);
      if (m) {
        const n = Number(m[1]);
        if (Number.isFinite(n) && n >= 0) return n;
      }
    }
    return null;
  };

  let headline: string | null = null;
  if (profile.kind === "cooking_oil") {
    const mono = parseNumeric(/^(?:monounsaturated[- ]fat(?:_100g)?|Fatty acids, total monounsaturated):\s*([0-9.eE+-]+)\s*g\b/i);
    const totalFat = parseNumeric(/^(?:fat(?:_100g)?|Total lipid \(fat\)):\s*([0-9.eE+-]+)\s*g\b/i);
    if (mono !== null && totalFat !== null && totalFat > 0 && mono / totalFat >= 0.5) {
      const roundedMono = Math.round(mono);
      headline = isSingleIngredient
        ? `Single-ingredient oil — mostly monounsaturated fat (${roundedMono} g per 100 g).`
        : `Mostly monounsaturated fat (${roundedMono} g per 100 g).`;
    } else if (isSingleIngredient) {
      headline = "Single-ingredient cooking oil.";
    }
  } else if (profile.kind === "broth_soup") {
    const sodium = parseNumeric(/^(?:sodium(?:_100g)?|Sodium, Na):\s*([0-9.eE+-]+)\s*mg\b/i);
    if (sodium !== null) {
      headline = `Lists ${Math.round(sodium)} mg sodium per 100 g.`;
    }
  } else if (isSingleIngredient) {
    headline = "Single-ingredient option.";
  }

  const reasons: string[] = [];
  if (headline) reasons.push(headline);
  const activeProfile = activeProfileSummary(profileUsed);
  if (activeProfile) {
    reasons.push(`Selected with your ${activeProfile} profile in mind.`);
  }
  return reasons.slice(0, 2);
}

/** Build cards from evaluated exact records, never invent a catalog for AI names. */
export async function catalogShoppingOptionsDevelopment(
  userId: string, ingredient: ShoppingIngredientRequest, options?: DiscoveryOptions,
) {
  const started = performance.now();
  const result = await findProductDevelopment(userId, ingredient.originalName, {
    ...options, shoppingIngredient: ingredient, catalogFirstShopping: true,
  });
  const seen = new Set<string>();
  const catalogMatches = result.catalogMatches.filter(match => {
    const supported = match.shoppingDisplay !== "hidden" &&
      (match.shoppingSelection?.eligible === true || !!match.shoppingReference);
    const label = `${match.brand} ${match.name}`.toLowerCase().trim();
    if (!supported || seen.has(label)) return false;
    seen.add(label);
    return true;
  }).slice(0, 3).map(match => {
    const category = match.name.toLowerCase().startsWith(match.brand.toLowerCase())
      ? match.name : `${match.brand} ${match.name}`;
    return {
      ...match, recommendationLead: category,
      // The displayed name was taken from this very record, not matched to an
      // AI suggestion. Eligibility still comes exclusively from the bridge.
      recommendationIdentityVerified: match.shoppingSelection?.eligible === true,
    };
  });
  const recommendations = catalogMatches.map(match => ({
    category: match.recommendationLead, brand: match.brand, productName: match.name,
    productKey: match.productKey,
    evidenceStatus: match.evidenceStatus === "eligible" &&
      match.shoppingSelection?.eligible === true &&
      !match.needsProfileReview && !match.policyUnresolved
        ? "eligible" as const : "needs_verification" as const,
    nutritionalBenefits: match.nutritionalBenefits,
    nutritionalObservations: match.nutritionalObservations,
    dietaryGuidance: match.dietaryGuidance,
    whyBetter: [
      ...buildConciseCatalogReasons(match, result.profileUsed),
      ...(match.ingredients ? [`Catalog ingredient declaration (${match.source}): ${match.ingredients.slice(0, 500)}`] : []),
      ...match.nutrition.map(fact => `Catalog nutrition (${match.source}): ${fact.statement}`),
    ],
    targetCriteria: "Retailer availability is not verified. Search for this exact brand and product.",
  }));
  const recommendationChecks: ShoppingRecommendationVerification[] = catalogMatches.map(match =>
    match.shoppingSelection?.eligible === true ? {
      recommendationCategory: match.recommendationLead, status: "eligible",
      productKey: match.productKey, catalogProductKey: match.productKey,
      mandatorySafetyUnresolved: false,
      reason: "This exact catalog product passed the existing Shopping selection checks.",
    } : {
      recommendationCategory: match.recommendationLead, status: "review_only",
      catalogProductKey: match.productKey, reference: match.shoppingReference,
      mandatorySafetyUnresolved: match.mandatorySafetyUnresolved === true,
      reason: match.mandatorySafetyUnresolved
        ? "Required safety or dietary checks aren't confirmed."
        : "Product details not fully verified.",
    });
  const lookupOutcome = shoppingDiscoveryOutcome({
    ...result, eligible: recommendationChecks.filter(check => check.status === "eligible").length,
    reviewOnly: recommendationChecks.filter(check => check.status === "review_only").length,
  });
  // Counts and fixed categories only: no query, account, requirements, evidence,
  // token-bearing URL, product identity or private health context.
  console.info("[ShoppingProductDiscovery]", JSON.stringify({
    outcome: lookupOutcome, durationMs: Math.round(performance.now() - started),
    ...result.discoveryDiagnostics,
    failures: result.providerFailures?.map(failure => ({
      source: failure.source, stage: failure.stage, kind: failure.kind,
    })),
    cache: { ...catalogProviderTransport.stats },
    eligible: recommendationChecks.filter(check => check.status === "eligible").length,
    reviewOnly: recommendationChecks.filter(check => check.status === "review_only").length,
  }));
  return {
    ...result, catalogMatches, recommendations, recommendationChecks, lookupOutcome,
    recommendationCount: recommendations.length,
    recommendationContext: {
      query: ingredient.originalName, verdictLevel: "caution",
      educationalFooter: "Catalog information is not medical approval. Check the current package label.",
    },
    recommendationNotice: shoppingDiscoveryNotice[lookupOutcome],
  };
}
