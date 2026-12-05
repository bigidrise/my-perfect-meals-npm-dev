import type { IngredientScanResult, BetterAlternative } from "../ingredientScanService";
import type { UserProtocolEnvelope } from "../protocolEnvelope";
import type { catalogShoppingOptionsDevelopment } from "./catalogShoppingOptionsDevelopment";
import { createHash } from "node:crypto";
import { catalogFoodCategory, normalizeCatalogFoodText } from "../../../shared/catalogFoodCategories";
import { catalogSearchVocabulary } from "./practicalProductSelection";
import type { DevelopmentProductMatch } from "./findProductDevelopment";
import { educationalScanCards } from "./productScanAssessment";
import { approvedProductDiscoveryEnabled } from "../../../shared/productDiscoveryCapability";

/** Search intent only. Never rename/verify the commercial scanned identity. */
export function scannedAlternativeCategory(name: string) {
  const text = normalizeCatalogFoodText(name);
  if (/\bspaghetti (?:and |with )?meatballs\b/.test(text))
    return `${/\bcanned\b/.test(text) ? "canned " : ""}spaghetti meatballs`;
  return catalogFoodCategory(catalogSearchVocabulary(name))?.search ?? name;
}

// Retain the existing export for callers; verification is no longer preview-only.
export const developmentGroceryVerificationEnabled = approvedProductDiscoveryEnabled;

type Lookup = typeof catalogShoppingOptionsDevelopment;
export type GroceryCatalog = Awaited<ReturnType<typeof verifiedGroceryCatalog>>;

export function nutritionalEvidenceFingerprint(product: DevelopmentProductMatch) {
  return createHash("sha256").update(JSON.stringify({
    key: product.productKey, name: product.name, brand: product.brand, source: product.source,
    ingredients: product.ingredients, nutrition: product.nutrition, serving: product.serving,
  })).digest("hex");
}

/** Exact names only: a category's alternatives cannot supply the category a grade. */
export function exactNutritionalProduct(query: string, products: readonly DevelopmentProductMatch[]) {
  const normalize = (value: string) => value.toLowerCase().normalize("NFKC").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  return products.find(product =>
    !!normalize(product.brand) &&
    ` ${normalize(query)} `.includes(` ${normalize(product.brand)} `) &&
    [product.name, `${product.brand} ${product.name}`].some(name => normalize(name) === normalize(query)) &&
    !!product.ingredients?.trim() && product.nutrition.length > 0);
}

/** One exact-catalog path for every approved human grocery recommendation caller. */
export async function verifiedGroceryCatalog(
  userId: string, query: string, lookup?: Lookup, scanIdentity?: { name: string; productKey?: string },
) {
  const find = lookup ?? (await import("./catalogShoppingOptionsDevelopment")).catalogShoppingOptionsDevelopment;
  const ingredient = { originalName: query.trim(), requirements: [] };
  const result = scanIdentity ? await find(userId, ingredient, { scanIdentity }) : await find(userId, ingredient);
  const products = result.catalogMatches.filter(product =>
    product.shoppingDisplay !== "hidden" &&
    (product.shoppingSelection?.eligible === true || !!product.shoppingReference)).slice(0, 3);
  const alternatives: BetterAlternative[] = products.map(product => {
    const compatible = product.evidenceStatus === "eligible" &&
      product.shoppingSelection?.eligible === true &&
      !product.needsProfileReview && !product.policyUnresolved;
    return {
      category: product.name.toLowerCase().startsWith(product.brand.toLowerCase())
        ? product.name : `${product.brand} ${product.name}`,
      // The shared renderer collapses the original evidence under Product Details.
      // A declaration is not a comparative advantage.
      whyBetter: [
        ...(product.ingredients ? [`Catalog ingredient declaration (${product.source}): ${product.ingredients.slice(0, 500)}`] : []),
        ...product.nutrition.map(fact => `Catalog nutrition (${product.source}): ${fact.statement}`),
      ],
      targetCriteria: compatible
        ? "Passed the current product checks. Check the current package for changes."
        : "Product details not fully verified. Compatibility is not confirmed.",
      evidenceStatus: compatible ? "eligible" : "needs_verification",
      productKey: product.productKey,
      nutritionalBenefits: product.nutritionalBenefits,
      nutritionalObservations: product.nutritionalObservations,
    };
  });
  return { ...result, products, alternatives };
}

