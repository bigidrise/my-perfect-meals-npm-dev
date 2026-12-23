import { sql } from "drizzle-orm";

/**
 * Additive: preserves ended Studio engagements and imports existing former
 * relationships. Existing membership and personal account rows are not modified.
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
      workspace TEXT NOT NULL,
      started_at TIMESTAMPTZ NOT NULL,
      ended_at TIMESTAMPTZ NOT NULL,
      end_source TEXT NOT NULL,
      UNIQUE (studio_id, client_user_id, started_at)
    )
  `);

  await database.execute(sql`
    INSERT INTO studio_engagement_history
      (studio_id, client_user_id, membership_id, client_name,
       workspace, started_at, ended_at, end_source)
    SELECT
      m.studio_id,
      m.client_user_id,
      m.id,
      COALESCE(
        NULLIF(TRIM(CONCAT_WS(' ', u.first_name, u.last_name)), ''),
        u.username,
        'Client'
      ),
      m.workspace,
      COALESCE(m.joined_at, m.created_at),
      m.updated_at,
      'legacy_disconnect'
    FROM studio_memberships m
    JOIN users u ON u.id = m.client_user_id
    WHERE m.is_archived = true OR m.status = 'revoked'
    ON CONFLICT (studio_id, client_user_id, started_at) DO NOTHING
  `);
}
