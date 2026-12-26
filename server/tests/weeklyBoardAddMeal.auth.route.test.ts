/**
 * The add-meal endpoint is a write: authentication must happen before the
 * request can select or create a board, and board state is keyed by the
 * authenticated subject rather than a client supplied owner id.
 */
const auth = { user: null as { id: string } | null };
const boards = new Map<string, any>();

jest.mock("../middleware/requireAuth", () => ({
  requireAuth: (req: any, res: any, next: any) => {
    if (!auth.user) return res.status(401).json({ error: "Authentication required" });
    req.authUser = auth.user;
    next();
  },
}));

jest.mock("../data/weekBoardsRepo", () => ({
  resolveUserId: jest.fn(async () => auth.user!.id),
  getWeekBoard: jest.fn(async (userId: string, week: string, builder: string) =>
    boards.get(`${userId}:${week}:${builder}`) ?? null
  ),
  upsertWeekBoard: jest.fn(async (userId: string, week: string, board: any, builder: string) => {
    boards.set(`${userId}:${week}:${builder}`, board);
  }),
  AuthenticationRequiredError: class AuthenticationRequiredError extends Error {},
}));

jest.mock("../services/imageLifecycle", () => ({
  processMealImageForSave: jest.fn(async (imageUrl: string | null) => ({
    imageUrl,
    mediaAssetId: undefined,
    ingestionAttempted: false,
    imagePending: false,
  })),
}));
jest.mock("../services/mealImageAuthority", () => ({
  validateMealImageAuthority: jest.fn(async (url: string) => ({
    status: "available",
    canonicalUrl: url,
  })),
}));
jest.mock("../services/activityLog", () => ({ logActivityFireAndForget: jest.fn() }));
jest.mock("../services/pushNotify", () => ({ pushToCoachOfClient: jest.fn() }));
jest.mock("../services/canonicalWeeklyMealPlanning", () => ({
  rerollCanonicalWeeklyMeal: jest.fn(),
  regenerateCanonicalWeeklyDay: jest.fn(),
  WeeklyMealGenerationError: class WeeklyMealGenerationError extends Error {},
}));
jest.mock("../utils/carbClassifier", () => ({
  enforceCarbs: jest.fn((meal: any) => meal),
}));
jest.mock("../db", () => ({ db: { select: jest.fn() } }));
jest.mock("../db/schema/procare", () => ({ clientLinks: {} }));

jest.mock("../services/myPerfectMenu/builderResolver", () => ({
  ...jest.requireActual("../services/myPerfectMenu/builderResolver"),
  resolveMyPerfectMenuBuilderForActor: jest.fn(),
}));

jest.mock("../services/healthProtocols/effectiveClinicalProtocolStatus", () => ({
  resolveEffectiveClinicalProtocolStatus: jest.fn(),
}));

import { resolveMyPerfectMenuBuilderForActor } from "../services/myPerfectMenu/builderResolver";
import { resolveEffectiveClinicalProtocolStatus } from "../services/healthProtocols/effectiveClinicalProtocolStatus";
import { getWeekBoard, upsertWeekBoard } from "../data/weekBoardsRepo";

import express from "express";
import request from "supertest";
import { enforceCarbs } from "../utils/carbClassifier";

async function buildApp() {
  const app = express();
  app.use(express.json());
  const { default: weekBoardRoutes } = await import("../routes/weekBoard");
  weekBoardRoutes(app);
  return app;
}

const payload = {
  dateISO: "2026-02-18",
  slot: "dinner",
  meal: {
    id: "meal-source",
    name: "Test Dinner",
    imageUrl: "/public-objects/replit-objstore-test/meal-images/test-dinner.jpg",
    mediaAssetId: "11111111-1111-4111-8111-111111111111",
    nutrition: { calories: 500, protein: 30, carbs: 40, fat: 20 },
    ingredients: [],
  },
};