/** Never transfer a scanned product's verdict or model praise to an alternative. */
export async function verifyDevelopmentScanResult(
  userId: string, result: IngredientScanResult, envelope: UserProtocolEnvelope | null,
  lookup?: Lookup,
): Promise<IngredientScanResult> {
  let alternatives: BetterAlternative[] = [];
  let compatible = false;
  const hasGeneratedGrade = !result.fallbackUsed && !result.gradeUnavailable &&
    ["A", "B", "C", "D"].includes(result.alignmentGrade);
  let nutritionGradeSupported = hasGeneratedGrade && result.analysisMethod !== "by_name" &&
    !result.ocrConfidenceLow && !result.isFrontLabel && !result.productNameMissing &&
    !!result.productName.trim() && result.extractedIngredients.length > 0;
  let conflict = result.verdictLevel === "skip";
  let currentProfileChecked = false;
  let notice = "Product details could not be verified. Compatibility is unknown.";
  try {
    if (!envelope || envelope.userId === "guest") {
      nutritionGradeSupported = false;
      notice = "Your current food profile could not be confirmed. Compatibility is unknown.";
    } else {
      const { scanGeneratedOutput } = await import("../protocolEnvelope");
      conflict ||= !scanGeneratedOutput({
        name: result.productName, ingredients: result.extractedIngredients,
      }, envelope, { generatorName: "grocery_product_advisor" }).passed;
      currentProfileChecked = true;
      // One bounded lookup, not separate brand and alternative searches. Exact
      // scan matches are retained separately before selecting other-brand cards.
      const catalog = await verifiedGroceryCatalog(userId, scannedAlternativeCategory(result.productName), lookup,
        result.categoryGuidance ? undefined : { name: result.productName, productKey: result.nutritionEvidenceProductKey });
      alternatives = catalog.alternatives;
      const primaryProducts = [...catalog.products, ...(catalog.scannedProduct ? [catalog.scannedProduct] : [])];
      const exact = exactNutritionalProduct(result.productName, primaryProducts);
      nutritionGradeSupported ||= hasGeneratedGrade && result.analysisMethod === "by_name" &&
        !!exact && result.nutritionEvidenceProductKey === exact.productKey &&
        result.nutritionEvidenceFingerprint === nutritionalEvidenceFingerprint(exact);
      const normalize = (value: string) => value.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
      compatible = primaryProducts.some(product =>
        [product.name, `${product.brand} ${product.name}`].some(name =>
          normalize(name) === normalize(result.productName)) &&
        product.shoppingSelection?.eligible === true && product.evidenceStatus === "eligible" &&
        !product.needsProfileReview && !product.policyUnresolved);
      if (!compatible) notice = catalog.catalogMatches.some(product => product.policyUnresolved)
        ? "Applicable product verification rules aren't available. Compatibility is unknown."
        : "Product identity or ingredient/nutrition evidence is insufficient. Compatibility is unknown.";
    }
  } catch (error) {
    if (error instanceof Error && error.name === "ProductSubjectContextUnavailableError")
      notice = "Your current food profile could not be confirmed. Compatibility is unknown.";
    // No raw model alternatives survive a failed verification request.
    alternatives = [];
    compatible = false;
    // Without current subject authority, even a past nutrition assessment is not current guidance.
    if (!currentProfileChecked ||
        (error instanceof Error && error.name === "ProductSubjectContextUnavailableError")) {
      nutritionGradeSupported = false;
    }
  }
  if (result.fallbackUsed && alternatives.length && !conflict) {
    notice = "Personalized analysis is unavailable. Catalog product checks are not a nutritional grade.";
  }
  const keepCategoryGuidance = result.categoryGuidance === true && !result.fallbackUsed &&
    currentProfileChecked && !conflict;
  const keepNutritionGuidance = nutritionGradeSupported || keepCategoryGuidance;
  const cards = educationalScanCards(result, currentProfileChecked ? envelope : null, conflict,
    currentProfileChecked && !result.fallbackUsed && keepNutritionGuidance && !conflict);
  return {
    ...result, betterAlternatives: alternatives,
    commercialProductNames: [...new Set([
      ...alternatives.map(alt => alt.category),
      ...(!result.categoryGuidance &&
        normalizeCatalogFoodText(scannedAlternativeCategory(result.productName)) !==
          normalizeCatalogFoodText(catalogSearchVocabulary(result.productName))
        ? [result.productName] : []),
    ])],
    catalogBackedAlternatives: alternatives.length > 0,
    ...(result.fallbackUsed || !compatible || conflict ? {
      gradeUnavailable: !nutritionGradeSupported || conflict,
      ocrConfidenceLow: result.analysisMethod === "by_name" && alternatives.length
        ? false : result.ocrConfidenceLow,
      verdictLevel: conflict ? "skip" as const : "caution" as const,
      verdict: conflict ? "Available information shows a conflict with your food requirements."
        : keepCategoryGuidance ? "Personalized category guidance; individual package compatibility still needs verification."
        : notice,
      overallSummary: conflict ? "This product conflicts with your food requirements."
        : keepNutritionGuidance ? result.overallSummary : notice,
      ...(!conflict && keepNutritionGuidance ? {
        // Preserve useful category education, not package-compatibility badges.
        scoreCards: cards,
        betterFor: [],
        ...(keepCategoryGuidance ? { outcomeCards: [], betterFor: [] } : {}),
        // A nutrition grade is not a compatibility decision. Keep the separate warning visible.
        ingredientConsiderations: [...new Set([
          keepCategoryGuidance
            ? "Category guidance does not verify an individual package. Check its current label and your restrictions."
            : notice,
          ...(result.ingredientConsiderations ?? []),
        ])],
        educationalFooter: keepCategoryGuidance
          ? "Personalized category guidance is not allergy, medical or current-package clearance."
          : "A nutritional alignment grade is not allergy, medical or current-package clearance.",
      } : {
        scoreCards: cards,
        outcomeCards: [], betterFor: [], profileFactorsUsed: [],
        ingredientConsiderations: [conflict
          ? "Do not use this product while the identified conflict applies." : notice],
        educationalFooter: "Catalog information is not permanent medical or current-package approval.",
      }),
    } : {}),
  };
}
