const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const crypto = require("node:crypto");
const { analyze, introduced } = require("./analyze.cjs");
const { loadResources } = require("./resources.cjs");
const { loadDisplayOwners } = require("./display-owners.cjs");
const { auditContext } = require("./audit-context.cjs");
const { validateSourceDispositions, hasSourceDisposition } = require("./clinical-source.cjs");
const read = file => fs.readFileSync(file, "utf8");
const resources = loadResources(read);
const displays = loadDisplayOwners(read, resources);
const owner = "client/src/components/BoundedFixture.tsx";
const scan = (source, dictionaries = resources, owners = displays, protectedTexts = new Set()) =>
  analyze(owner, source, dictionaries, protectedTexts, owners);
const digest = text => crypto.createHash("sha256").update(text).digest("hex");

test("translated navigation props resolve their actual EN/ES owner, including import aliases", () => {
  const source = `import { BackNavigationLabel as Label } from "@/components/navigation/BackNavigationLabel";
    export const X = () => <Label label="Back to Tutorials" />;`;
  assert.deepEqual(scan(source), []);
});
test("unknown labels, arbitrary same-named components and spread props remain findings", () => {
  for (const source of [
    `import { BackNavigationLabel } from "@/components/navigation/BackNavigationLabel"; const X=()=> <BackNavigationLabel label="New unconnected label" />`,
    `import { BackNavigationLabel } from "other-package"; const X=()=> <BackNavigationLabel label="Back to Tutorials" />`,
    `import { BackNavigationLabel } from "@/components/navigation/BackNavigationLabel"; const X=()=> <BackNavigationLabel {...props} label="Back to Tutorials" />`,
  ]) assert.equal(scan(source).length, 1);
});
test("conditional/fallback closed labels connect without hiding unknown branches or arguments", () => {
  const imported = `import { BackNavigationLabel } from "@/components/navigation/BackNavigationLabel";`;
  assert.deepEqual(scan(`${imported} const X=()=> <BackNavigationLabel label={isCat ? "My Perfect Cat" : "My Perfect Dog"} />`), []);
  assert.deepEqual(scan(`${imported} const X=()=> <BackNavigationLabel label={label || "Hub"} />`), []);
  assert.equal(scan(`${imported} const X=()=> <BackNavigationLabel label={flag ? "Back to Tutorials" : "New unconnected label"} />`)[0].text, "New unconnected label");
  assert.equal(scan(`${imported} const X=()=> <BackNavigationLabel label={unknown("Hub")} />`)[0].text, "Hub");
});
test("missing Spanish cannot borrow the closed-component connection", () => {
  const broken = structuredClone(resources);
  delete broken.es.consumerJourney["Back to Tutorials"];
  const owners = loadDisplayOwners(read, broken);
  const source = `import { BackNavigationLabel } from "@/components/navigation/BackNavigationLabel";
    const X=()=> <BackNavigationLabel label="Back to Tutorials" />`;
  assert.equal(scan(source, broken, owners)[0].classification, "interface");
});
test("changed shared renderer fails closed instead of retaining an exemption", () => {
  const owners = loadDisplayOwners(file => read(file).replace("sources.has(label) ? t(label) : label", "label"), resources);
  const source = `import { BackNavigationLabel } from "@/components/navigation/BackNavigationLabel";
    const X=()=> <BackNavigationLabel label="Back to Tutorials" />`;
  assert.equal(scan(source, resources, owners).length, 1);
});
test("translated clinical display names retain protected-review findings", () => {
  const source = `import { ClinicalSupportLabel } from "@/components/ClinicalSupportLabel";
    const X=()=> <ClinicalSupportLabel label="Active Clinical Supports:" />`;
  assert.equal(scan(source)[0].classification, "protected-review");
});
test("enum comparison operands are not copy, but actual rendered branches still are", () => {
  const found = scan(`const X=()=> <p aria-label={phase === "idle" ? "Choose product" : "Stop search"}>
    {sex === "male" ? "Ready to continue" : "Waiting for input"}</p>`);
  assert.deepEqual(found.map(x => x.text).sort(),
    ["Choose product", "Stop search", "Ready to continue", "Waiting for input"].sort());
});
test("an enum that is actually displayed remains a finding", () => {
  assert.ok(scan(`const X=()=> <option value="Other">Other</option>`).some(x => x.text === "Other"));
});
test("runtime-only templates add no authored copy; templates with words still fail", () => {
  assert.deepEqual(scan('const X=()=> <span>{`${name}`}</span>'), []);
  assert.ok(scan('const X=()=> <span>{`Hello ${name}`}</span>').some(x => x.text.includes("Hello")));
});
test("legacy ratchet excludes TypeScript syntax without losing real JSX/config candidates", () => {
  const source = `type P = { accept: () => void | Promise<void> };
    const item = { title: "Visible title" };
    const X=()=> <section title="Visible tooltip">Visible heading</section>;`;
  const context = auditContext(source, owner);
  assert.equal(context(source.indexOf("void | Promise"), "text"), false);
  assert.equal(context(source.indexOf("Visible heading"), "text"), true);
  assert.equal(context(source.indexOf("Visible tooltip"), "prop"), true);
  assert.equal(context(source.indexOf("Visible title"), "config"), true);
});
test("legacy ratchet recognizes only the actual bound display prop", () => {
  const source = `import { BackNavigationLabel } from "@/components/navigation/BackNavigationLabel";
    const X=()=> <><BackNavigationLabel label="Back to Tutorials" /><button title="New tooltip">New text</button></>;`;
  const context = auditContext(source, owner, displays);
  assert.equal(context(source.indexOf("Back to Tutorials"), "prop"), false);
  assert.equal(context(source.indexOf("New tooltip"), "prop"), true);
});
test("clinical review and duplicate multiplicity are not suppressed by detection repairs", () => {
  const protectedCopy = `import { useTranslation } from "react-i18next";
    function X(){const {t}=useTranslation();return <p>{t("new.clinical")}</p>}`;
  const dictionaries = structuredClone(resources);
  dictionaries.en.translation.new = { clinical: "Clinical guidance" };
  dictionaries.es.translation.new = { clinical: "Orientación clínica" };
  assert.equal(scan(protectedCopy, dictionaries)[0].classification, "protected-review");
  const before = scan("const X=()=> <p>Visible heading</p>");
  const after = scan("const X=()=> <><p>Visible heading</p><p>Visible heading</p></>");
  assert.equal(introduced(before, after).length, 1);
});

