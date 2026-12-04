const mockProfileSelect = jest.fn();
const mockResolveProductSubject = jest.fn();

jest.mock("../db", () => ({
  db: {
    select: (...args: unknown[]) => mockProfileSelect(...args),
  },
}));

jest.mock("../services/productDiscovery/subjectAuthority", () => ({
  resolveProductSubjectAuthority: (...args: unknown[]) =>
    mockResolveProductSubject(...args),
}));

jest.mock("../services/protocolEnvelope", () => ({
  scanGeneratedOutput: jest.fn(() => ({ passed: true })),
}));
import { scanGeneratedOutput } from "../services/protocolEnvelope";
import { verifiedGroceryCatalog, verifyDevelopmentScanResult, developmentGroceryVerificationEnabled } from "../services/productDiscovery/developmentGroceryVerification";
import { projectCurrentShoppingAssessments, productProfileReference, currentShoppingAssessments } from "../services/productDiscovery/productProfileAssessment";
import { DEVELOPMENT_CATALOG_IDENTITY_POLICY } from "../services/productDiscovery/ruleEvidenceRegistry";
import { evaluateProductCandidate } from "../services/productDiscovery/evaluateProductCandidate";
import { shoppingRejectionExplanation } from "../services/productDiscovery/shoppingRejectionExplanation";
import { makeIngredientMetadata } from "../../shared/shoppingIngredientMetadata";
import type { ProductSubjectSnapshot } from "../services/productDiscovery/subjectAuthority";
import type { IngredientScanResult } from "../services/ingredientScanService";

const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value));
const subject = (): ProductSubjectSnapshot => ({
  actorUserId: "synthetic", subjectId: "synthetic", subjectKind: "account",
  dateISO: "2026-11-21", status: "resolved", issues: [], fingerprint: "request-1",
  protocolStateReference: "current-authorized-protocol",
  dietaryIdentity: [], allergies: [], explicitAvoidances: [], dislikes: [], preferences: [],
  profileFactors: [], medicalHardLimitNames: [], medicalOptimizationNames: [],
  glp1Active: false, alphaGalActive: false, pregnancyActive: false,
  providerInterventionKeys: [], dailyNutritionAvailable: true,
  clinicalDirectiveAuthority: "shadow_only_not_effective_for_food",
});
const product = (eligible = false) => ({
  productKey: "synthetic-product", name: "Olive Oil", brand: "Alpha",
  shoppingDisplay: eligible ? "selectable" : "label_review",
  shoppingSelection: eligible ? { eligible: true } : { eligible: false },
  shoppingReference: eligible ? undefined : { historical: "synthetic reference" },
  evidenceStatus: eligible ? "eligible" : "needs_verification",
  needsProfileReview: false, policyUnresolved: !eligible,
  ingredients: "Olive oil", source: "USDA FoodData Central",
  nutrition: [{ statement: "Fat 14g per 14g", source: "synthetic catalog" }],
});
const lookup = (products = [product()]) => jest.fn(async () => ({
  catalogMatches: products, profileUsed: [], catalogSearchAvailable: true,
})) as any;
const scan = (): IngredientScanResult => ({
  productName: "Alpha Olive Oil", alignmentGrade: "A", verdictLevel: "buy",
  verdict: "Model says compatible", overallSummary: "Model praise",
  extractedIngredients: ["Olive oil"], betterAlternatives: [{
    category: "Invented product", whyBetter: ["Unsupported clinical claim"], targetCriteria: "Good for you",
  }], betterFor: ["Unsupported medical benefit"], scoreCards: [], outcomeCards: [],
} as any);
beforeEach(() => jest.clearAllMocks());

test.each<[string, string | undefined, boolean]>([
  ["development", undefined, true],
  ["development", "true", true],
  ["development", "1", true],
  ["production", undefined, true],
  ["production", "1", true],
  ["test", undefined, true],
])("approved verification is available in every runtime: %s / %s", (environment, deployment, enabled) => {
  const originalEnvironment = process.env.NODE_ENV;
  const originalDeployment = process.env.REPLIT_DEPLOYMENT;
  try {
    process.env.NODE_ENV = environment;
    if (deployment === undefined) delete process.env.REPLIT_DEPLOYMENT;
    else process.env.REPLIT_DEPLOYMENT = deployment;
    expect(developmentGroceryVerificationEnabled()).toBe(enabled);
  } finally {
    process.env.NODE_ENV = originalEnvironment;
    if (originalDeployment === undefined) delete process.env.REPLIT_DEPLOYMENT;
    else process.env.REPLIT_DEPLOYMENT = originalDeployment;
  }
});

