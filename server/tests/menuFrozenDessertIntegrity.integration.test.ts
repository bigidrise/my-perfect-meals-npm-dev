const mockCreate = jest.fn();
const capturedMessages: Array<Array<{ role: string; content: string }>> = [];
const mockScanGeneratedOutput = jest.fn();
const mockLoadGenerationProtocolEnvelope = jest.fn();

jest.mock("../db", () => {
  const chain: any = {
    from: jest.fn().mockReturnThis(),
    where: jest.fn().mockResolvedValue([{
      id: "patient", allergies: [], dietaryRestrictions: ["diabetic"],
      healthConditions: [], dislikedFoods: [], avoidedFoods: [],
    }]),
  };
  return { db: { select: jest.fn().mockReturnValue(chain) } };
});

jest.mock("openai", () => {
  const MockOpenAI = jest.fn().mockImplementation(() => ({
    chat: { completions: { create: mockCreate } },
  }));
  return { __esModule: true, default: MockOpenAI };
});

jest.mock("../services/mealImageGenerator", () => ({
  generateMealImageUnified: jest.fn().mockResolvedValue(null),
}));

jest.mock("../services/protocolEnvelope", () => ({
  loadUserProtocolEnvelope: jest.fn(),
  loadGenerationProtocolEnvelope: (...args: unknown[]) => mockLoadGenerationProtocolEnvelope(...args),
  enforceBeforeGenerate: jest.fn((envelope: any) => ({
    combined: [
      "HARD SAFETY: exclude peanuts and follow the supplied protocol.",
      envelope?.diabeticGuidance,
    ].filter(Boolean).join("\n"),
  })),
  scanGeneratedOutput: (...args: unknown[]) => mockScanGeneratedOutput(...args),
  filterMealsByProtocol: jest.fn().mockImplementation((meals: unknown[]) => meals),
  buildGuestEnvelope: jest.fn().mockReturnValue({
    dietaryIdentity: [],
    allergies: [],
    avoidances: [],
  }),
  deriveProcedureRules: jest.fn().mockReturnValue([]),
}));

jest.mock("../storage", () => ({ storage: {} }));

import "openai/shims/node";
import { declareSingleServing, generateMealUnified } from "../services/unifiedMealPipeline";

const ENVELOPE = {
  dietaryIdentity: [], allergies: [], avoidances: ["pork"], procedural: [],
  medicalHardLimits: [], medicalOptimization: ["cardiac"], specialty: null,
  dailyNutritionState: null, alphaGalContext: null,
} as any;
const MENU = ["My Perfect Menu selected concept. Preserve this dish and cuisine identity.",
  "Title: Strawberry Banana Frozen Dessert"].join("\n");
const dessert = (overrides: Record<string, unknown> = {}) => JSON.stringify({
  name: "Strawberry Banana Frozen Delight",
  description: "Frozen fruit blended until scoopable.",
  ingredients: [
    { name: "frozen banana", quantity: "1", unit: "cup slices" },
    { name: "frozen strawberries", quantity: "1", unit: "cup" },
  ],
  instructions: ["Blend the frozen fruit until smooth.", "Freeze for 30 minutes."],
  calories: 150, protein: 2, carbs: 10, starchyCarbs: 0, fibrousCarbs: 10, fat: 0,
  ...overrides,
});
const reply = (content: string) => ({ choices: [{ message: { content } }] });
const generate = (preferredLanguage = "en") => generateMealUnified({
  type: "snack-creator", mealType: "snack", dietType: "anti-inflammatory",
  input: "Strawberry Banana Frozen Dessert. Frozen banana and strawberries blended into a scoopable dessert.",
  generationContext: MENU, preferredLanguage, userId: "synthetic-cardiac", safetyAlreadyChecked: true,
  protocolEnvelope: ENVELOPE,
} as any);

beforeEach(() => {
  process.env.OPENAI_API_KEY = "sk-test";
  mockCreate.mockReset();
  mockScanGeneratedOutput.mockReturnValue({ passed: true });
  mockLoadGenerationProtocolEnvelope.mockResolvedValue(ENVELOPE);
});

describe("My Perfect Menu frozen dessert becomes a meal", () => {
  it("keeps the picked title, counts fruit carbs from USDA and preserves a real zero or near-zero fat", async () => {
    mockCreate.mockResolvedValue(reply(dessert()));
    const result: any = await generate();
    expect(result.success).toBe(true);
    expect(mockCreate).toHaveBeenCalledTimes(1);
    expect(result.meal.name).toBe("Strawberry Banana Frozen Dessert");
    // 150 g banana and 149 g strawberries: the model's 10 g is replaced.
    expect(result.meal.carbs).toBe(48);
    expect(result.meal.fibrousCarbs).toBe(48);
    expect(result.meal.fat).toBe(1);
    expect(result.meal.protein).toBe(2);
  });
  it("does not replace a stated zero with a placeholder", async () => {
    mockCreate.mockResolvedValue(reply(dessert({
      ingredients: [{ name: "lemon ice base", quantity: "1", unit: "cup" }],
      calories: 40, protein: 0, carbs: 10, fibrousCarbs: 10, fat: 0,
    })));
    const result: any = await generate();
    expect(result.success).toBe(true);
    expect([result.meal.fat, result.meal.protein]).toEqual([0, 0]);
  });
  it("fails honestly, without a template, when a value stays missing", async () => {
    mockCreate.mockResolvedValue(reply(dessert({
      ingredients: [{ name: "lemon ice base", quantity: "1", unit: "cup" }], fat: undefined,
    })));
    const result: any = await generate("es");
    expect(result).toMatchObject({ success: false, failureReason: "nutrition_plausibility" });
    expect(result.meal).toBeUndefined();
    expect(result.error).toContain("No se agregó ninguna comida");
  });
});

describe("serving basis", () => {
  it("declares one serving for a one-serving snack and nothing for a larger yield", () => {
    const meal = () => ({ success: true, source: "ai", meals: [{ name: "x" }] }) as any;
    expect(declareSingleServing(meal(), { type: "snack-creator" }).meals![0]).toMatchObject({ servings: 1, nutritionBasis: "per-serving" });
    expect((declareSingleServing(meal(), { type: "create-with-chef", servings: 4 }).meals![0] as any).servings).toBeUndefined();
  });
});