function retirement(source = "export const X = () => null;") {
  const entry = {
    file: owner, proposedKey: "old.heading", text: "Retired Clinical Heading",
    disposition: "retired", sourceSha256: digest(source),
    reason: "Approved retirement of an already removed section.",
    evidence: "docs/localization/fixture-review.md",
  };
  return { source, entry, registry: { allStrings: [{ ...entry }] }, document: { version: 1, entries: [entry] } };
}
test("retirement is exact, source-hash-bound and keeps registry identity", () => {
  const f = retirement(), original = JSON.stringify(f.registry);
  assert.equal(validateSourceDispositions(f.registry, f.document, file => file === owner ? f.source : "Reviewed", resources).size, 1);
  assert.equal(JSON.stringify(f.registry), original);
  assert.throws(() => validateSourceDispositions({ allStrings: [] }, f.document, () => f.source, resources), /identity/);
  assert.throws(() => validateSourceDispositions(f.registry, f.document, () => f.source + " ", resources), /renewed review/);
});
test("a retired reference cannot be reactivated even with an updated source hash", () => {
  const f = retirement(`const title = "Retired Clinical Heading";`);
  assert.throws(() => validateSourceDispositions(f.registry, f.document, file => file === owner ? f.source : "Reviewed", resources), /active again/);
});
test("localized ownership requires exact English, Spanish and a recognized bound call", () => {
  const source = `import {useTranslation} from "react-i18next";
    function X(){const {t}=useTranslation();return <p>{t("diabeticBuilder.backLabel")}</p>}`;
  const f = retirement(source);
  Object.assign(f.entry, { text: "Diabetes Hub", disposition: "localized-display-owner",
    resource: { namespace: "translation", key: "diabeticBuilder.backLabel" } });
  f.registry.allStrings = [{ ...f.entry }];
  const reader = file => file === owner ? source : "Reviewed source move";
  assert.equal(validateSourceDispositions(f.registry, f.document, reader, resources).size, 1);
  const broken = source.replace('const {t}=useTranslation();', 'const t=unknown;');
  f.entry.sourceSha256 = digest(broken);
  assert.throws(() => validateSourceDispositions(f.registry, f.document,
    file => file === owner ? broken : "Reviewed source move", resources), /recognized bound translation/);
});
test("all approved current source dispositions validate without clearing unresolved clinical holds", () => {
  const registry = JSON.parse(read("docs/localization/clinical-registry.json"));
  const document = JSON.parse(read("docs/localization/release-source-dispositions.json"));
  const accepted = validateSourceDispositions(registry, document, read, resources);
  assert.equal(accepted.size, 20);
  assert.equal([...accepted.values()].filter(x => x === "retired").length, 7);
  assert.equal([...accepted.values()].filter(x => x === "localized-display-owner").length, 5);
  assert.equal([...accepted.values()].filter(x => x === "localized-rich-text-owner").length, 8);
  const missing = registry.allStrings.filter(entry =>
    !read(entry.file).includes(entry.text) && !hasSourceDisposition(accepted, entry));
  const originalThirteenHolds = [
    "safetyguardtoggle.allergy_protection_disabled_for",
    "safetyguardtoggle.allergy_protection",
    "safetypinmodal.temporarily_disable_allergy_protection",
    "safetypinmodal.allergy_protection_turns_back",
    "safetypinmodal.medical_and_clinical_rules",
    "safetypinmodal.allergy_protection_remains_enabled",
    "learn.realtime_diabetic_meal_adjustment",
    "learn.glucoseguard_is_for_diabetics",
    "learn.starch_guard_is_about",
    "chefskitchenpage.medical_safety",
    "editprofilepage.protocol_controlled_by_your_2",
    "editprofilepage.metabolic_medication_support_nutritional",
    "editprofilepage.not_a_substitute_for_4",
  ];
  const additionalUnresolvedClinicalObligations = [
    "glucoseguardexplainermodal.balanced_diabeticfriendly_meal_moderate",
    "glucoseguardexplainermodal.most_recent_blood_glucose",
    "consumerwelcome.if_you_have_any",
    "consumerwelcome.this_app_does_not",
    "myperfectpregnancypage.symptom_support_nausea_heartburn",
  ];
  assert.deepEqual(
    missing.map(entry => entry.proposedKey).sort(),
    [...originalThirteenHolds, ...additionalUnresolvedClinicalObligations].sort(),
  );
});

