/**
 * A browser push address belongs to at most one account. Every write of
 * users.push_tokens that adds or removes a device goes through here.
 */
import { sql } from "drizzle-orm";
import { db } from "../db";

type Executor = Pick<typeof db, "execute">;

export function isPushSubscription(value: any): value is { endpoint: string } {
  const endpoint = value?.endpoint;
  return typeof endpoint === "string" && endpoint.startsWith("https://") && endpoint.length <= 2048;
}

const holds = (endpoint: string) => sql`push_tokens @> ${JSON.stringify([{ endpoint }])}::jsonb`;
const without = (endpoint: string) => sql`COALESCE((
  SELECT jsonb_agg(token) FROM jsonb_array_elements(push_tokens) AS token
  WHERE token->>'endpoint' IS DISTINCT FROM ${endpoint}), '[]'::jsonb)`;

/** Removes one device from every account, or from every account except one. */
export async function releasePushEndpoint(endpoint: string, keepUserId = "", executor: Executor = db) {
  await executor.execute(sql`UPDATE users SET push_tokens = ${without(endpoint)}
    WHERE id <> ${keepUserId} AND ${holds(endpoint)}`);
}

/** Removes one device from one account, leaving its other devices alone. */
export async function removePushDevice(userId: string, endpoint: string) {
  await db.execute(sql`UPDATE users SET push_tokens = ${without(endpoint)}
    WHERE id = ${userId} AND ${holds(endpoint)}`);
}

/** Gives a device to one account and takes it away from all others. */
export async function claimPushSubscription(userId: string, subscription: { endpoint: string }) {
  const { endpoint } = subscription;
  await db.transaction(async tx => {
    // Two accounts claiming the same device at once must not both keep it.
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${endpoint}))`);
    await releasePushEndpoint(endpoint, userId, tx);
    await tx.execute(sql`UPDATE users
      SET push_tokens = ${without(endpoint)} || ${JSON.stringify([subscription])}::jsonb
      WHERE id = ${userId}`);
  });
}

/** True only when the account already has this device; also clears it elsewhere. */
export async function confirmPushDevice(userId: string, endpoint: string): Promise<boolean> {
  const result = await db.execute(sql`SELECT 1 FROM users WHERE id = ${userId} AND ${holds(endpoint)}`);
  if (!result.rows.length) return false;
  await releasePushEndpoint(endpoint, userId);
  return true;
}
