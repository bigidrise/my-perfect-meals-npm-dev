#!/usr/bin/env node
/**
 * Bundle isolation scanner for scripts/pre-publish-validate.sh (Section 8).
 *
 * Scans built client artifacts for Development URLs, hardcoded Development
 * hosts, and project Development domains while narrowly distinguishing
 * legitimate hostname-suffix detection such as `host.endsWith(".replit.dev")`.
 *
 * Inspects every match positionally so a legitimate `.endsWith(".replit.dev")`
 * check on a minified line can NEVER mask an actual Development URL elsewhere
 * on the same line.
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const DEV_TOKEN_PATTERN = /my-perfect-meals-npm-dev|spock\.replit\.dev|\.?replit\.dev/gi;
const ENDS_WITH_PREFIX_PATTERN = /(?:\?\.|\.)endsWith\(\s*(["'])$/;

/**
 * Returns true ONLY when the matched token is the exact literal `".replit.dev"`
 * passed directly to `.endsWith(".replit.dev")` (or single quotes / optional chaining).
 */
export function isHostnameSuffixCheck(text, matchStart, matchText) {
  if (matchText.toLowerCase() !== ".replit.dev") {
    return false;
  }

  const prefixWindow = text.slice(Math.max(0, matchStart - 32), matchStart);
  const prefixMatch = ENDS_WITH_PREFIX_PATTERN.exec(prefixWindow);
  if (!prefixMatch) {
    return false;
  }

  const quote = prefixMatch[1];
  const suffixWindow = text.slice(
    matchStart + matchText.length,
    matchStart + matchText.length + 16,
  );
  return new RegExp(`^${quote}\\s*\\)`).test(suffixWindow);
}

/**
 * Scans a single file's text and returns all disallowed Development URL/host matches.
 */
export function scanTextForDevUrls(text, filePath = "<memory>") {
  const findings = [];
  DEV_TOKEN_PATTERN.lastIndex = 0;

  let match;
  while ((match = DEV_TOKEN_PATTERN.exec(text)) !== null) {
    const matchText = match[0];
    const matchStart = match.index;

    if (isHostnameSuffixCheck(text, matchStart, matchText)) {
      continue;
    }

    const snippetStart = Math.max(0, matchStart - 40);
    const snippetEnd = Math.min(text.length, matchStart + matchText.length + 40);
    const snippet = text
      .slice(snippetStart, snippetEnd)
      .replace(/\r?\n/g, "\\n");

    findings.push({
      file: filePath,
      index: matchStart,
      match: matchText,
      snippet,
    });
  }

  return findings;
}

function collectNonMapFiles(dir) {
  const files = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...collectNonMapFiles(fullPath));
    } else if (entry.isFile() && !entry.name.endsWith(".map")) {
      files.push(fullPath);
    }
  }
  return files;
}

/**
 * Recursively scans a built bundle directory (excluding `.map` source maps).
 */
export function scanBundleForDevUrls(distDir) {
  const findings = [];
  for (const filePath of collectNonMapFiles(distDir)) {
    const text = fs.readFileSync(filePath, "utf8");
    findings.push(...scanTextForDevUrls(text, filePath));
  }
  return findings;
}

const isMain =
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isMain) {
  const distDir = process.argv[2] || "client/dist";
  const maxLines = Number(process.argv[3] || 5);

  if (!fs.existsSync(distDir) || !fs.statSync(distDir).isDirectory()) {
    console.error(`Bundle directory not found: ${distDir}`);
    process.exit(2);
  }

  const findings = scanBundleForDevUrls(distDir);
  if (findings.length > 0) {
    for (const f of findings.slice(0, maxLines)) {
      console.log(`${f.file}@${f.index}: ...${f.snippet}...`);
    }
    if (findings.length > maxLines) {
      console.log(`...and ${findings.length - maxLines} more finding(s)`);
    }
    process.exit(1);
  }

  process.exit(0);
}
