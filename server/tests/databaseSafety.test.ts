import net from "node:net";
import { execFile } from "node:child_process";
import path from "node:path";
import { Client, Pool } from "pg";

const safety = require("../../scripts/database-safety/target.cjs");
const { verifyMarker, assertIsolatedTestDatabase } = require("../../scripts/database-safety/verify.cjs");

/** A loopback listener that is not a database. It records whatever arrives. */
function listener() {
  let connections = 0;
  let bytes = 0;
  const server = net.createServer(socket => {
    connections++;
    socket.on("data", data => { bytes += data.length; });
    socket.on("error", () => {});
  });
  return new Promise<{ port: number; seen: () => { connections: number; bytes: number }; close: () => Promise<void> }>(resolve =>
    server.listen(0, "127.0.0.1", () => resolve({
      port: (server.address() as net.AddressInfo).port,
      seen: () => ({ connections, bytes }),
      close: () => new Promise<void>(done => server.close(() => done())),
    })));
}
const settle = () => new Promise(resolve => setTimeout(resolve, 50));

const marker = "m".repeat(40);
const testUrl = "postgresql://tester:pw@isolated.invalid:5432/mpm_test";
const appUrl = "postgresql://app:secret@ep-shared-123.invalid/neondb?sslmode=require";
const approved = (url: string, extra: Record<string, string> = {}) => ({
  TEST_DATABASE_URL: url, TEST_DATABASE_MARKER: marker,
  TEST_DATABASE_APPROVAL: safety.fingerprint(safety.parseTarget(url)), ...extra,
});

describe("test database targets", () => {
  it("never gives a test the application database", () => {
    expect(process.env.DATABASE_URL).toBe(safety.REFUSED_URL);
    expect(Object.keys(process.env).filter(name => /^PG(HOST|USER|PASSWORD|DATABASE|PORT)$/.test(name))).toEqual([]);
  });

  it("removes every application database setting", () => {
    const env = safety.sanitizeEnvironment({ DATABASE_URL: appUrl, OTHER_DB: appUrl, PGHOST: "h.invalid", PGPASSWORD: "x" } as any);
    expect(env.DATABASE_URL).toBe(safety.REFUSED_URL);
    expect(env.OTHER_DB).toBeUndefined();
    expect(env.PGHOST).toBeUndefined();
    expect(env.PGPASSWORD).toBeUndefined();
    expect(env.MPM_APP_DATABASE_ENDPOINTS).not.toContain("secret");
  });

  test.each<[string, Record<string, string>, RegExp]>([
    ["nothing configured", {}, /^missing/],
    ["only the application database", { DATABASE_URL: appUrl }, /^missing/],
    ["not a URL", { TEST_DATABASE_URL: "test-db" }, /^ambiguous/],
    ["no user", { TEST_DATABASE_URL: "postgresql://isolated.invalid/mpm_test" }, /^ambiguous/],
    ["no database", { TEST_DATABASE_URL: "postgresql://u@isolated.invalid" }, /^ambiguous/],
    ["a redirecting host option", { TEST_DATABASE_URL: `${testUrl}?host=ep-shared-123.invalid` }, /^ambiguous/],
    ["several hosts", { TEST_DATABASE_URL: "postgresql://u@a.invalid,b.invalid/mpm_test" }, /^ambiguous/],
    ["an unreadable application setting", approved(testUrl, { DATABASE_URL: "???" }), /^ambiguous/],
    ["the application URL itself", approved(appUrl, { DATABASE_URL: appUrl }), /^shared/],
    ["its pooled alias", approved("postgresql://x@EP-SHARED-123-pooler.invalid./other", { DATABASE_URL: appUrl }), /^shared/],
    ["the recorded application endpoint", approved(appUrl, { MPM_APP_DATABASE_ENDPOINTS: "ep-shared-123.invalid:5432" }), /^shared/],
    ["PG variables pointing there", approved(testUrl, { PGHOST: "isolated.invalid" }), /^shared/],
    ["no approval", { TEST_DATABASE_URL: testUrl, TEST_DATABASE_MARKER: marker }, /^unauthorized/],
    ["approval of another target", approved(testUrl, { TEST_DATABASE_APPROVAL: safety.fingerprint(safety.parseTarget(appUrl)) }), /^unauthorized/],
    ["no marker", approved(testUrl, { TEST_DATABASE_MARKER: "" }), /^unauthorized/],
    ["a short marker", approved(testUrl, { TEST_DATABASE_MARKER: "test" }), /^unauthorized/],
    ["a reassuring name alone", { TEST_DATABASE_URL: "postgresql://u@test-dev-isolated.invalid/test", NODE_ENV: "test" }, /^unauthorized/],
  ])("refuses %s before contacting anything", (_label, env, reason) => {
    const result = safety.evaluateTarget(env);
    expect(result.allowed).toBe(false);
    expect(result.reason).toMatch(reason);
    expect(() => assertIsolatedTestDatabase(env)).toThrow(/REFUSED/);
  });

  it("allows only the read-only check for an approved, separate target", () => {
    expect(safety.evaluateTarget(approved(testUrl, { DATABASE_URL: appUrl })).allowed).toBe(true);
  });

  test.each([
    ["no marker table", async () => { throw new Error('relation "mpm_test_database_marker" does not exist'); }],
    ["an empty marker table", async () => ({ rows: [] })],
    ["another marker", async () => ({ rows: [{ token: "n".repeat(40) }] })],
    ["two markers", async () => ({ rows: [{ token: marker }, { token: marker }] })],
  ])("refuses a database with %s without changing it", async (_label, answer) => {
    const sent: string[] = [];
    const client = { query: jest.fn(async (sql: string) => { sent.push(sql); return sql.startsWith("SELECT") ? answer() : { rows: [] }; }) };
    await expect(verifyMarker(client, marker)).rejects.toThrow();
    expect(sent).toEqual(["BEGIN READ ONLY", "SELECT token FROM public.mpm_test_database_marker", "ROLLBACK"]);
  });
});

