/**
 * Isolated allergy audit integration schema.
 *
 * Reuses canonical application table definitions without
 * provisioning unrelated application tables.
 * Never use this schema for application database migrations.
 */
export {
  users,
  safetyOverrideAuditLogs,
} from "../../shared/schema";
