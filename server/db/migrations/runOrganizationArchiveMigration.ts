import { sql } from "drizzle-orm";

/**
 * Additive: one new table holding each account's own archived-organization list.
 * NOT wired into startup: applying it to the shared database needs founder approval.
 * Reverse with rollbackOrganizationArchiveMigration (drops only this preference table).
 */
type Database = { execute: (query: any) => Promise<any> };

export async function runOrganizationArchiveMigration(database: Database): Promise<void> {
  await database.execute(sql`
    CREATE TABLE IF NOT EXISTS user_archived_organizations (
      user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
      archived_at timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (user_id, organization_id)
    )
  `);
}

export async function rollbackOrganizationArchiveMigration(database: Database): Promise<void> {
  await database.execute(sql`DROP TABLE IF EXISTS user_archived_organizations`);
}