const builderMatrix = [
  ["general_nutrition", "generalNutrition"],
  ["diabetic", "diabetic"],
  ["glp1", "glp1"],
  ["anti_inflammatory", "antiInflammatory"],
  ["performance_competition", "performanceCompetition"],
] as const;

beforeEach(() => {
  auth.user = null;
  boards.clear();
  (resolveEffectiveClinicalProtocolStatus as jest.Mock).mockResolvedValue([]);
});

describe("weekly board add-meal authorization", () => {
  it.each([
    { starchyCarbs: 15, fibrousCarbs: 5, status: "validated" },
    { starchyCarbs: null, fibrousCarbs: null, status: "unresolved" },
    { starchyCarbs: 0, fibrousCarbs: 0, status: "validated" },
  ])("preserves Development Grocery Coach categories without keyword repair: %j", async split => {
    const previous = process.env.NODE_ENV;
    process.env.NODE_ENV = "development";
    try {
      auth.user = { id: "owner-a" };
      jest.mocked(enforceCarbs).mockClear();
      const meal = {
        ...payload.meal, sourceType: "grocery-coach", groceryCoachNutritionHandoff: true,
        servings: 1, recipeServings: 4, nutritionBasis: "per-serving",
        carbohydrateReview: { version: 1, status: split.status, reason: "fixture" },
        nutrition: { calories: 200, protein: 10, carbs: 20, fat: 5,
          starchyCarbs: split.starchyCarbs, fibrousCarbs: split.fibrousCarbs },
        starchyCarbs: split.starchyCarbs, fibrousCarbs: split.fibrousCarbs,
      };
      const res = await request(await buildApp()).post("/api/weekly-board/add-meal").send({ ...payload, meal });
      expect(res.status).toBe(200);
      expect(res.body.meal.nutrition).toEqual(meal.nutrition);
      expect(res.body.meal.carbohydrateReview).toEqual(meal.carbohydrateReview);
      expect(res.body.meal.recipeServings).toBe(4);
      expect(enforceCarbs).not.toHaveBeenCalled();
      const stored = [...boards.values()][0].days[payload.dateISO].dinner[0];
      expect(stored.nutrition).toEqual(meal.nutrition);
      expect(stored.carbohydrateReview).toEqual(meal.carbohydrateReview);
    } finally { process.env.NODE_ENV = previous; }
  });

  it("rejects unauthenticated writes before board access", async () => {
    const res = await request(await buildApp())
      .post("/api/weekly-board/add-meal")
      .send(payload);

    expect(res.status).toBe(401);
    expect(boards.size).toBe(0);
  });

  it("writes only to the authenticated owner's board", async () => {
    auth.user = { id: "owner-a" };
    const res = await request(await buildApp())
      .post("/api/weekly-board/add-meal")
      .send({ ...payload, userId: "owner-b" });

    expect(res.status).toBe(200);
    expect([...boards.keys()].every((key) => key.startsWith("owner-a:"))).toBe(true);
    expect([...boards.keys()].some((key) => key.startsWith("owner-b:"))).toBe(false);
    expect(res.body.meal.name).toBe("Test Dinner");
    expect(res.body.meal.imageUrl).toBe(payload.meal.imageUrl);
    expect(res.body.meal.mediaAssetId).toBe(payload.meal.mediaAssetId);
  });

  it("keeps board namespaces isolated between authenticated users", async () => {
    auth.user = { id: "owner-a" };
    await request(await buildApp()).post("/api/weekly-board/add-meal").send(payload);

    auth.user = { id: "owner-b" };
    await request(await buildApp()).post("/api/weekly-board/add-meal").send(payload);

    expect(boards.size).toBe(2);
    const ownerABoard = [...boards.entries()].find(([key]) => key.startsWith("owner-a:"))?.[1];
    const ownerBBoard = [...boards.entries()].find(([key]) => key.startsWith("owner-b:"))?.[1];
    expect(ownerABoard.days["2026-02-18"].dinner).toHaveLength(1);
    expect(ownerBBoard.days["2026-02-18"].dinner).toHaveLength(1);
  });

  it.each(builderMatrix)(
    "reads canonical Builder key %s from board namespace %s",
    async (builderKey, namespace) => {
      auth.user = { id: "owner-a" };
      const res = await request(await buildApp())
        .get("/api/weekly-board")
        .query({ week: "2026-02-16", mpmBuilderKey: builderKey });

      expect(res.status).toBe(200);
      expect(res.body.boardNamespace).toBe(namespace);
      expect([...boards.keys()]).toContain(`owner-a:2026-02-16:${namespace}`);
    },
  );

  it.each(builderMatrix)(
    "persists canonical Builder key %s into board namespace %s",
    async (builderKey, namespace) => {
      auth.user = { id: "owner-a" };
      const res = await request(await buildApp())
        .post("/api/weekly-board/add-meal")
        .send({ ...payload, mpmBuilderKey: builderKey });

      expect(res.status).toBe(200);
      expect(res.body.boardNamespace).toBe(namespace);
      expect([...boards.keys()]).toContain(`owner-a:2026-02-16:${namespace}`);
    },
  );

  it.each(["unknown_builder", "generalNutrition", "antiInflammatory"])(
    "rejects unsupported or storage-namespace mpmBuilderKey %s",
    async (mpmBuilderKey) => {
      auth.user = { id: "owner-a" };
      const read = await request(await buildApp())
        .get("/api/weekly-board")
        .query({ week: "2026-02-16", mpmBuilderKey });
      const write = await request(await buildApp())
        .post("/api/weekly-board/add-meal")
        .send({ ...payload, mpmBuilderKey });

      expect(read.status).toBe(400);
      expect(write.status).toBe(400);
      expect(boards.size).toBe(0);
    },
  );
});

