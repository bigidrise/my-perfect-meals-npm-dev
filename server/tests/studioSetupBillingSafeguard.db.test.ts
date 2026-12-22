/** Real Studio setup and connection code behind the real billing safeguard, on a throwaway database. */
import { getTableConfig, PgDialect } from "drizzle-orm/pg-core";
import { drizzle } from "drizzle-orm/node-postgres";
import { is, SQL } from "drizzle-orm";
import { users } from "@shared/schema";
import { studios, studioBilling, studioMemberships } from "../db/schema/studio";
import { clientLinks } from "../db/schema/procare";
import { careTeamMember } from "../db/schema/careTeam";
import { disposablePostgres } from "./helpers/disposablePostgres";
import { ensureStudioForTrainer } from "../services/studioBridge";
import { activateProCareClient } from "../services/procareActivation";
import { installDevelopmentBillingWriteGuard } from "../services/developmentBillingWriteGuard";

let mockIsolated = true;
let mockDb: any;
jest.mock("../services/developmentStripeIsolation", () => ({
  developmentStripeIsolated: () => mockIsolated,
  DevelopmentStripeIsolationError: class extends Error { code = "DEVELOPMENT_STRIPE_ISOLATION"; },
}));
jest.mock("../db", () => ({ db: new Proxy({}, { get: (_t, key) => mockDb[key].bind(mockDb) }) }));
jest.mock("../services/activityLog", () => ({ logClientActivity: jest.fn(async () => undefined) }));
jest.mock("../services/professionalClientCapacity", () => ({
  ClientCapacityError: class extends Error {},
  assertProfessionalClientCapacityInTx: jest.fn(),
}));

let pg: Awaited<ReturnType<typeof disposablePostgres>>;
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
  pg = await disposablePostgres();
  for (const table of [users, studios, studioBilling, studioMemberships, clientLinks, careTeamMember]) {
    await pg.client.query(createTable(table));
  }
  await pg.client.query("ALTER TABLE studios ADD UNIQUE (owner_user_id)");
  await pg.client.query("ALTER TABLE studio_billing ADD UNIQUE (studio_id)");
  await pg.client.query("ALTER TABLE studio_memberships ADD UNIQUE (client_user_id)");
  for (const [id, role] of [["pro", "physician"], ["client", null]]) {
    await pg.client.query("INSERT INTO users (id, username, email, password, professional_role) VALUES ($1::text,$1::text,$1::text||'@example.test','x',$2)", [id, role]);
  }
  installDevelopmentBillingWriteGuard(pg.client);
  mockDb = drizzle(pg.client);
}, 90000);
afterAll(async () => { await pg?.close(); });
const count = async (table: string) => Number((await pg.client.query(`SELECT count(*) FROM ${table}`)).rows[0].count);

test("Development sets up the Studio and connects a client without writing billing", async () => {
  await expect(ensureStudioForTrainer("pro")).resolves.toMatchObject({ studioType: "clinic", created: true });
  await expect(ensureStudioForTrainer("pro")).resolves.toMatchObject({ created: false });
  await expect(activateProCareClient("client", "pro", "test")).resolves.toBeDefined();
  expect(await count("studio_memberships")).toBe(1);
  expect(await count("studio_billing")).toBe(0);
});

test("the safeguard still refuses a direct billing write", async () => {
  await expect(pg.client.query("INSERT INTO studio_billing (studio_id, plan_code, status) VALUES (gen_random_uuid(),'x','y')"))
    .rejects.toMatchObject({ code: "DEVELOPMENT_STRIPE_ISOLATION" });
});

test("outside Development the internal billing row is still recovered", async () => {
  mockIsolated = false;
  await ensureStudioForTrainer("pro");
  expect(await count("studio_billing")).toBe(1);
});
