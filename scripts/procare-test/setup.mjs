// One-time, repeatable setup of the isolated ProCare test database (after the
// schema-only load). Touches only that database. Never resets passwords or data.
// Run: node --import tsx scripts/procare-test/setup.mjs
import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import { drizzle } from "drizzle-orm/node-postgres";
import { runStudioEngagementHistoryMigration } from "../../server/db/migrations/runStudioEngagementHistoryMigration.ts";
import { MPM_PUBLIC_ORG_ID } from "../../shared/constants.ts";
import { accounts, connectTestDatabase, startPostgres } from "./target.mjs";

startPostgres();
const client = await connectTestDatabase();
try {
  await runStudioEngagementHistoryMigration(drizzle(client));
  await client.query(`INSERT INTO organizations (id, name, slug) VALUES ($1,'My Perfect Meals','mpm-public')
    ON CONFLICT DO NOTHING`, [MPM_PUBLIC_ORG_ID]);

  // Unknown random password: each owner sets their own through "Forgot password".
  async function account(email, fields) {
    const found = await client.query("SELECT id FROM users WHERE lower(email)=$1", [email]);
    if (found.rows[0]) return found.rows[0].id;
    const row = {
      username: email.split("@")[0], email,
      password: await bcrypt.hash(crypto.randomBytes(48).toString("hex"), 10),
      organization_id: MPM_PUBLIC_ORG_ID, onboarding_completed_at: new Date(), ...fields,
    };
    const keys = Object.keys(row);
    const { rows } = await client.query(
      `INSERT INTO users (${keys.join(",")}) VALUES (${keys.map((_, i) => `$${i + 1}`).join(",")}) RETURNING id`,
      Object.values(row));
    return rows[0].id;
  }

  const physician = await account(accounts.physician, {
    first_name: "Test", last_name: "Physician", role: "coach",
    professional_role: "physician", is_pro_care: true, is_tester: true,
  });
  await account(accounts.patient, {
    first_name: "Kevin", last_name: "Ward-EL", role: "client",
    plan_lookup_key: "mpm_ultimate_monthly",
  });
  await account(accounts.spare, { first_name: "Spare", last_name: "Tester", role: "client" });

  // Test eligibility only. Studio verification is deliberately left unverified.
  await client.query(`INSERT INTO studios (owner_user_id, name, type, status, org_id)
    SELECT $1::text, 'Test Clinic', 'clinic', 'active', NULL
    WHERE NOT EXISTS (SELECT 1 FROM studios WHERE owner_user_id=$1::text)`, [physician]);
  for (const type of ["platform_mastery", "marketing_coaching"]) {
    await client.query(`INSERT INTO user_certifications (user_id, certification_type, status)
      SELECT $1::text, $2::text, 'completed' WHERE NOT EXISTS
      (SELECT 1 FROM user_certifications WHERE user_id=$1::text AND certification_type=$2::text)`, [physician, type]);
  }
  const { rows } = await client.query(`SELECT u.email, u.role, u.professional_role, s.type AS studio, s.verification_status
    FROM users u LEFT JOIN studios s ON s.owner_user_id=u.id ORDER BY u.email`);
  console.table(rows);
} finally {
  await client.end();
}
