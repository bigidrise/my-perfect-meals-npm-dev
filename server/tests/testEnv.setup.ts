process.env.NODE_ENV = "test";

// Tests never see the application database. See docs/test-database-safety.md.
require("../../scripts/database-safety/socketGuard.cjs");
require("../../scripts/database-safety/target.cjs").sanitizeEnvironment(process.env);
