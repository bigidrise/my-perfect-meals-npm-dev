/**
 * Real activation/deactivation/invitation code against a throwaway PostgreSQL
 * on a private socket. No application database is used.
 */
import { getTableConfig, PgDialect } from "drizzle-orm/pg-core";
import { drizzle } from "drizzle-orm/node-postgres";
import { is, SQL } from "drizzle-orm";
import { users } from "@shared/schema";
import { studios, studioInvites, studioMemberships, clientSubscriptions } from "../db/schema/studio";
import { clientLinks } from "../db/schema/procare";
import { careTeamMember, careInvite } from "../db/schema/careTeam";
import { disposablePostgres } from "./helpers/disposablePostgres";
import { runStudioEngagementHistoryMigration } from "../db/migrations/runStudioEngagementHistoryMigration";
import { activateProCareClient, deactivateProCareClient, selfHealProCareState } from "../services/procareActivation";
import { listArchivedEngagements } from "../services/engagementHistory";
import { demoProfessionalGrants, demoProfessionalPatients } from "../db/schema/demoProfessional";
import { acceptStoredCareInvitation, findCareInvitation } from "../services/careInvitationAcceptance";
import { autoAcceptPendingInvites } from "../services/inviteAutoAccept";

let mockDb: any;
jest.mock("../db", () => ({ db: new Proxy({}, { get: (_t, key) => mockDb[key].bind(mockDb) }) }));
jest.mock("../services/activityLog", () => ({ logClientActivity: jest.fn(async () => undefined) }));
jest.mock("../services/legalCheck", () => ({ checkLegalAcceptance: jest.fn(async () => ({ allAccepted: true, missing: [] })) }));
jest.mock("../middleware/requireAuth", () => ({
  buildAuthUserWithEffectiveAccess: jest.fn(async (user: any) => ({ ...user, accessTier: "PAID_FULL", planLookupKey: "mpm_ultimate_monthly" })),
}));
jest.mock("../services/procareStudioReadiness", () => ({
  readOwnedBusinessStudio: jest.fn(async () => null),
  getProviderStudioReadiness: jest.fn(async () => ({ ok: true })),
  ensureProviderStudioReady: jest.fn(async () => ({ ok: true })),
}));
jest.mock("../services/procareProviderAccess", () => ({ providerHasProCareStudioAccess: jest.fn(async () => true) }));
jest.mock("../services/invitationProviderContext", () => ({
  resolveInvitationProviderContext: jest.fn(async (user: any) => user.id.startsWith("pro-")
    ? { userId: user.id, relationshipRole: "trainer" } : null),
}));
jest.mock("../services/emailIdentityService", () => ({
  normalizeEmailIdentity: (value: string) => value.trim().toLowerCase(),
  resolveEmailIdentityForUser: jest.fn(async (id: string) => {
    const { rows } = await mockDb.$client.query("SELECT id, email FROM users WHERE id=$1", [id]);
    return { status: "unique", user: rows[0], candidates: rows };
  }),
}));
const mockCapacity = jest.fn();
jest.mock("../services/professionalClientCapacity", () => ({
  ClientCapacityError: class extends Error {},
  assertProfessionalClientCapacityInTx: (...args: any[]) => mockCapacity(...args),
}));
jest.mock("../services/studioBridge", () => ({
  ensureStudioForTrainer: jest.fn(async (owner: string) => {
    const { rows } = await mockDb.$client.query("SELECT id, name, type FROM studios WHERE owner_user_id=$1", [owner]);
    return rows[0] ? { studioId: rows[0].id, studioName: rows[0].name, studioType: rows[0].type } : null;
  }),
}));

let pg: Awaited<ReturnType<typeof disposablePostgres>>;
const dialect = new PgDialect();

/** Columns come from the Drizzle schema so the real queries run unchanged. */
function createTable(table: any) {
  const { name, columns } = getTableConfig(table);
  const defs = columns.map((column: any) => {
    const type = column.enumValues && column.columnType === "PgEnumColumn" ? "text" : column.getSQLType();
    let fallback = "";
    if (column.default !== undefined) {
      const value = column.default;
      if (is(value, SQL)) fallback = dialect.sqlToQuery(value).sql;
      else if (type.endsWith("[]")) fallback = "'{}'";
      else if (typeof value === "object") fallback = `'${JSON.stringify(value)}'`;
      else fallback = typeof value === "string" ? `'${value}'` : String(value);
    }
    return `"${column.name}" ${type}${column.primary ? " PRIMARY KEY" : ""}${fallback ? ` DEFAULT ${fallback}` : ""}`;
  });
  return `CREATE TABLE "${name}" (${defs.join(", ")})`;
}

