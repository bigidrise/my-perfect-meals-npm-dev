jest.mock("../db", () => ({ db: new Proxy({}, { get() { throw new Error("Database forbidden"); } }) }));
jest.mock("../utils/openaiSafe", () => ({ openai: {}, chatJson: jest.fn() }));
jest.mock("../services/protocolEnvelope", () => ({
  ...jest.requireActual("../services/protocolEnvelope"),
  loadUserProtocolEnvelope: jest.fn(),
  scanGeneratedOutput: jest.fn(() => ({ passed: true })),
}));
jest.mock("../services/groceryChoiceMemory", () => ({
  ...jest.requireActual("../services/groceryChoiceMemory"), developmentGroceryChoiceStore: jest.fn(async () => null),
}));
jest.mock("../services/productDiscovery/catalogShoppingOptionsDevelopment", () => ({ catalogShoppingOptionsDevelopment: jest.fn() }));
import { buildGuestEnvelope, loadUserProtocolEnvelope, scanGeneratedOutput } from "../services/protocolEnvelope";
import { analyzeProductByName, type IngredientScanResult } from "../services/ingredientScanService";
import { chatJson } from "../utils/openaiSafe";
import { catalogShoppingOptionsDevelopment } from "../services/productDiscovery/catalogShoppingOptionsDevelopment";
import { verifyDevelopmentScanResult, nutritionalEvidenceFingerprint, verifiedGroceryCatalog } from "../services/productDiscovery/developmentGroceryVerification";
import { educationalScanCards, assertAuthorizedProductContext } from "../services/productDiscovery/productScanAssessment";
import { productGuidanceOrigins } from "../services/productDiscovery/productPriorityAttribution";
import { resolveProductNutritionalPriorities } from "../services/productDiscovery/productNutritionalPriorities";
import { buildProductNutritionalBenefits } from "../services/productDiscovery/productNutritionalBenefits";
import { normalizeProductEvidence, type SourceProductRecord } from "../services/productDiscovery/productEvidenceAdapters";
import type { ProductSubjectSnapshot } from "../services/productDiscovery/subjectAuthority";
import { PRODUCT_NUTRITION_GUIDANCE_PROMPT } from "../services/productNutritionGuidancePrompt";

const envelope = { ...buildGuestEnvelope(), userId: "synthetic-phase-h", goalType: "maintain" as const,
  resolvedProtocolIds: ["cardiac"], conditionGuidanceBlocks: ["CARDIAC PROTOCOL:\nReduce sodium."] };