describe("assigned-builder destination authority", () => {
  beforeEach(() => {
    auth.user = { id: "owner-a" };
    jest.clearAllMocks();
    jest.mocked(resolveEffectiveClinicalProtocolStatus).mockResolvedValue([]);
  });

  it.each([
    ["general_nutrition", "generalNutrition"],
    ["diabetic", "diabetic"],
    ["glp1", "glp1"],
    ["anti_inflammatory", "antiInflammatory"],
  ])("accepts assigned builder %s in namespace %s", async (key, namespace) => {
    jest.mocked(resolveMyPerfectMenuBuilderForActor).mockResolvedValue({
      key, namespace,
    } as any);

    const res = await request(await buildApp())
      .post("/api/weekly-board/add-meal")
      .send({
        ...payload,
        bt: namespace,
        destinationAuthority: "assigned-builder",
      });

    expect(res.status).toBe(200);
    expect(res.body.boardNamespace).toBe(namespace);
    expect(res.body.subjectId).toBe("owner-a");
    expect([...boards.keys()]).toEqual([
      `owner-a:2026-02-16:${namespace}`,
    ]);
  });

  it.each(["user", "beachBody", "performanceCompetition", "diabetic"])(
    "rejects incorrect destination %s before board access",
    async namespace => {
      jest.mocked(resolveMyPerfectMenuBuilderForActor).mockResolvedValue({
        key: "general_nutrition",
        namespace: "generalNutrition",
      } as any);

      const res = await request(await buildApp())
        .post("/api/weekly-board/add-meal")
        .send({
          ...payload,
          bt: namespace,
          destinationAuthority: "assigned-builder",
        });

      expect(res.status).toBe(409);
      expect(getWeekBoard).not.toHaveBeenCalled();
      expect(upsertWeekBoard).not.toHaveBeenCalled();
      expect(boards.size).toBe(0);
    }
  );

  it("rejects a stale destination after the assigned builder changes", async () => {
    jest.mocked(resolveMyPerfectMenuBuilderForActor).mockResolvedValue({
      key: "diabetic",
      namespace: "diabetic",
    } as any);

    const res = await request(await buildApp())
      .post("/api/weekly-board/add-meal")
      .send({
        ...payload,
        bt: "generalNutrition",
        destinationAuthority: "assigned-builder",
      });

    expect(res.status).toBe(409);
    expect(getWeekBoard).not.toHaveBeenCalled();
    expect(upsertWeekBoard).not.toHaveBeenCalled();
    expect(boards.size).toBe(0);
  });

  it("blocks clinical transfers when protocol authority is unavailable", async () => {
    jest.mocked(resolveMyPerfectMenuBuilderForActor).mockResolvedValue({
      key: "anti_inflammatory",
      namespace: "antiInflammatory",
    } as any);

    jest.mocked(resolveEffectiveClinicalProtocolStatus).mockResolvedValue(null);

    const res = await request(await buildApp())
      .post("/api/weekly-board/add-meal")
      .send({
        ...payload,
        bt: "antiInflammatory",
        destinationAuthority: "assigned-builder",
      });

    expect(res.status).toBe(503);
    expect(getWeekBoard).not.toHaveBeenCalled();
    expect(upsertWeekBoard).not.toHaveBeenCalled();
    expect(boards.size).toBe(0);
  });
});