describe.each<[string, string | undefined]>([
  ["development", undefined],
  ["development", "1"],
  ["production", undefined],
  ["production", "1"],
  ["test", undefined],
])("saved assessment parity: %s / %s", (environment, deployment) => {
  let previousEnvironment: string | undefined;
  let previousDeployment: string | undefined;

  beforeEach(() => {
    previousEnvironment = process.env.NODE_ENV;
    previousDeployment = process.env.REPLIT_DEPLOYMENT;
    process.env.NODE_ENV = environment;
    if (deployment === undefined) delete process.env.REPLIT_DEPLOYMENT;
    else process.env.REPLIT_DEPLOYMENT = deployment;
    jest.useFakeTimers();
    jest.setSystemTime(new Date("2026-11-21T12:00:00Z"));
    mockProfileSelect.mockReset();
    mockResolveProductSubject.mockReset();
    mockProfileSelect.mockReturnValue({
      from: () => ({
        where: () => ({
          limit: async () => [{ timezone: "UTC" }],
        }),
      }),
    });
    mockResolveProductSubject.mockResolvedValue(subject());
  });

  afterEach(() => {
    jest.useRealTimers();
    if (previousEnvironment === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previousEnvironment;
    if (previousDeployment === undefined) delete process.env.REPLIT_DEPLOYMENT;
    else process.env.REPLIT_DEPLOYMENT = previousDeployment;
  });

  test("matching authority preserves the assessment", async () => {
    const rows = savedRows();
    mockResolveProductSubject.mockResolvedValue({
      ...subject(), fingerprint: "fresh-request",
    });
    expect(await currentShoppingAssessments("synthetic", rows)).toEqual(rows);
    expect(mockProfileSelect).toHaveBeenCalledTimes(1);
    expect(mockResolveProductSubject).toHaveBeenCalledWith({
      actorUserId: "synthetic", subjectUserId: "synthetic",
      subjectKind: "account", dateISO: "2026-11-21",
      includeShoppingGuidance: true,
    });
  });

  test.each([
    { allergies: ["milk"] },
    { dietaryIdentity: ["vegan"] },
    { protocolStateReference: "changed-clinical-protocol" },
  ])("changed authority requires review: %j", async change => {
    const rows = savedRows();
    const before = clone(rows);
    mockResolveProductSubject.mockResolvedValue({ ...subject(), ...change });
    const result = await currentShoppingAssessments("synthetic", rows);
    expect(result[0].ingredientMetadata.selectedProduct.assessment.status)
      .toBe("review_required");
    expect(result).toEqual(projectCurrentShoppingAssessments(before, {
      ...subject(), ...change,
    }));
    expect(rows).toEqual(before);
  });

  test("legacy profile reference requires review", async () => {
    const rows = savedRows();
    delete (rows[0].ingredientMetadata.selectedProduct.assessment as any).profileContextReference;
    const before = clone(rows);
    const result = await currentShoppingAssessments("synthetic", rows);
    expect(result[0].ingredientMetadata.selectedProduct.assessment.status)
      .toBe("review_required");
    expect(rows).toEqual(before);
  });

  test("authority failure preserves historical evidence and requires review", async () => {
    const rows = savedRows();
    const before = clone(rows);
    mockResolveProductSubject.mockRejectedValue(new Error("Synthetic authority failure"));
    const result = await currentShoppingAssessments("synthetic", rows);
    expect(result).toEqual(projectCurrentShoppingAssessments(before, null));
    expect(result[0].ingredientMetadata.selectedProduct.assessment.unresolvedRequirements)
      .toContain("customer_profile_unavailable");
    expect(rows).toEqual(before);
  });

  test("database failure does not prevent shopping-list loading", async () => {
    const rows = savedRows();
    mockProfileSelect.mockImplementation(() => {
      throw new Error("Synthetic database failure");
    });
    expect(await currentShoppingAssessments("synthetic", rows))
      .toEqual(projectCurrentShoppingAssessments(rows, null));
    expect(mockResolveProductSubject).not.toHaveBeenCalled();
  });

  test("missing customer profile requires review", async () => {
    const rows = savedRows();
    mockProfileSelect.mockReturnValue({
      from: () => ({
        where: () => ({ limit: async () => [] }),
      }),
    });
    expect(await currentShoppingAssessments("synthetic", rows))
      .toEqual(projectCurrentShoppingAssessments(rows, null));
    expect(mockResolveProductSubject).not.toHaveBeenCalled();
  });

  test("unassessed shopping items need no profile lookup", async () => {
    const rows = [{ id: "generic-ingredient", ingredientMetadata: undefined }];
    expect(await currentShoppingAssessments("synthetic", rows)).toBe(rows);
    expect(mockProfileSelect).not.toHaveBeenCalled();
    expect(mockResolveProductSubject).not.toHaveBeenCalled();
  });
});

test("all shared alternatives have exact catalog identity; unknown evidence never becomes eligibility", async () => {
  const find = lookup();
  const result = await verifiedGroceryCatalog("synthetic", "olive oil", find);
  expect(find).toHaveBeenCalledWith("synthetic", { originalName: "olive oil", requirements: [] });
  expect(result.alternatives).toEqual([expect.objectContaining({
    category: "Alpha Olive Oil", productKey: "synthetic-product", evidenceStatus: "needs_verification",
  })]);
  expect(result.alternatives[0].targetCriteria).toContain("Compatibility is not confirmed");
  expect(result.alternatives[0].whyBetter.join(" ")).not.toContain("clinical");
});

test("scan alternatives discard model praise and use the same catalog evidence", async () => {
  const result = await verifyDevelopmentScanResult("synthetic", scan(), { userId: "synthetic" } as any, lookup());
  expect(result.betterAlternatives.map(option => option.category)).toEqual(["Alpha Olive Oil"]);
  expect(result.verdictLevel).toBe("caution");
  // The supplied scanned declaration supports a qualitative nutrition grade;
  // unresolved package compatibility still independently prevents buy.
  expect(result.gradeUnavailable).toBe(false);
  expect(result.alignmentGrade).toBe("A");
  expect(result.betterFor).toEqual([]);
  expect(result.verdict).toMatch(/rules.*unknown/i);
});

test("only an exact, currently eligible primary product can retain a positive verdict", async () => {
  const result = await verifyDevelopmentScanResult("synthetic", scan(), { userId: "synthetic" } as any, lookup([product(true)]));
  expect(result.verdictLevel).toBe("buy");
  const other = product(true); other.name = "Different Oil";
  expect((await verifyDevelopmentScanResult("synthetic", scan(), { userId: "synthetic" } as any,
    lookup([other]))).verdictLevel).toBe("caution");
});

test("known scanned-label conflicts cannot be upgraded by an eligible catalog record", async () => {
  (scanGeneratedOutput as jest.Mock).mockReturnValueOnce({ passed: false });
  const result = await verifyDevelopmentScanResult("synthetic", scan(), { userId: "synthetic" } as any, lookup([product(true)]));
  expect(result.verdictLevel).toBe("skip");
  expect(result.verdict).toMatch(/conflict/i);
  expect(result.gradeUnavailable).toBe(true);
});

test("missing profile and unavailable catalog have different unknown outcomes; neither keeps model alternatives", async () => {
  const find = lookup();
  const missing = await verifyDevelopmentScanResult("synthetic", scan(), null, find);
  expect(find).not.toHaveBeenCalled();
  expect(missing.verdict).toMatch(/profile/i);
  expect(missing.betterAlternatives).toEqual([]);
  const failed = await verifyDevelopmentScanResult("synthetic", scan(), { userId: "synthetic" } as any,
    jest.fn(async () => { throw new Error("catalog unavailable"); }) as any);
  expect(failed.verdict).not.toMatch(/profile/i);
  expect(failed.verdictLevel).toBe("caution");
  expect(failed.betterAlternatives).toEqual([]);
});

test("a missing evidence-backed option is not padded to three", async () => {
  expect((await verifiedGroceryCatalog("synthetic", "oil", lookup([]))).alternatives).toEqual([]);
  const many = Array.from({ length: 5 }, (_, index) => ({ ...product(), productKey: `synthetic-${index}` }));
  expect((await verifiedGroceryCatalog("synthetic", "oil", lookup(many))).alternatives).toHaveLength(3);
});

function savedRows() {
  const current = subject();
  return [{ id: "existing-row", quantity: "2", unit: "tbsp", checked: true,
    ingredientMetadata: {
      ...makeIngredientMetadata({ name: "olive oil", quantity: 2, unit: "tbsp", recipeId: "existing-recipe" }),
      selectedProduct: { name: "Alpha Olive Oil", productKey: "synthetic-product",
        sourcePayloadJson: JSON.stringify({ original: "untouched historical evidence" }),
        evidence: [{ kind: "nutrition", statement: "Calories 120, protein 0g, carbs 0g, fat 14g" }],
        assessment: { status: "eligible_at_evaluation", unresolvedRequirements: [], reasons: ["original"],
          subjectReference: current.subjectId, contextReference: "request-1",
          profileContextReference: productProfileReference(current),
          policyVersion: DEVELOPMENT_CATALOG_IDENTITY_POLICY.version, evaluatedAt: current.dateISO },
      },
    },
  }];
}

test("fresh request IDs alone do not invalidate a same-profile assessment", () => {
  const rows = savedRows();
  expect(projectCurrentShoppingAssessments(rows, { ...subject(), fingerprint: "request-2" })).toEqual(rows);
});

test.each([
  { dietaryIdentity: ["pescatarian"], explicitAvoidances: ["quinoa"] },
  { dietaryIdentity: ["vegan"] }, { dietaryIdentity: ["vegetarian"] },
  { allergies: ["shellfish"] }, { medicalHardLimitNames: ["cardiac"] },
  { protocolStateReference: "changed-labs-or-physician-protocol" },
  { dateISO: "2026-11-22" },
])("changed current requirements require reassessment without losing shopping state: %j", change => {
  const rows = savedRows(); const before = clone(rows);
  const projected = projectCurrentShoppingAssessments(rows, { ...subject(), ...change });
  expect(projected[0].ingredientMetadata.selectedProduct.assessment.status).toBe("review_required");
  expect(rows).toEqual(before);
  const { assessment: _old, ...oldProduct } = before[0].ingredientMetadata.selectedProduct;
  const { assessment: _new, ...newProduct } = projected[0].ingredientMetadata.selectedProduct;
  expect(newProduct).toEqual(oldProduct);
  expect(projected[0].ingredientMetadata.contributions).toEqual(before[0].ingredientMetadata.contributions);
  expect([projected[0].quantity, projected[0].unit, projected[0].checked]).toEqual(["2", "tbsp", true]);
});

test("legacy assessments and unavailable current authority remain unknown", () => {
  const rows = savedRows();
  delete (rows[0].ingredientMetadata.selectedProduct.assessment as any).profileContextReference;
  expect(projectCurrentShoppingAssessments(rows, subject())[0].ingredientMetadata.selectedProduct.assessment.status)
    .toBe("review_required");
  expect(projectCurrentShoppingAssessments(savedRows(), null)[0].ingredientMetadata.selectedProduct.assessment.unresolvedRequirements)
    .toContain("customer_profile_unavailable");
});

test.each([
  [false, "unresolved", "context_unavailable", /profile/i],
  [true, "unresolved", "policy_unavailable", /rules/i],
  [true, "resolved", "identity_unverified", /exact product/i],
])("diagnostics distinguish profile, verification rules and identity", (resolved, policyStatus, code, message) => {
  const decision = evaluateProductCandidate({
    identity: { key: "synthetic", name: "Oil", brand: "Alpha", variant: "Oil", match: "unverified" }, facts: [],
  } as any, {
    subjectId: "synthetic", contextFingerprint: "current", policyVersion: "current",
    resolved, policyStatus, distinctVerificationReasons: true,
    activeHardRestrictionIds: [], hardRequirements: [], rankingFactors: [],
    identityMaxAgeDays: 1, evaluatedAt: "2026-11-21T12:00:00Z",
  } as any, []);
  expect(decision.reasons[0].code).toBe(code);
  expect(shoppingRejectionExplanation(decision, subject(), [])).toMatch(message as RegExp);
});

test("failed personalized analysis cannot retain a grade despite an eligible catalog match", async () => {
  const input = {
    ...scan(),
    alignmentGrade: "B" as const,
    fallbackUsed: true,
    gradeUnavailable: false,
  };
  const result = await verifyDevelopmentScanResult(
    "synthetic", input,
    { userId: "synthetic" } as any,
    lookup([product(true)])
  );
  expect(result.fallbackUsed).toBe(true);
  expect(result.gradeUnavailable).toBe(true);
  expect(result.catalogBackedAlternatives).toBe(true);
  expect(result.verdictLevel).toBe("caution");
  expect(result.overallSummary).toContain("Personalized analysis is unavailable");
  expect(result.betterAlternatives).toHaveLength(1);
  expect(result.betterFor).toEqual([]);
  expect(result.outcomeCards).toEqual([]);
});

test("failed analysis without catalog evidence cannot claim catalog recovery", async () => {
  const result = await verifyDevelopmentScanResult(
    "synthetic",
    { ...scan(), fallbackUsed: true },
    { userId: "synthetic" } as any,
    lookup([])
  );
  expect(result.catalogBackedAlternatives).toBe(false);
  expect(result.gradeUnavailable).toBe(true);
  expect(result.betterAlternatives).toEqual([]);
});

test("structured catalog evidence preserves exact identity without granting clearance", async () => {
  const record = {
    ...product(true),
    barcode: "000111222333",
    serving: "1 tbsp",
    catalogDate: "2026-12-01",
    sourceRecordId: "fixture-oil-001",
    variant: "Extra Virgin",
    packageSize: "500 ml",
    recommendationStatus: "profile_matched_pick",
    verificationMessage: "Check the current label.",
    allergenInformation: [
      { statement: "Check cross-contact information", source: "synthetic catalog" },
    ],
  };

  const before = clone(record);
  const result = await verifiedGroceryCatalog(
    "synthetic", "olive oil", lookup([record])
  );

  const alternative = result.alternatives[0];

  expect(alternative.catalogProduct).toMatchObject({
    productKey: alternative.productKey,
    name: record.name,
    brand: record.brand,
    barcode: record.barcode,
    ingredients: record.ingredients,
    serving: record.serving,
    catalogDate: record.catalogDate,
    source: record.source,
    sourceRecordId: record.sourceRecordId,
    variant: record.variant,
    packageSize: record.packageSize,
    nutrition: record.nutrition,
    allergenInformation: record.allergenInformation,
    evidenceStatus: "eligible",
    recommendationStatus: "review",
  });

  expect(alternative.catalogProduct).not.toHaveProperty("shoppingSelection");
  expect(record).toEqual(before);
});

test("failed catalog verification discards unsupported structured model evidence", async () => {
  const input = scan();

  input.betterAlternatives[0] = {
    ...input.betterAlternatives[0],
    productKey: "invented-product",
    catalogProduct: {
      productKey: "invented-product",
      recommendationStatus: "profile_matched_pick",
    } as any,
  };

  const result = await verifyDevelopmentScanResult(
    "synthetic", input, { userId: "synthetic" } as any,
    jest.fn(async () => { throw new Error("Catalog unavailable"); }) as any
  );

  expect(result.betterAlternatives).toEqual([]);
  expect(result.catalogBackedAlternatives).toBe(false);
  expect(result.verdictLevel).toBe("caution");
});


describe("shared shopping catalog verification", () => {
  const ingredient = {
    originalName: "olive oil",
    requirements: [],
  };

  const envelope = { userId: "synthetic" } as any;

  test("preserves original shopping query instead of generated product name", async () => {
    const find = lookup([product(true)]);
    const capture = jest.fn();

    await verifyDevelopmentScanResult(
      "synthetic",
      { ...scan(), analysisMethod: "by_name" },
      envelope, find, ingredient.originalName,
      undefined, ingredient, capture
    );

    expect(find).toHaveBeenCalledTimes(1);
    expect(find).toHaveBeenCalledWith("synthetic", ingredient);
    expect(capture).toHaveBeenCalledTimes(1);
    expect(capture.mock.calls[0][0].catalogMatches[0])
      .toEqual(product(true));
  });

  test("rejects a mismatched original shopping query", async () => {
    const find = lookup();

    await expect(verifiedGroceryCatalog(
      "synthetic", "vegetable oil", find,
      undefined, undefined, ingredient
    )).rejects.toThrow("Preserve the original shopping ingredient");

    expect(find).not.toHaveBeenCalled();
  });

  test("a conflicting original item does not veto independently verified alternatives", async () => {
    const capture = jest.fn();

    const result = await verifyDevelopmentScanResult(
      "synthetic",
      { ...scan(), productName: "Original Oil Blend", extractedIngredients: ["canola oil"], verdictLevel: "skip" },
      envelope, lookup([product(true)]),
      ingredient.originalName, undefined, ingredient, capture
    );

    expect(result.verdictLevel).toBe("skip");
    expect(result.gradeUnavailable).toBe(true);
    expect(capture).toHaveBeenCalledTimes(1);
    expect(result.betterAlternatives).toEqual(capture.mock.calls[0][0].alternatives);
    expect(result.betterAlternatives[0].category).toBe("Alpha Olive Oil");
  });

  test("missing profile prevents shopping evidence transfer", async () => {
    const capture = jest.fn();
    const find = lookup([product(true)]);

    await verifyDevelopmentScanResult(
      "synthetic", scan(), null, find,
      ingredient.originalName, undefined, ingredient, capture
    );

    expect(find).not.toHaveBeenCalled();
    expect(capture).not.toHaveBeenCalled();
  });

  test("catalog failure prevents shopping evidence transfer", async () => {
    const capture = jest.fn();
    const find = jest.fn(async () => {
      throw new Error("Synthetic catalog failure");
    }) as any;

    const result = await verifyDevelopmentScanResult(
      "synthetic", scan(), envelope, find,
      ingredient.originalName, undefined, ingredient, capture
    );

    expect(capture).not.toHaveBeenCalled();
    expect(result.betterAlternatives).toEqual([]);
  });

  test("AI fallback retains supported catalog evidence without a grade", async () => {
    const capture = jest.fn();
    const find = lookup([product(true)]);

    const result = await verifyDevelopmentScanResult(
      "synthetic",
      { ...scan(), fallbackUsed: true, analysisMethod: "by_name" },
      envelope, find, ingredient.originalName,
      undefined, ingredient, capture
    );

    expect(find).toHaveBeenCalledTimes(1);
    expect(capture).toHaveBeenCalledTimes(1);
    expect(result.gradeUnavailable).toBe(true);
    expect(result.catalogBackedAlternatives).toBe(true);
    expect(result.verdictLevel).toBe("caution");
  });
});


describe("Shopping failure outcome preservation", () => {
  const ingredient = {
    originalName: "olive oil",
    requirements: [],
  };
  const envelope = { userId: "synthetic" } as any;

  test("empty catalog results survive a conflict without granting clearance", async () => {
    const capture = jest.fn();
    const find = lookup([]);

    const result = await verifyDevelopmentScanResult(
      "synthetic",
      { ...scan(), verdictLevel: "skip", analysisMethod: "by_name" },
      envelope, find, ingredient.originalName,
      undefined, ingredient, capture
    );

    expect(find).toHaveBeenCalledTimes(1);
    expect(capture).toHaveBeenCalledTimes(1);
    expect(capture.mock.calls[0][0].catalogMatches).toEqual([]);
    expect(result.verdictLevel).toBe("skip");
    expect(result.gradeUnavailable).toBe(true);
    expect(result.betterAlternatives).toEqual([]);
    expect(result.catalogBackedAlternatives).toBe(false);
  });

  test("catalog profile failure propagates without transferring evidence", async () => {
    const capture = jest.fn();
    const find = jest.fn(async () => {
      const error = new Error("Synthetic profile unavailable");
      error.name = "ProductSubjectContextUnavailableError";
      throw error;
    }) as any;

    await expect(verifyDevelopmentScanResult(
      "synthetic", scan(), envelope, find,
      ingredient.originalName, undefined, ingredient, capture
    )).rejects.toMatchObject({
      name: "ProductSubjectContextUnavailableError",
    });

    expect(capture).not.toHaveBeenCalled();
  });

  test("explicit ingredient requirements reach final catalog verification unchanged", async () => {
    const request = {
      originalName: "olive oil",
      requirements: [
        { value: "cold pressed", origin: "explicit_request" as const },
      ],
    };
    const capture = jest.fn();
    const find = lookup([]);

    await verifyDevelopmentScanResult(
      "synthetic",
      { ...scan(), analysisMethod: "by_name" },
      envelope, find, request.originalName,
      undefined, request, capture
    );

    expect(find).toHaveBeenCalledTimes(1);
    expect(find).toHaveBeenCalledWith("synthetic", request);
    expect(capture).toHaveBeenCalledTimes(1);
  });
});
