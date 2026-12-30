/** Runs in the Jest parent before any test process starts. */
const path = require("node:path");
const { sanitizeEnvironment } = require("../../../scripts/database-safety/target.cjs");

module.exports = async () => {
  sanitizeEnvironment(process.env);
  // Test workers and the Node processes they spawn load the guard too.
  const guard = path.resolve(__dirname, "../../../scripts/database-safety/socketGuard.cjs");
  const option = `--require "${guard}"`;
  if (!(process.env.NODE_OPTIONS || "").includes(option)) {
    process.env.NODE_OPTIONS = [process.env.NODE_OPTIONS, option].filter(Boolean).join(" ");
  }
};