describe("assigned household destination authority", () => {
  const profileId = "22222222-2222-4222-8222-222222222222";
  const { db } = jest.requireMock("../db");

  beforeEach(() => {
    auth.user = { id: "owner-a" };
    jest.clearAllMocks();
    db.select.mockReset();
  });

  function mockHousehold(activeId: string | null, ownerId: string | null) {
    const rows = [
      [{ activeHouseholdProfileId: activeId }],
      ownerId ? [{ id: profileId, ownerUserId: ownerId }] : [],
    ];

    db.select.mockImplementation(() => ({
      from: () => ({
        where: () => ({
          limit: async () => rows.shift() ?? [],
        }),
      }),
    }));
  }

  it("writes only to the active owned household General Nutrition board", async () => {
    mockHousehold(profileId, "owner-a");

    const res = await request(await buildApp())
      .post("/api/weekly-board/add-meal")
      .send({
        ...payload,
        householdProfileId: profileId,
        mpmBuilderKey: "general_nutrition",
        destinationAuthority: "assigned-builder",
      });

    expect(res.status).toBe(200);
    expect(res.body.subjectId).toBe(profileId);
    expect(res.body.boardNamespace).toBe(
      `household:${profileId}:generalNutrition`
    );
    expect([...boards.keys()]).toEqual([
      `owner-a:2026-02-16:household:${profileId}:generalNutrition`,
    ]);
  });

  it.each(["inactive", "foreign", "missing"])(
    "rejects %s household access before board storage",
    async scenario => {
      mockHousehold(
        scenario === "inactive" ? null : profileId,
        scenario === "missing" ? null :
          scenario === "foreign" ? "owner-b" : "owner-a"
      );

      const res = await request(await buildApp())
        .post("/api/weekly-board/add-meal")
        .send({
          ...payload,
          householdProfileId: profileId,
          mpmBuilderKey: "general_nutrition",
          destinationAuthority: "assigned-builder",
        });

      expect(res.status).toBe(404);
      expect(res.body.error).toBe("Weekly board not found");
      expect(getWeekBoard).not.toHaveBeenCalled();
      expect(upsertWeekBoard).not.toHaveBeenCalled();
      expect(boards.size).toBe(0);
    }
  );

  it("rejects an incorrect household builder", async () => {
    mockHousehold(profileId, "owner-a");

    const res = await request(await buildApp())
      .post("/api/weekly-board/add-meal")
      .send({
        ...payload,
        householdProfileId: profileId,
        mpmBuilderKey: "diabetic",
        destinationAuthority: "assigned-builder",
      });

    expect(res.status).toBe(409);
    expect(getWeekBoard).not.toHaveBeenCalled();
    expect(upsertWeekBoard).not.toHaveBeenCalled();
    expect(boards.size).toBe(0);
  });
});

