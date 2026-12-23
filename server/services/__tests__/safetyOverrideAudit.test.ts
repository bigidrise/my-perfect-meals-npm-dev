/**
 * Safety Override Audit Row — integration test (Task 1147)
 *
 * Confirms that when a Safety PIN override is consumed through
 * enforceSafetyProfile, the resulting safety_override_audit_logs row:
 *  1. Is actually written to the DB (not silently dropped).
 *  2. Has correlation_id set to the value passed in SafetyOptions.
 *  3. The returned SafetyAssessment also carries the correlationId field.
 *
 * Requires a verified temporary isolated PostgreSQL database.
 * Run: node scripts/test-allergy-audit-isolated.mjs
 *
 * All inserted rows (user + audit log) are removed on exit.
 */

jest.mock("../../bootstrap/developmentStartupMaintenance", () => ({
  startupMaintenanceEnabled: () => false,
}));

import "../../tests/allergyIsolation.setup";
import bcrypt from "bcryptjs";
import { randomUUID, randomBytes } from "crypto";
import { db, pool } from "../../db";
import { users, safetyOverrideAuditLogs } from "../../../shared/schema";
import { eq, desc, sql } from "drizzle-orm";
import { verifyPinAndIssueOverrideToken, _resetTokenStoreForTesting } from "../safetyPinService";
import { enforceSafetyProfile } from "../safetyProfileService";

// ─────────────────────────────────────────────────────────────────────────────
// Harness
// ─────────────────────────────────────────────────────────────────────────────
let passed = 0;
let failed = 0;
const failMessages: string[] = [];
let testUserId: string | null = null;

function assert(condition: boolean, label: string) {
  if (condition) {
    passed++;
    console.log(`  ✅ ${label}`);
  } else {
    failed++;
    const msg = `  ❌ FAIL: ${label}`;
    console.log(msg);
    failMessages.push(msg);
  }
}

function section(title: string) {
  console.log(`\n${"─".repeat(60)}`);
  console.log(`▶ ${title}`);
  console.log("─".repeat(60));
}

async function cleanup() {
  if (!testUserId) return;

  await db.delete(safetyOverrideAuditLogs)
    .where(eq(safetyOverrideAuditLogs.userId, testUserId));

  await db.delete(users)
    .where(eq(users.id, testUserId));

  console.log("Cleaned up isolated test user and audit records.");
  testUserId = null;
}

// ─────────────────────────────────────────────────────────────────────────────
// Test helpers
// ─────────────────────────────────────────────────────────────────────────────

/** Insert a minimal test user with a known allergy and Safety PIN. */
async function createTestUser(pin: string): Promise<string> {
  const userId = randomUUID();
  const pinHash = await bcrypt.hash(pin, 10); // low rounds — test only
  const uniqueSuffix = userId.slice(0, 8);

  await db.insert(users).values({
    id: userId,
    username: `test_safety_audit_${uniqueSuffix}`,
    email: `test_safety_audit_${uniqueSuffix}@example.invalid`,
    password: "test-placeholder",
    allergies: ["peanuts"],
    safetyPinHash: pinHash,
  });

  return userId;
}

// ─────────────────────────────────────────────────────────────────────────────
// Tests
// ─────────────────────────────────────────────────────────────────────────────

async function testAuditRowWrittenWithCorrelationId() {
  section("Audit row written with correlationId after Safety PIN override");

  const TEST_PIN = "7391";
  const TEST_CORRELATION_ID = `test-corr-${randomUUID()}`;
  const BUILDER_ID = "craving-creator";
  const MEAL_REQUEST = "peanut butter and jelly sandwich";

  // 1 — Create user
  testUserId = await createTestUser(TEST_PIN);
  console.log(`  Created test user: ${testUserId}`);

  // 2 — Issue override token
  const tokenResult = await verifyPinAndIssueOverrideToken(
    testUserId,
    TEST_PIN,
    "peanuts",
    MEAL_REQUEST
  );
  assert(tokenResult.success, "verifyPinAndIssueOverrideToken returns success");
  assert(
    typeof tokenResult.overrideToken === "string" && tokenResult.overrideToken.length > 0,
    "overrideToken is a non-empty string"
  );

  if (!tokenResult.overrideToken) {
    console.log("  ⚠️  No override token issued — aborting remaining assertions");
    return;
  }

  // 3 — Call enforceSafetyProfile with the override token and a correlationId
  const assessment = await enforceSafetyProfile(
    testUserId,
    MEAL_REQUEST,
    BUILDER_ID,
    {
      safetyMode: "CUSTOM_AUTHENTICATED",
      overrideToken: tokenResult.overrideToken,
      correlationId: TEST_CORRELATION_ID,
    }
  );

  // 4 — Assert SafetyAssessment fields
  assert(assessment.result === "SAFE", "SafetyAssessment.result is SAFE");
  assert(
    assessment.overriddenAllergen === "peanuts",
    "SafetyAssessment.overriddenAllergen is 'peanuts'"
  );
  assert(
    assessment.correlationId === TEST_CORRELATION_ID,
    `SafetyAssessment.correlationId echoes the expected value (${TEST_CORRELATION_ID})`
  );

  // 5 — Query the audit row from the DB
  const rows = await db
    .select()
    .from(safetyOverrideAuditLogs)
    .where(eq(safetyOverrideAuditLogs.userId, testUserId))
    .orderBy(desc(safetyOverrideAuditLogs.createdAt));


  assert(rows.length === 1, "Exactly one audit row was written to safety_override_audit_logs");

  if (rows.length > 0) {
    const row = rows[0];


    assert(
      row.correlationId === TEST_CORRELATION_ID,
      `DB row correlation_id matches expected value (${TEST_CORRELATION_ID})`
    );
    assert(
      row.correlationId !== null && row.correlationId !== undefined && row.correlationId !== "",
      "DB row correlation_id is non-null and non-empty"
    );
    assert(
      row.allergenTriggered === "peanuts",
      "DB row allergen_triggered is 'peanuts'"
    );
    assert(
      row.safetyMode === "CUSTOM_AUTHENTICATED",
      "DB row safety_mode is CUSTOM_AUTHENTICATED"
    );
    assert(
      row.builderId === BUILDER_ID,
      `DB row builder_id is '${BUILDER_ID}'`
    );
    assert(
      row.userId === testUserId,
      "DB row user_id matches test user"
    );
  }
}

