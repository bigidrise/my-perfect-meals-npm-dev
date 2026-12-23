// Pure contract tests for Recipe Maker Food Governance two-choice advisory handling.
// Never connects to the shared application database.
jest.mock("../db", () => ({
  db: new Proxy({}, { get() { throw new Error("Database access forbidden in Recipe Maker advisory tests"); } }),
}));

import express from "express";
import request from "supertest";
import { readFileSync } from "fs";
import { join } from "path";

const mockOpenAICreate = jest.fn();

jest.mock("openai", () => ({
  __esModule: true,
  default: jest.fn().mockImplementation(() => ({
    chat: { completions: { create: mockOpenAICreate } },
  })),
}));

jest.mock("../middleware/requireAuth", () => ({
  requireAuth: (req: any, _res: any, next: any) => {
    req.authUser = { id: "user-keto-chef" };
    next();
  },
}));

jest.mock("../middleware/requireActiveAccess", () => ({
  requireActiveAccess: (_req: any, _res: any, next: any) => next(),
}));

jest.mock("../services/mealImageGenerator", () => ({
  generateMealImageUnified: jest.fn().mockResolvedValue(null),
}));

jest.mock("../services/imageLifecycle", () => ({
  processMealImageForSave: jest.fn().mockResolvedValue({ imageUrl: null }),
}));

import inspirationRouter from "../routes/inspiration";

function createApp() {
  const app = express();
  app.use(express.json());
  app.use("/api", inspirationRouter);
  return app;
}