describe("clinical destination namespace authority", () => {
  beforeEach(() => {
    auth.user = { id: "owner-a" };
    jest.clearAllMocks();

    jest.mocked(resolveMyPerfectMenuBuilderForActor)
      .mockResolvedValue({
        key: "anti_inflammatory",
        namespace: "antiInflammatory",
      } as any);
  });

  it.each([
    ["cardiac", "heartFailure"],
    ["renal", "kidneyDisease"],
    ["liver-disease", "liverDisease"],
    ["liver-support", "antiInflammatory:liverSupport"],
    ["oncology-support", "antiInflammatory:oncologySupport"],
  ])("enforces %s destination %s", async (protocol, namespace) => {
    jest.mocked(resolveEffectiveClinicalProtocolStatus)
      .mockResolvedValue([protocol]);

    const app = await buildApp();

    const rejected = await request(app)
      .post("/api/weekly-board/add-meal")
      .send({
        ...payload,
        bt: "antiInflammatory",
        destinationAuthority: "assigned-builder",
      });

    expect(rejected.status).toBe(409);
    expect(getWeekBoard).not.toHaveBeenCalled();
    expect(upsertWeekBoard).not.toHaveBeenCalled();
    expect(boards.size).toBe(0);

    const accepted = await request(app)
      .post("/api/weekly-board/add-meal")
      .send({
        ...payload,
        bt: namespace,
        destinationAuthority: "assigned-builder",
      });

    expect(accepted.status).toBe(200);
    expect(accepted.body.boardNamespace).toBe(namespace);
    expect([...boards.keys()]).toEqual([
      `owner-a:2026-02-16:${namespace}`,
    ]);
  });
});

describe("board nutrition round-trip integrity", () => {
  it.each([1, 2, 4, 6])(
    "preserves nutrition and recipe metadata for %i servings after retrieval",
    async recipeServings => {
      auth.user = { id: "owner-a" };
      const app = await buildApp();
      const meal = {
        ...payload.meal,
        id: "33333333-3333-4333-8333-333333333333",
        servings: 1,
        recipeServings,
        nutritionBasis: "per-serving",
        consumedServings: 1,
        nutrition: {
          calories: 400,
          protein: 35,
          carbs: 20,
          fat: 20,
          starchyCarbs: 0,
          fibrousCarbs: 20,
        },
        ingredients: [{
          name: "Chicken",
          quantity: recipeServings * 150,
          unit: "g",
          notes: "Cook thoroughly",
        }],
      };

      const added = await request(app)
        .post("/api/weekly-board/add-meal")
        .send({ ...payload, meal, bt: "generalNutrition" });

      expect(added.status).toBe(200);

      const retrieved = await request(app)
        .get("/api/weekly-board")
        .query({ week: "2026-02-16", bt: "generalNutrition" });

      expect(retrieved.status).toBe(200);
      const restored = retrieved.body.week.days[payload.dateISO].dinner[0];

      expect(restored).toMatchObject({
        servings: 1,
        recipeServings,
        nutritionBasis: "per-serving",
        consumedServings: 1,
        savedMealId: meal.id,
        nutrition: meal.nutrition,
      });

      expect(restored.ingredients[0]).toMatchObject({
        item: "Chicken",
        amount: String(recipeServings * 150),
        unit: "g",
        notes: "Cook thoroughly",
      });

      restored.title = "Edited Test Dinner";

      const resaved = await request(app)
        .put("/api/weekly-board")
        .query({ week: "2026-02-16", bt: "generalNutrition" })
        .send({ week: retrieved.body.week });

      expect(resaved.status).toBe(200);

      const reloaded = await request(app)
        .get("/api/weekly-board")
        .query({ week: "2026-02-16", bt: "generalNutrition" });

      expect(reloaded.status).toBe(200);

      const finalMeal =
        reloaded.body.week.days[payload.dateISO].dinner[0];

      expect(finalMeal).toMatchObject({
        title: "Edited Test Dinner",
        servings: 1,
        recipeServings,
        nutritionBasis: "per-serving",
        consumedServings: 1,
        savedMealId: meal.id,
        nutrition: meal.nutrition,
      });

      expect(finalMeal.ingredients).toEqual(restored.ingredients);

      const stored =
        boards.get("owner-a:2026-02-16:generalNutrition")
          .days[payload.dateISO].dinner[0];

      expect(stored.nutrition).toEqual(meal.nutrition);
      expect(stored.recipeServings).toBe(recipeServings);
      expect(stored.nutritionBasis).toBe("per-serving");
    }
  );
});

