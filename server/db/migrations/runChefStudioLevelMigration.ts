import { sql } from "drizzle-orm";
import type { db } from "../../db";

// Additive migration. Existing accounts receive the Basic default.
// This does not activate a creator or alter their subscription.
export async function runChefStudioLevelMigration(
  database: typeof db
): Promise<void> {
  await database.execute(sql`
    ALTER TABLE creators
    ADD COLUMN IF NOT EXISTS studio_level
    VARCHAR(16) NOT NULL DEFAULT 'basic'
  `);

  await database.execute(sql`
    DO $$
    BEGIN
      IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conname = 'creators_studio_level_check'
          AND conrelid = 'creators'::regclass
      ) THEN
        ALTER TABLE creators
          ADD CONSTRAINT creators_studio_level_check
          CHECK (studio_level IN ('basic', 'signature'));
      END IF;
    END $$;
  `);

  console.log("Chef Studio level migration complete");
}