async function testAuditRowNotWrittenOnInvalidToken() {
  section("No audit row written when override token is invalid");

  // Reuse the same user (already created above) — no new allergy users needed
  if (!testUserId) {
    console.log("  ⚠️  Skipping — no test user available");
    return;
  }

  const beforeCount = (
    await db
      .select({ id: safetyOverrideAuditLogs.id })
      .from(safetyOverrideAuditLogs)
      .where(eq(safetyOverrideAuditLogs.userId, testUserId))
  ).length;

  // Pass a garbage token — should result in BLOCKED, not SAFE
  const assessment = await enforceSafetyProfile(
    testUserId,
    "peanut butter cookies",
    "craving-creator",
    {
      safetyMode: "CUSTOM_AUTHENTICATED",
      overrideToken: "invalid-token-that-does-not-exist",
      correlationId: "should-not-appear",
    }
  );

  assert(
    assessment.result === "BLOCKED",
    "SafetyAssessment.result is BLOCKED when token is invalid"
  );

  const afterCount = (
    await db
      .select({ id: safetyOverrideAuditLogs.id })
      .from(safetyOverrideAuditLogs)
      .where(eq(safetyOverrideAuditLogs.userId, testUserId))
  ).length;

  assert(
    afterCount === beforeCount,
    "No new audit row is inserted when the override token is invalid"
  );
}

async function testServerRestartTokenLoss() {
  section("Server-restart token-loss: BLOCKED result, no audit row written");

  /**
   * ARCHITECTURE NOTE — in-process token store and server restarts
   * ───────────────────────────────────────────────────────────────
   * Override tokens are stored exclusively in the in-process object record
   * `activeOverrideTokens` (server/services/safetyPinService.ts).
   * They are never persisted to the database.
   *
   * If the server restarts between PIN entry (token issued) and meal
   * generation (token consumed), the record is wiped and the token is
   * gone.  The expected behaviour is BLOCKED — the user must re-enter
   * their PIN.  This test verifies that behaviour by:
   *   1. issuing a real token, then
   *   2. wiping the in-process store via _resetTokenStoreForTesting()
   *      (the same blank-slate state a fresh process would have), then
   *   3. presenting that original token to enforceSafetyProfile.
   */

  if (!testUserId) {
    console.log("  ⚠️  Skipping — no test user available");
    return;
  }

  // Step 1 — issue a real override token.
  const tokenResult = await verifyPinAndIssueOverrideToken(
    testUserId,
    "7391",      // same PIN used throughout this suite
    "peanuts",
    "peanut butter cookies"
  );
  assert(tokenResult.success, "Token issued successfully before simulated restart");
  if (!tokenResult.overrideToken) {
    console.log("  ⚠️  No token issued — aborting remaining assertions");
    return;
  }

  const issuedToken = tokenResult.overrideToken;

  // Step 2 — simulate a server restart by wiping the in-process token store.
  // After this call the issued token no longer exists in activeOverrideTokens,
  // which is exactly the state a freshly started process would be in.
  _resetTokenStoreForTesting();

  const beforeCount = (
    await db
      .select({ id: safetyOverrideAuditLogs.id })
      .from(safetyOverrideAuditLogs)
      .where(eq(safetyOverrideAuditLogs.userId, testUserId))
  ).length;

  // Step 3 — present the original issued token; the server no longer knows it.
  const assessment = await enforceSafetyProfile(
    testUserId,
    "peanut butter cookies",
    "craving-creator",
    {
      safetyMode: "CUSTOM_AUTHENTICATED",
      overrideToken: issuedToken,
      correlationId: "restart-loss-should-not-appear",
    }
  );

  assert(
    assessment.result === "BLOCKED",
    "SafetyAssessment.result is BLOCKED when the token was lost on server restart"
  );

  const afterCount = (
    await db
      .select({ id: safetyOverrideAuditLogs.id })
      .from(safetyOverrideAuditLogs)
      .where(eq(safetyOverrideAuditLogs.userId, testUserId))
  ).length;

  assert(
    afterCount === beforeCount,
    "No audit row is written when the override token was lost on server restart"
  );
}
describe("Safety override audit lifecycle — isolated real DB", () => {
  afterAll(async () => {
    await pool.end();
  });

  it("audits valid overrides and blocks invalid or lost tokens", async () => {
    try {
      await testAuditRowWrittenWithCorrelationId();
      expect(testUserId).not.toBeNull();

      await testAuditRowNotWrittenOnInvalidToken();
      await testServerRestartTokenLoss();

      expect(failMessages).toEqual([]);
      expect(failed).toBe(0);
      expect(passed).toBe(17);
    } finally {
      await cleanup();
    }
  }, 60000);
});