describe("legacy board nutrition compatibility", () => {
  it.each([
    ["carbohydrates", 40],
    ["carbs_g", 40],
  ])("preserves legacy %s nutrition fields", async (carbKey, carbs) => {
    auth.user = { id: "owner-a" };
    const app = await buildApp();

    const meal = {
      id: "legacy-meal",
      title: "Legacy Recipe",
      meal: { servings: 4 },
      nutrition: {
        calories: 1600,
        protein_g: 120,
        [carbKey]: carbs,
        fat_g: 40,
        starchyCarbs: null,
        fibrousCarbs: null,
      },
      ingredients: ["Chicken breast"],
      instructions: ["Cook thoroughly"],
    };

    const saved = await request(app)
      .put("/api/weekly-board")
      .query({ week: "2026-02-16", bt: "generalNutrition" })
      .send({
        week: {
          days: {
            [payload.dateISO]: { dinner: [meal] },
          },
        },
      });

    expect(saved.status).toBe(200);

    const retrieved = await request(app)
      .get("/api/weekly-board")
      .query({ week: "2026-02-16", bt: "generalNutrition" });

    expect(retrieved.status).toBe(200);

    const restored =
      retrieved.body.week.days[payload.dateISO].dinner[0];

    expect(restored.servings).toBe(4);
    expect(restored.meal.servings).toBe(4);

    expect(restored.nutrition).toMatchObject({
      calories: 1600,
      protein: 120,
      carbs: 40,
      fat: 40,
      starchyCarbs: null,
      fibrousCarbs: null,
    });

    expect(restored.ingredients[0].item).toBe("Chicken breast");
  });
});


