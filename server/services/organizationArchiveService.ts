import { sql } from "drizzle-orm";
import { db } from "../db";
import { discoverAuthorizedWorkspaces, WorkspaceContextError } from "./organizationWorkspaceService";

/**
 * Personal list preference only. Archiving never changes membership, access,
 * billing or what anyone else sees, so no access check may read this table.
 */
type Database = { execute: (query: any) => Promise<any> };

export class OrganizationArchiveUnavailableError extends Error {}

const tableMissing = (error: any) => (error?.code ?? error?.cause?.code) === "42P01";

export async function listArchivedOrganizationIds(
  userId: string,
  database: Database = db,
): Promise<{ available: boolean; organizationIds: string[] }> {
  try {
    const result = await database.execute(sql`
      SELECT organization_id FROM user_archived_organizations WHERE user_id = ${userId}
    `);
    return { available: true, organizationIds: result.rows.map((row: any) => String(row.organization_id)) };
  } catch (error) {
    if (tableMissing(error)) return { available: false, organizationIds: [] };
    throw error;
  }
}

export async function setOrganizationArchived(
  userId: string,
  organizationId: string,
  archived: boolean,
  database: Database = db,
  discover: typeof discoverAuthorizedWorkspaces = discoverAuthorizedWorkspaces,
): Promise<void> {
  // Only an organization currently on this account's list can be archived.
  // Restoring touches only the caller's own row, so it needs no such check.
  if (archived && !(await discover(userId)).some((organization) => organization.id === organizationId)) {
    throw new WorkspaceContextError(
      "This Organization is not available to this account.",
      "INVALID_WORKSPACE_SELECTION",
      403,
    );
  }
  try {
    await database.execute(archived
      ? sql`INSERT INTO user_archived_organizations (user_id, organization_id)
             VALUES (${userId}, ${organizationId}) ON CONFLICT DO NOTHING`
      : sql`DELETE FROM user_archived_organizations
             WHERE user_id = ${userId} AND organization_id = ${organizationId}`);
  } catch (error) {
    if (tableMissing(error)) throw new OrganizationArchiveUnavailableError();
    throw error;
  }
}
