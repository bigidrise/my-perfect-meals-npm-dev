const ALLOWED_REACHABILITY = new Set(["ACTIVE", "CONDITIONAL", "HIDDEN_RESERVED"]);

function categorise(text) {
  if (/diabet|glp.?1|insulin|glucose|HbA1c|semaglutide/i.test(text)) return "diabetes_glp1";
  if (/medication|dosage|prescription|drug|treatment/i.test(text)) return "medication";
  if (/pregnan|trimester|infant|toddler|pediatric|newborn/i.test(text)) return "pregnancy_pediatric";
  if (/allerg|anaphyl|contraindication|warning/i.test(text)) return "allergy_safety";
  if (/cholesterol|triglyceride|thyroid|hormone|creatinine|lab|A1c/i.test(text)) return "lab_biometric";
  return "general_clinical";
}

/**
 * Reconciles protected historical clinical registry entries with incoming
 * audit findings in an additive, non-destructive, deterministic manner.
 *
 * Guarantees:
 * - No historical entry is ever deleted, re-keyed, or mutated.
 * - Duplicate occurrences on distinct lines are preserved verbatim.
 * - Conflicting identities inside the existing registry throw explicitly.
 * - Incoming findings whose proposedKey collides with an existing key mapped
 *   to different source text are recorded in `collisions` and disambiguated
 *   with a numeric suffix (`_2`, `_3`, ...) without altering historical keys.
 * - Re-running on unchanged inputs is deterministic and idempotent.
 */
function reconcileClinicalRegistry({
  existingRegistry = null,
  findings = [],
  reachMap = new Map(),
  nowIso = new Date().toISOString(),
}) {
  const existingStrings = Array.isArray(existingRegistry?.allStrings)
    ? existingRegistry.allStrings
    : [];

  const keyToText = new Map();
  const baseKeyTextToKey = new Map();
  const existingFileText = new Set();
  const preserved = [];

  for (const entry of existingStrings) {
    const prevText = keyToText.get(entry.proposedKey);
    if (prevText !== undefined && prevText !== entry.text) {
      throw new Error(
        `Clinical registry identity collision in existing registry: key "${entry.proposedKey}" maps to conflicting source texts.`
      );
    }
    keyToText.set(entry.proposedKey, entry.text);
    baseKeyTextToKey.set(`${entry.proposedKey}\u0000${entry.text}`, entry.proposedKey);
    existingFileText.add(`${entry.file}\u0000${entry.text}`);
    preserved.push({
      file: entry.file,
      line: entry.line,
      text: entry.text,
      category: entry.category || categorise(entry.text),
      proposedKey: entry.proposedKey,
    });
  }

  const clinicalFindings = findings.filter((f) => {
    if (f.classification !== "CLINICAL_SAFETY") return false;
    const reach = reachMap instanceof Map ? reachMap.get(f.relPath) : reachMap?.[f.relPath];
    return ALLOWED_REACHABILITY.has(reach ?? "");
  });

  const added = [];
  const collisions = [];

  for (const f of clinicalFindings) {
    const fileTextKey = `${f.relPath}\u0000${f.original}`;
    if (existingFileText.has(fileTextKey)) {
      continue;
    }

    const base = f.proposedKey;
    const composite = `${base}\u0000${f.original}`;
    let assignedKey = baseKeyTextToKey.get(composite);

    if (!assignedKey) {
      let candidate = base;
      let n = 2;
      if (keyToText.has(candidate) && keyToText.get(candidate) !== f.original) {
        const conflictingText = keyToText.get(candidate);
        while (keyToText.has(candidate) && keyToText.get(candidate) !== f.original) {
          candidate = `${base}_${n++}`;
        }
        collisions.push({
          file: f.relPath,
          line: f.line,
          baseKey: base,
          assignedKey: candidate,
          incomingText: f.original,
          existingText: conflictingText,
        });
      }
      keyToText.set(candidate, f.original);
      baseKeyTextToKey.set(composite, candidate);
      assignedKey = candidate;
    }

    const newEntry = {
      file: f.relPath,
      line: f.line,
      text: f.original,
      category: categorise(f.original),
      proposedKey: assignedKey,
    };
    preserved.push(newEntry);
    added.push(newEntry);
    existingFileText.add(fileTextKey);
  }

  // Final hard invariant: one proposedKey <-> one source text across entire registry.
  const seen = new Map();
  for (const entry of preserved) {
    const prev = seen.get(entry.proposedKey);
    if (prev !== undefined && prev !== entry.text) {
      throw new Error(
        `FATAL: duplicate clinical key "${entry.proposedKey}" maps to different source texts.`
      );
    }
    seen.set(entry.proposedKey, entry.text);
  }

  const byFile = {};
  const byCategory = {};
  for (const entry of preserved) {
    if (!byFile[entry.file]) byFile[entry.file] = [];
    byFile[entry.file].push({
      line: entry.line,
      text: entry.text,
      category: entry.category,
      proposedKey: entry.proposedKey,
    });
    byCategory[entry.category] = (byCategory[entry.category] ?? 0) + 1;
  }

  const generatedAt =
    added.length === 0 && existingRegistry?._meta?.generatedAt
      ? existingRegistry._meta.generatedAt
      : nowIso;

  const registry = {
    _meta: {
      description:
        existingRegistry?._meta?.description ??
        "Protected clinical/safety string registry. Strings here cannot be auto-migrated. Require qualified medical translator + clinical review.",
      generatedAt,
      basedOn:
        "Additive reconciliation of protected historical clinical registry × Step 1A audit (CLINICAL_SAFETY class) × Step 1B reachability (ACTIVE/CONDITIONAL/HIDDEN_RESERVED surfaces)",
      governanceRule:
        existingRegistry?._meta?.governanceRule ??
        "Any change to these strings in any locale file requires a [clinical-translation] PR annotation and clinical reviewer sign-off.",
    },
    totalClinicalStrings: preserved.length,
    filesWithClinicalStrings: Object.keys(byFile).length,
    byCategory,
    byFile,
    allStrings: preserved,
  };

  return {
    registry,
    preservedCount: existingStrings.length,
    added,
    collisions,
  };
}

module.exports = { categorise, reconcileClinicalRegistry, ALLOWED_REACHABILITY };
