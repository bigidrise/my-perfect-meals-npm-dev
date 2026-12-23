import {
  validateOncologyPatientReportedProfile,
  ONCOLOGY_PROFILE_ERROR_CODE,
} from "../../shared/oncologyProfileValidation";

describe("Canonical oncology patient-reported profile", () => {
  it("accepts a complete valid profile", () => {
    const profile = {
      cancerLocations: ["breast"],
      diseaseStatus: "active_disease",
      treatmentStatus: "ongoing",
      treatmentModalities: ["chemotherapy", "radiation"],
      reportedSymptoms: ["nausea", "dry_mouth"],
      nutritionConcerns: ["reduced_food_intake"],
      hydrationConcerns: ["reduced_fluid_intake"],
      immuneStatus: "unknown",
    };

    expect(validateOncologyPatientReportedProfile(profile))
      .toEqual({ ok: true, profile });
  });

  it("accepts an empty profile without inventing answers", () => {
    expect(validateOncologyPatientReportedProfile({}))
      .toEqual({ ok: true, profile: {} });
  });

  it("preserves explicitly cleared selections", () => {
    expect(validateOncologyPatientReportedProfile({
      reportedSymptoms: [],
      treatmentModalities: [],
    })).toEqual({
      ok: true,
      profile: {
        reportedSymptoms: [],
        treatmentModalities: [],
      },
    });
  });

  it("removes duplicate selections", () => {
    expect(validateOncologyPatientReportedProfile({
      cancerLocations: ["breast", "breast"],
      reportedSymptoms: ["nausea", "nausea"],
    })).toEqual({
      ok: true,
      profile: {
        cancerLocations: ["breast"],
        reportedSymptoms: ["nausea"],
      },
    });
  });

  it("preserves remission independently of treatment status", () => {
    const profile = {
      diseaseStatus: "remission",
      treatmentStatus: "ongoing",
      treatmentModalities: ["hormone_therapy"],
    };

    expect(validateOncologyPatientReportedProfile(profile))
      .toEqual({ ok: true, profile });
  });

  it("does not infer immune status from treatment", () => {
    const profile = {
      treatmentModalities: ["chemotherapy"],
    };

    expect(validateOncologyPatientReportedProfile(profile))
      .toEqual({ ok: true, profile });
  });

  it.each([
    null,
    undefined,
    [],
    "oncology",
    42,
    { cancerLocations: ["invented_cancer"] },
    { diseaseStatus: "cured" },
    { treatmentStatus: "invented_status" },
    { treatmentModalities: ["invented_treatment"] },
    { reportedSymptoms: ["invented_symptom"] },
    { nutritionConcerns: ["invented_concern"] },
    { hydrationConcerns: ["invented_concern"] },
    { immuneStatus: "verified_by_system" },
    { reportedSymptoms: "nausea" },
    { reportedSymptoms: null },
    { cancerLocations: Array(18).fill("breast") },
  ])("rejects invalid input: %j", input => {
    expect(validateOncologyPatientReportedProfile(input))
      .toEqual({
        ok: false,
        code: ONCOLOGY_PROFILE_ERROR_CODE,
      });
  });

  it.each([
    { source: "physician" },
    { locked: true },
    { enabled: true },
    { ownerName: "Unauthorized owner" },
    { updatedBy: "another-user" },
    { updatedAt: "2026-12-06" },
    { profileVersion: 2 },
    { emphasis: { highProteinNutrientDensity: false } },
    { prescribedProteinGrams: 150 },
    { prescribedFluidMl: 3000 },
    { verifiedDiagnosis: true },
  ])("rejects unauthorized authority fields: %j", input => {
    expect(validateOncologyPatientReportedProfile(input))
      .toEqual({
        ok: false,
        code: ONCOLOGY_PROFILE_ERROR_CODE,
      });
  });

  it.each(["development", "production", "test"])(
    "validates identically in %s",
    environment => {
      const previous = process.env.NODE_ENV;

      try {
        process.env.NODE_ENV = environment;

        expect(validateOncologyPatientReportedProfile({
          diseaseStatus: "remission",
        })).toEqual({
          ok: true,
          profile: { diseaseStatus: "remission" },
        });

        expect(validateOncologyPatientReportedProfile({
          source: "physician",
        })).toEqual({
          ok: false,
          code: ONCOLOGY_PROFILE_ERROR_CODE,
        });
      } finally {
        if (previous === undefined) {
          delete process.env.NODE_ENV;
        } else {
          process.env.NODE_ENV = previous;
        }
      }
    }
  );
});
