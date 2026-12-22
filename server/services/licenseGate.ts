import { sql } from "drizzle-orm";
import { isClinicalPractitionerRole } from "@shared/professionalRoles";
import { db } from "../db";

export const SELF_DECLARED_DECISION = "Self-declared. License details recorded, not verified.";
export const LICENSE_REQUIRED_MESSAGE = "This function is not available with your current professional access.";

/**
 * Restricted clinical functions only. A self-declared clinician without a
 * license number uses the Studio, invitations, client management, messaging and
 * meal planning like a Trainer. Accounts established any other way are unchanged.
 */
export async function clinicalFunctionNeedsLicense(userId: string, professionalRole: string | null | undefined): Promise<boolean> {
  if (!isClinicalPractitionerRole(professionalRole)) return false;
  const result = await db.execute(sql`SELECT 1 FROM users u
    JOIN professional_identity_requests r ON r.owner_user_id = u.id
    WHERE u.id = ${userId} AND r.state = 'approved' AND r.decision_reason = ${SELF_DECLARED_DECISION}
      AND btrim(coalesce(u.credential_number, '')) = ''`);
  return (result as unknown as { rows: unknown[] }).rows.length > 0;
}
