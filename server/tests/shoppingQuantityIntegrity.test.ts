import express from "express";
import request from "supertest";

const mockWrites: any[] = [];
let mockHeld: any = null;
const mockTx = {
  query: { shoppingListItems: { findFirst: jest.fn(async () => mockHeld) } },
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
  mockHeld = { id: "row-held", quantity: "1" };
  await request(app).post("/api/shopping-list-v2/commit").send({ meals: [meal([{ name: "milk", quantity: "1/2", unit: "cup" }])] }).expect(200);
  expect(mockWrites[0]).toEqual(["update", { quantity: "1.5" }]);
  mockWrites.length = 0;
  mockSources.mockResolvedValue([{ mealId: "meal-1" }]);
  const again = await request(app).post("/api/shopping-list-v2/commit").send({ meals: [meal([{ name: "milk", quantity: 1, unit: "cup" }])] }).expect(200);
  expect(again.body.itemsAdded).toBe(0);
  expect(mockWrites).toEqual([]);
});

test.each([["en", /^Review ingredient/], ["es", /^Revisa los nombres/]])(
  "an unresolved amount writes nothing (%s)", async (language, message) => {
    for (const path of ["commit", "preview"]) {
      const response = await request(app).post(`/api/shopping-list-v2/${path}`).set("x-lang", language)
        .set("accept-language", language)
        .send({ meals: [meal([{ name: "flour", quantity: 1, unit: "cup" }, { name: "salt" }])] }).expect(400);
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
