/**
 * Real SQL in a disposable PostgreSQL cluster (private socket, synthetic
 * accounts). No application or shared database is used.
 */
import express from "express";
import request from "supertest";
import { disposablePostgres } from "./helpers/disposablePostgres";

jest.mock("uuid", () => ({ v4: () => require("node:crypto").randomUUID() }));
const mockTarget: { host?: string } = {};
jest.mock("../db", () => {
  const { Pool } = require("pg");
  const { drizzle } = require("drizzle-orm/node-postgres");
  const pool = new Pool({ host: mockTarget.host, port: 55439, database: "postgres", user: "pilot_test", max: 2 });
  return { db: drizzle(pool, { schema: require("../../shared/schema") }), pool };
});
jest.mock("../services/authTokenService", () => ({
  findUserByValidAuthToken: async (token: string) =>
    token === "synthetic-review-token" ? { id: "00000000-0000-0000-0000-000000000001" } : null,
}));
jest.mock("../services/nutritionDayService", () => ({ getUserTimezoneStrict: async () => "America/Chicago" }));
jest.mock("../middleware/requireAuth", () => ({ requireAuth: (req: any, res: any, next: any) => {
  if (!req.session?.userId) return res.status(401).json({ error: "Authentication required" });
  req.authUser = { id: req.session.userId }; next();
} }));

const REVIEW = "00000000-0000-0000-0000-000000000001";
const WEEK = "2026-12-21";
const spoof = { "x-apple-review-user": REVIEW };
const paths = [`/api/weekly-board?week=${WEEK}`, `/api/week-board/${WEEK}`, "/api/week-boards/current-week"];

describe("weekly boards need a real sign-in", () => {
  let cluster: Awaited<ReturnType<typeof disposablePostgres>>, pool: any;
  const app = express().use(express.json()).use((req: any, _res, next) => {
    // Stands in for the server-side session cookie; not a request header in production.
    req.session = { userId: req.headers["x-test-session"] }; next();
  });
  const count = async () => (await pool.query("SELECT count(*)::int AS n FROM week_boards")).rows[0].n;
  const marker = async (owner: string) => (await pool.query(
    "SELECT board_json->>'id' AS id FROM week_boards WHERE user_id=$1 AND week_start_iso=$2", [owner, WEEK])).rows[0]?.id;

  beforeAll(async () => {
    cluster = await disposablePostgres();
    mockTarget.host = (cluster.client as any).host;
    ({ pool } = require("../db"));
    require("../routes/weekBoard").default(app);
    await pool.query(`CREATE TABLE week_boards (user_id varchar NOT NULL, week_start_iso varchar NOT NULL,
      builder_type varchar NOT NULL DEFAULT '', board_json jsonb NOT NULL,
      created_at timestamp NOT NULL DEFAULT now(), updated_at timestamp NOT NULL DEFAULT now(),
      PRIMARY KEY (user_id, week_start_iso, builder_type))`);
  }, 60000);
  afterAll(async () => { await pool?.end(); await cluster?.close(); });
  beforeEach(async () => { await pool.query("TRUNCATE week_boards"); });

  test.each(paths)("no sign-in and a spoofed header are refused and create nothing: %s", async path => {
    await request(app).get(path).expect(401);
    await request(app).get(path).set(spoof).expect(401);
    await request(app).get(path).set(spoof).set("x-auth-token", "wrong").expect(401);
    expect(await count()).toBe(0);
  });

  test("a spoofed header cannot write a board", async () => {
    await request(app).put(`/api/weekly-board?week=${WEEK}`).set(spoof).send({ week: {} }).expect(401);
    expect(await count()).toBe(0);
  });

  test("the review account reads its own board by session or token", async () => {
    await request(app).get(paths[0]).set("x-test-session", REVIEW).expect(200);
    await request(app).get(paths[1]).set("x-auth-token", "synthetic-review-token").expect(200);
    expect(await count()).toBe(1);
    expect(await marker(REVIEW)).toBeDefined();
  });

  test("a signed-in customer only ever reaches their own board, even with the header", async () => {
    await pool.query("INSERT INTO week_boards(user_id,week_start_iso,board_json) VALUES($1,$2,$3)",
      [REVIEW, WEEK, { id: "review-board", version: 1, lists: { breakfast: [], lunch: [], dinner: [], snacks: [] } }]);
    const response = await request(app).get(paths[0]).set("x-test-session", "synthetic-other").set(spoof).expect(200);
    expect(response.body.week.id).not.toBe("review-board");
    expect(await marker("synthetic-other")).toBeDefined();
    expect(await marker(REVIEW)).toBe("review-board");
  });
});
