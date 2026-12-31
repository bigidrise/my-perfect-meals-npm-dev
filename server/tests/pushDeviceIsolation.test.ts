/**
 * Device ownership against a throwaway local PostgreSQL. The application
 * database is never opened.
 */
import express from "express";
import { drizzle } from "drizzle-orm/node-postgres";
import type { Server } from "node:http";
import { disposablePostgres } from "./helpers/disposablePostgres";

let mockDb: any;
jest.mock("../db", () => ({ db: new Proxy({}, { get: (_t, key) => mockDb[key].bind(mockDb) }) }));
jest.mock("../middleware/requireAuth", () => ({
  requireAuth: (req: any, res: any, next: any) => {
    const id = req.get("x-test-user");
    if (!id) return res.status(401).json({ error: "Authentication required" });
    req.authUser = { id };
    next();
  },
}));

let server: Server;
let base: string;
let pg: Awaited<ReturnType<typeof disposablePostgres>>;

beforeAll(async () => {
  pg = await disposablePostgres();
  mockDb = drizzle(pg.client);
  await pg.client.query("CREATE TABLE users (id varchar PRIMARY KEY, push_tokens jsonb DEFAULT '[]'::jsonb)");
  const app = express();
  app.use(express.json());
  app.use("/api/push", (await import("../routes/pushNotifications")).default);
  app.use("/api", (await import("../routes/notify")).default);
  app.use("/legacy", (await import("../routes/notify.register")).default);
  server = app.listen(0);
  base = `http://127.0.0.1:${(server.address() as any).port}`;
}, 90000);

afterAll(async () => {
  server?.close();
  await pg?.close();
});

beforeEach(async () => {
  await pg.client.query("TRUNCATE users");
  await pg.client.query("INSERT INTO users (id) VALUES ('a'), ('b')");
});

const shared = { endpoint: "https://push.invalid/shared", keys: { p256dh: "k", auth: "s" } };
const phone = { endpoint: "https://push.invalid/a-phone", keys: { p256dh: "k", auth: "s" } };
const post = (path: string, body: unknown, user?: string) => fetch(base + path, {
  method: "POST", headers: { "Content-Type": "application/json", ...(user ? { "x-test-user": user } : {}) },
  body: JSON.stringify(body),
});
const devices = async (id: string) => (await pg.client.query("SELECT push_tokens FROM users WHERE id=$1", [id]))
  .rows[0].push_tokens.map((t: any) => t.endpoint).sort();

it("moves a shared device to the account that enables notifications on it", async () => {
  await post("/api/push/subscribe", { subscription: phone }, "a");
  await post("/api/push/subscribe", { subscription: shared }, "a");
  await post("/api/push/subscribe", { subscription: shared }, "b");
  expect(await devices("a")).toEqual([phone.endpoint]);
  expect(await devices("b")).toEqual([shared.endpoint]);
});

it("releases only this device at logout, even without a session", async () => {
  await post("/api/push/subscribe", { subscription: phone }, "a");
  await post("/api/push/subscribe", { subscription: shared }, "a");
  expect((await post("/api/push/release", { endpoint: shared.endpoint })).status).toBe(200);
  expect(await devices("a")).toEqual([phone.endpoint]);
});

it("turning notifications off removes one device", async () => {
  await post("/api/push/subscribe", { subscription: phone }, "a");
  await post("/api/push/subscribe", { subscription: shared }, "a");
  await post("/api/push/unsubscribe", { endpoint: shared.endpoint }, "a");
  expect(await devices("a")).toEqual([phone.endpoint]);
});

it("confirms a device only for the account that already has it", async () => {
  await post("/api/push/subscribe", { subscription: shared }, "a");
  expect(await (await post("/api/push/verify", { endpoint: shared.endpoint }, "b")).json()).toEqual({ owned: false });
  expect(await devices("a")).toEqual([shared.endpoint]);
  await pg.client.query("UPDATE users SET push_tokens = $1 WHERE id='b'", [JSON.stringify([shared])]);
  expect(await (await post("/api/push/verify", { endpoint: shared.endpoint }, "b")).json()).toEqual({ owned: true });
  expect(await devices("a")).toEqual([]);
});

it.each(["/api/notify/register-push", "/legacy/notify/register-push"])("%s needs a session and ignores a supplied account", async path => {
  expect((await post(path, { userId: "a", subscription: shared })).status).toBe(401);
  expect(await devices("a")).toEqual([]);
  expect((await post(path, { userId: "a", subscription: shared }, "b")).status).toBe(200);
  expect(await devices("a")).toEqual([]);
  expect(await devices("b")).toEqual([shared.endpoint]);
});

it.each(["/api/push/subscribe", "/api/push/verify"])("%s rejects signed-out callers", async path => {
  expect((await post(path, { subscription: shared, endpoint: shared.endpoint })).status).toBe(401);
});
