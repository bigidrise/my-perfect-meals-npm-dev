import { sql } from "drizzle-orm";
import type { db } from "../../db";

/** Additive and backward-compatible. Existing share links remain valid. */
export async function runMealShareRecipeDetailsMigration(
  database: typeof db,
): Promise<void> {
  await database.execute(sql`
    ALTER TABLE meal_shares
    ADD COLUMN IF NOT EXISTS recipe_details JSONB
  `);
}
