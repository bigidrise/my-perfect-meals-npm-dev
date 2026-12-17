const test = require("node:test");
const assert = require("node:assert/strict");
const { reconcileClinicalRegistry } = require("./clinical-registry.cjs");

function makeHistoricalRegistry(allStrings, generatedAt = "2026-08-15T04:14:04.222Z") {
  const byFile = {};
  const byCategory = {};
  for (const s of allStrings) {
    if (!byFile[s.file]) byFile[s.file] = [];
    byFile[s.file].push({
      line: s.line,
      text: s.text,
      category: s.category,
      proposedKey: s.proposedKey,
    });
    byCategory[s.category] = (byCategory[s.category] || 0) + 1;
  }
  return {
    _meta: {
      description: "Protected clinical/safety string registry.",
      generatedAt,
      basedOn: "Historical baseline",
      governanceRule: "Requires clinical sign-off.",
    },
    totalClinicalStrings: allStrings.length,
    filesWithClinicalStrings: Object.keys(byFile).length,
    byCategory,
    byFile,
    allStrings,
  };
}

test("localizing or retiring protected strings does not erase historical registry identities", () => {
  const historical = makeHistoricalRegistry([
    {
      file: "client/src/components/MedicalSourcesInfo.tsx",
      line: 42,
      text: "Clinical Background",
      category: "general_clinical",
      proposedKey: "medicalsourcesinfo.clinical_background",
    },
    {
      file: "client/src/pages/AcademyLandingPage.tsx",
      line: 551,
      text: "Clinical Deep Dives",
      category: "general_clinical",
      proposedKey: "academylandingpage.clinical_deep_dives",
    },
    {
      file: "client/src/pages/Learn.tsx",
      line: 1363,
      text: "Real-time diabetic meal adjustment",
      category: "diabetes_glp1",
      proposedKey: "learn.realtime_diabetic_meal_adjustment",
    },
  ]);

  // Simulate post-localization audit where all 3 strings are absent from hardcoded findings.
  const result = reconcileClinicalRegistry({
    existingRegistry: historical,
    findings: [],
    reachMap: new Map(),
    nowIso: "2026-12-17T23:00:00.000Z",
  });

  assert.equal(result.preservedCount, 3);
  assert.equal(result.added.length, 0);
  assert.equal(result.registry.totalClinicalStrings, 3);
  assert.deepEqual(
    result.registry.allStrings.map((s) => s.proposedKey),
    [
      "medicalsourcesinfo.clinical_background",
      "academylandingpage.clinical_deep_dives",
      "learn.realtime_diabetic_meal_adjustment",
    ]
  );
  // Idempotent timestamp preservation when nothing new is added.
  assert.equal(result.registry._meta.generatedAt, "2026-08-15T04:14:04.222Z");
});

test("duplicate historical occurrences on distinct lines survive regeneration verbatim", () => {
  const historical = makeHistoricalRegistry([
    {
      file: "client/src/pages/OnboardingV3.tsx",
      line: 823,
      text: "not a medical protocol",
      category: "general_clinical",
      proposedKey: "onboardingv3.not_a_medical_protocol",
    },
    {
      file: "client/src/pages/OnboardingV3.tsx",
      line: 867,
      text: "not a medical protocol",
      category: "general_clinical",
      proposedKey: "onboardingv3.not_a_medical_protocol",
    },
  ]);

  const result = reconcileClinicalRegistry({
    existingRegistry: historical,
    findings: [
      {
        relPath: "client/src/pages/OnboardingV3.tsx",
        line: 901,
        original: "not a medical protocol",
        classification: "CLINICAL_SAFETY",
        proposedKey: "onboardingv3.not_a_medical_protocol",
      },
    ],
    reachMap: new Map([["client/src/pages/OnboardingV3.tsx", "ACTIVE"]]),
  });

  assert.equal(result.added.length, 0);
  assert.equal(result.registry.allStrings.length, 2);
  assert.deepEqual(
    result.registry.allStrings.map((s) => s.line),
    [823, 867]
  );
});