test("delegated localization ownership verifies import, render, hash, and bound call and rejects invalid owners", () => {
  const wrapperFile = "client/src/pages/ExamplePartnerHub.tsx";
  const ownerFile = "client/src/components/partnerships/ExamplePartnershipsView.tsx";
  const wrapperSource = `import { ExamplePartnershipsView } from "@/components/partnerships/ExamplePartnershipsView";
    export default function ExamplePartnerHub() { return <ExamplePartnershipsView mode="public" />; }`;
  const ownerSource = `import { useTranslation } from "react-i18next";
    export function ExamplePartnershipsView() { const { t } = useTranslation(); return <h2>{t("partnershipsLanding.additional.healthcare")}</h2>; }`;
  const makeFixture = (overrides = {}) => {
    const entry = {
      file: wrapperFile,
      proposedKey: "examplepartnerhub.healthcare_clinical_partnerships",
      text: "Healthcare & Clinical Partnerships",
      disposition: "localized-display-owner",
      sourceSha256: digest(wrapperSource),
      reason: "Delegated test fixture",
      evidence: "docs/localization/release-recovery-clinical-source-review.md",
      delegatedOwner: {
        file: ownerFile,
        component: "ExamplePartnershipsView",
        sourceSha256: digest(ownerSource),
      },
      resource: {
        namespace: "translation",
        key: "partnershipsLanding.additional.healthcare",
      },
      ...overrides,
    };
    return {
      registry: { allStrings: [{ file: entry.file, line: 10, proposedKey: entry.proposedKey, text: entry.text }] },
      document: { version: 1, entries: [entry] },
    };
  };
  const makeReader = (w = wrapperSource, o = ownerSource) => (p) =>
    p === wrapperFile ? w : p === ownerFile ? o : "Evidence";

  // Positive: exact import + render + matching hashes + bound translation call passes
  const valid = makeFixture();
  assert.equal(validateSourceDispositions(valid.registry, valid.document, makeReader(), resources).size, 1);

  // Negative 1: stale delegated owner SHA fails
  const staleOwner = makeFixture({
    delegatedOwner: { file: ownerFile, component: "ExamplePartnershipsView", sourceSha256: "0".repeat(64) },
  });
  assert.throws(
    () => validateSourceDispositions(staleOwner.registry, staleOwner.document, makeReader(), resources),
    /Delegated owner needs renewed review/,
  );

  // Negative 2: unimported / unrendered delegated component fails
  const unrenderedWrapper = `import { ExamplePartnershipsView } from "@/components/partnerships/ExamplePartnershipsView";
    export default function ExamplePartnerHub() { return <div />; }`;
  const unrendered = makeFixture({ sourceSha256: digest(unrenderedWrapper) });
  assert.throws(
    () => validateSourceDispositions(unrendered.registry, unrendered.document, makeReader(unrenderedWrapper), resources),
    /not imported and rendered/,
  );

  // Negative 3: unrelated delegated component without bound translation call fails
  const unboundOwner = `export function ExamplePartnershipsView() { return <h2>Other</h2>; }`;
  const unbound = makeFixture({
    delegatedOwner: { file: ownerFile, component: "ExamplePartnershipsView", sourceSha256: digest(unboundOwner) },
  });
  assert.throws(
    () => validateSourceDispositions(unbound.registry, unbound.document, makeReader(wrapperSource, unboundOwner), resources),
    /no recognized bound translation call/,
  );

  // Negative 4: path traversal / invalid delegated owner path fails
  const badPath = makeFixture({
    delegatedOwner: { file: "../outside.tsx", component: "ExamplePartnershipsView", sourceSha256: digest(ownerSource) },
  });
  assert.throws(
    () => validateSourceDispositions(badPath.registry, badPath.document, makeReader(), resources),
    /Invalid delegated owner specification/,
  );
});