const product = {
  name: "Tomato Sauce", brand: "Example", productKey: "source-exact", source: "USDA FoodData Central",
  ingredients: "Tomatoes, olive oil", sourceRecordId: "source-record",
  nutrition: ["Energy: 40 kcal per 100g", "Carbohydrates: 8 g per 100g", "Protein: 4 g per 100g", "Sodium: 100 mg per 100g"]
    .map(statement => ({ statement, source: "USDA" })),
  serving: "100 g", shoppingDisplay: "label_review", evidenceStatus: "needs_verification",
  shoppingReference: { product: { selectionKind: "unverified_shopping_reference" } },
  needsProfileReview: true, policyUnresolved: true,
};
const result = (extra: Partial<IngredientScanResult> = {}): IngredientScanResult => ({
  alignmentGrade: "A", gradeUnavailable: false, overallSummary: "Supplied sodium evidence supports your nutrition guidance.",
  verdict: "Compare the sodium for your next meal.", verdictLevel: "caution",
  productName: "Example Tomato Sauce", analysisMethod: "by_name", extractedIngredients: [],
  scoreCards: { kids: { verdict: "neutral", reason: "Children's portions differ." },
    adults: { verdict: "thumbsUp", reason: "The supplied sodium value supports meal planning." },
    diet: { verdict: "neutral", reason: "Review ingredients against your dietary requirements." },
    fitnessGoal: { verdict: "neutral", reason: "Consider portions for maintenance." } },
  outcomeCards: [], analysisProfile: [], betterAlternatives: [], ingredientDecoder: [],
  ingredientConsiderations: [], mayNotAlignWith: [], betterFor: [], householdNotes: [], educationalFooter: "",
  highRiskFindings: [], ocrConfidenceLow: false, fallbackUsed: false, isFrontLabel: false,
  productNameMissing: false, profileFactorsUsed: [], whatMattersMost: [], ...extra,
});
const previousEnvironment = process.env.NODE_ENV;
beforeAll(() => { process.env.NODE_ENV = "development"; });
afterAll(() => { process.env.NODE_ENV = previousEnvironment; });
beforeEach(() => {
  jest.clearAllMocks();
  (loadUserProtocolEnvelope as jest.Mock).mockResolvedValue(envelope);
  (scanGeneratedOutput as jest.Mock).mockReturnValue({ passed: true });
  (catalogShoppingOptionsDevelopment as jest.Mock).mockResolvedValue({ catalogMatches: [product], catalogSearchAvailable: true });
  (chatJson as jest.Mock).mockResolvedValue(result());
});
test.each(["A", "B", "C", "D"] as const)("supported %s assessment is independent of unknown compatibility", async grade => {
  const response = await verifyDevelopmentScanResult(envelope.userId, result({
    alignmentGrade: grade, nutritionEvidenceProductKey: product.productKey,
    nutritionEvidenceFingerprint: nutritionalEvidenceFingerprint(product as any),
  }), envelope);
  expect(response.gradeUnavailable).toBe(false);
  expect(response.alignmentGrade).toBe(grade);
  expect(response.verdictLevel).toBe("caution");
  expect(response.scoreCards.adults.reason).toBe("The supplied sodium value supports meal planning.");
});
test("existing generation uses exact evidence, preserves A under processing uncertainty, and adds no inference stage", async () => {
  const response = await analyzeProductByName("Example Tomato Sauce", envelope.userId, { memoryStore: null });
  expect(chatJson).toHaveBeenCalledTimes(1);
  expect(response.alignmentGrade).toBe("A");
  expect(response.gradeUnavailable).toBe(false);
  expect(response.gradeReason).toMatch(/Supplied sodium/);
  expect(response.verdictLevel).toBe("caution");
  expect((chatJson as jest.Mock).mock.calls[0][0].user).toContain("EXACT CATALOG EVIDENCE");
});
test.each(["", "A+", "unsupported"])("invalid grade %s cannot become a visible default B", async alignmentGrade => {
  (chatJson as jest.Mock).mockResolvedValue({ ...result(), alignmentGrade });
  const response = await analyzeProductByName("Example Tomato Sauce", envelope.userId, { memoryStore: null });
  expect(response.gradeUnavailable).toBe(true);
});
test("a category remains useful without a grade or four repeated unknowns", async () => {
  const response = await verifyDevelopmentScanResult(envelope.userId, result({
    categoryGuidance: true, gradeUnavailable: true, productName: "tomato sauce",
  }), envelope);
  expect(response.gradeUnavailable).toBe(true);
  expect(response.verdict).toMatch(/category guidance/i);
  expect(new Set(Object.values(response.scoreCards).map(card => card.reason)).size).toBe(4);
  expect(response.overallSummary).toContain("Supplied sodium");
});
test("known hard conflicts remain skip, suppress the grade and retain a negative diet assessment", async () => {
  (scanGeneratedOutput as jest.Mock).mockReturnValue({ passed: false });
  const response = await verifyDevelopmentScanResult(envelope.userId, result(), envelope);
  expect(response.verdictLevel).toBe("skip");
  expect(response.gradeUnavailable).toBe(true);
  expect(response.scoreCards.diet.verdict).toBe("thumbsDown");
});
test("blanket child safety and genuinely missing evidence produce distinct neutral educational cards", () => {
  const r = result();
  r.scoreCards.kids = { verdict: "thumbsUp", reason: "Safe for all children." };
  r.scoreCards.adults = { verdict: "neutral", reason: "" };
  const cards = educationalScanCards(r, envelope, false);
  expect(cards.kids.verdict).toBe("neutral");
  expect(cards.kids.reason).toMatch(/children/);
  expect(cards.adults.reason).not.toBe(cards.kids.reason);
  expect(cards.fitnessGoal.reason).toContain("maintenance");
});
test("named protocol attribution requires both a matching block header and resolved identity", () => {
  expect(productGuidanceOrigins("CARDIAC PROTOCOL:\nReduce sodium.", envelope)[0]?.id).toBe("cardiac");
  expect(productGuidanceOrigins("GENERAL:\nCompare cardiac and renal guidance.", envelope)).toEqual([]);
  expect(productGuidanceOrigins("HORMONE OPTIMIZATION:\nIncrease protein.", envelope)).toEqual([]);
  expect(() => assertAuthorizedProductContext({ verdict: "Supports your hormone optimization." }, envelope)).toThrow();
  expect(() => assertAuthorizedProductContext({ verdict: "Supports your cardiac protocol." }, envelope)).not.toThrow();
});
test.each(["Increase healthy fats.", "Prioritize healthy fats.", "Increase unsaturated fats."])(
  "fat composition is not total-fat quantity: %s", guidance => {
    const p = resolveProductNutritionalPriorities({ status: "resolved", dietaryIdentity: [], shoppingGuidance: [guidance] } as any);
    expect(p.map(x => x.nutrient)).not.toContain("fat");
  });