beforeAll(async () => {
  pg = await disposablePostgres();
  for (const table of [users, studios, studioMemberships, studioInvites, clientSubscriptions, clientLinks, careTeamMember, careInvite,
    demoProfessionalGrants, demoProfessionalPatients]) {
    await pg.client.query(createTable(table));
  }
  await pg.client.query("ALTER TABLE studio_memberships ADD UNIQUE (client_user_id)");
  mockDb = drizzle(pg.client);
}, 90000);
afterAll(async () => { await pg?.close(); });

const A = "pro-a", B = "pro-b", C = "client-1";
let studioA: string, studioB: string;
const one = async (query: string, values: any[] = []) => (await pg.client.query(query, values)).rows[0];
const later = () => new Date(Date.now() + 1000);
const membership = () => one("SELECT * FROM studio_memberships WHERE client_user_id=$1", [C]);
const history = async () => (await pg.client.query("SELECT * FROM studio_engagement_history ORDER BY ended_at")).rows;
const archived = (studio: string) => listArchivedEngagements(mockDb, studio, "trainer");

async function reset({ installHistory = true } = {}) {
  await pg.client.query("DROP TABLE IF EXISTS studio_engagement_history");
  await pg.client.query("TRUNCATE users, studios, studio_memberships, client_links, care_team_member, care_invite, client_subscriptions");
  if (installHistory) {
    await runStudioEngagementHistoryMigration(mockDb);
    await runStudioEngagementHistoryMigration(mockDb); // repeatable
  }
  for (const id of [A, B, C]) {
    await pg.client.query(
      "INSERT INTO users (id, username, email, password, first_name, plan_lookup_key) VALUES ($1::text,$1::text,$1::text||'@example.test','x',$1::text,'mpm_personal')", [id]);
  }
  for (const owner of [A, B]) {
    await pg.client.query("INSERT INTO studios (owner_user_id, name) VALUES ($1::text,$1::text)", [owner]);
  }
  studioA = (await one("SELECT id FROM studios WHERE owner_user_id=$1", [A])).id;
  studioB = (await one("SELECT id FROM studios WHERE owner_user_id=$1", [B])).id;
  mockCapacity.mockReset();
}
const connect = (pro = A, issued?: Date | null) => activateProCareClient(C, pro, "test", undefined, null, issued);

describe.each(["provider_archive", "client_self_disconnect", "provider_revoke"] as const)("%s", source => {
  beforeEach(() => reset());
  test("ends access, archives once, and only a fresh invitation reconnects", async () => {
    await connect();
    await pg.client.query("INSERT INTO care_team_member (user_id, pro_user_id, name, role, status, permissions) VALUES ($1,$2,'n','trainer','active','{}')", [C, A]);
    const issuedBeforeEnd = new Date(Date.now() - 1000);
    await deactivateProCareClient(C, A, A, source);
    await deactivateProCareClient(C, A, A, source);

    expect(await membership()).toMatchObject({ status: "revoked", is_archived: true });
    expect((await one("SELECT active FROM client_links")).active).toBe(false);
    expect((await one("SELECT status FROM care_team_member")).status).toBe("revoked");
    expect(await history()).toHaveLength(1);
    expect(await archived(studioA)).toEqual([{
      id: expect.any(String),
      clientName: C,
      endedAt: expect.any(String),
    }]);

    // No invitation, an old one, and login reconciliation all stay disconnected.
    for (const issued of [undefined, null, issuedBeforeEnd]) {
      await expect(connect(A, issued)).rejects.toMatchObject({ code: "FRESH_INVITATION_REQUIRED" });
    }
    await expect(selfHealProCareState(C)).resolves.toEqual({ healed: false });
    expect((await membership()).status).toBe("revoked");

    await expect(connect(A, later())).resolves.toMatchObject({ restored: true });
    expect(await membership()).toMatchObject({ status: "active", is_archived: false });
    expect(await history()).toHaveLength(1);
    expect(await archived(studioA)).toEqual([]);

    // The second engagement is kept alongside the first.
    await deactivateProCareClient(C, A, A, source);
    expect(await history()).toHaveLength(2);
    expect(await archived(studioA)).toHaveLength(1);
  });
});

test("transfer keeps the previous Studio's archive; account and subscription are untouched", async () => {
  await reset();
  await connect();
  await pg.client.query("INSERT INTO client_subscriptions (studio_id, client_user_id) VALUES ($1,$2)", [studioA, C]);
  const before = await one("SELECT plan_lookup_key, email FROM users WHERE id=$1", [C]);
  const subscription = await one("SELECT * FROM client_subscriptions");
  await deactivateProCareClient(C, A, A, "provider_archive");
  await connect(B);
  expect((await membership()).studio_id).toBe(studioB);
  expect(await archived(studioA)).toHaveLength(1);
  expect(await archived(studioB)).toEqual([]);
  expect(await one("SELECT plan_lookup_key, email FROM users WHERE id=$1", [C])).toEqual(before);
  expect(await one("SELECT * FROM client_subscriptions")).toEqual(subscription);
  // Returning to the first provider still needs a fresh invitation.
  await deactivateProCareClient(C, B, B, "client_self_disconnect");
  await expect(connect(A)).rejects.toMatchObject({ code: "FRESH_INVITATION_REQUIRED" });
  await expect(connect(A, later())).resolves.toBeDefined();
  expect(await archived(studioB)).toHaveLength(1);
});