test("bound Trans components retain protected clinical review", () => {
  const source = `import { Trans } from "react-i18next";
    const X = () => <Trans ns="onboarding" i18nKey="thyroidGuidanceRich"
      components={[<span />, <span />]} />;`;
  assert.ok(scan(source).some(item =>
    item.kind === "connection" &&
    item.text === "onboarding:thyroidGuidanceRich" &&
    item.classification === "protected-review"));
});

test("rich-text translation connections reject missing Spanish resources", () => {
  const broken = structuredClone(resources);
  delete broken.es.onboarding.thyroidGuidanceRich;
  const source = `import { Trans } from "react-i18next";
    const X = () => <Trans ns="onboarding" i18nKey="thyroidGuidanceRich"
      components={[<span />, <span />]} />;`;
  assert.ok(scan(source, broken).some(item =>
    item.text === "onboarding:thyroidGuidanceRich" &&
    item.classification === "missing-connection"));
});

test("unrelated Trans components cannot claim clinical translation ownership", () => {
  const source = `import { Trans } from "other-package";
    const X = () => <Trans ns="onboarding" i18nKey="thyroidGuidanceRich"
      components={[<span />, <span />]} />;`;
  assert.ok(!scan(source).some(item =>
    item.kind === "connection" &&
    item.text === "onboarding:thyroidGuidanceRich" &&
    item.classification === "protected-review"));
});

