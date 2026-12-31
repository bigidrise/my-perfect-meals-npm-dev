import express from "express";
import { resolveMealShareOrigin } from "../services/mealShareOrigin";
import http from "node:http";

const originalEnv = process.env;

beforeEach(() => {
  process.env = {
    ...originalEnv,
    NODE_ENV: "development",
    REPLIT_DEV_DOMAIN: "abc.replit.dev",
    REPLIT_DEPLOYMENT: undefined,
  };
  delete process.env.REPLIT_DEPLOYMENT;
});

afterEach(() => {
  process.env = originalEnv;
});

const inserted: any[] = [];
let selectedRows: any[] = [];
const chain = () => ({ from: () => ({ where: () => ({ limit: async () => selectedRows }) }) });
jest.mock("../db", () => ({ db: { select: () => chain(), insert: () => ({ values: async (v: any) => { inserted.push(v); } }) } }));
jest.mock("../middleware/requireAuth", () => ({ requireAuth: (req: any, _res: any, next: any) => { req.authUser = { id: "u1" }; next(); } }));
jest.mock("../services/affiliateAccessAuthorization", () => ({ authorizeAffiliateCommercialAction: jest.fn() }));
jest.mock("../services/imageLifecycle", () => ({ processMealImageForSave: jest.fn() }));

test("a site-relative photo and decimal calories still produce a working link", async () => {
  selectedRows = [];
  inserted.length = 0;
  const router = (await import("../routes/mealSharesRouter")).default;
  const app = express(); app.use(express.json()); app.use(router);
  const server: http.Server = await new Promise(done => { const s = app.listen(0, () => done(s)); });
  const response = await fetch(`http://127.0.0.1:${(server.address() as any).port}/share`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: "https://abc.replit.dev" },
    body: JSON.stringify({
      mealName: "Soup",
      mealImage: "/public-objects/soup.jpg",
      calories: 412.6,
      protein: null,
      recipeDetails: {
        version: 1,
        servings: 2,
        ingredients: ["8 oz chicken", "2 cups broccoli"],
        instructions: ["Cook thoroughly.", "Serve warm."],
        starchyCarbs: 0,
        fibrousCarbs: 12,
        userId: "must-not-be-public",
        medicalConditions: ["private"],
      },
    }),
  });
  const body: any = await response.json();
  selectedRows = inserted;

  const publicResponse = await fetch(
    `http://127.0.0.1:${(server.address() as any).port}/${body.shareToken}`
  );
  const publicMeal = await publicResponse.json();

  // Previously created links contain no recipe details.
  selectedRows = [{ ...inserted[0], recipeDetails: null }];
  const legacyResponse = await fetch(
    `http://127.0.0.1:${(server.address() as any).port}/${body.shareToken}`
  );
  const legacyMeal = await legacyResponse.json();

  server.close();

  expect(publicResponse.status).toBe(200);
  expect(publicMeal.recipeDetails).toEqual({
    version: 1,
    servings: 2,
    ingredients: ["8 oz chicken", "2 cups broccoli"],
    instructions: ["Cook thoroughly.", "Serve warm."],
    starchyCarbs: 0,
    fibrousCarbs: 12,
  });

  expect(publicMeal).not.toHaveProperty("userId");
  expect(publicMeal.recipeDetails).not.toHaveProperty("medicalConditions");
  expect(legacyResponse.status).toBe(200);
  expect(legacyMeal.recipeDetails).toBeNull();
  expect(response.status).toBe(200);
  expect(body.shareUrl).toMatch(/^https:\/\/abc\.replit\.dev\/m\//);
  expect(inserted[0]).toMatchObject({ calories: 413, mealImage: "/public-objects/soup.jpg", protein: null });
});


describe("trusted meal sharing origins", () => {
  it("uses the Development workspace instead of an internal address", () => {
    expect(resolveMealShareOrigin({
      NODE_ENV: "development",
      REPLIT_DEV_DOMAIN: "abc.replit.dev",
      NEXT_PUBLIC_APP_URL: "http://0.0.0.0:5000",
    })).toBe("https://abc.replit.dev");
  });

  it("preserves the preview workspace even with production shell settings", () => {
    expect(resolveMealShareOrigin({
      NODE_ENV: "production",
      REPLIT_DEV_DOMAIN: "abc.replit.dev",
      NEXT_PUBLIC_APP_URL: "http://0.0.0.0:5000",
    })).toBe("https://abc.replit.dev");
  });

  it("keeps deployed Production links out of Development", () => {
    expect(resolveMealShareOrigin({
      NODE_ENV: "production",
      REPLIT_DEPLOYMENT: "1",
      REPLIT_DEV_DOMAIN: "abc.replit.dev",
      NEXT_PUBLIC_APP_URL: "http://0.0.0.0:5000",
    })).toBe("https://app.myperfectmeals.ai");
  });

  it("preserves the approved configured Production domain", () => {
    expect(resolveMealShareOrigin({
      NODE_ENV: "production",
      NEXT_PUBLIC_APP_URL: "https://app.myperfectmeals.com",
    })).toBe("https://app.myperfectmeals.com");
  });

  it("does not send Development users to Production when no workspace URL exists", () => {
    expect(resolveMealShareOrigin({
      NODE_ENV: "development",
      NEXT_PUBLIC_APP_URL: "http://0.0.0.0:5000",
    })).toBeNull();
  });

  it("rejects an untrusted configured origin", () => {
    expect(resolveMealShareOrigin({
      NODE_ENV: "production",
      NEXT_PUBLIC_APP_URL: "https://untrusted.example",
    })).toBe("https://app.myperfectmeals.ai");
  });
});
