import { sql } from "drizzle-orm";

/**
 * Studio-scoped record of ended relationships, independent of the single
 * movable studio_memberships row. Holds a name snapshot and dates only; it is
 * never consulted to grant access.
 */
type Executor = { execute(query: any): Promise<any> };
const rows = async (executor: Executor, query: any): Promise<any[]> =>
  (await executor.execute(query))?.rows ?? [];

export async function engagementHistoryReady(executor: Executor): Promise<boolean> {
  const [row] = await rows(executor, sql`SELECT to_regclass('studio_engagement_history') IS NOT NULL AS ready`);
  return row?.ready === true;
}

const displayName = sql`COALESCE(NULLIF(TRIM(CONCAT_WS(' ', u.first_name, u.last_name)), ''), u.username, 'Client')`;

/**
 * Call inside the ending transaction, BEFORE the membership row changes.
 * "live" records a current engagement; "ended" preserves an already-ended row
 * that is about to be reused. Safe to repeat.
 */
export async function recordEngagementEnd(
  executor: Executor,
  input: { studioId: string; clientUserId: string; source: string; state: "live" | "ended" },
): Promise<void> {
  if (!(await engagementHistoryReady(executor))) {
    console.warn("[EngagementHistory] Table not installed; this engagement was not copied to history.");
    return;
  }
  const state = input.state === "live"
    ? sql`m.status NOT IN ('invited', 'revoked') AND m.is_archived = false`
    : sql`(m.status = 'revoked' OR m.is_archived = true)
        AND NOT EXISTS (SELECT 1 FROM studio_engagement_history h
          WHERE h.studio_id = m.studio_id AND h.client_user_id = m.client_user_id
            AND h.started_at = COALESCE(m.joined_at, m.created_at))`;
  await executor.execute(sql`
    INSERT INTO studio_engagement_history
      (studio_id, client_user_id, membership_id, client_name, workspace, started_at, ended_at, end_source)
    SELECT m.studio_id, m.client_user_id, m.id, ${displayName}, m.workspace,
      COALESCE(m.joined_at, m.created_at), ${input.state === "live" ? sql`now()` : sql`m.updated_at`}, ${input.source}
    FROM studio_memberships m JOIN users u ON u.id = m.client_user_id
    WHERE m.studio_id = ${input.studioId} AND m.client_user_id = ${input.clientUserId} AND ${state}
    ON CONFLICT (studio_id, client_user_id, started_at) DO NOTHING
  `);
}

/** When this client's relationship with this Studio last ended, if ever. */
export async function lastEngagementEnd(
  executor: Executor,
  studioId: string,
  clientUserId: string,
): Promise<Date | null> {
  const found: any[] = [];
  if (await engagementHistoryReady(executor)) {
    found.push(...await rows(executor, sql`
      SELECT MAX(ended_at) AS ended_at FROM studio_engagement_history
      WHERE studio_id = ${studioId} AND client_user_id = ${clientUserId}`));
  }
  {
    found.push(...await rows(executor, sql`
      SELECT updated_at AS ended_at FROM studio_memberships
      WHERE studio_id = ${studioId} AND client_user_id = ${clientUserId}
        AND (status = 'revoked' OR is_archived = true)`));
  }
  const value = found
    .filter(row => row?.ended_at)
    .map(row => new Date(row.ended_at).getTime())
    .sort((a, b) => b - a)[0];
  return value !== undefined ? new Date(value) : null;
}

export interface ArchivedEngagement {
  id: string; clientName: string; endedAt: string;
}

/** Latest ended engagement per client who is not currently connected to this Studio. */
export async function listArchivedEngagements(
  executor: Executor,
  studioId: string,
  workspace: string,
): Promise<ArchivedEngagement[]> {
  const ready = await engagementHistoryReady(executor);
  const history = ready
    ? sql`SELECT id, client_user_id, client_name, workspace, ended_at
          FROM studio_engagement_history WHERE studio_id = ${studioId}
          UNION ALL`
    : sql``;
  const unrecorded = ready
    ? sql`AND NOT EXISTS (SELECT 1 FROM studio_engagement_history h
          WHERE h.studio_id = m.studio_id AND h.client_user_id = m.client_user_id
            AND h.started_at = COALESCE(m.joined_at, m.created_at))`
    : sql``;
  const found = await rows(executor, sql`
    SELECT DISTINCT ON (e.client_user_id) e.id, e.client_name, e.ended_at
    FROM (
      ${history}
      SELECT m.id, m.client_user_id, ${displayName}, m.workspace, m.updated_at
      FROM studio_memberships m JOIN users u ON u.id = m.client_user_id
      WHERE m.studio_id = ${studioId} AND (m.status = 'revoked' OR m.is_archived = true) ${unrecorded}
    ) AS e(id, client_user_id, client_name, workspace, ended_at)
    WHERE e.workspace = ${workspace}
      AND NOT EXISTS (SELECT 1 FROM studio_memberships a
        WHERE a.studio_id = ${studioId} AND a.client_user_id = e.client_user_id
          AND a.status = 'active' AND a.is_archived = false)
    ORDER BY e.client_user_id, e.ended_at DESC
  `);
  return found
    .map(row => ({
      id: String(row.id), clientName: row.client_name,
      endedAt: new Date(row.ended_at).toISOString(),
    }))
    .sort((a, b) => b.endedAt.localeCompare(a.endedAt));
}
