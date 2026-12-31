/**
 * Ownership, verification, consent, test-tool and webhook rules, against a
 * throwaway local PostgreSQL with a mocked SMS provider. No text is sent and
 * the application database is never opened.
 */
import express from "express";
import { is, SQL } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { getTableConfig, PgDialect } from "drizzle-orm/pg-core";
import type { Server } from "node:http";
import { readFileSync } from "node:fs";
import twilio from "twilio";
import { adherenceEvents, mealSchedule, notificationJobs, users } from "../../shared/schema";
import { userSmsSettings, smsLog, mealReminder } from "../db/schema/sms";
import { disposablePostgres } from "./helpers/disposablePostgres";

let mockDb: any;
const mockCreate = jest.fn(async (_message: { from: string; to: string; body: string }) => ({ sid: "synthetic" }));
jest.mock("twilio", () => {
  const real = jest.requireActual("twilio");
  const fake: any = () => ({ messages: { create: mockCreate } });
  fake.validateRequest = real.validateRequest;
  fake.getExpectedTwilioSignature = real.getExpectedTwilioSignature;
  return { __esModule: true, default: fake };
});
jest.mock("web-push", () => ({ __esModule: true, default: { setVapidDetails: jest.fn(), sendNotification: jest.fn().mockResolvedValue({}) } }));
jest.mock("bullmq", () => ({ Queue: class {}, Worker: class {} }));
jest.mock("../db", () => ({ db: new Proxy({}, { get: (_t, key) => mockDb[key].bind(mockDb) }) }));
jest.mock("../middleware/requireAuth", () => ({
  requireAuth: (req: any, res: any, next: any) => {
    const id = req.get("x-test-user");
    if (!id) return res.status(401).json({ error: "Authentication required" });
    req.authUser = { id };
    next();
  },
}));
jest.mock("../middleware/requireMfa", () => ({ requireMfa: (_req: any, _res: any, next: any) => next() }));

const TOKEN = "synthetic-auth-token";
const VICTIM = "+12015550123";
const OWN = "+12015550124";
const environment = { ...process.env };

let server: Server;
let base: string;
let pg: Awaited<ReturnType<typeof disposablePostgres>>;
let phones: typeof import("../services/phoneVerification");

const dialect = new PgDialect();
function createTable(table: any) {
  const { name, columns } = getTableConfig(table);
  return `CREATE TABLE "${name}" (${columns.map((column: any) => {
    const type = column.enumValues && column.columnType === "PgEnumColumn" ? "text" : column.getSQLType();
    let fallback = "";
    const value = column.default;
    if (value !== undefined) {
      if (is(value, SQL)) fallback = dialect.sqlToQuery(value).sql;
      else if (type.endsWith("[]")) fallback = "'{}'";
      else if (typeof value === "object") fallback = `'${JSON.stringify(value)}'`;
      else fallback = typeof value === "string" ? `'${value}'` : String(value);
    }
    return `"${column.name}" ${type}${column.primary ? " PRIMARY KEY" : ""}${fallback ? ` DEFAULT ${fallback}` : ""}`;
  }).join(", ")})`;
}

beforeAll(async () => {
  Object.assign(process.env, { TWILIO_ACCOUNT_SID: "synthetic", TWILIO_AUTH_TOKEN: TOKEN, TWILIO_FROM_NUMBER: "+12015550100" });
  pg = await disposablePostgres();
  for (const table of [users, userSmsSettings, smsLog, mealReminder, notificationJobs, adherenceEvents, mealSchedule]) {
    await pg.client.query(createTable(table));
  }
  await pg.client.query("ALTER TABLE meal_schedule ADD UNIQUE (user_id, date)");
  mockDb = drizzle(pg.client);
  phones = await import("../services/phoneVerification");
  const { csrfProtection } = await import("../lib/csrfProtection");
  const app = express();
  app.use(express.json());
  app.use(express.urlencoded({ extended: false }));
  app.use(csrfProtection);
  app.use("/api/sms", (await import("../routes/sms")).default);
  app.use("/api/push", (await import("../routes/pushNotifications")).default);
  for (const route of ["phone", "twilioInbound", "notify", "notifyExtras", "notifyAck", "mealSchedule", "notify.test", "notify.quicktest", "notify.quicktest.enhanced"]) {
    app.use("/api", (await import(`../routes/${route}`)).default);
  }
  server = app.listen(0);
  base = `http://127.0.0.1:${(server.address() as any).port}`;
}, 90000);

