import express from "express";
import request from "supertest";
import { emptyMyPerfectMenuPreferences } from "@shared/myPerfectMenu";
import { MENU_OCCASION_GUIDANCE } from "../services/myPerfectMenu/occasionSuitability";

const actorId = "00000000-0000-4000-8000-000000000001";
const body = { ideaType: "snack", snackType: "dessert" };
let mockAuthenticated = true;
let mockDb: any, mockPool: any, mockClient: any, mockPersisted: any;
const mockGenerate = jest.fn();
const mockHumanValidation = jest.fn();
const mockDietValidation = jest.fn();
const mockProtocolScan = jest.fn();
const mockResolveBuilder = jest.fn();
const mockResolveContext = jest.fn();
const mockComplete = jest.fn(), mockRelease = jest.fn(), mockAuth = jest.fn();
const mockClaim = jest.fn();
const mockContext = {
  status: "resolved", notices: [], authorization: { status: "authorized" },
  diet: { effective: ["vegan"] },
  flavor: { cuisine: { available: false, value: null } },
};

jest.mock("../db", () => ({
  get db() { return mockDb; }, get pool() { return mockPool; },
}));
jest.mock("../services/myPerfectMenu/developmentNoSave", () => ({
  ...jest.requireActual("../services/myPerfectMenu/developmentNoSave"),
  createDevelopmentDessertTestClaim: () => () => mockClaim(),
}));
jest.mock("../middleware/requireAuth", () => ({
  requireAuth: (req: any, res: any, next: any) => {
    mockAuth();
    if (!mockAuthenticated) return res.sendStatus(401);
    req.authUser = { id: actorId, role: "client" };
    next();
  },
}));
jest.mock("../utils/openaiSafe", () => ({ chatJson: (...args: any[]) => mockGenerate(...args) }));
jest.mock("../services/myPerfectMenu/builderResolver", () => ({
  resolveMyPerfectMenuBuilderForActor: (...args: any[]) => mockResolveBuilder(...args),
  MyPerfectMenuBuilderError: class extends Error {},
}));
jest.mock("../services/humanFoodContext/requestScope", () => ({
  createHumanFoodRequestScope: () => ({
    resolve: () => mockResolveContext(), executionState: {},
    completeAuthorization: mockComplete, releaseAuthorization: mockRelease,
  }),
}));
jest.mock("../services/humanFoodContext/adapters", () => ({
  buildCreatorHumanFoodPrompt: () => "Synthetic authoritative context",
}));
jest.mock("../services/humanFoodContext/validateHumanFoodResult", () => ({
  validateHumanFoodResult: (...args: any[]) => mockHumanValidation(...args),
}));
jest.mock("../services/guardrails/validators/dietaryRestrictionValidator", () => ({
  validateDietaryRestriction: (...args: any[]) => mockDietValidation(...args),
}));
jest.mock("../services/protocolEnvelope", () => ({
  loadUserProtocolEnvelope: async () => ({}),
  enforceBeforeGenerate: () => ({ combined: "Synthetic protocol authority" }),
  scanGeneratedOutput: (...args: any[]) => mockProtocolScan(...args),
}));
jest.mock("../services/glp1/resolveGLP1GlobalContext", () => ({
  resolveGLP1GlobalContext: async () => ({}),
  buildGLP1RecommendationBlock: () => "",
}));
jest.mock("../services/allergyGuardrails", () => ({ buildDietPromptBlock: () => "Synthetic diet" }));
jest.mock("../services/glucoseStateResolver", () => ({
  resolveUserGlucoseState: async () => ({ state: "NONE", activePreferences: [], preferencesConfigured: false }),
}));
jest.mock("../services/myPerfectMenu/performanceContext", () => ({
  resolveMyPerfectMenuPerformanceContext: jest.fn(),
}));
jest.mock("../services/myPerfectMenu/performanceAuthorityToken", () => ({
  issuePerformanceAuthorityToken: jest.fn(),
}));

function candidate(format: string) {
  return {
    title: `Berry ${format}`, description: `A berry ${format}.`,
    primaryIngredients: ["strawberries", "coconut yogurt", "almonds"],
    primaryProtein: null, produceItems: ["strawberries"], cuisine: "American",
    dietaryEvidence: [], preparationMethod: "chilled", signature: `berry-${format}-chilled`,
    culinaryIdentity: {
      dishForm: format, preparationStyle: "chilled", texture: "creamy",
      temperature: "chilled", primaryProteinBase: null, majorStarchBase: null,
      flavorFamily: "berry", cuisineEvidence: "American", definingComponents: ["strawberries"],
    },
    foodIdentity: { foodRole: "dessert", polarity: "sweet", formatFamily: format, preparationStyle: "chilled" },
  };
}
const candidates = [candidate("cheesecake"), candidate("cookie"), candidate("pudding_custard")];