describe("connections from a test process", () => {
  it("sends nothing to an unverified server, whatever it is called", async () => {
    const fake = await listener();
    const client = new Client({ host: "127.0.0.1", port: fake.port, user: "u", database: "d", connectionTimeoutMillis: 3000 });
    await expect(client.connect()).rejects.toThrow(/REFUSED database connection/);
    await settle();
    expect(fake.seen().bytes).toBe(0);
    await fake.close();
  });

  it("refuses the same through a pool that requires TLS, before any query", async () => {
    const fake = await listener();
    const pool = new Pool({ connectionString: `postgresql://u:p@127.0.0.1:${fake.port}/d`, ssl: { rejectUnauthorized: true } });
    await expect(pool.query("DELETE FROM users")).rejects.toThrow(/REFUSED database connection/);
    await settle();
    expect(fake.seen().bytes).toBe(0);
    await pool.end();
    await fake.close();
  });

  test.each([
    ["the default database port", { host: "shared.invalid", port: 5432 }],
    ["the pooler port", { host: "anything.invalid", port: 6543 }],
    ["the inert application value", { connectionString: safety.REFUSED_URL }],
  ])("refuses %s before opening a connection", async (_label, config) => {
    const client = new Client({ user: "u", database: "d", connectionTimeoutMillis: 3000, ...config });
    await expect(client.connect()).rejects.toThrow(/REFUSED database connection/);
  });

  it("refuses the app's own database module when a mocked test forgets to mock it", async () => {
    jest.spyOn(console, "log").mockImplementation(() => {});
    jest.spyOn(console, "error").mockImplementation(() => {});
    const { pool } = require("../db");
    await expect(pool.query("SELECT 1")).rejects.toThrow(/REFUSED database connection/);
    await pool.end();
  });

  it("also guards Node processes started by a test", async () => {
    const fake = await listener();
    const script = `const {Client}=require("pg");new Client({host:"127.0.0.1",port:${fake.port},user:"u",database:"d"}).connect()` +
      `.then(()=>process.exit(2),e=>{process.stdout.write(e.message);process.exit(0)})`;
    const output = await new Promise<string>((resolve, reject) => execFile(process.execPath, ["-e", script],
      { cwd: path.resolve(__dirname, "../.."), env: { ...process.env }, timeout: 8000 },
      (error, stdout) => error ? reject(error) : resolve(stdout)));
    expect(output).toMatch(/REFUSED database connection/);
    expect(fake.seen().bytes).toBe(0);
    await fake.close();
  });

  it("leaves ordinary local servers used by tests working", async () => {
    const fake = await listener();
    await new Promise<void>((resolve, reject) => {
      const socket = net.connect(fake.port, "127.0.0.1", () => socket.end("GET / HTTP/1.1\r\n\r\n", () => resolve()));
      socket.on("error", reject);
    });
    await settle();
    expect(fake.seen().bytes).toBeGreaterThan(0);
    await fake.close();
  });
});