test("explicit authorized total-fat goals remain available and provider attribution wins", () => {
  const sources = [
    { authority: "general", guidance: "Reduce total fat.", origins: [{ kind: "goal", id: "general", label: "General" }] },
    { authority: "provider", guidance: "Increase total fat.", origins: [{ kind: "professional", id: "provider", label: "Authorized professional guidance" }] },
  ];
  expect(resolveProductNutritionalPriorities({ status: "resolved", dietaryIdentity: [], shoppingPrioritySources: sources } as any))
    .toEqual([expect.objectContaining({ nutrient: "fat", direction: "higher",
      origins: [{ kind: "professional", id: "provider", label: "Authorized professional guidance" }] })]);
});
test("comparison evidence survives with its exact personalized origin and details include late protein facts", async () => {
  const source = (id: string, sodium: number): SourceProductRecord => ({
    source: "usda_branded", sourceRecordId: id, name: "Pasta sauce", brand: id, variant: "Pasta sauce",
    barcode: id === "a" ? "000000000001" : "000000000002",
    market: "United States", exactVariantMatch: true, observedAt: null,
    identityObservedAt: new Date().toISOString(), retrievedAt: new Date().toISOString(),
    facts: [{ kind: "ingredients", originalStatement: "Tomatoes", completeness: "unknown" },
      { kind: "nutrition", target: "sodium_mg_per_100g", originalStatement: `Sodium ${sodium} mg per 100g`,
        completeness: "unknown", nutritionMeasurement: { value: sodium, unit: "mg", basis: "per_100g" } }],
  });
  const subject = { status: "resolved", fingerprint: "synthetic", dietaryIdentity: [], shoppingPrioritySources: [{
    authority: "clinical", guidance: "Reduce sodium.", origins: [{ kind: "protocol", id: "cardiac", label: "Cardiac protocol" }],
  }] } as unknown as ProductSubjectSnapshot;
  const [benefit] = buildProductNutritionalBenefits(normalizeProductEvidence(source("a", 100)),
    [normalizeProductEvidence(source("b", 300))], subject, "pasta sauce");
  expect(benefit.comparison).toMatchObject({ value: 100, referenceValue: 300, basis: "per_100g" });
  expect(benefit.priority.origins?.[0].id).toBe("cardiac");
  const catalog = await verifiedGroceryCatalog(envelope.userId, "tomato sauce");
  expect(catalog.alternatives[0].whyBetter.join(" ")).toContain("Protein: 4 g");
  expect(PRODUCT_NUTRITION_GUIDANCE_PROMPT).toContain("never blanket safety");
});

test("diabetes attribution requires an active diabetes identity", () => {
  const diabetic = { ...envelope, hasDiabetes: true };
  expect(productGuidanceOrigins("DIABETES SUPPORT:\nReduce added sugar.", diabetic))
    .toEqual([{ kind: "protocol", id: "diabetes", label: "Diabetes Support" }]);
  expect(productGuidanceOrigins("DIABETES SUPPORT:\nReduce added sugar.", envelope))
    .toEqual([]);
});

test("active cardiac attribution retains its exact registered label", () => {
  expect(productGuidanceOrigins("CARDIAC PROTOCOL:\nReduce sodium.", envelope))
    .toEqual([{ kind: "protocol", id: "cardiac", label: "Cardiac protocol" }]);
});

test("unknown active protocol identities cannot inherit diabetes attribution", () => {
  const unknown = { ...envelope, resolvedProtocolIds: ["future-protocol"] };
  expect(productGuidanceOrigins("FUTURE PROTOCOL:\nIncrease fiber.", unknown))
    .toEqual([]);
});

test("multiple active protocols retain their individual attribution", () => {
  const combined = { ...envelope, hasDiabetes: true };
  expect(productGuidanceOrigins("CARDIAC PROTOCOL:\nReduce sodium.", combined))
    .toEqual([{ kind: "protocol", id: "cardiac", label: "Cardiac protocol" }]);
  expect(productGuidanceOrigins("DIABETES SUPPORT:\nReduce added sugar.", combined))
    .toEqual([{ kind: "protocol", id: "diabetes", label: "Diabetes Support" }]);
});

test("a recognized active protocol with a missing label never defaults to diabetes", () => {
  const { PRODUCT_PROTOCOL_LABELS } = require("../services/productDiscovery/productAnalysisContext");
  const original = PRODUCT_PROTOCOL_LABELS.cardiac;
  try {
    delete PRODUCT_PROTOCOL_LABELS.cardiac;
    expect(productGuidanceOrigins("CARDIAC PROTOCOL:\nReduce sodium.", envelope))
      .toEqual([]);
  } finally {
    PRODUCT_PROTOCOL_LABELS.cardiac = original;
  }
});
