import express from "express";
import request from "supertest";

const mockWrites: any[] = [];
let mockVoice: any = { items: [] };
jest.mock("openai", () => ({ __esModule: true, default: class {
  chat = { completions: { create: async () => ({ choices: [{ message: { content: JSON.stringify(mockVoice) } }] }) } };
} }));
let mockHeld: any = null;
const mockTx = {
  query: { shoppingListItems: { findMany: jest.fn(async () => mockHeld ? [mockHeld] : []) } },
  update: () => ({ set: (value: any) => ({ where: async () => { mockWrites.push(["update", value]); } }) }),
  insert: () => ({ values: (value: any) => {
    mockWrites.push(["insert", value]);
    const done: any = Promise.resolve([value]);
    done.returning = async () => [{ id: "row-new", ...value }];
    return done;
  } }),
};
const mockSources = jest.fn(async () => [] as any[]);
const mockDb = {
  query: { shoppingListSources: { findMany: mockSources } },
  transaction: jest.fn(async (work: any) => work(mockTx)),
  insert: mockTx.insert,
  delete: () => ({ where: async () => { mockWrites.push(["delete"]); } }),
};
jest.mock("../db", () => ({ db: mockDb, pool: {} }));
jest.mock("../middleware/requireAuth", () => ({ requireAuth: (req: any, _res: any, next: any) => {
  req.authUser = { id: "synthetic-shopper", preferredLanguage: req.headers["x-lang"] || "en" }; next();
} }));
jest.mock("../utils/getAuthUserId", () => ({ getAuthUserId: (req: any) => req.authUser.id }));
jest.mock("../routes/mealShoppingSelections", () => ({
  createMealShoppingSelectionsRouter: () => require("express").Router(),
  createShoppingClearHandler: () => (_req: any, _res: any, next: any) => next(),
}));

import listRouter from "../routes/shoppingList";
import { shoppingPreviewRouter, shoppingRouter } from "../routes/shoppingListV2";

const app = express().use(express.json());
app.use("/api", listRouter);
app.use("/api/shopping-list-v2", shoppingPreviewRouter);
app.use("/api/shopping-list-v2", shoppingRouter);
const meal = (ingredients: any[], mealId = "meal-1") => ({ mealId, mealName: "Supper", generator: "craving", day: "2026-12-24", ingredients });
beforeEach(() => { mockWrites.length = 0; mockHeld = null; mockSources.mockClear(); mockSources.mockResolvedValue([]); });
beforeAll(() => { expect(process.env.NODE_ENV).not.toBe("development"); });
const inserts = () => mockWrites.filter(w => w[0] === "insert").map(w => w[1]);

test("V2 commit saves real amounts, sources and ownership without renaming foods", async () => {
  const response = await request(app).post("/api/shopping-list-v2/commit").send({ userId: "someone-else", meals: [meal([
    { name: "chicken thighs", quantity: "1/2", unit: "lb" }, { name: "chicken broth", quantity: "3/4", unit: "cup" },
    { name: "cooked rice", quantity: 1, unit: "cup" }, { name: "rice", quantity: "0,5", unit: "cup" },
  ])] }).expect(200);
  expect(response.body.itemsAdded).toBe(4);
  const items = inserts().filter(row => row.quantity);
  expect(items.map(row => [row.name, row.quantity, row.unit, row.userId])).toEqual([
    ["chicken thighs", "0.5", "lb", "synthetic-shopper"], ["chicken broth", "0.75", "cup", "synthetic-shopper"],
    ["cooked rice", "1", "cup", "synthetic-shopper"], ["rice", "0.5", "cup", "synthetic-shopper"],
  ]);
  expect(inserts().filter(row => row.qty).every(row => row.mealId === "meal-1" && row.userId === "synthetic-shopper")).toBe(true);
});

test("V2 commit adds to an existing row once and skips meals already added", async () => {
  mockHeld = { id: "row-held", quantity: "1", unit: "cup" };
  await request(app).post("/api/shopping-list-v2/commit").send({ meals: [meal([{ name: "milk", quantity: "1/2", unit: "cup" }])] }).expect(200);
  expect(mockWrites[0]).toEqual(["update", { quantity: "1.5" }]);
  mockWrites.length = 0;
  mockSources.mockResolvedValue([{ mealId: "meal-1" }]);
  const again = await request(app).post("/api/shopping-list-v2/commit").send({ meals: [meal([{ name: "milk", quantity: 1, unit: "cup" }])] }).expect(200);
  expect(again.body.itemsAdded).toBe(0);
  expect(mockWrites).toEqual([]);
});

test.each([["en", /^Review ingredient/], ["es", /^Revisa los nombres/]])(
  "an invalid amount writes nothing (%s)", async (language, message) => {
    for (const path of ["commit", "preview"]) {
      const response = await request(app).post(`/api/shopping-list-v2/${path}`).set("x-lang", language)
        .set("accept-language", language)
        .send({ meals: [meal([{ name: "flour", quantity: 1, unit: "cup" }, { name: "salt", quantity: 0 }])] }).expect(400);
      expect(response.body.code).toBe("SHOPPING_QUANTITY_REVIEW");
      expect(response.body.message).toMatch(message);
    }
    expect(mockWrites).toEqual([]);
  });

