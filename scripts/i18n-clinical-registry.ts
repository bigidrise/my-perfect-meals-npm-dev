#!/usr/bin/env tsx
/**
 * Clinical String Registry Generator — Phase 0 Localization Infrastructure
 *
 * Reads the Step 1A audit report and Step 1B reachability report and
 * additively reconciles CLINICAL_SAFETY-tagged strings into the protected
 * clinical registry without ever erasing historical protected identities.
 *
 * The registry serves as the authoritative list of strings that:
 *   - Cannot be modified by automated migration tooling
 *   - Require qualified clinical/medical review before translation
 *   - Are validated by GATE_07 in the Phase 0 validator
 *
 * Usage:
 *   npx tsx scripts/i18n-clinical-registry.ts           # additive update in place
 *   npx tsx scripts/i18n-clinical-registry.ts --check   # non-destructive CI verification
 *   npx tsx scripts/i18n-clinical-registry.ts --out <p> # write reconciled output to <p>
 *
 * Output: docs/localization/clinical-registry.json
 */

import fs from "fs";
import path from "path";
import { createRequire } from "node:module";

const requireRegistry = createRequire(import.meta.url);
const { reconcileClinicalRegistry } = requireRegistry("./localization-check/clinical-registry.cjs");

const args = process.argv.slice(2);
const CHECK_ONLY = args.includes("--check");
const outFlagIdx = args.indexOf("--out");
const OUT_DIR = path.resolve("docs/localization");
const DEFAULT_REGISTRY_PATH = path.join(OUT_DIR, "clinical-registry.json");
const OUT_PATH = outFlagIdx !== -1 && args[outFlagIdx + 1]
  ? path.resolve(args[outFlagIdx + 1])
  : DEFAULT_REGISTRY_PATH;

const REPORT_1A = path.resolve("scripts/i18n-audit-report.json");
const REPORT_1B = path.resolve("scripts/i18n-reachability-report.json");

const report1A = JSON.parse(fs.readFileSync(REPORT_1A, "utf8"));
const report1B = JSON.parse(fs.readFileSync(REPORT_1B, "utf8"));

const reachMap = new Map(
  (report1B.files ?? []).map((f: { relPath: string; classification: string }) => [f.relPath, f.classification])
);

const existingRegistry = fs.existsSync(DEFAULT_REGISTRY_PATH)
  ? JSON.parse(fs.readFileSync(DEFAULT_REGISTRY_PATH, "utf8"))
  : null;

const { registry, preservedCount, added, collisions } = reconcileClinicalRegistry({
  existingRegistry,
  findings: report1A.findings ?? [],
  reachMap,
});

if (collisions.length > 0) {
  console.warn(`  [clinical-registry] Detected ${collisions.length} key collision(s); historical keys preserved and incoming keys disambiguated:`);
  for (const c of collisions) {
    console.warn(`    - ${c.file}:${c.line} "${c.baseKey}" -> "${c.assignedKey}"`);
  }
}

if (!CHECK_ONLY) {
  fs.mkdirSync(path.dirname(OUT_PATH), { recursive: true });
  fs.writeFileSync(OUT_PATH, JSON.stringify(registry, null, 2));
}

console.log("═══════════════════════════════════════════════════════════");
console.log(CHECK_ONLY ? "  CLINICAL STRING REGISTRY CHECK (NON-DESTRUCTIVE)" : "  CLINICAL STRING REGISTRY RECONCILED");
console.log("═══════════════════════════════════════════════════════════");
console.log(`  Preserved historical entries:     ${preservedCount}`);
console.log(`  Newly added clinical entries:     ${added.length}`);
console.log(`  Key collisions disambiguated:     ${collisions.length}`);
console.log(`  Total protected clinical strings: ${registry.totalClinicalStrings}`);
console.log(`  Files containing clinical copy:   ${registry.filesWithClinicalStrings}`);
console.log("");
console.log("  By category:");
for (const [cat, count] of Object.entries(registry.byCategory)) {
  console.log(`    ${cat.padEnd(25)} ${count}`);
}
console.log("");
console.log(CHECK_ONLY ? `  Verified (no file written): ${DEFAULT_REGISTRY_PATH}` : `  Output: ${OUT_PATH}`);
console.log("  These strings require clinical review before any translation.");
console.log("═══════════════════════════════════════════════════════════\n");

if (CHECK_ONLY && added.length > 0) {
  console.error(`FAIL: Clinical registry is incomplete — ${added.length} unregistered clinical candidate(s) found:`);
  for (const item of added) {
    console.error(`  - ${item.file}:${item.line} #${item.proposedKey} "${item.text.slice(0, 80)}${item.text.length > 80 ? "…" : ""}"`);
  }
  console.error("Run `npx tsx scripts/i18n-clinical-registry.ts` to reconcile additively, then review and commit.");
  process.exit(1);
}