describe("My Perfect Menu Development and Production parity", () => {
  const originalMode = process.env.NODE_ENV;
  const originalDeployment = process.env.REPLIT_DEPLOYMENT;
  let app: express.Express;
  beforeEach(() => {
    jest.clearAllMocks();
    process.env.NODE_ENV = "development";
    delete process.env.REPLIT_DEPLOYMENT;
    mockClaim.mockImplementation(
      jest.requireActual("../services/myPerfectMenu/developmentNoSave").createDevelopmentDessertTestClaim(),
    );
    mockAuthenticated = true;
    mockPersisted = {
      preferences: emptyMyPerfectMenuPreferences(),
      meals: [{ id: "existing-meal" }], board: [{ id: "existing-board-item" }],
      clinicalProfile: { unchanged: true },
    };
    const chain: any = {
      from: () => chain, where: () => chain, limit: () => chain, for: () => chain,
      then: (resolve: any) => Promise.resolve([{
        id: actorId, firstName: "Synthetic", nickname: null, activeHouseholdProfileId: null,
        value: mockPersisted.preferences,
      }]).then(resolve),
    };
    mockDb = {
      select: jest.fn(() => chain), insert: jest.fn(), delete: jest.fn(),
      update: jest.fn(() => ({ set: (values: any) => ({ where: async () => {
        mockPersisted.preferences = values.myPerfectMenuPreferences;
      } }) })),
      transaction: jest.fn(async (fn: any) => fn(mockDb)),
    };
    mockClient = { query: jest.fn(async () => ({ rows: [] })), release: jest.fn() };
    mockPool = { query: jest.fn(), connect: jest.fn(async () => mockClient) };
    mockGenerate.mockReset().mockResolvedValue({ concepts: candidates });
    mockHumanValidation.mockReset().mockReturnValue({ violations: [] });
    mockDietValidation.mockReset().mockReturnValue({ isValid: true });
    mockProtocolScan.mockReset().mockReturnValue({ passed: true, violations: [] });
    mockResolveBuilder.mockReset().mockResolvedValue({
      key: "general_nutrition", namespace: "generalNutrition", route: "/general-nutrition-builder/build",
    });
    mockResolveContext.mockReset().mockResolvedValue(mockContext);
    mockComplete.mockReset().mockResolvedValue(undefined);
    mockRelease.mockReset().mockResolvedValue(undefined);
    jest.spyOn(console, "info").mockImplementation(() => {});
    jest.spyOn(console, "warn").mockImplementation(() => {});
    app = express();
    app.use(express.json());
    app.use("/api/my-perfect-menu", require("../routes/myPerfectMenu").default);
  });
  afterEach(() => {
    jest.restoreAllMocks();
    process.env.NODE_ENV = originalMode;
    if (originalDeployment === undefined) delete process.env.REPLIT_DEPLOYMENT;
    else process.env.REPLIT_DEPLOYMENT = originalDeployment;
  });

  const contexts: [string, any, string][] = [
    ["unrestricted", { diet: { effective: [] } }, "No restrictions"],
    ["dietary", { diet: { effective: ["vegan"] } }, "SYNTHETIC vegan rule"],
    ["allergy", { safety: { allergies: ["milk"] } }, "SYNTHETIC milk allergy rule"],
    ["clinical", { safety: { conditions: ["kidney"] } }, "SYNTHETIC physician renal rule"],
  ];

  async function run(mode: string, extra: any, rule: string, occasion: string, offered: any[]) {
    process.env.NODE_ENV = mode;
    mockPersisted.preferences = emptyMyPerfectMenuPreferences();
    mockGenerate.mockReset().mockResolvedValue({ concepts: offered });
    mockResolveContext.mockResolvedValue({ ...mockContext, ...extra });
    // A fresh result per call, as the real validator returns.
    mockHumanValidation.mockReset().mockImplementation(() => ({ violations: [] }));
    mockProtocolScan.mockReset().mockImplementation((...args: any[]) => {
      const passed = !JSON.stringify(args).includes("Blocked");
      return { passed, violations: passed ? [] : ["synthetic rule"] };
    });
    jest.spyOn(require("../services/humanFoodContext/adapters"), "buildCreatorHumanFoodPrompt").mockReturnValue(rule);
    // The extra AI second opinion is Development-only and out of scope here.
    jest.spyOn(require("../services/myPerfectMenu/occasionSuitability"), "validateMenuOccasionBatch")
      .mockImplementation(async (...args: any[]) => args[1].map(() => []));
    const response = await request(app).post("/api/my-perfect-menu/concepts").send({ ideaType: occasion });
    return {
      status: response.status,
      titles: response.body.concepts?.map((item: any) => item.title),
      system: mockGenerate.mock.calls[0][0].system as string,
      user: mockGenerate.mock.calls[0][0].user as string,
    };
  }

  const meal = (title: string, form: string) => {
    const { foodIdentity: _ignored, ...item } = candidate(form);
    return { ...item, title };
  };

  it.each(contexts)("sends the same %s request and returns the same verified ideas", async (_name, extra, rule) => {
    const offered = [meal("Berry Tart", "tart"), meal("Blocked Cream", "cream")];
    const development = await run("development", extra, rule, "lunch", offered);
    const production = await run("production", extra, rule, "lunch", offered);
    expect(production.system).toBe(development.system);
    expect(production.user).toBe(development.user);
    expect(production.system).toContain("RESPONSE CONTRACT");
    expect(production.user).toContain(MENU_OCCASION_GUIDANCE.lunch);
    expect(production.user).toContain(rule);
    expect(production.status).toBe(200);
    expect(production.titles).toEqual(["Berry Tart"]);
  });

  const generateLunch = () => {
    process.env.NODE_ENV = "production";
    return request(app).post("/api/my-perfect-menu/concepts").send({ ideaType: "lunch" });
  };

  it("reports an explicit empty list as no compatible idea, without asking the model to fill it", async () => {
    mockGenerate.mockReset().mockResolvedValue({ concepts: [] });
    const response = await generateLunch();
    expect(response.status).toBe(422);
    expect(response.body.code).toBe("CONCEPT_NO_COMPATIBLE_OPTION");
    expect(response.body.concepts).toBeUndefined();
    for (const [sent] of mockGenerate.mock.calls) {
      expect(sent.user).not.toContain("VALIDATION_REPAIR_FEEDBACK");
      expect(sent.user).not.toContain("schema fields");
      expect(sent.system).toContain("never pad the list");
    }
    expect(mockPersisted.preferences.categories.lunch).toBeUndefined();
  });

  it("never shows a prose-style Production reply as food", async () => {
    mockGenerate.mockReset().mockResolvedValue({ message: "I cannot help with that." });
    const response = await generateLunch();
    expect(response.status).toBe(422);
    expect(response.body.code).toBe("CONCEPT_TECHNICAL_COMPLETION_FAILED");
    expect(response.body.concepts).toBeUndefined();
  });

  it("recovers the observed metadata failure: two good ideas plus five incomplete ones", async () => {
    const incomplete = (title: string, form: string) => {
      const { primaryProtein, produceItems, signature, culinaryIdentity, dietaryEvidence, ...rest } = meal(title, form);
      return rest;
    };
    const { primaryIngredients, ...unrecoverable } = meal("Mystery Plate", "plate");
    mockProtocolScan.mockReset().mockReturnValue({ passed: true, violations: [] });
    mockGenerate.mockReset()
      .mockResolvedValueOnce({ concepts: [meal("Berry Tart", "tart"),
        { ...meal("Lentil Soup", "soup"), primaryIngredients: ["lentils", "carrot", "celery"] }, unrecoverable] })
      .mockResolvedValue({ concepts: [unrecoverable, unrecoverable, unrecoverable, unrecoverable] });
    const partial = await generateLunch();
    expect(partial.status).toBe(200);
    // Missing ingredients are never invented.
    expect(partial.body.concepts.map((item: any) => item.title).sort()).toEqual(["Berry Tart", "Lentil Soup"]);

    mockPersisted.preferences = emptyMyPerfectMenuPreferences();
    mockGenerate.mockReset().mockResolvedValue({
      concepts: [
        { ...incomplete("Lentil Soup", "soup"), primaryIngredients: ["lentils", "carrot", "celery"] },
        { ...incomplete("Rice Skillet", "skillet"), primaryIngredients: ["rice", "zucchini", "basil"] },
        { ...incomplete("Herb Flatbread", "flatbread"), primaryIngredients: ["wheat flour", "parsley", "olive oil"] },
      ],
    });
    const recovered = await generateLunch();
    expect(recovered.status).toBe(200);
    expect(recovered.body.concepts.length).toBeGreaterThanOrEqual(1);
    process.stdout.write(`RECOVERED ${recovered.body.concepts.length} calls ${mockGenerate.mock.calls.length}\n`);
  });

  it("keeps the snack identity check in Production for a completed meal payload", async () => {
    process.env.NODE_ENV = "production";
    await request(app).post("/api/my-perfect-menu/concepts").send(body).expect(200);
    const saved = mockPersisted.preferences.categories.snack[0];
    const response = await request(app).post("/api/my-perfect-menu/validate-selection").send({
      ...body, conceptId: saved.id,
      completedMeal: { name: "Grilled Chicken Plate", ingredients: ["chicken"] },
    });
    expect(response.status).toBe(422);
    expect(response.body.code).toBe("MY_PERFECT_MENU_SNACK_IDENTITY_CHANGED");
  });
});
