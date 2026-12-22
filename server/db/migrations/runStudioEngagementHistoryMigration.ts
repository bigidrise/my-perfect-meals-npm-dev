import { sql } from "drizzle-orm";

/**
 * Additive: one durable row per ended Studio engagement. Existing rows are not
 * read, rewritten or backfilled.
 *
 * NOT registered at boot. Development and Production share a database, so
 * applying this needs explicit release approval. Until it is applied, access
 * still ends on disconnect and archived lists fall back to the membership row.
 */
export async function runStudioEngagementHistoryMigration(
  database: { execute(query: any): Promise<unknown> },
): Promise<void> {
  await database.execute(sql`
    CREATE TABLE IF NOT EXISTS studio_engagement_history (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      studio_id UUID NOT NULL REFERENCES studios(id) ON DELETE CASCADE,
      client_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      membership_id UUID NOT NULL,
      client_name TEXT NOT NULL,
      assigned_builder TEXT,
      workspace TEXT NOT NULL,
      started_at TIMESTAMPTZ NOT NULL,
      ended_at TIMESTAMPTZ NOT NULL,
      end_source TEXT NOT NULL,
      UNIQUE (studio_id, client_user_id, started_at)
    )
  `);
}
