import type { IngredientScanResult, BetterAlternative } from "../ingredientScanService";
import { canonicalShoppingIngredient, type ShoppingIngredientRequest } from "../../../shared/shoppingProductSelection";
import type { UserProtocolEnvelope } from "../protocolEnvelope";
import { buildConciseCatalogReasons, type catalogShoppingOptionsDevelopment } from "./catalogShoppingOptionsDevelopment";
import { createHash } from "node:crypto";
import { catalogFoodCategory, normalizeCatalogFoodText } from "../../../shared/catalogFoodCategories";
import { catalogSearchVocabulary } from "./practicalProductSelection";
import type { DevelopmentProductMatch } from "./findProductDevelopment";
import { educationalScanCards } from "./productScanAssessment";
import { approvedProductDiscoveryEnabled } from "../../../shared/productDiscoveryCapability";
import { parseProductScanResearch } from "../../../shared/productScanResearch";
import { sufficientScannedNutrition } from "./productScanResearch";
import { optionalAntiInflammatoryAssessment } from "../healthProtocols/antiInflammatorySupportValidation";
import { matchesOriginalProduct, originalProductFingerprint } from "./originalProductScanEvidence";
import { assessProductPersonalFit, personalFitAlternatives } from "./productPersonalFit";

/** Search intent only. Never rename/verify the commercial scanned identity. */
export function scannedAlternativeCategory(name: string) {
  const text = normalizeCatalogFoodText(name);
  if (/\bspaghetti (?:and |with )?meatballs\b/.test(text))
    return `${/\bcanned\b/.test(text) ? "canned " : ""}spaghetti meatballs`;
  return catalogFoodCategory(catalogSearchVocabulary(name))?.search ?? name;
}

// Retain the existing export for callers; verification is no longer preview-only.
export const developmentGroceryVerificationEnabled = approvedProductDiscoveryEnabled;

