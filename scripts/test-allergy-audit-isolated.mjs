import { mkdtempSync, rmSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawn, spawnSync } from "node:child_process";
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

let activeChild = null;
let interrupted = null;

const COMMAND_TIMEOUT_MS = 300_000;
const TERMINATION_GRACE_MS = 5_000;
let terminationTimer = null;

function terminateChild(child) {
  if (!child || child.exitCode !== null || child.signalCode !== null) return;

  child.kill("SIGTERM");

  if (!terminationTimer) {
    terminationTimer = setTimeout(() => {
      if (child.exitCode === null && child.signalCode === null) {
        child.kill("SIGKILL");
      }
    }, TERMINATION_GRACE_MS);
  }
}

function handleSignal(signal) {
  if (interrupted) return;
  interrupted = signal;
  console.error(`Received ${signal}; stopping isolated test execution.`);
  terminateChild(activeChild);
}

process.on("SIGINT", () => handleSignal("SIGINT"));
process.on("SIGTERM", () => handleSignal("SIGTERM"));

const run = async (cmd, args, extra = {}, capture = false) => {
  if (interrupted) {
    throw new Error(`Execution interrupted by ${interrupted}`);
  }

  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, {
      stdio: capture ? ["ignore", "pipe", "inherit"] : "inherit",
      env: { ...env, ...extra },
    });

    activeChild = child;
    let output = "";
    let timedOut = false;

    const commandTimer = setTimeout(() => {
      timedOut = true;
      console.error(`${cmd} exceeded its execution timeout.`);
      terminateChild(child);
    }, COMMAND_TIMEOUT_MS);

    function clearTimers() {
      clearTimeout(commandTimer);
      clearTimeout(terminationTimer);
      terminationTimer = null;
    }

    if (capture) {
      child.stdout.setEncoding("utf8");
      child.stdout.on("data", chunk => { output += chunk; });
    }

    child.once("error", error => {
      clearTimers();
      activeChild = null;
      reject(error);
    });

    child.once("close", (code, signal) => {
      clearTimers();
      activeChild = null;

      if (interrupted || timedOut || code !== 0) {
        reject(new Error(
          `${cmd} failed or interrupted (${code ?? signal})`
        ));
        return;
      }

      resolve(output.trim());
    });
  });
};

let startupAttempted = false;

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

  await run("initdb", [
    "-D", directory,
    "-A", "trust",
    "-U", "allergy_fixture",
    "--no-locale",
    "-E", "UTF8",
  ]);

  startupAttempted = true;

  await run("pg_ctl", [
    "-D", directory,
    "-l", join(directory, "server.log"),
    "-o", `-h 127.0.0.1 -p ${port} -k ${directory}`,
    "-w", "start",
  ]);


  const bootstrapDirectory = await run("psql", [
    "-h", directory,
    "-p", String(port),
    "-U", "allergy_fixture",
    "-d", "postgres",
    "-X", "-A", "-t",
    "-v", "ON_ERROR_STOP=1",
    "-c", "SHOW data_directory",
  ], {}, true);

  if (realpathSync(bootstrapDirectory) !== realpathSync(directory)) {
    throw new Error("Cluster ownership verification failed before database creation.");
  }

  await run("createdb", [
    "-h", directory,
    "-p", String(port),
    "-U", "allergy_fixture",
    "allergy_audit_isolated",
  ]);

  const actualDirectory = await run("psql", [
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

  await run("./node_modules/.bin/drizzle-kit", [
    "push",
    "--config=drizzle.allergy-isolated.config.ts",
  ], testEnv);

  await run("./node_modules/.bin/jest", [
    "--config", "jest.allergy-isolated.config.ts",
    "--runInBand",
  ], testEnv);

} catch (error) {
  console.error(error.message);
  process.exitCode = 1;

} finally {
  let stopped = !startupAttempted;

  if (startupAttempted) {
    const result = spawnSync("pg_ctl", [
      "-D", directory,
      "-m", "fast",
      "-w", "stop",
    ], {
      env,
      stdio: "inherit",
      timeout: 70_000,
      killSignal: "SIGKILL",
    });

    const status = spawnSync("pg_ctl", [
      "-D", directory,
      "status",
    ], {
      env,
      stdio: "inherit",
      timeout: 70_000,
      killSignal: "SIGKILL",
    });

    stopped = !status.error && status.status === 3;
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
