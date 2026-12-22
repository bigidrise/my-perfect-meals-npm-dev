import { spawn } from "node:child_process";
import { connectTestDatabase, run, dataDirectory, startPostgres, testEnvironment, testOrigin } from "./target.mjs";

startPostgres();
const client = await connectTestDatabase();
try {
  const { rows } = await client.query("SELECT to_regclass('public.studio_engagement_history') IS NOT NULL AS ready");
  if (!rows[0].ready) throw new Error("Test database is not set up. Run: node --import tsx scripts/procare-test/setup.mjs");
} finally { await client.end(); }

console.log(`[procare-test] Open ${testOrigin()}/auth`);
const child = spawn(process.execPath, [
  "--import", new URL("./guard.mjs", import.meta.url).href,
  "--import", "tsx", "server/devBootstrap.ts",
], { stdio: "inherit", env: testEnvironment() });
for (const signal of ["SIGTERM", "SIGINT"]) process.on(signal, () => child.kill(signal));
child.on("exit", code => {
  try { run("pg_ctl", ["-D", dataDirectory, "-m", "fast", "stop"], { stdio: "ignore" }); } catch {}
  process.exit(code ?? 1);
});