describe("authorization is exact and revocable", () => {
  const guard = require("../../scripts/database-safety/socketGuard.cjs");

  it("refuses the configured application server even on an unusual port", async () => {
    const script = `const {Client}=require("pg");new Client({host:"ep-shared-123.invalid",port:7777,user:"u",database:"d"}).connect()` +
      `.then(()=>process.exit(2),e=>{process.stdout.write(e.message);process.exit(0)})`;
    const output = await new Promise<string>((resolve, reject) => execFile(process.execPath, ["-e", script],
      { cwd: path.resolve(__dirname, "../.."), env: { ...process.env, DATABASE_URL: appUrl.replace(".invalid/", ".invalid:5432/") }, timeout: 8000 },
      (error, stdout) => error ? reject(error) : resolve(stdout)));
    expect(output).toMatch(/REFUSED database connection from a test process \(application database\)/);
  });

  it("lets only the authorized private socket through, until it is revoked", async () => {
    const socketPath = path.join(require("node:os").tmpdir(), `mpm-guard-${process.pid}.sock`);
    let bytes = 0;
    const server = net.createServer(socket => socket.on("data", data => { bytes += data.length; socket.destroy(); }));
    await new Promise<void>(resolve => server.listen(socketPath, () => resolve()));
    const open = () => new Promise<Error | null>(resolve => {
      const socket = net.connect(socketPath, () => {
        const startup = Buffer.alloc(9); startup.writeInt32BE(9, 0); startup.writeInt32BE(196608, 4);
        socket.write(startup, () => resolve(null));
      });
      socket.on("error", resolve);
    });
    expect((await open())?.message).toMatch(/REFUSED/);
    await settle();
    expect(bytes).toBe(0);
    guard.authorize({ path: socketPath });
    expect(await open()).toBeNull();
    await settle();
    expect(bytes).toBe(9);
    guard.revoke({ path: socketPath });
    expect((await open())?.message).toMatch(/REFUSED/);
    await new Promise<void>(resolve => server.close(() => resolve()));
  });

  it("refuses an approved target that cannot be verified", async () => {
    const fake = await listener();
    const env = { ...process.env, ...approved(`postgresql://u:p@127.0.0.1:${fake.port}/mpm_test`) };
    expect(safety.evaluateTarget(env).allowed).toBe(true);
    expect(() => assertIsolatedTestDatabase(env)).toThrow(/failed verification/);
    await fake.close();
  }, 30000);

  it("lists only integration files that exist", () => {
    const fs = require("node:fs");
    for (const suite of require("./databaseSafety/integrationSuites.cjs")) {
      expect([suite, fs.existsSync(path.resolve(__dirname, "../..", suite))]).toEqual([suite, true]);
    }
  });
});
