/**
 * Real SQL in a disposable PostgreSQL cluster (private socket, synthetic
 * accounts, removed afterwards). No application or shared database is used.
 */
import express from "express";
import request from "supertest";
import { disposablePostgres } from "./helpers/disposablePostgres";

const mockTarget: { host?: string } = {};
jest.mock("../db", () => {
  const { Pool } = require("pg");
  const { drizzle } = require("drizzle-orm/node-postgres");
  const pool = new Pool({ host: mockTarget.host, port: 55439, database: "postgres", user: "pilot_test", max: 2 });
  return { db: drizzle(pool, { schema: require("../../shared/schema") }), pool };
});
jest.mock("../middleware/requireAuth", () => ({ requireAuth: (req: any, res: any, next: any) => {
  if (!req.headers["x-actor"]) return res.status(401).json({ error: "Authentication required" });
  req.authUser = { id: String(req.headers["x-actor"]), preferredLanguage: "en" }; next();
} }));
jest.mock("../utils/getAuthUserId", () => ({ getAuthUserId: (req: any) => req.authUser.id }));

describe("shopping writes are limited to the signed-in owner", () => {
  const app = express().use(express.json());
  let cluster: Awaited<ReturnType<typeof disposablePostgres>>, pool: any, id: string;
  const row = async () => (await pool.query("SELECT * FROM shopping_list_items WHERE id=$1", [id])).rows[0];
  const as = (actor: string, method: "get" | "patch" | "delete" | "post", path: string) =>
    request(app)[method](path).set("x-actor", actor);

  beforeAll(async () => {
    cluster = await disposablePostgres();
    mockTarget.host = (cluster.client as any).host;
    ({ pool } = require("../db"));
    app.use("/api", require("../routes/shoppingList").default);
    app.use("/api/shopping-list-v2", require("../routes/shoppingListV2").shoppingRouter);
    app.use("/api/meal-plan", require("../routes/mealPlan").default);
    await pool.query(`CREATE TABLE meal_plans (id varchar PRIMARY KEY, user_id varchar NOT NULL, name text NOT NULL,
      week_of timestamp NOT NULL DEFAULT now(), plan_type text NOT NULL DEFAULT 'standard', meals jsonb,
      total_calories int, total_protein int, total_carbs int, total_fat int,
      is_active boolean DEFAULT false, created_at timestamp DEFAULT now())`);
    await pool.query(`CREATE TABLE shopping_list_items (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id varchar NOT NULL, name text NOT NULL,
      product_key text, ingredient_metadata jsonb, quantity text NOT NULL, unit text, category text,
      scope_type text NOT NULL, scope_key text NOT NULL, source_builder text,
      checked boolean DEFAULT false, created_at timestamp NOT NULL DEFAULT now())`);
    await pool.query(`CREATE TABLE shopping_list_sources (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id varchar NOT NULL, item_id uuid NOT NULL,
      meal_id text NOT NULL, meal_name text NOT NULL, generator text, day text, slot text,
      qty text, unit text, added_at timestamptz NOT NULL DEFAULT now())`);
  }, 60000);
  afterAll(async () => { await pool?.end(); await cluster?.close(); });
  beforeEach(async () => {
    await pool.query("TRUNCATE shopping_list_items, shopping_list_sources");
    const inserted = await as("synthetic-owner", "post", "/api/shopping-list")
      .send({ items: [{ name: "rice", quantity: 2, unit: "cup" }], userId: "synthetic-other" }).expect(200);
    expect(inserted.body.added).toBe(1);
    id = (await pool.query("SELECT id FROM shopping_list_items")).rows[0].id;
    expect((await row()).user_id).toBe("synthetic-owner");
  });

  test("another account cannot read, edit or delete the row", async () => {
    const before = await row();
    expect((await as("synthetic-other", "get", "/api/shopping-list-v2/").expect(200)).body.items).toEqual([]);
    expect((await as("synthetic-other", "get", "/api/shopping-list?scopeType=adhoc&scopeKey=inbox").expect(200)).body.items).toEqual([]);
    await as("synthetic-other", "patch", `/api/shopping-list-v2/${id}`).send({ quantity: "9" }).expect(404);
    await as("synthetic-other", "patch", `/api/shopping-list/${id}`).send({ checked: true }).expect(404);
    await as("synthetic-other", "delete", `/api/shopping-list-v2/${id}`).expect(404);
    await as("synthetic-other", "delete", `/api/shopping-list/${id}`).expect(200);
    await as("synthetic-other", "delete", "/api/shopping-list-v2/").expect(200);
    await as("synthetic-other", "delete", "/api/shopping-list").expect(200);
    await request(app).patch(`/api/shopping-list-v2/${id}`).send({ checked: true }).expect(401);
    expect(await row()).toEqual(before);
  });

  test.each(["userId", "user_id", "id", "scopeType", "scopeKey", "sourceBuilder", "productKey", "createdAt", "sources"])(
    "the owner cannot change %s, and the whole edit is rejected", async field => {
      const before = await row();
      await as("synthetic-owner", "patch", `/api/shopping-list-v2/${id}`)
        .send({ checked: true, [field]: "synthetic-other" }).expect(400);
      expect(await row()).toEqual(before);
    });

  test.each([0, -1, "0", "-3", "abc", "Infinity", "NaN", "1/0", "", null, "2 to 3", 1e12])(
    "quantity %p is rejected without a write", async quantity => {
      const before = await row();
      await as("synthetic-owner", "patch", `/api/shopping-list-v2/${id}`).send({ quantity }).expect(400);
      expect(await row()).toEqual(before);
    });

  test("legitimate edits still work", async () => {
    await as("synthetic-owner", "patch", `/api/shopping-list-v2/${id}`)
      .send({ quantity: "1/2", unit: "lb", checked: true, category: "Pantry" }).expect(200);
    expect(await row()).toMatchObject({ quantity: "0.5", unit: "lb", checked: true, category: "Pantry", user_id: "synthetic-owner" });
    await as("synthetic-owner", "patch", `/api/shopping-list-v2/${id}`).send({ name: "brown rice" }).expect(200);
    expect((await row()).name).toBe("brown rice");
    await as("synthetic-owner", "delete", `/api/shopping-list-v2/${id}`).expect(200);
    expect(await row()).toBeUndefined();
  });

  test("the Production list's edits persist when the server runs outside Development", async () => {
    expect(process.env.NODE_ENV).not.toBe("development");
    await pool.query("UPDATE shopping_list_items SET quantity='to taste', ingredient_metadata=NULL WHERE id=$1", [id]);
    for (const body of [{ name: "wild rice" }, { quantity: "3", unit: "lb" }, { category: "Pantry" }, { checked: true }]) {
      await as("synthetic-owner", "patch", `/api/shopping-list-v2/${id}`).send(body).expect(200);
    }
    const reloaded = (await as("synthetic-owner", "get", "/api/shopping-list-v2/").expect(200)).body.items[0];
    expect(reloaded).toMatchObject({ name: "wild rice", quantity: "3", unit: "lb", category: "Pantry", checked: true });
  });

  test("adding a meal plan keeps measured and unclear amounts, for its owner only", async () => {
    await pool.query("INSERT INTO meal_plans(id,user_id,name,meals) VALUES('plan-1','synthetic-owner','Plan',$1)", [{
      monday: { dinner: { id: "meal-1", name: "Soup", ingredients: [
        { name: "carrots", quantity: "1/2", unit: "lb" }, { name: "thyme", quantity: "to taste" }] } },
    }]);
    await pool.query("TRUNCATE shopping_list_items");
    await as("synthetic-other", "post", "/api/meal-plan/plan-1/add-to-shopping-list").expect(404);
    await as("synthetic-owner", "post", "/api/meal-plan/plan-1/add-to-shopping-list").expect(201);
    expect((await pool.query("SELECT user_id,name,quantity,unit FROM shopping_list_items ORDER BY name")).rows).toEqual([
      { user_id: "synthetic-owner", name: "carrots", quantity: "0.5", unit: "lb" },
      { user_id: "synthetic-owner", name: "thyme", quantity: "to taste", unit: "" },
    ]);
  });
});