test("new clinical findings are appended additively and key collisions disambiguate without mutating history", () => {
  const historical = makeHistoricalRegistry([
    {
      file: "client/src/pages/profile/EditProfilePage.tsx",
      line: 1341,
      text: "not a substitute for your prescribing doctor's guidance",
      category: "general_clinical",
      proposedKey: "editprofilepage.not_a_substitute_for_4",
    },
  ]);

  const findings = [
    {
      relPath: "client/src/pages/profile/EditProfilePage.tsx",
      line: 1600,
      original: "not a substitute for your clinician's medical judgment",
      classification: "CLINICAL_SAFETY",
      proposedKey: "editprofilepage.not_a_substitute_for_4",
    },
    {
      relPath: "client/src/components/pro/ClinicalDirectiveReviewPanel.tsx",
      line: 88,
      original: "Physician clinical directive requires acknowledgement",
      classification: "CLINICAL_SAFETY",
      proposedKey: "clinicaldirectivereviewpanel.physician_clinical_directive_requires",
    },
  ];
  const reachMap = new Map([
    ["client/src/pages/profile/EditProfilePage.tsx", "ACTIVE"],
    ["client/src/components/pro/ClinicalDirectiveReviewPanel.tsx", "ACTIVE"],
  ]);

  const first = reconcileClinicalRegistry({
    existingRegistry: historical,
    findings,
    reachMap,
    nowIso: "2026-12-17T23:00:00.000Z",
  });

  assert.equal(first.preservedCount, 1);
  assert.equal(first.added.length, 2);
  assert.equal(first.collisions.length, 1);
  assert.equal(first.collisions[0].baseKey, "editprofilepage.not_a_substitute_for_4");
  assert.equal(first.collisions[0].assignedKey, "editprofilepage.not_a_substitute_for_4_2");
  // Historical entry untouched.
  assert.equal(first.registry.allStrings[0].proposedKey, "editprofilepage.not_a_substitute_for_4");
  assert.equal(
    first.registry.allStrings[0].text,
    "not a substitute for your prescribing doctor's guidance"
  );

  // Second run is strictly deterministic and idempotent.
  const second = reconcileClinicalRegistry({
    existingRegistry: first.registry,
    findings,
    reachMap,
    nowIso: "2026-12-18T00:00:00.000Z",
  });
  assert.equal(second.added.length, 0);
  assert.equal(second.collisions.length, 0);
  assert.deepEqual(second.registry, first.registry);
});

test("conflicting identities already inside an existing registry fail explicitly", () => {
  const corrupted = makeHistoricalRegistry([
    {
      file: "client/src/pages/Example.tsx",
      line: 10,
      text: "Original medical warning",
      category: "allergy_safety",
      proposedKey: "example.warning",
    },
    {
      file: "client/src/pages/Example.tsx",
      line: 20,
      text: "Different medical warning",
      category: "allergy_safety",
      proposedKey: "example.warning",
    },
  ]);

  assert.throws(
    () => reconcileClinicalRegistry({ existingRegistry: corrupted, findings: [], reachMap: new Map() }),
    /identity collision/i
  );
});

test("completeness check detects unregistered clinical candidates without mutating existing registry", () => {
  const existing = makeHistoricalRegistry([
    {
      file: "client/src/pages/Existing.tsx",
      line: 10,
      text: "Consult your doctor before changing medication.",
      category: "medication",
      proposedKey: "existing.consult_doctor",
    },
  ]);
  const incomingFindings = [
    {
      relPath: "client/src/pages/NewClinicalSurface.tsx",
      line: 44,
      original: "Warning: severe peanut allergy risk detected.",
      classification: "CLINICAL_SAFETY",
      proposedKey: "newclinicalsurface.warning_severe_peanut_allergy",
    },
  ];
  const reachMap = new Map([["client/src/pages/NewClinicalSurface.tsx", "ACTIVE"]]);
  const result = reconcileClinicalRegistry({
    existingRegistry: existing,
    findings: incomingFindings,
    reachMap,
  });

  // Completeness enforcement in i18n-clinical-registry.ts --check fails whenever added.length > 0.
  assert.equal(result.added.length, 1);
  assert.equal(result.added[0].proposedKey, "newclinicalsurface.warning_severe_peanut_allergy");
  assert.equal(existing.allStrings.length, 1);
});