describe.each(["development", "production"])(
  "Assigned transfer environment parity: %s",
  environment => {
    let previousEnvironment: string | undefined;

    beforeEach(() => {
      previousEnvironment = process.env.NODE_ENV;
      process.env.NODE_ENV = environment;
      auth.user = { id: "owner-a" };
      jest.clearAllMocks();

      jest.mocked(resolveMyPerfectMenuBuilderForActor)
        .mockResolvedValue({
          key: "general_nutrition",
          namespace: "generalNutrition",
        } as any);

      jest.mocked(resolveEffectiveClinicalProtocolStatus)
        .mockResolvedValue([]);
    });

    afterEach(() => {
      if (previousEnvironment === undefined) {
        delete process.env.NODE_ENV;
      } else {
        process.env.NODE_ENV = previousEnvironment;
      }
    });

    it.each([2, 4, 6])(
      "normalizes a %i-serving recipe exactly once",
      async recipeServings => {
        const app = await buildApp();

        const expected = {
          calories: 300,
          protein: 35.25,
          carbs: 20.5,
          fat: 8.25,
          starchyCarbs: 15,
          fibrousCarbs: 5.5,
        };

        const totals = Object.fromEntries(
          Object.entries(expected).map(
            ([key, value]) => [key, value * recipeServings]
          )
        );

        const raw = {
          ...payload.meal,
          servings: recipeServings,
          nutritionBasis: "recipe-total",
          nutrition: totals,
        };

        const destination = {
          ...payload,
          bt: "generalNutrition",
          destinationAuthority: "assigned-builder",
        };

        const added = await request(app)
          .post("/api/weekly-board/add-meal")
          .send({ ...destination, meal: raw });

        expect(added.status).toBe(200);

        const canonical = {
          servings: 1,
          recipeServings,
          consumedServings: 1,
          nutritionBasis: "per-serving",
          nutrition: expected,
        };

        expect(added.body.meal).toMatchObject(canonical);

        const repeated = await request(app)
          .post("/api/weekly-board/add-meal")
          .send({
            ...destination,
            meal: added.body.meal,
          });

        expect(repeated.status).toBe(200);
        expect(repeated.body.meal).toMatchObject(canonical);

        const retrieved = await request(app)
          .get("/api/weekly-board")
          .query({
            week: "2026-02-16",
            bt: "generalNutrition",
          });

        expect(retrieved.status).toBe(200);

        expect(
          retrieved.body.week.days[payload.dateISO].dinner[0]
        ).toMatchObject(canonical);

        expect(enforceCarbs).not.toHaveBeenCalled();
      }
    );

    it("preserves unknown Grocery Coach nutrition", async () => {
      const nutrition = {
        calories: null,
        protein: 35,
        carbs: 20,
        fat: 8,
        starchyCarbs: null,
        fibrousCarbs: null,
      };

      const meal = {
        ...payload.meal,
        sourceType: "grocery-coach",
        groceryCoachNutritionHandoff: true,
        servings: 1,
        recipeServings: 4,
        consumedServings: 1,
        nutritionBasis: "per-serving",
        nutrition,
        carbohydrateReview: {
          version: 1,
          status: "unresolved",
          reason: "fixture",
        },
      };

      const res = await request(await buildApp())
        .post("/api/weekly-board/add-meal")
        .send({
          ...payload,
          bt: "generalNutrition",
          destinationAuthority: "assigned-builder",
          meal,
        });

      expect(res.status).toBe(200);
      expect(res.body.meal.nutrition).toEqual(nutrition);
      expect(res.body.meal.carbohydrateReview)
        .toEqual(meal.carbohydrateReview);

      const stored = [...boards.values()][0]
        .days[payload.dateISO].dinner[0];

      expect(stored.nutrition).toEqual(nutrition);
      expect(enforceCarbs).not.toHaveBeenCalled();
    });

    it("rejects contradictory carbohydrates without writing", async () => {
      const res = await request(await buildApp())
        .post("/api/weekly-board/add-meal")
        .send({
          ...payload,
          bt: "generalNutrition",
          destinationAuthority: "assigned-builder",
          meal: {
            ...payload.meal,
            servings: 1,
            nutritionBasis: "per-serving",
            nutrition: {
              calories: 300,
              protein: 35,
              carbs: 20,
              fat: 8,
              starchyCarbs: 15,
              fibrousCarbs: 10,
            },
          },
        });

      expect(res.status).toBe(400);
      expect(upsertWeekBoard).not.toHaveBeenCalled();
      expect(enforceCarbs).not.toHaveBeenCalled();
      expect(boards.size).toBe(0);
    });
  }
);

describe("Menu meals land on the Builder's clinical board", () => {
  it("saves and reads a cardiac user's Anti-Inflammatory Menu meal on the Heart Failure board", async () => {
    auth.user = { id: "cardiac-user" };
    (resolveEffectiveClinicalProtocolStatus as jest.Mock).mockResolvedValue(["cardiac"]);
    const app = await buildApp();
    const added = await request(app).post("/api/weekly-board/add-meal")
      .send({ ...payload, mpmBuilderKey: "anti_inflammatory" });
    expect(added.status).toBe(200);
    expect(added.body.boardNamespace).toBe("heartFailure");
    expect([...boards.keys()].filter((key) => key.startsWith("cardiac-user:")))
      .toEqual([expect.stringMatching(/:heartFailure$/)]);
  });
  it("refuses to guess a board when clinical support cannot be verified", async () => {
    auth.user = { id: "unverified-user" };
    (resolveEffectiveClinicalProtocolStatus as jest.Mock).mockResolvedValue(null);
    const app = await buildApp();
    const added = await request(app).post("/api/weekly-board/add-meal")
      .send({ ...payload, mpmBuilderKey: "anti_inflammatory" });
    expect(added.status).toBe(503);
    expect([...boards.keys()].some((key) => key.startsWith("unverified-user:"))).toBe(false);
  });
});