afterAll(async () => {
  process.env = environment;
  server?.close();
  await pg?.close();
});

const JOB = "11111111-1111-4111-8111-111111111111";
beforeEach(async () => {
  mockCreate.mockClear();
  phones.resetPhoneVerificationState();
  await pg.client.query("TRUNCATE users, user_sms_settings, notification_jobs, adherence_events, meal_schedule");
  for (const [id, admin] of [["owner", false], ["other", false], ["admin", true]] as const) {
    await pg.client.query("INSERT INTO users (id, username, email, password, is_admin) VALUES ($1::text,$1::text,$1::text||'@example.test','x',$2)", [id, admin]);
  }
  await pg.client.query("INSERT INTO user_sms_settings (user_id, phone_e164, consent) VALUES ('owner',$1,true)", [VICTIM]);
  await pg.client.query("INSERT INTO notification_jobs (id, user_id, slot, fire_at_utc, channel, status) VALUES ($1,'owner','lunch',now() + interval '1 minute','push','scheduled')", [JOB]);
});

type Options = { user?: string; body?: unknown; method?: string; headers?: Record<string, string> };
const call = (path: string, { user, body, method = "POST", headers = {} }: Options = {}) => fetch(base + path, {
  method,
  // The marker passes the origin check, as any non-browser attacker can.
  headers: { "Content-Type": "application/json", "x-requested-with": "XMLHttpRequest", ...(user ? { "x-test-user": user } : {}), ...headers },
  body: method === "GET" ? undefined : JSON.stringify(body ?? {}),
});
const row = async (sql: string) => (await pg.client.query(sql)).rows[0];
const account = (id: string) => row(`SELECT phone, phone_verified, sms_opt_in FROM users WHERE id='${id}'`);
const sentCode = () => mockCreate.mock.calls.at(-1)![0].body.match(/\d{6}/)![0];
async function verify(user: string, phone: string) {
  await call("/api/notify/sms/start", { user, body: { phone } });
  expect((await call("/api/notify/sms/verify", { user, body: { code: sentCode() } })).status).toBe(200);
}

it("rejects every customer endpoint without a session", async () => {
  const requests: [string, string][] = [
    ["GET", "/api/sms/settings"], ["POST", "/api/sms/settings"], ["GET", "/api/sms/history"],
    ["POST", "/api/notify/sms/start"], ["POST", "/api/notify/sms/verify"],
    ["GET", "/api/notify/next"], ["POST", "/api/notify/disable-today"], ["POST", "/api/notify/ack"], ["POST", "/api/meal-schedule"],
    ["GET", "/api/users/owner/phone"], ["POST", "/api/users/owner/phone/request-code"], ["POST", "/api/users/owner/phone/verify"], ["PUT", "/api/users/owner/sms-consent"],
    ["POST", "/api/notify/push-test"], ["POST", "/api/notify/push-test-delayed"], ["POST", "/api/notify/quick-test"], ["POST", "/api/push/test"],
  ];
  for (const [method, path] of requests) {
    expect([path, (await call(path, { method, body: { userId: "owner" } })).status]).toEqual([path, 401]);
  }
  expect(mockCreate).not.toHaveBeenCalled();
});

it("uses the session account and ignores a supplied one", async () => {
  const settings = await (await call("/api/sms/settings?userId=owner", { user: "other", method: "GET" })).json();
  expect(settings.phoneE164).toBe("");
  expect(await (await call("/api/notify/next?userId=owner", { user: "other", method: "GET" })).json()).toBeNull();
  await call("/api/notify/disable-today", { user: "other", body: { userId: "owner" } });
  await call("/api/sms/settings", { user: "other", body: { userId: "owner", phoneE164: OWN, consent: false } });
  expect((await row(`SELECT status FROM notification_jobs WHERE id='${JOB}'`)).status).toBe("scheduled");
  expect((await row("SELECT phone_e164, consent FROM user_sms_settings WHERE user_id='owner'"))).toEqual({ phone_e164: VICTIM, consent: true });
});