describe("Recipe Maker Food Governance two-choice advisory flow", () => {
  const originalFetch = global.fetch;
  const originalApiKey = process.env.OPENAI_API_KEY;

  beforeEach(() => {
    process.env.OPENAI_API_KEY = "test-key";
    mockOpenAICreate.mockReset();
  });

  afterAll(() => {
    global.fetch = originalFetch;
    process.env.OPENAI_API_KEY = originalApiKey;
  });

  it("forwards HTTP 409 FOOD_GOVERNANCE_DECISION_REQUIRED intact for From Scratch, Photo, and Camera", async () => {
    for (const inputType of ["text", "upload", "camera"] as const) {
      mockOpenAICreate.mockReset();
      if (inputType !== "text") {
        // Vision extraction call
        mockOpenAICreate.mockResolvedValueOnce({
          choices: [{ message: { content: "Roasted garlic spaghetti with lean ground beef, crushed tomatoes, basil, olive oil, and Parmesan." } }],
        });
      }
      // Intent classification call
      mockOpenAICreate.mockResolvedValueOnce({
        choices: [{
          message: {
            content: JSON.stringify({
              dishName: "Roasted Garlic Spaghetti",
              foodCategory: "dinner",
              confidence: "high",
            }),
          },
        }],
      });

      const advisoryPayload = {
        success: false,
        status: "advisory",
        code: "FOOD_GOVERNANCE_DECISION_REQUIRED",
        message: "Your Nutrition Life Plan is currently set to keto, and spaghetti does not match that dietary preference.",
        suggestion: "Chef can create a keto-friendly alternative, or you may consciously continue with spaghetti.",
        reasonCode: "dietary_identity:keto",
        enforcementLevel: "advisory",
        overrideAllowed: true,
        requestedFood: "spaghetti",
        recommendedAlternative: "Create a keto-friendly version that preserves the character of the requested dish.",
      };

      global.fetch = jest.fn().mockResolvedValue({
        ok: false,
        status: 409,
        json: async () => advisoryPayload,
      }) as any;

      const app = createApp();
      const body = inputType === "text"
        ? {
            inputType: "text",
            content: "My signature roasted garlic spaghetti serves four people with spaghetti, lean ground beef, crushed tomatoes, roasted garlic, fresh basil, olive oil and Parmesan.",
            servings: 4,
            healthMode: "balanced",
            proteinPriority: "standard",
            prepStyle: "any",
          }
        : {
            inputType,
            imageBase64: "data:image/jpeg;base64,ZmFrZQ==",
            content: "",
            servings: 4,
            healthMode: "balanced",
            proteinPriority: "standard",
            prepStyle: "any",
          };

      const res = await request(app).post("/api/inspiration/capture").send(body);

      expect(res.status).toBe(409);
      expect(res.body.code).toBe("FOOD_GOVERNANCE_DECISION_REQUIRED");
      expect(res.body.reasonCode).toBe("dietary_identity:keto");
      expect(res.body.overrideAllowed).toBe(true);
      expect(res.body.requestedFood).toBe("spaghetti");
      expect(res.body.advisoryAction).toBe("craving_creator");
      expect(res.body.advisoryInput).toContain("Roasted Garlic Spaghetti");
      expect(res.body.resolvedTargetMealType).toBe("dinner");
      expect(res.body.resolvedGenerationMode).toBe("meal");
    }
  });

  it("retries directly with governanceDecision=accept_alternative without re-running Vision or intent", async () => {
    const mockFetch = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        meals: [{
          name: "Keto Roasted Garlic Zucchini-Noodle Bolognese",
          description: "Slow-simmered roasted garlic tomato sauce over zucchini noodles with lean beef and Parmesan.",
          ingredients: [{ name: "zucchini", quantity: "2", unit: "medium" }],
          instructions: ["Roast garlic separately and slow-simmer crushed tomatoes."],
          calories: 420,
          protein: 34,
          carbs: 11,
          fat: 26,
        }],
      }),
    });
    global.fetch = mockFetch as any;

    const app = createApp();
    const res = await request(app).post("/api/inspiration/capture").send({
      inputType: "text",
      content: "Original roasted garlic spaghetti",
      servings: 4,
      healthMode: "healthier",
      proteinPriority: "high",
      prepStyle: "any",
      cuisineOverride: "Italian",
      governanceDecision: "accept_alternative",
      advisoryInput: "Roasted Garlic Spaghetti\nOriginal roasted garlic spaghetti\n[Recipe Maker culinary occasion: dinner.]",
      resolvedTargetMealType: "dinner",
      resolvedGenerationMode: "meal",
    });

    expect(res.status).toBe(200);
    expect(mockOpenAICreate).not.toHaveBeenCalled();
    expect(mockFetch).toHaveBeenCalledTimes(1);
    const forwardedBody = JSON.parse(mockFetch.mock.calls[0][1].body);
    expect(forwardedBody.governanceDecision).toBe("accept_alternative");
    expect(forwardedBody.cravingInput).toContain("Roasted Garlic Spaghetti");
    expect(forwardedBody.servings).toBe(4);
    expect(forwardedBody.strictMode).toBe(true);
    expect(forwardedBody.cultureOverride).toBe("Italian");
  });

  it("retries directly with a single-use governanceOverrideToken bound to the exact canonical advisoryInput", async () => {
    const mockFetch = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        meals: [{
          name: "Signature Roasted Garlic Spaghetti",
          description: "Classic spaghetti with roasted garlic and slow-simmered tomato sauce.",
          ingredients: [{ name: "spaghetti", quantity: "3", unit: "oz" }],
          instructions: ["Roast garlic separately and slow-simmer tomato sauce."],
          calories: 560,
          protein: 32,
          carbs: 62,
          fat: 18,
        }],
      }),
    });
    global.fetch = mockFetch as any;

    const canonicalInput = "Roasted Garlic Spaghetti\nMy signature roasted garlic spaghetti\n[Recipe Maker culinary occasion: dinner.]";
    const app = createApp();
    const res = await request(app).post("/api/inspiration/capture").send({
      inputType: "upload",
      imageBase64: "data:image/jpeg;base64,ZmFrZQ==",
      content: "",
      servings: 4,
      governanceOverrideToken: "one-time-token-abc",
      advisoryInput: canonicalInput,
      resolvedTargetMealType: "dinner",
      resolvedGenerationMode: "meal",
    });

    expect(res.status).toBe(200);
    expect(mockOpenAICreate).not.toHaveBeenCalled();
    const forwardedBody = JSON.parse(mockFetch.mock.calls[0][1].body);
    expect(forwardedBody.governanceOverrideToken).toBe("one-time-token-abc");
    expect(forwardedBody.cravingInput).toBe(canonicalInput);
  });

  it("still blocks non-advisory hard safety/allergy rejections through recipeMakerFailure", async () => {
    mockOpenAICreate.mockResolvedValueOnce({
      choices: [{
        message: {
          content: JSON.stringify({
            dishName: "Shrimp Scampi",
            foodCategory: "dinner",
            confidence: "high",
          }),
        },
      }],
    });

    global.fetch = jest.fn().mockResolvedValue({
      ok: false,
      status: 400,
      json: async () => ({
        success: false,
        safetyBlocked: true,
        reasonCode: "allergy:shellfish",
        error: "Shellfish is blocked by your allergy profile.",
      }),
    }) as any;

    const app = createApp();
    const res = await request(app).post("/api/inspiration/capture").send({
      inputType: "text",
      content: "Shrimp scampi pasta",
      servings: 2,
    });

    expect(res.status).toBe(400);
    expect(res.body.code).not.toBe("FOOD_GOVERNANCE_DECISION_REQUIRED");
    expect(res.body.reasonCode).toBe("allergy:shellfish");
    expect(res.body.error).toContain("allergy");
  });

  it("InspirationCaptureModal reuses the shared SafetyGuardBanner and /api/food-governance/acknowledge endpoint", () => {
    const modalSource = readFileSync(
      join(process.cwd(), "client/src/components/InspirationCaptureModal.tsx"),
      "utf8",
    );
    expect(modalSource).toContain('from "@/components/SafetyGuardBanner"');
    expect(modalSource).toContain("FOOD_GOVERNANCE_DECISION_REQUIRED");
    expect(modalSource).toContain("/api/food-governance/acknowledge");
    expect(modalSource).toContain('governanceDecision: "accept_alternative"');
    expect(modalSource).toContain("governanceOverrideToken");
  });
});