test("rich-text paragraphs preserve embedded registered clinical phrases", () => {
  const source = `import { Trans } from "react-i18next";
    const X = () => <Trans ns="onboarding" i18nKey="hormoneGuidanceRich"
      components={[<span />, <span />]} />;`;
  const protectedTexts = new Set(["not a medical protocol"]);
  assert.ok(scan(source, resources, displays, protectedTexts).some(item =>
    item.kind === "connection" &&
    item.text === "onboarding:hormoneGuidanceRich" &&
    item.classification === "protected-review"));
});

test("rich-text translations reject mismatched component markup", () => {
  const broken = structuredClone(resources);
  broken.es.onboarding.thyroidGuidanceRich =
    broken.es.onboarding.thyroidGuidanceRich.replace(/<\/?1>/g, "");
  const source = `import { Trans } from "react-i18next";
    const X = () => <Trans ns="onboarding" i18nKey="thyroidGuidanceRich"
      components={[<span />, <span />]} />;`;
  assert.ok(scan(source, broken).some(item =>
    item.text === "onboarding:thyroidGuidanceRich" &&
    item.classification === "missing-connection"));
});

test("clinical source dispositions distinguish duplicate historical occurrences", () => {
  const file = "client/src/pages/Example.tsx";
  const source = "export default function Example() { return null; }";
  const first = { file, proposedKey: "example.disclaimer", text: "not a medical protocol", line: 823 };
  const second = { ...first, line: 867 };
  const registry = { allStrings: [first, second] };
  const entry = {
    ...first,
    disposition: "retired",
    sourceSha256: require("node:crypto").createHash("sha256").update(source).digest("hex"),
    reason: "Synthetic regression fixture",
    evidence: "docs/localization/test-review.md"
  };
  const reader = path => path === file ? source : "Test evidence";
  const document = { version: 1, entries: [entry] };
  const accepted = validateSourceDispositions(registry, document, reader, resources);

  assert.equal(accepted.size, 1);
  assert.equal(hasSourceDisposition(accepted, first), true);
  assert.equal(hasSourceDisposition(accepted, second), false);

  delete entry.line;
  assert.throws(() =>
    validateSourceDispositions(registry, document, reader, resources),
    /identity/);
});

test("clinical rich-text ownership requires exact bilingual wording and a protected connection", () => {
  const file = "client/src/pages/Example.tsx";
  const source = `import { Trans } from "react-i18next";
    const X = () => <Trans ns="onboarding" i18nKey="hormoneGuidanceRich"
      components={[<span />, <span />]} />;`;
  const hash = value => require("node:crypto").createHash("sha256").update(value).digest("hex");
  const registered = {
    file, line: 867,
    proposedKey: "example.disclaimer",
    text: "not a medical protocol"
  };
  const registry = { allStrings: [registered] };
  const entry = {
    ...registered,
    disposition: "localized-rich-text-owner",
    sourceSha256: hash(source),
    reason: "Synthetic ownership regression fixture",
    evidence: "docs/localization/test-review.md",
    resource: {
      namespace: "onboarding",
      key: "hormoneGuidanceRich",
      enSha256: hash(resources.en.onboarding.hormoneGuidanceRich),
      esSha256: hash(resources.es.onboarding.hormoneGuidanceRich)
    }
  };
  const document = { version: 1, entries: [entry] };
  const reader = path => path === file ? source : "Test evidence";

  assert.equal(validateSourceDispositions(registry, document, reader, resources).size, 1);

  for (const lang of ["en", "es"]) {
    const changed = structuredClone(resources);
    changed[lang].onboarding.hormoneGuidanceRich += " Changed.";
    assert.throws(() =>
      validateSourceDispositions(registry, document, reader, changed),
      /source\/resource mismatch/);
  }

  const unbound = source.replace("react-i18next", "other-package");
  entry.sourceSha256 = hash(unbound);
  assert.throws(() =>
    validateSourceDispositions(registry, document,
      path => path === file ? unbound : "Test evidence", resources),
    /no unique protected translation connection/);
});