export type Lookup = typeof catalogShoppingOptionsDevelopment;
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
  previousProductKeys?: readonly string[],
  shoppingIngredient?: ShoppingIngredientRequest,
  scanDiscovery?: import("./productScanResearch").ProductScanDiscovery,
  scanRequirementCheck?: import("./productScanResearch").ProductScanRequirementCheck,
) {
  const find = lookup ?? (await import("./catalogShoppingOptionsDevelopment")).catalogShoppingOptionsDevelopment;
  const ingredient = shoppingIngredient
    ? canonicalShoppingIngredient(shoppingIngredient)
    : { originalName: query.trim(), requirements: [] };
  if (ingredient.originalName.trim() !== query.trim()) {
    throw new Error("Preserve the original shopping ingredient in the lookup.");
  }
  const options = {
    ...(scanDiscovery ? { scanDiscovery } : {}),
    ...(scanRequirementCheck ? { scanRequirementCheck } : {}),
    ...(scanIdentity ? { scanIdentity } : {}),
    ...(previousProductKeys?.length ? { previousProductKeys } : {}),
  };
  const result = Object.keys(options).length
    ? await find(userId, ingredient, options)
    : await find(userId, ingredient);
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
        ...buildConciseCatalogReasons(product, result.profileUsed),
        ...(product.scanRationale ?? []).map(reason => `Product Scan rationale: ${reason}`),
        ...(product.ingredients ? [`Catalog ingredient declaration (${product.source}): ${product.ingredients.slice(0, 500)}`] : []),
        ...product.nutrition.map(fact => `Catalog nutrition (${product.source}): ${fact.statement}`),
      ],
      targetCriteria: compatible
        ? "Passed the current product checks. Check the current package for changes."
        : "Product details not fully verified. Compatibility is not confirmed.",
      evidenceStatus: compatible ? "eligible" : "needs_verification",
      productKey: product.productKey,
      catalogProduct: {
        productKey: product.productKey,
        category: product.category,
        mandatorySafetyUnresolved: product.mandatorySafetyUnresolved,
        name: product.name,
        brand: product.brand,
        barcode: product.barcode,
        ingredients: product.ingredients,
        serving: product.serving,
        catalogDate: product.catalogDate,
        source: product.source,
        sourceRecordId: product.sourceRecordId,
        evidenceStatus: compatible ? "eligible" : "needs_verification",
        recommendationStatus: "review",
        verificationMessage: product.verificationMessage,
        needsProfileReview: product.needsProfileReview,
        policyUnresolved: product.policyUnresolved,
        nutrition: product.nutrition,
        allergenInformation: product.allergenInformation,
        variant: product.variant,
        packageSize: product.packageSize,
        shoppingReference: product.shoppingReference,
        shoppingDisplay: product.shoppingDisplay,
        shoppingCaution: product.shoppingCaution,
        nutritionalBenefits: product.nutritionalBenefits,
        nutritionalObservations: product.nutritionalObservations,
        dietaryGuidance: product.dietaryGuidance,
      },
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
  originalQuery?: string,
  previousProductKeys?: readonly string[],
  shoppingIngredient?: ShoppingIngredientRequest,
  onVerifiedCatalog?: (catalog: GroceryCatalog) => void,
): Promise<IngredientScanResult> {
  let alternatives: BetterAlternative[] = [];
  let catalogLookupOutcome: IngredientScanResult["catalogLookupOutcome"];
  const isProductScan = !shoppingIngredient &&
    (result.analysisMethod !== "by_name" || result.gradeKind === "personal_fit_v1");
  const research = parseProductScanResearch(result.productScanResearch) ??
    (isProductScan && result.analysisMethod !== "by_name" && result.productName.trim() ? {
      category: scannedAlternativeCategory(result.productName).slice(0, 80),
      purpose: "unknown" as const, form: "unknown" as const, alternatives: [],
    } : undefined);
  const scanDiscovery = !shoppingIngredient && research
    ? { research, reference: result.scannedNutritionReference } : undefined;
  let compatible = false;
  const hasGeneratedGrade = !result.fallbackUsed && !result.gradeUnavailable &&
    ["A", "B", "C", "D"].includes(result.alignmentGrade);
  const original = result.scannedNutritionReference;
  const originalGradeEvidence = result.analysisMethod === "by_name" && !!original &&
    matchesOriginalProduct(result.productName, original) &&
    result.nutritionEvidenceProductKey === original.identity.key &&
    result.nutritionEvidenceFingerprint === originalProductFingerprint(original);
  const labelIdentityBound = result.analysisMethod !== "by_name" && !!original &&
    original.identity.provenance.source === "current_package_label" &&
    original.identity.provenance.captureConfidence === "high" &&
    normalizeCatalogFoodText(original.identity.name) === normalizeCatalogFoodText(result.productName);
  let originalBound = originalGradeEvidence || labelIdentityBound;
  let personalFitIngredients = originalBound && original
    ? original.facts.filter(fact => fact.kind === "ingredients")
      .flatMap(fact => fact.statement.split(",").map(value => value.trim()).filter(Boolean))
    : [];
  let nutritionGradeSupported = hasGeneratedGrade && (result.analysisMethod !== "by_name" || originalGradeEvidence) &&
    !result.ocrConfidenceLow && !result.isFrontLabel && !result.productNameMissing &&
    !!result.productName.trim() &&
    sufficientScannedNutrition(result.scannedNutritionReference, result.productScanGradeEvidence);
  let scanSearchReport: IngredientScanResult["productScanSearchReport"];
  let unresolvedSupport: string[] = [];
  let conflict = result.verdictLevel === "skip";
  let conflictDescription = conflict ? result.verdict : "";
  let currentProfileChecked = false;
  let notice = "Product details could not be verified. Compatibility is unknown.";
  try {
    if (!envelope || envelope.userId === "guest") {
      nutritionGradeSupported = false;
      notice = "Your current food profile could not be confirmed. Compatibility is unknown.";
    } else {
      const { scanGeneratedOutput } = await import("../protocolEnvelope");
      const originalCheck = scanGeneratedOutput({
        name: result.productName, ingredients: result.extractedIngredients,
      }, envelope, { generatorName: "grocery_product_advisor" });
      const support = optionalAntiInflammatoryAssessment({ ingredients: result.extractedIngredients },
        (envelope.antiInflammatoryAuthorityActive ?? envelope.personalAntiInflammatorySupport) === true);
      const scanSpecific = isProductScan || !!scanDiscovery;
      const violations = originalCheck.violations ?? [];
      const instructionViolations = originalCheck.instructionViolations ?? [];
      const establishedViolations = scanSpecific && support.status === "unresolved"
        ? violations.filter(violation => violation.category !== "anti-inflammatory-support")
        : violations;
      if (scanSpecific && support.status === "unresolved") {
        unresolvedSupport = support.reasons;
        // Unknown optional support is not proof of an ingredient conflict.
        // Every independently established ingredient/instruction violation survives.
        conflict = establishedViolations.length > 0 || instructionViolations.length > 0;
      } else conflict ||= !originalCheck.passed;
      if (conflict && establishedViolations.length)
        conflictDescription = scanSpecific
          ? establishedViolations.map(violation => violation.reason).join(" ")
          : originalCheck.message.replace(/^This meal\b/, "This product");
      else if (conflict && instructionViolations.length)
        conflictDescription = instructionViolations.join(" ");
      currentProfileChecked = true;
      // One bounded lookup, not separate brand and alternative searches. Exact
      // scan matches are retained separately before selecting other-brand cards.
      // Preserve the member's original category request rather than
      // broadening it through an AI-generated product name.
      const catalogQuery = scanDiscovery ? scanDiscovery.research.category : shoppingIngredient
        ? shoppingIngredient.originalName.trim()
        : result.analysisMethod === "by_name" &&
          result.categoryGuidance === true && originalQuery?.trim()
          ? originalQuery.trim()
          : scannedAlternativeCategory(result.productName);
      type ScanRequirementCheck = import("./productScanResearch").ProductScanRequirementCheck;
      const requirementCache = new WeakMap<object, ReturnType<ScanRequirementCheck>>();
      const scanRequirementCheck: ScanRequirementCheck | undefined = scanSpecific && envelope.userId === userId
        ? candidate => {
          const previous = requirementCache.get(candidate);
          if (previous) return previous;
          const ingredients = candidate.facts.filter(fact => fact.kind === "ingredients")
            .flatMap(fact => fact.statement.split(",").map(value => value.trim()).filter(Boolean));
          const candidateSupport = optionalAntiInflammatoryAssessment({ ingredients },
            (envelope.antiInflammatoryAuthorityActive ?? envelope.personalAntiInflammatorySupport) === true);
          const check = scanGeneratedOutput({ name: "", ingredients }, envelope,
            { generatorName: "grocery_product_advisor" });
          const violations = candidateSupport.status === "unresolved"
            ? check.violations.filter(violation => violation.category !== "anti-inflammatory-support")
            : check.violations;
          const assessed = {
            knownConflict: violations.length ? violations.map(violation => violation.reason).join(" ") : null,
            ...(candidateSupport.status === "unresolved"
              ? { missingEvidence: candidateSupport.reasons.join(" ") } : {}),
          };
          requirementCache.set(candidate, assessed);
          return assessed;
        } : undefined;
      const catalog = await verifiedGroceryCatalog(userId, catalogQuery, lookup,
        shoppingIngredient || result.categoryGuidance
          ? undefined
          : { name: result.productName, productKey: result.nutritionEvidenceProductKey },
        previousProductKeys, shoppingIngredient, scanDiscovery, scanRequirementCheck);
      alternatives = catalog.alternatives;
      scanSearchReport = catalog.scanSearchReport ? { ...catalog.scanSearchReport, returned: alternatives.length } : undefined;
      catalogLookupOutcome = catalog.lookupOutcome;
      const primaryProducts = [...catalog.products, ...(catalog.scannedProduct ? [catalog.scannedProduct] : [])];
      const exact = exactNutritionalProduct(result.productName, primaryProducts);
      nutritionGradeSupported ||= hasGeneratedGrade && result.analysisMethod === "by_name" &&
        !!exact && result.nutritionEvidenceProductKey === exact.productKey &&
        result.nutritionEvidenceFingerprint === nutritionalEvidenceFingerprint(exact);
      if (exact && result.nutritionEvidenceProductKey === exact.productKey &&
          result.nutritionEvidenceFingerprint === nutritionalEvidenceFingerprint(exact)) {
        originalBound = true;
        personalFitIngredients = exact.ingredients?.split(",").map(value => value.trim()).filter(Boolean) ?? [];
      }
      const normalize = (value: string) => value.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
      compatible = primaryProducts.some(product =>
        ([product.name, `${product.brand} ${product.name}`].some(name =>
          normalize(name) === normalize(result.productName)) ||
          ((isProductScan || !!scanDiscovery) && originalBound && !!original &&
            product.productKey === original.identity.key)) &&
        product.shoppingSelection?.eligible === true && product.evidenceStatus === "eligible" &&
        !product.needsProfileReview && !product.policyUnresolved);
      if (!compatible) notice = catalog.catalogMatches.some(product => product.policyUnresolved)
        ? "Applicable product verification rules aren't available. Compatibility is unknown."
        : "Product identity or ingredient/nutrition evidence is insufficient. Compatibility is unknown.";
      // As in Grocery Coach, the original item's verdict does not veto
      // independently checked alternatives. Capture only this verified
      // catalog; keep the original conflict/uncertainty on the analysis.
      if (shoppingIngredient) {
        onVerifiedCatalog?.(catalog);
      }
    }
  } catch (error) {
    if (error instanceof Error && error.name === "ProductSubjectContextUnavailableError") {
      if (shoppingIngredient) {
        const { ProductSubjectContextUnavailableError } = await import("./findProductDevelopment");
        throw new ProductSubjectContextUnavailableError();
      }
      notice = "Your current food profile could not be confirmed. Compatibility is unknown.";
    }
    // No raw model alternatives survive a failed verification request.
    alternatives = [];
    catalogLookupOutcome = isProductScan || scanDiscovery ? "provider_unavailable" : undefined;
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
  nutritionGradeSupported &&= currentProfileChecked;
  const keepCategoryGuidance = result.categoryGuidance === true && !result.fallbackUsed &&
    currentProfileChecked && !conflict;
  const keepNutritionGuidance = nutritionGradeSupported || keepCategoryGuidance;
  const keepScanAssessment = !!(isProductScan || scanDiscovery) && currentProfileChecked &&
    !result.fallbackUsed && !result.ocrConfidenceLow && !result.isFrontLabel &&
    !result.productNameMissing && !!result.productName.trim() && result.extractedIngredients.length > 0;
  const cards = educationalScanCards(result, currentProfileChecked ? envelope : null, conflict,
    currentProfileChecked && !result.fallbackUsed && (keepNutritionGuidance || keepScanAssessment) && (!conflict || isProductScan || !!scanDiscovery));
  if (conflict && (isProductScan || scanDiscovery) && conflictDescription)
    cards.diet = { verdict: "thumbsDown", reason: conflictDescription };
  const verifiedResult: IngredientScanResult = {
    ...result, betterAlternatives: alternatives,
    ...((isProductScan || scanDiscovery) ? {
      gradeUnavailable: !nutritionGradeSupported,
      productScanSearchReport: scanSearchReport ?? {
        target: 3, returned: alternatives.length, attempts: [],
        stopReason: currentProfileChecked ? "provider_unavailable" : "profile_unavailable",
        unattemptedPaths: research ? [research.category] : [],
      },
      productScanAlternativeOutcome: alternatives.length ? "available" as const :
        !currentProfileChecked || ["provider_unavailable", "provider_timeout"].includes(catalogLookupOutcome ?? "")
          ? "unavailable" as const
          : ["profile_excluded", "verification_failed"].includes(catalogLookupOutcome ?? "")
            ? "no_appropriate_alternatives" as const
            : "no_appropriate_alternatives" as const,
    } : {}),
    commercialProductNames: [...new Set([
      ...alternatives.map(alt => alt.category),
      ...(!result.categoryGuidance &&
        normalizeCatalogFoodText(scannedAlternativeCategory(result.productName)) !==
          normalizeCatalogFoodText(catalogSearchVocabulary(result.productName))
        ? [result.productName] : []),
    ])],
    catalogBackedAlternatives: alternatives.length > 0,
    catalogLookupOutcome: currentProfileChecked && !conflict
      ? catalogLookupOutcome : undefined,
    ...(result.fallbackUsed || !compatible || conflict || unresolvedSupport.length ? {
      gradeUnavailable: !nutritionGradeSupported || (conflict && !isProductScan && !scanDiscovery && !originalGradeEvidence),
      ocrConfidenceLow: result.analysisMethod === "by_name" && alternatives.length
        ? false : result.ocrConfidenceLow,
      verdictLevel: conflict ? "skip" as const : "caution" as const,
      verdict: conflict ? ((isProductScan || scanDiscovery) && conflictDescription) || "Available information shows a conflict with your food requirements."
        : unresolvedSupport.length ? unresolvedSupport.join(" ")
        : keepCategoryGuidance ? "Personalized category guidance; individual package compatibility still needs verification."
        : notice,
      overallSummary: unresolvedSupport.length && !conflict ? unresolvedSupport.join(" ")
        : conflict && !nutritionGradeSupported && !keepScanAssessment ? "This product conflicts with your food requirements."
        : keepNutritionGuidance || keepScanAssessment ? result.overallSummary : notice,
      ...(keepNutritionGuidance || keepScanAssessment ? {
        // Preserve useful category education, not package-compatibility badges.
        scoreCards: cards,
        betterFor: [],
        ...(keepCategoryGuidance ? { outcomeCards: [], betterFor: [] } : {}),
        // A nutrition grade is not a compatibility decision. Keep one concise label caution visible without stacking duplicate boilerplate.
        ingredientConsiderations: (() => {
          const existing = (result.ingredientConsiderations ?? []).filter((item): item is string => typeof item === "string" && Boolean(item.trim()));
          const hasLabelCaution = existing.some(item => /current (?:ingredient |package )?label|check the current/i.test(item));
          const lead = keepCategoryGuidance
            ? (hasLabelCaution ? null : "Category guidance does not verify an individual package. Check its current label and your restrictions.")
            : notice;
          return [...new Set([...(lead ? [lead] : []), ...existing])];
        })(),
        educationalFooter: keepCategoryGuidance
          ? "Personalized category guidance is not allergy, medical or current-package clearance."
          : "A nutritional alignment grade is not allergy, medical or current-package clearance.",
      } : {
        scoreCards: cards,
        outcomeCards: [], betterFor: [], profileFactorsUsed: [],
        ingredientConsiderations: [...unresolvedSupport, conflict
          ? "Do not use this product while the identified conflict applies." : notice],
        educationalFooter: "Catalog information is not permanent medical or current-package approval.",
      }),
    } : {}),
  };
  if (isProductScan || scanDiscovery) {
    const profileVerified = currentProfileChecked && envelope?.userId === userId;
    // Reuse the established checker against source-bound DECLARED ingredients.
    // A marketing name, model-generated warning or another brand cannot establish D.
    const { scanGeneratedOutput } = await import("../protocolEnvelope");
    const declaredCheck = profileVerified && originalBound && envelope
      ? scanGeneratedOutput({ name: "", ingredients: personalFitIngredients }, envelope,
        { generatorName: "grocery_product_advisor" })
      : undefined;
    const assessment = assessProductPersonalFit(
      { ...result, extractedIngredients: personalFitIngredients },
      { profileVerified, envelope, originalBound, nutritionSupported: nutritionGradeSupported,
        originalCompatibilityVerified: compatible,
        unresolvedRequirements: unresolvedSupport.length > 0 || (conflict && !declaredCheck?.violations.length),
        ingredientViolations: (declaredCheck?.violations ?? []).filter(violation =>
          !(unresolvedSupport.length && violation.category === "anti-inflammatory-support")) },
    );
    return {
      ...verifiedResult, gradeKind: "personal_fit_v1", personalFitAssessment: assessment,
      alignmentGrade: assessment.grade ?? verifiedResult.alignmentGrade,
      gradeUnavailable: assessment.grade === null,
      gradeReason: assessment.reason,
      ...(assessment.grade ? { categoryGuidance: false } : {}),
      ...(assessment.grade === "D" ? {
        verdictLevel: "skip" as const, verdict: assessment.reason,
        scoreCards: { ...verifiedResult.scoreCards, diet: { verdict: "thumbsDown" as const, reason: assessment.reason } },
      } : {}),
      betterAlternatives: personalFitAlternatives(verifiedResult.betterAlternatives, assessment, original?.identity.key),
      educationalFooter: "Personal fit is based on verified product information and the profile used for this assessment. It is not medical clearance. Medication interactions are not comprehensively checked.",
    };
  }
  return verifiedResult;
}
