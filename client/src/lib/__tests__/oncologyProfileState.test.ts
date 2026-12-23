import {
  readOncologyProfileState,
  oncologyProfileValues,
  updateOncologyProfileField,
  updateOncologyLegacySymptoms,
  getOncologyLegacySymptoms,
} from "../../components/healthProtocols/oncologyProfileState";
import type {
  OncologyPatientReportedProfile,
} from "@shared/oncologyProfile";

describe("Oncology profile state", () => {
  test("unanswered legacy records remain unanswered", () => {
    expect(readOncologyProfileState([], undefined)).toEqual({
      ok: true,
      profile: {},
    });
  });

  test("legacy symptoms populate the expanded profile", () => {
    expect(readOncologyProfileState(["nausea"], undefined)).toEqual({
      ok: true,
      profile: { reportedSymptoms: ["nausea"] },
    });
  });

  test("explicit empty symptom answers are preserved", () => {
    expect(readOncologyProfileState([], {
      reportedSymptoms: [],
    })).toEqual({
      ok: true,
      profile: { reportedSymptoms: [] },
    });
  });

  test("malformed stored profiles are rejected", () => {
    expect(readOncologyProfileState([], {
      diseaseStatus: "invalid",
    })).toEqual({
      ok: false,
      reason: "invalid_profile",
    });
  });

  test("conflicting symptom records require reconciliation", () => {
    expect(readOncologyProfileState(["nausea"], {
      reportedSymptoms: ["dry_mouth"],
    })).toMatchObject({
      ok: false,
      reason: "symptom_conflict",
      conflict: {
        legacySymptoms: ["nausea"],
        reportedSymptoms: ["dry_mouth"],
      },
    });
  });

  test("valid field updates preserve unrelated answers", () => {
    expect(updateOncologyProfileField(
      { cancerLocations: ["breast"] },
      "diseaseStatus",
      "remission",
    )).toEqual({
      ok: true,
      profile: {
        cancerLocations: ["breast"],
        diseaseStatus: "remission",
      },
    });
  });

  test("unknown field identifiers are rejected", () => {
    expect(updateOncologyProfileField(
      {}, "physicianOverride", "yes",
    )).toEqual({ ok: false });
  });

  test("invalid option values are rejected", () => {
    expect(updateOncologyProfileField(
      {}, "diseaseStatus", "invalid",
    )).toEqual({ ok: false });
  });

  test("incorrect field value types are rejected", () => {
    expect(updateOncologyProfileField(
      {}, "cancerLocations", "breast",
    )).toEqual({ ok: false });
  });

  test("undefined updates do not silently erase answers", () => {
    expect(updateOncologyProfileField(
      { diseaseStatus: "remission" },
      "diseaseStatus",
      undefined,
    )).toEqual({ ok: false });
  });

  test("selecting unknown removes known cancer locations", () => {
    expect(updateOncologyProfileField(
      { cancerLocations: ["breast", "lung"] },
      "cancerLocations",
      ["breast", "lung", "unknown"],
    )).toEqual({
      ok: true,
      profile: { cancerLocations: ["unknown"] },
    });
  });

  test("selecting a known location removes unknown", () => {
    expect(updateOncologyProfileField(
      { cancerLocations: ["unknown"] },
      "cancerLocations",
      ["unknown", "lung"],
    )).toEqual({
      ok: true,
      profile: { cancerLocations: ["lung"] },
    });
  });

  test("unknown selection cannot conceal an invalid cancer location", () => {
    expect(updateOncologyProfileField(
      { cancerLocations: ["breast"] },
      "cancerLocations",
      ["unknown", "invalid_location"],
    )).toEqual({ ok: false });
  });

  test("existing unknown selection cannot conceal an invalid replacement", () => {
    expect(updateOncologyProfileField(
      { cancerLocations: ["unknown"] },
      "cancerLocations",
      ["unknown", "invalid_location"],
    )).toEqual({ ok: false });
  });

  test("multiple known cancer locations remain supported", () => {
    expect(updateOncologyProfileField(
      { cancerLocations: ["breast"] },
      "cancerLocations",
      ["breast", "lung"],
    )).toEqual({
      ok: true,
      profile: { cancerLocations: ["breast", "lung"] },
    });
  });

  test("legacy symptom changes preserve additional symptoms", () => {
    expect(updateOncologyLegacySymptoms({
      reportedSymptoms: ["nausea", "dry_mouth"],
      diseaseStatus: "remission",
    }, ["low_appetite"])).toEqual({
      reportedSymptoms: ["low_appetite", "dry_mouth"],
      diseaseStatus: "remission",
    });
  });

  test("clearing legacy symptoms preserves additional symptoms", () => {
    expect(updateOncologyLegacySymptoms({
      reportedSymptoms: ["nausea", "dry_mouth"],
    }, [])).toEqual({
      reportedSymptoms: ["dry_mouth"],
    });
  });

  test("expanded symptoms project into legacy selections", () => {
    expect(getOncologyLegacySymptoms({
      reportedSymptoms: ["nausea", "dry_mouth"],
    })).toEqual(["nausea"]);
  });

  test("explicit empty nutrition concerns are preserved", () => {
    expect(updateOncologyProfileField(
      { nutritionConcerns: ["reduced_food_intake"] },
      "nutritionConcerns",
      [],
    )).toEqual({
      ok: true,
      profile: { nutritionConcerns: [] },
    });
  });

  test("field updates do not mutate the original profile", () => {
    const original: OncologyPatientReportedProfile = {
      cancerLocations: ["breast"],
      diseaseStatus: "active_disease",
    };

    updateOncologyProfileField(
      original, "diseaseStatus", "remission",
    );

    expect(original.diseaseStatus).toBe("active_disease");
  });

  test("renderer values preserve canonical profile answers", () => {
    expect(oncologyProfileValues({
      diseaseStatus: "remission",
      reportedSymptoms: ["dry_mouth"],
      hydrationConcerns: [],
    })).toEqual({
      diseaseStatus: "remission",
      reportedSymptoms: ["dry_mouth"],
      hydrationConcerns: [],
    });
  });
});
