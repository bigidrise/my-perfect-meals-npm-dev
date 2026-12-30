/**
 * Add system-generated body fat estimate provenance.
 * Additive and idempotent; existing measurements are not modified.
 */
import { sql } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";

export async function runBodyFatEstimateMethodMigration(
  db: Pick<NodePgDatabase<any>, "execute">,
): Promise<void> {
  await db.execute(
    sql`ALTER TYPE scan_method ADD VALUE IF NOT EXISTS 'Calculator Estimate'`,
  );

  console.log("[migration] Calculator Estimate method ensured");
}
