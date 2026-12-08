import { mkdtempSync, rmSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { createServer } from "node:net";

const directory = mkdtempSync(
  join(tmpdir(), "mpm-allergy-audit-")
);

const env = {
  PATH: process.env.PATH,
  HOME: directory,
  LANG: "C.UTF-8",
  TMPDIR: tmpdir(),
};

const run = (cmd, args, extra = {}, capture = false) => {
  const result = spawnSync(cmd, args, {
    stdio: capture ? ["ignore", "pipe", "inherit"] : "inherit",
    encoding: "utf8",
    env: { ...env, ...extra },
  });

  if (result.error || result.status !== 0) {
    throw new Error(`${cmd} failed (${result.status})`);
  }

  return result.stdout?.trim();
};

let started = false;

try {
  const net = createServer();

  await new Promise((resolve, reject) => {
    net.once("error", reject);
    net.listen(0, "127.0.0.1", resolve);
  });

  const port = net.address().port;
  await new Promise(resolve => net.close(resolve));

  const databaseUrl =
    `postgresql://allergy_fixture@127.0.0.1:${port}/allergy_audit_isolated`;

  run("initdb", [
    "-D", directory,
    "-A", "trust",
    "-U", "allergy_fixture",
    "--no-locale",
    "-E", "UTF8",
  ]);

  run("pg_ctl", [
    "-D", directory,
    "-l", join(directory, "server.log"),
    "-o", `-h 127.0.0.1 -p ${port} -k ${directory}`,
    "-w", "start",
  ]);

  started = true;

  run("createdb", [
    "-h", "127.0.0.1",
    "-p", String(port),
    "-U", "allergy_fixture",
    "allergy_audit_isolated",
  ]);

  const actualDirectory = run("psql", [
    databaseUrl,
    "-X", "-A", "-t",
    "-v", "ON_ERROR_STOP=1",
    "-c", "SHOW data_directory",
  ], {}, true);

  if (
    realpathSync(actualDirectory) !==
    realpathSync(directory)
  ) {
    throw new Error("Temporary cluster identity mismatch.");
  }

  const testEnv = {
    NODE_ENV: "test",
    DATABASE_URL: databaseUrl,
    ALLERGY_AUDIT_ISOLATED_URL: databaseUrl,
    ALLERGY_AUDIT_ISOLATED_DIRECTORY: directory,
  };

  console.log("Verified isolated PostgreSQL cluster.");

  run("./node_modules/.bin/drizzle-kit", [
    "push",
    "--config=drizzle.config.ts",
  ], testEnv);

  run("./node_modules/.bin/jest", [
    "--config", "jest.allergy-isolated.config.ts",
    "--runInBand",
  ], testEnv);

} catch (error) {
  console.error(error.message);
  process.exitCode = 1;

} finally {
  let stopped = !started;

  if (started) {
    const result = spawnSync("pg_ctl", [
      "-D", directory,
      "-m", "fast",
      "-w", "stop",
    ], { env, stdio: "inherit" });

    stopped = !result.error && result.status === 0;
  }

  if (stopped) {
    rmSync(directory, {
      recursive: true,
      force: true,
    });
    console.log("Temporary database directory removed.");
  } else {
    console.error(
      `Shutdown failed. Preserving cluster at ${directory}`
    );
    process.exitCode = 1;
  }
}
