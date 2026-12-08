/**
 * assertCorrelationIdColumn
 *
 * Post-migration guard: verifies that safety_override_audit_logs.correlation_id
 * exists on the resolved PostgreSQL table and has type TEXT.  Throws a descriptive error that
 * contains "STARTUP GUARD" and "correlation_id" so the server refuses to start
 * instead of letting logSafetyOverride silently 500 at runtime.
 *
 * Extracted into its own file so it can be unit-tested without booting the full
 * server or touching a real database.
 */
import { sql } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";

export async function assertCorrelationIdColumn(
  db: Pick<NodePgDatabase<any>, "execute">,
): Promise<void> {
  const guardResult = await db.execute(sql`
    SELECT
      attname AS column_name,
      format_type(atttypid, atttypmod) AS data_type
    FROM pg_attribute
    WHERE attrelid = to_regclass('safety_override_audit_logs')
      AND attname = 'correlation_id'
      AND attnum > 0
      AND NOT attisdropped
  `);

  const rows = (guardResult as any).rows ?? guardResult;
  if (!Array.isArray(rows) || rows.length === 0) {
    throw new Error(
      "🚨 STARTUP GUARD: safety_override_audit_logs.correlation_id column is missing. " +
        "The boot migration (runSafetyOverrideCorrelationMigration) did not apply successfully. " +
        "Safety PIN overrides will fail at runtime until this column exists.",
    );
  }

  if (rows.length !== 1 || rows[0]?.column_name !== "correlation_id") {
    throw new Error(
      "🚨 STARTUP GUARD: safety_override_audit_logs.correlation_id returned an invalid schema result.",
    );
  }

  if (rows[0].data_type !== "text") {
    throw new Error(
      `🚨 STARTUP GUARD: safety_override_audit_logs.correlation_id must be PostgreSQL TEXT; found ${String(rows[0].data_type)}. ` +
        "The database migration must correct the column type before startup.",
    );
  }

  console.log(
    "✅ [guard] safety_override_audit_logs.correlation_id confirmed present with PostgreSQL TEXT type",
  );
}
