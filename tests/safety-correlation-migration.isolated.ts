import { test } from "node:test";
import assert from "node:assert/strict";
import { Pool } from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import { runSafetyOverrideCorrelationMigration } from "../server/db/migrations/runSafetyOverrideCorrelationMigration";
import { assertCorrelationIdColumn } from "../server/db/migrations/assertCorrelationIdColumn";

const target = process.env.SAFETY_CORRELATION_ISOLATED_URL ?? "";

if (!/^postgresql:\/\/safety_fixture@127\.0\.0\.1:\d+\/safety_correlation_isolated$/.test(target)) {
  throw new Error("Only the runner-owned isolated PostgreSQL is permitted.");
}

test("Safety correlation migration and startup guard", async (t) => {
  const pool = new Pool({ connectionString: target, max: 1 });
  const db = drizzle(pool);

  const migrate = () => runSafetyOverrideCorrelationMigration(db);
  const guard = () => assertCorrelationIdColumn(db);

  async function reset(column = "") {
    await pool.query("DROP TABLE IF EXISTS safety_override_audit_logs");
    await pool.query(
      `CREATE TABLE safety_override_audit_logs (id INTEGER PRIMARY KEY${column})`
    );
  }

  try {
    await t.test("Missing column is created as TEXT", async () => {
      await reset();
      await assert.rejects(guard, /STARTUP GUARD/);
      await migrate();
      await guard();
    });

    await t.test("Existing TEXT values are preserved", async () => {
      await reset(", correlation_id TEXT");
      await pool.query(
        "INSERT INTO safety_override_audit_logs VALUES (1, $1)",
        ["test-correlation-non-uuid"]
      );
      await migrate();
      await guard();
      const result = await pool.query(
        "SELECT correlation_id FROM safety_override_audit_logs WHERE id = 1"
      );
      assert.equal(result.rows[0].correlation_id, "test-correlation-non-uuid");
    });

    await t.test("UUID conversion preserves historical values and NULL", async () => {
      await reset(", correlation_id UUID");
      const historical = "12345678-1234-1234-1234-123456789abc";

      await pool.query(
        "INSERT INTO safety_override_audit_logs VALUES (1, $1), (2, NULL)",
        [historical]
      );

      await assert.rejects(guard, /must be PostgreSQL TEXT/);
      await migrate();
      await guard();

      const result = await pool.query(
        "SELECT correlation_id FROM safety_override_audit_logs ORDER BY id"
      );

      assert.deepEqual(result.rows.map(r => r.correlation_id), [historical, null]);

      await pool.query(
        "INSERT INTO safety_override_audit_logs VALUES (3, $1)",
        ["new-request-non-uuid"]
      );

      await migrate();
      await guard();

      const repeated = await pool.query(
        "SELECT correlation_id FROM safety_override_audit_logs ORDER BY id"
      );

      assert.deepEqual(
        repeated.rows.map(r => r.correlation_id),
        [historical, null, "new-request-non-uuid"]
      );
    });

    await t.test("Unexpected column type remains rejected", async () => {
      await reset(", correlation_id INTEGER");
      await migrate();
      await assert.rejects(guard, /must be PostgreSQL TEXT/);
    });

    await t.test("Guard inspects the resolved table only", async () => {
      await reset(", correlation_id TEXT");
      await pool.query("CREATE SCHEMA alternate_fixture");
      await pool.query(
        "CREATE TABLE alternate_fixture.safety_override_audit_logs (correlation_id UUID)"
      );
      await guard();
      await pool.query("DROP SCHEMA alternate_fixture CASCADE");
    });

  } finally {
    await pool.end();
  }
});
