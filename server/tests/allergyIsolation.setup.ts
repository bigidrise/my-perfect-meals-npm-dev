const databaseUrl = process.env.DATABASE_URL;
const isolatedUrl = process.env.ALLERGY_AUDIT_ISOLATED_URL;

if (
  process.env.NODE_ENV !== "test" ||
  process.env.REPLIT_DEPLOYMENT ||
  !databaseUrl ||
  databaseUrl !== isolatedUrl ||
  !/^postgresql:\/\/allergy_fixture@127\.0\.0\.1:\d+\/allergy_audit_isolated$/.test(databaseUrl)
) {
  throw new Error(
    "Allergy audit tests require the dedicated isolated PostgreSQL runner."
  );
}

import { execFileSync } from "node:child_process";
import { realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, basename } from "node:path";

const directory = process.env.ALLERGY_AUDIT_ISOLATED_DIRECTORY;

if (
  !directory ||
  dirname(realpathSync(directory)) !== realpathSync(tmpdir()) ||
  !basename(directory).startsWith("mpm-allergy-audit-")
) {
  throw new Error("Missing or invalid isolated cluster directory.");
}

const actualDirectory = execFileSync(
  "psql",
  [databaseUrl!, "-X", "-A", "-t", "-v", "ON_ERROR_STOP=1",
    "-c", "SHOW data_directory"],
  { encoding: "utf8", timeout: 5000 }
).trim();

if (realpathSync(actualDirectory) !== realpathSync(directory)) {
  throw new Error("Database cluster ownership verification failed.");
}

// Authorized only now that the cluster's ownership has been verified.
require("../../scripts/database-safety/socketGuard.cjs")
  .authorize({ host: "127.0.0.1", port: Number(new URL(databaseUrl!).port) });
process.env.NODE_ENV = "test";

export {};
