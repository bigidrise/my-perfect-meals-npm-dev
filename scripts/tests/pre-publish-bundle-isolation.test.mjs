import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import {
  scanTextForDevUrls,
  scanBundleForDevUrls,
} from "../check-bundle-dev-urls.mjs";

const SCRIPT_PATH = path.resolve("scripts/check-bundle-dev-urls.mjs");

test("allows legitimate hostname suffix checks from AppLayout and BusinessWorkspaceLayout", () => {
  const samples = [
    'if (host.endsWith(".replit.dev")) return true;',
    "if (host.endsWith('.replit.dev')) return true;",
    'if (host?.endsWith(".replit.dev")) return true;',
    'e==="app.myperfectmeals.com"||e==="localhost"||e==="127.0.0.1"||e.endsWith(".replit.dev")||e.endsWith(".replit.app")',
    'host.endsWith( ".replit.dev" )',
  ];

  for (const sample of samples) {
    assert.deepEqual(
      scanTextForDevUrls(sample, "app-entry.js"),
      [],
      `Expected no violation for legitimate hostname suffix check: ${sample}`,
    );
  }
});

test("flags concrete Development destination URLs, hosts, and project domains", () => {
  const disallowed = [
    'fetch("https://379eabec-1527-4de0-99b0-f3d40f5cfdad-00-2g5s7ko8rwtcf.spock.replit.dev/api/health")',
    'const url = "http://preview-123.riker.replit.dev/login";',
    'const ws = "wss://preview-123.replit.dev/socket";',
    'const protoRel = "//preview-123.replit.dev/assets/app.js";',
    'const host = "preview-123.spock.replit.dev";',
    'const host2 = "my-workspace.replit.dev";',
    'const apex = "https://replit.dev/api";',
    'const repo = "my-perfect-meals-npm-dev";',
    'const appUrl = "https://my-perfect-meals-npm-dev.replit.app";',
    'if (host.endsWith("spock.replit.dev")) return true;',
    'if (host.endsWith("preview.replit.dev")) return true;',
    'if (host.endsWith(".replit.dev/api")) return true;',
    'const suffix = ".replit.dev"; fetch("https://a" + suffix);',
  ];

  for (const sample of disallowed) {
    const findings = scanTextForDevUrls(sample, "bundle.js");
    assert.ok(
      findings.length > 0,
      `Expected violation for disallowed Development reference: ${sample}`,
    );
  }
});

test("still flags a real Development URL on the same minified line as a legitimate endsWith check", () => {
  const minifiedLine =
    'function l(){const e=window.location.hostname;return e.endsWith(".replit.dev")||e.endsWith(".replit.app")}const API="https://379eabec.spock.replit.dev/api";';
  const findings = scanTextForDevUrls(minifiedLine, "app-entry.js");

  assert.equal(findings.length, 1);
  assert.equal(findings[0].match, "spock.replit.dev");
});

test("directory scan ignores .map files and CLI exits 0 on clean bundle, 1 on dirty bundle", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "mpm-bundle-iso-"));
  try {
    const assetsDir = path.join(tmpDir, "assets");
    fs.mkdirSync(assetsDir, { recursive: true });

    // Clean JS with only legitimate hostname suffix checks
    fs.writeFileSync(
      path.join(assetsDir, "app-entry.js"),
      'function a(e){return e.endsWith(".replit.dev")||e.endsWith(".replit.app")}',
    );
    // Source map containing dev URL must be ignored
    fs.writeFileSync(
      path.join(assetsDir, "app-entry.js.map"),
      '{"sources":["https://foo.spock.replit.dev/src.ts"]}',
    );

    assert.deepEqual(scanBundleForDevUrls(tmpDir), []);

    // CLI exits 0 when clean
    execFileSync(process.execPath, [SCRIPT_PATH, tmpDir], { stdio: "pipe" });

    // Inject concrete dev URL into non-map artifact -> must fail with exit code 1
    fs.writeFileSync(
      path.join(assetsDir, "leaked.js"),
      'export const DEV="https://preview-abc.riker.replit.dev/api";',
    );

    const findings = scanBundleForDevUrls(tmpDir);
    assert.equal(findings.length, 1);
    assert.match(findings[0].file, /leaked\.js$/);

    let failed = false;
    try {
      execFileSync(process.execPath, [SCRIPT_PATH, tmpDir], { stdio: "pipe" });
    } catch (err) {
      failed = true;
      assert.equal(err.status, 1);
      assert.match(String(err.stdout), /leaked\.js/);
    }
    assert.equal(failed, true, "Expected CLI to exit non-zero on dirty bundle");
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("scripts/pre-publish-validate.sh delegates Section 8 to scripts/check-bundle-dev-urls.mjs", () => {
  const script = fs.readFileSync(
    path.resolve("scripts/pre-publish-validate.sh"),
    "utf8",
  );
  assert.match(script, /node scripts\/check-bundle-dev-urls\.mjs "\$DIST_DIR"/);
});
