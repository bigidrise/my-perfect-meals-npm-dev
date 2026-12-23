import {
  projectLegacyOncologySymptoms,
  replaceLegacyOncologySymptoms,
  oncologySymptomsAgree,
  inspectOncologySymptomState,
  type OncologyReportedSymptom,
} from "../../shared/oncologySymptomSynchronization";
import {
  ONCOLOGY_LEGACY_SYMPTOMS,
  ONCOLOGY_REPORTED_SYMPTOMS,
} from "../../shared/oncologyProfile";

describe("Oncology symptom synchronization", () => {
  test("projects all five legacy symptoms from the expanded profile", () => {
    expect(projectLegacyOncologySymptoms(
      ONCOLOGY_REPORTED_SYMPTOMS,
    )).toEqual([...ONCOLOGY_LEGACY_SYMPTOMS]);
  });

  test("additional symptoms do not enter the legacy projection", () => {
    expect(projectLegacyOncologySymptoms([
      "dry_mouth", "vomiting", "diarrhea",
    ])).toEqual([]);
  });

  test("legacy edits preserve additional symptoms", () => {
    expect(replaceLegacyOncologySymptoms(
      ["nausea", "dry_mouth", "diarrhea"],
      ["low_appetite"],
    )).toEqual([
      "low_appetite", "dry_mouth", "diarrhea",
    ]);
  });

  test("clearing legacy symptoms preserves additional symptoms", () => {
    expect(replaceLegacyOncologySymptoms(
      ["nausea", "dry_mouth"], [],
    )).toEqual(["dry_mouth"]);
  });

  test("replacement does not mutate existing selections", () => {
    const original = Object.freeze<OncologyReportedSymptom[]>([
      "nausea", "dry_mouth",
    ]);

    replaceLegacyOncologySymptoms(original, ["low_appetite"]);

    expect(original).toEqual(["nausea", "dry_mouth"]);
  });

  test("replacement removes duplicate selections", () => {
    expect(replaceLegacyOncologySymptoms(
      ["dry_mouth", "dry_mouth"],
      ["nausea", "nausea"],
    )).toEqual(["nausea", "dry_mouth"]);
  });

  test("agreement is independent of selection order", () => {
    expect(oncologySymptomsAgree(
      ["nausea", "low_appetite"],
      ["dry_mouth", "low_appetite", "nausea"],
    )).toBe(true);
  });

  test("missing legacy symptoms are detected", () => {
    expect(oncologySymptomsAgree(
      ["nausea"], ["dry_mouth"],
    )).toBe(false);
  });

  test("unexpected expanded legacy symptoms are detected", () => {
    expect(oncologySymptomsAgree(
      [], ["nausea", "dry_mouth"],
    )).toBe(false);
  });

  test("legacy empty records remain unanswered", () => {
    expect(inspectOncologySymptomState([])).toEqual({
      status: "unanswered",
      reportedSymptoms: undefined,
    });
  });

  test("legacy positive selections are preserved", () => {
    expect(inspectOncologySymptomState(["nausea"])).toEqual({
      status: "legacy",
      reportedSymptoms: ["nausea"],
    });
  });

  test("explicit empty expanded selections remain answered", () => {
    expect(inspectOncologySymptomState([], [])).toEqual({
      status: "synchronized",
      reportedSymptoms: [],
    });
  });

  test("synchronized additional symptoms remain intact", () => {
    expect(inspectOncologySymptomState(
      ["nausea"], ["dry_mouth", "nausea"],
    )).toEqual({
      status: "synchronized",
      reportedSymptoms: ["nausea", "dry_mouth"],
    });
  });

  test("conflicting records preserve both original lists", () => {
    expect(inspectOncologySymptomState(
      ["low_appetite"], ["nausea", "dry_mouth"],
    )).toEqual({
      status: "reconciliation_required",
      legacySymptoms: ["low_appetite"],
      reportedSymptoms: ["nausea", "dry_mouth"],
    });
  });

  test("all canonical symptoms survive synchronized projection", () => {
    expect(inspectOncologySymptomState(
      ONCOLOGY_LEGACY_SYMPTOMS,
      ONCOLOGY_REPORTED_SYMPTOMS,
    )).toEqual({
      status: "synchronized",
      reportedSymptoms: [...ONCOLOGY_REPORTED_SYMPTOMS],
    });
  });
});