test("a row archived before the history table existed is preserved on transfer", async () => {
  await reset();
  await connect();
  await pg.client.query("UPDATE studio_memberships SET status='revoked', is_archived=true");
  await pg.client.query("UPDATE client_links SET active=false");
  expect(await archived(studioA)).toHaveLength(1);
  await connect(B);
  expect(await archived(studioA)).toHaveLength(1);
  expect((await history())[0]).toMatchObject({ studio_id: studioA, end_source: "provider_transfer" });
});

test("disconnect still ends access when the migration has not been applied", async () => {
  await reset({ installHistory: false });
  await connect();
  await deactivateProCareClient(C, A, A, "provider_archive");
  expect(await membership()).toMatchObject({ status: "revoked", is_archived: true });
  expect(await archived(studioA)).toHaveLength(1);
  await expect(connect()).rejects.toMatchObject({ code: "FRESH_INVITATION_REQUIRED" });
});

test("a failed disconnect changes nothing and records no history", async () => {
  await reset();
  await connect();
  await pg.client.query("ALTER TABLE care_team_member RENAME TO care_team_member_gone");
  try {
    await expect(deactivateProCareClient(C, A, A, "provider_archive")).rejects.toThrow();
  } finally {
    await pg.client.query("ALTER TABLE care_team_member_gone RENAME TO care_team_member");
  }
  expect(await membership()).toMatchObject({ status: "active", is_archived: false });
  expect((await one("SELECT active FROM client_links")).active).toBe(true);
  expect(await history()).toEqual([]);
});

async function invite(code: string, createdAt: Date, urlToken: string | null) {
  await pg.client.query(
    `INSERT INTO care_invite (user_id, provider_user_id, email, role, permissions, invite_code, url_token, expires_at, created_at)
     VALUES ($1::text, $1::text, $2, 'trainer', '{}', $3, $4, $5, $6)`,
    [A, `${C}@example.test`, code, urlToken, new Date(Date.now() + 86_400_000).toISOString(), createdAt.toISOString()]);
  return (await findCareInvitation("code", code))!;
}

test("real invitations: used, stale and auto-accepted ones cannot reconnect; a fresh one can", async () => {
  await reset();
  await pg.client.query("UPDATE users SET professional_role='trainer' WHERE id=$1", [A]);
  const first = await invite("FIRST", new Date(Date.now() - 60_000), "t1");
  await acceptStoredCareInvitation(first, C);
  const stale = await invite("STALE", new Date(Date.now() - 30_000), "t2");
  await deactivateProCareClient(C, A, C, "client_self_disconnect");

  await expect(acceptStoredCareInvitation((await findCareInvitation("code", "FIRST"))!, C))
    .rejects.toMatchObject({ code: "ALREADY_ACCEPTED" });
  await expect(acceptStoredCareInvitation(stale, C)).rejects.toMatchObject({ code: "FRESH_INVITATION_REQUIRED" });

  // A fresh code-only invite still waits for the client; logging in does not accept it.
  await pg.client.query("DELETE FROM care_invite WHERE invite_code='STALE'");
  const fresh = await invite("FRESH", later(), null);
  await expect(autoAcceptPendingInvites(C, "")).resolves.toEqual({ accepted: false });
  expect((await membership()).status).toBe("revoked");

  await expect(acceptStoredCareInvitation(fresh, C)).resolves.toMatchObject({ studioId: studioA });
  expect(await membership()).toMatchObject({ status: "active", is_archived: false });
  expect((await one("SELECT status FROM care_team_member")).status).toBe("active");
  expect(await history()).toHaveLength(1);
});

test("account erasure removes that client's history", async () => {
  await reset();
  await connect();
  await deactivateProCareClient(C, A, A, "provider_archive");
  await pg.client.query("ALTER TABLE users ADD CONSTRAINT users_pk_check CHECK (true)");
  await pg.client.query("DELETE FROM users WHERE id=$1", [C]);
  expect(await history()).toEqual([]);
  await pg.client.query("ALTER TABLE users DROP CONSTRAINT users_pk_check");
});


test("migration preserves existing former clients without clinical information", async () => {
  await reset({ installHistory: false });
  await connect();
  await deactivateProCareClient(C, A, A, "provider_archive");

  await runStudioEngagementHistoryMigration(mockDb);
  await runStudioEngagementHistoryMigration(mockDb);

  expect(await history()).toHaveLength(1);
  expect(await archived(studioA)).toEqual([{
    id: expect.any(String),
    clientName: C,
    endedAt: expect.any(String),
  }]);
});
