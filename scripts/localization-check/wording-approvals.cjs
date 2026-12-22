// Approval pathway for protected interface wording. An approval covers one exact
// finding (owner + kind + key) with exact EN/ES fingerprints. It never covers
// missing translations, unconnected interface text, or a clinical-registry string
// unless that exact EN/ES pair is already released in the comparison base.
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { lookup } = require("./resources.cjs");
const approvalsPath = "docs/localization/protected-wording-approvals.json";
const hash = text => crypto.createHash("sha256").update(text).digest("hex");
const day = value => /^\d{4}-\d{2}-\d{2}$/.test(value || "") &&
  !Number.isNaN(Date.parse(value)) && new Date(value).toISOString().startsWith(value);

function applyApprovals({ root, findings, resources, releasedResources, protectedTexts, normalize, today }) {
  const file = path.join(root, approvalsPath);
  if (!fs.existsSync(file)) return { findings, approved: [] };
  const document = JSON.parse(fs.readFileSync(file, "utf8"));
  if (document.version !== 1 || !Array.isArray(document.approvals)) throw Error(`Invalid ${approvalsPath}`);
  const read = name => fs.readFileSync(path.join(root, name), "utf8");
  const released = new Set();
  const collect = (en, es) => {
    for (const [key, value] of Object.entries(en || {})) {
      if (typeof value === "string") released.add(JSON.stringify([value, es?.[key]]));
      else if (value && typeof value === "object") collect(value, es?.[key]);
    }
  };
  collect(releasedResources.en, releasedResources.es);
  const seen = new Set(), approved = [];
  let remaining = findings;
  for (const approval of document.approvals) {
    const { owner, kind, text, evidence, approvedBy, approvedOn, expiresOn, scope } = approval;
    const id = JSON.stringify([owner, kind, text]);
    const fail = reason => { throw Error(`Wording approval rejected (${reason}): ${owner} ${text}`); };
    if (seen.has(id)) fail("duplicate");
    seen.add(id);
    const occurrences = approval.occurrences ?? 1;
    if (!owner || !text || !["resource", "connection", "property:message"].includes(kind) ||
      scope !== "product-interface-wording" || !approvedBy?.trim() ||
      !Number.isInteger(occurrences) || occurrences < 1) fail("incomplete or unsupported");
    if (!day(approvedOn) || !day(expiresOn) || expiresOn <= approvedOn ||
      Date.parse(expiresOn) - Date.parse(approvedOn) > 366 * 864e5) fail("dates missing or longer than one year");
    if (approvedOn > today) fail("not yet effective");
    if (expiresOn < today) fail("expired; renew the review");
    if (owner.includes("..") || !fs.existsSync(path.join(root, owner))) fail("usage no longer exists");

    let english, spanish;
    if (kind === "property:message") {
      english = text; spanish = approval.spanish;
      const source = read(owner);
      if (!spanish || !source.includes(english) || !source.includes(spanish)) fail("EN/ES wording not in source");
    } else {
      const [namespace, key] = text.split(/:(.*)/s);
      english = lookup(resources, "en", namespace, key);
      spanish = lookup(resources, "es", namespace, key);
    }
    if (typeof english !== "string" || typeof spanish !== "string") fail("resource missing");
    if (hash(english) !== approval.enSha256 || hash(spanish) !== approval.esSha256)
      fail("wording changed; renewed review required");
    if (protectedTexts.has(normalize(english)) && !released.has(JSON.stringify([english, spanish])))
      fail("registered clinical string requires clinical review");
    if (!evidence?.startsWith("docs/localization/") || evidence.includes("..") ||
      !fs.existsSync(path.join(root, evidence))) fail("review record missing");
    const record = read(evidence);
    if (!record.includes(english) || !record.includes(spanish)) fail("review record lacks the exact EN/ES wording");

    const allowed = kind === "property:message" ? "review" : "protected-review";
    let left = occurrences;
    remaining = remaining.filter(item => {
      if (!left || item.owner !== owner || item.kind !== kind || item.text !== text ||
        item.classification !== allowed) return true;
      left--;
      approved.push({ ...item, approvedBy, approvedOn, expiresOn, evidence });
      return false;
    });
  }
  return { findings: remaining, approved };
}
module.exports = { applyApprovals, approvalsPath, hash };