it("blocks another account's professional-style access by ID", async () => {
  expect((await call("/api/users/owner/phone", { user: "other", method: "GET" })).status).toBe(403);
  expect((await call("/api/notify/ack", { user: "other", body: { jobId: JOB, action: "skip", userId: "owner" } })).status).toBe(404);
  expect((await row("SELECT count(*)::int AS n FROM adherence_events")).n).toBe(0);
  expect((await call("/api/notify/ack", { user: "owner", body: { jobId: JOB, action: "ate" } })).status).toBe(200);
});

it("schedules meals only for the signed-in account", async () => {
  const body = { userId: "owner", startDateISO: "2027-01-04", tz: "America/Chicago", times: { lunch_at: "12:00" }, notify: { lunch: true } };
  expect((await call("/api/meal-schedule", { user: "other", body })).status).toBe(200);
  expect((await row("SELECT count(*)::int AS n FROM meal_schedule WHERE user_id='owner'")).n).toBe(0);
});

it("stores a number only after the texted code, without granting consent", async () => {
  await call("/api/notify/sms/start", { user: "owner", body: { phone: OWN, userId: "other" } });
  expect(mockCreate.mock.calls[0][0]).toMatchObject({ to: OWN });
  expect(await account("owner")).toEqual({ phone: null, phone_verified: false, sms_opt_in: false });
  const wrong = sentCode() === "111111" ? "222222" : "111111";
  expect((await call("/api/notify/sms/verify", { user: "owner", body: { code: wrong } })).status).toBe(400);
  expect((await call("/api/notify/sms/verify", { user: "other", body: { code: sentCode() } })).status).toBe(400);
  expect((await call("/api/users/owner/phone/verify", { user: "owner", body: { code: sentCode() } })).status).toBe(200);
  expect(await account("owner")).toEqual({ phone: OWN, phone_verified: true, sms_opt_in: false });
});

it("locks a code after five wrong guesses", async () => {
  await call("/api/notify/sms/start", { user: "owner", body: { phone: OWN } });
  const code = sentCode();
  for (let i = 0; i < 5; i++) await call("/api/notify/sms/verify", { user: "owner", body: { code: "000000" } });
  expect((await call("/api/notify/sms/verify", { user: "owner", body: { code } })).status).toBe(400);
  expect((await account("owner")).phone_verified).toBe(false);
});

it("expires codes and limits how often they are sent", async () => {
  await phones.startVerification("owner", OWN, 0);
  await expect(phones.confirmVerification("owner", sentCode(), phones.CODE_LIFETIME_MS + 1)).rejects.toMatchObject({ status: 400 });
  await expect(phones.startVerification("owner", OWN, 30_000)).rejects.toMatchObject({ status: 429 });
  await expect(phones.startVerification("other", OWN, 30_000)).rejects.toMatchObject({ status: 429 });
  for (let i = 1; i < 5; i++) await phones.startVerification("owner", OWN, i * 61_000);
  await expect(phones.startVerification("owner", OWN, 5 * 61_000)).rejects.toMatchObject({ status: 429 });
});

it("requires a verified number and an explicit choice before texts are enabled", async () => {
  expect((await call("/api/users/owner/sms-consent", { user: "owner", method: "PUT", body: { consent: true } })).status).toBe(400);
  expect((await call("/api/sms/settings", { user: "other", body: { phoneE164: VICTIM, consent: true } })).status).toBe(400);
  await verify("owner", OWN);
  expect((await call("/api/users/owner/sms-consent", { user: "owner", method: "PUT", body: { consent: "true" } })).status).toBe(400);
  expect((await call("/api/users/owner/sms-consent", { user: "owner", method: "PUT", body: { consent: true } })).status).toBe(200);
  expect((await account("owner")).sms_opt_in).toBe(true);
  expect((await call("/api/sms/settings", { user: "owner", body: { phoneE164: OWN, consent: true } })).status).toBe(200);
});

it("withdraws consent when the number changes", async () => {
  await verify("owner", VICTIM);
  await call("/api/users/owner/sms-consent", { user: "owner", method: "PUT", body: { consent: true } });
  phones.resetPhoneVerificationState();
  await verify("owner", OWN);
  expect(await account("owner")).toEqual({ phone: OWN, phone_verified: true, sms_opt_in: false });
  expect((await row("SELECT consent FROM user_sms_settings WHERE user_id='owner'")).consent).toBe(false);
});

const testTools = ["/api/notify/push-test", "/api/notify/push-test-delayed", "/api/notify/quick-test", "/api/push/test"];

