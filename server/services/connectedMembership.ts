import { and, eq, ne } from "drizzle-orm";
import { studioMemberships } from "../db/schema/studio";

/**
 * True for memberships that have not been disconnected or archived. Pending
 * ("invited") rows still qualify. Every provider-facing read of client data
 * keyed by membership must include this.
 */
export const notEndedMembership = () =>
  and(eq(studioMemberships.isArchived, false), ne(studioMemberships.status, "revoked"));