test("V2 preview adds fractions as numbers", async () => {
  const response = await request(app).post("/api/shopping-list-v2/preview")
    .send({ meals: [meal([{ name: "milk", quantity: "1/2", unit: "cup" }]), meal([{ name: "milk", quantity: "¼", unit: "cup" }], "meal-2")] })
    .expect(200);
  expect(response.body).toEqual([expect.objectContaining({ name: "milk", quantity: .75, unit: "cup" })]);
});

test.each([0, -2, "abc", "Infinity", "1/0", "2 to 3"])("direct shopping API rejects %p with no partial write", async quantity => {
  await request(app).post("/api/shopping-list").send({ items: [{ name: "rice", quantity: 1 }, { name: "beans", quantity }] }).expect(400);
  expect(mockWrites).toEqual([]);
});

test("direct shopping API keeps fractions and manual entries", async () => {
  await request(app).post("/api/shopping-list").send({ items: [{ name: "beans", quantity: "1/2", unit: "lb" }, { name: "Soap" }] }).expect(200);
  expect(inserts()[0].map((row: any) => row.quantity)).toEqual(["0.5", "1"]);
});

test("V2 commit keeps unresolved amounts as written beside the measured ones", async () => {
  mockHeld = { id: "row-held", quantity: "to taste", unit: "" };
  const response = await request(app).post("/api/shopping-list-v2/commit").send({ meals: [meal([
    { name: "chicken", quantity: 1, unit: "lb" }, { name: "black pepper", quantity: "to taste" },
    { name: "milk", quantity: "2 to 3", unit: "cups" }, { name: "salt" },
  ])] }).expect(200);
  expect(response.body.itemsAdded).toBe(4);
  expect(inserts().filter(row => row.quantity !== undefined).map(row => [row.name, row.quantity])).toEqual([
    ["chicken", "1"], ["black pepper", "to taste"], ["milk", "2 to 3"], ["salt", ""],
  ]);
  expect(mockWrites.filter(w => w[0] === "update")).toEqual([]);
});

test("direct API stores review text only when the request says so", async () => {
  await request(app).post("/api/shopping-list").send({ items: [{ name: "pepper", quantity: "to taste" }] }).expect(400);
  for (const quantity of [0, -1, "0", "-2 cups", "1/0", "Infinity"]) {
    await request(app).post("/api/shopping-list").send({ items: [{ name: "pepper", quantity, quantityReview: true }] }).expect(400);
  }
  expect(mockWrites).toEqual([]);
  await request(app).post("/api/shopping-list").send({ items: [{ name: "pepper", quantity: "to taste", quantityReview: true }] }).expect(200);
  expect(inserts()[0][0].quantity).toBe("to taste");
});

test.each([
  ["an apple", { name: "Apple", quantity: 1, quantityText: "an" }, 1, ""],
  ["three apples", { name: "Apples", quantity: 3, quantityText: "three" }, 3, ""],
  ["six ounces of chicken breast", { name: "Chicken breast", quantity: 6, quantityText: "six ounces", unit: "oz" }, 6, "oz"],
  ["two pounds of ground beef", { name: "Ground beef", quantity: 2, quantityText: "two pounds", unit: "lb" }, 2, "lb"],
  ["dos libras de carne molida cocida", { name: "Carne molida cocida", quantity: 2, quantityText: "dos libras", unit: "lb" }, 2, "lb"],
  ["2 boxes of Kleenex", { name: "Kleenex", quantity: 2, quantityText: "2", unit: "box" }, 2, "box"],
])("voice keeps a stated amount: %s", async (transcript, heard, quantity, unit) => {
  process.env.OPENAI_API_KEY = "sk-test";
  mockVoice = { items: [heard] };
  const response = await request(app).post("/api/shopping-list-v2/parse-voice").send({ transcript }).expect(200);
  expect(response.body.items).toEqual([{ name: heard.name, quantity, unit }]);
  expect(mockWrites).toEqual([]);
});

test.each([
  ["chicken breast", { name: "Chicken breast", quantity: 1, unit: "" }, ""],
  ["chicken breast", { name: "Chicken breast", quantity: 1, quantityText: "one", unit: "lb" }, ""],
  ["a chicken breast", { name: "Chicken breast", quantity: 8, quantityText: "a", unit: "oz" }, "a"],
  ["some olive oil", { name: "Olive oil", quantity: 1, quantityText: "some" }, "some"],
  ["a little olive oil", { name: "Olive oil", quantity: 1, quantityText: "a little", unit: "tbsp" }, "a little"],
  ["two or three lemons", { name: "Lemons", quantity: null, quantityText: "two or three" }, "two or three"],
  ["eggs", { name: "Eggs", quantity: 0, unit: "" }, ""],
])("voice sends an unstated or unclear amount to review: %s", async (transcript, heard, words) => {
  process.env.OPENAI_API_KEY = "sk-test";
  mockVoice = { items: [heard, { name: " " }] };
  const response = await request(app).post("/api/shopping-list-v2/parse-voice").send({ transcript }).expect(200);
  expect(response.body.items).toEqual([{ name: heard.name, quantity: 0, unit: "", quantityReview: words }]);
  expect(mockWrites).toEqual([]);
});