it("refuses test tools to customers and outside the Development project", async () => {
  for (const path of testTools) expect([path, (await call(path, { user: "owner" })).status]).toEqual([path, 403]);
  const { REPL_ID, REPLIT_DOMAINS } = process.env;
  process.env.REPL_ID = "customer-production";
  process.env.REPLIT_DOMAINS = "myperfectmeals.com";
  try {
    for (const path of testTools) expect([path, (await call(path, { user: "admin" })).status]).toEqual([path, 404]);
  } finally {
    Object.assign(process.env, { REPL_ID, REPLIT_DOMAINS });
  }
});

it("lets a Development administrator test only their own account", async () => {
  process.env.REPLIT_DOMAINS = "my-perfect-meals-npm-dev-1.replit.app";
  const response = await call("/api/notify/push-test", { user: "admin", body: { userId: "owner" } });
  expect(await response.json()).toEqual({ error: "No push subscriptions found for this user" });
});

const signed = (path: string, params: Record<string, string>, token = TOKEN) => fetch(base + path, {
  method: "POST",
  // Twilio sends neither an Origin nor an app marker.
  headers: {
    "Content-Type": "application/x-www-form-urlencoded",
    "x-twilio-signature": (twilio as any).getExpectedTwilioSignature(token, base + path, params),
  },
  body: new URLSearchParams(params).toString(),
});
const webhooks = ["/api/twilio/inbound-sms", "/api/notify/sms/inbound"];

it.each(webhooks)("%s accepts only a correctly signed provider message", async path => {
  await pg.client.query("UPDATE users SET phone=$1, phone_verified=true, sms_opt_in=true WHERE id='owner'", [VICTIM]);
  const params = { From: VICTIM, Body: "STOP" };
  expect((await call(path, { body: params })).status).toBe(403);
  expect((await signed(path, params, "wrong-token")).status).toBe(403);
  expect((await account("owner")).sms_opt_in).toBe(true);
  expect((await signed(path, params)).status).toBe(200);
  expect((await account("owner")).sms_opt_in).toBe(false);
  expect((await row("SELECT consent FROM user_sms_settings WHERE user_id='owner'")).consent).toBe(false);
});

it("START restores texts only for a verified number", async () => {
  await pg.client.query("UPDATE users SET phone=$1 WHERE id='other'", [OWN]);
  await signed(webhooks[0], { From: OWN, Body: "START" });
  expect((await account("other")).sms_opt_in).toBe(false);
});

it("rejects webhooks when no provider token is configured", async () => {
  delete process.env.TWILIO_AUTH_TOKEN;
  try {
    expect((await signed(webhooks[0], { From: VICTIM, Body: "STOP" })).status).toBe(503);
  } finally {
    process.env.TWILIO_AUTH_TOKEN = TOKEN;
  }
});

it("guards the endpoints declared in the main route files", () => {
  const routes = readFileSync("server/routes.ts", "utf8");
  expect(routes).toContain('app.post("/api/test-sms", ...developmentTestOnly,');
  expect(routes).toContain('app.put("/api/meals/:mealId/notifications", requireAuth,');
  expect(routes).toContain("eq(meals.userId, (req as AuthenticatedRequest).authUser.id)");
  const index = readFileSync("server/index.ts", "utf8");
  for (const path of ["/twilio/status", "/twilio/inbound"]) {
    expect(index).toContain(`app.post("${path}", express.urlencoded({ extended: false }), verifyTwilioSignature,`);
  }
});

it("voice meal logging writes only to the signed-in account", () => {
  const source = readFileSync("server/routes.ts", "utf8");
  const start = source.indexOf("app.post('/api/voice/log-meal', requireAuth,");
  expect(start).toBeGreaterThan(-1);
  const handler = source.slice(start, source.indexOf(".returning()", start));
  expect(handler).toContain("const userId = (req as AuthenticatedRequest).authUser.id;");
  expect(handler).not.toMatch(/userId\s*=\s*'1'|userId[^;]*req\.body|req\.body[^;]*userId\s*[=}]/);
});

it("never alerts a client about a private professional note", () => {
  const routes = readFileSync("server/routes/proTabletRoutes.ts", "utf8");
  expect(routes).not.toContain("notifyClientOfNote");
  expect(routes.match(/notifyClientOfMessage\(clientId\)/g)).toHaveLength(3);
});
