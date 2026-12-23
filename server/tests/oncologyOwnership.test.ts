import {
  retireOncologyPhysicianAuthority,
} from "../../shared/oncologyOwnership";

import type {
  StoredOncologySupportContext,
} from "../../shared/oncologyProfile";

const changedAt = "2026-12-06T19:00:00.000Z";

const physicianContext: StoredOncologySupportContext = {
  enabled: true,
  symptoms: ["nausea", "low_appetite"],
  emphasis: {
    highProteinNutrientDensity: true,
  },
  source: "physician",
  locked: true,
  ownerName: "Test Physician",
  updatedBy: "physician-1",
  updatedAt: "2026-12-01T12:00:00.000Z",
  profileVersion: 2,
  patientReported: {
    cancerLocations: ["breast"],
    diseaseStatus: "remission",
    treatmentStatus: "ongoing",
    treatmentModalities: ["hormone_therapy"],
    reportedSymptoms: ["fatigue_low_prep"],
    nutritionConcerns: ["reduced_food_intake"],
    hydrationConcerns: ["reduced_fluid_intake"],
    immuneStatus: "unknown",
  },
};

describe("oncology physician ownership retirement", () => {
  test("retires matching physician authority", () => {
    const result = retireOncologyPhysicianAuthority(
      physicianContext, "physician-1", changedAt,
    );

    expect(result.changed).toBe(true);
    expect(result.context).toMatchObject({
      enabled: false,
      source: "self",
      locked: false,
      ownerName: null,
      updatedBy: null,
      updatedAt: changedAt,
      symptoms: ["fatigue_low_prep"],
      emphasis: {
        highProteinNutrientDensity: false,
      },
    });
  });

  test("preserves all patient-reported information", () => {
    const result = retireOncologyPhysicianAuthority(
      physicianContext, "physician-1", changedAt,
    );

    expect(result.context?.profileVersion).toBe(2);
    expect(result.context?.patientReported)
      .toEqual(physicianContext.patientReported);
  });

  test("preserves another physician's authority", () => {
    expect(retireOncologyPhysicianAuthority(
      physicianContext, "physician-2", changedAt,
    )).toEqual({
      changed: false,
      context: physicianContext,
    });
  });

  test("preserves self-managed oncology settings", () => {
    const selfContext: StoredOncologySupportContext = {
      ...physicianContext,
      source: "self",
      locked: false,
      ownerName: null,
      updatedBy: "patient-1",
    };

    expect(retireOncologyPhysicianAuthority(
      selfContext, "physician-1", changedAt,
    )).toEqual({
      changed: false,
      context: selfContext,
    });
  });

  test("preserves records with unverifiable ownership", () => {
    const unknownOwner = {
      ...physicianContext,
      updatedBy: null,
    };

    expect(retireOncologyPhysicianAuthority(
      unknownOwner, "physician-1", changedAt,
    )).toEqual({
      changed: false,
      context: unknownOwner,
    });
  });

  test("does not accept an empty physician identity", () => {
    expect(retireOncologyPhysicianAuthority(
      physicianContext, "", changedAt,
    ).changed).toBe(false);
  });

  test("handles absent oncology records", () => {
    expect(retireOncologyPhysicianAuthority(
      null, "physician-1", changedAt,
    )).toEqual({
      changed: false,
      context: null,
    });
  });

  test("supports legacy records without patient history", () => {
    const legacy = { ...physicianContext };
    delete legacy.profileVersion;
    delete legacy.patientReported;

    const result = retireOncologyPhysicianAuthority(
      legacy, "physician-1", changedAt,
    );

    expect(result.changed).toBe(true);
    expect(result.context?.patientReported).toBeUndefined();
    expect(result.context?.profileVersion).toBeUndefined();
  });

  test("does not mutate the original record", () => {
    const original = JSON.parse(JSON.stringify(physicianContext));

    retireOncologyPhysicianAuthority(
      physicianContext, "physician-1", changedAt,
    );

    expect(physicianContext).toEqual(original);
  });

  test("repeated retirement is idempotent", () => {
    const first = retireOncologyPhysicianAuthority(
      physicianContext, "physician-1", changedAt,
    );

    expect(retireOncologyPhysicianAuthority(
      first.context, "physician-1", changedAt,
    )).toEqual({
      changed: false,
      context: first.context,
    });
  });

  test.each(["development", "production"])(
    "provides equivalent behavior in %s",
    runtime => {
      const original = process.env.NODE_ENV;

      try {
        process.env.NODE_ENV = runtime;

        const result = retireOncologyPhysicianAuthority(
          physicianContext, "physician-1", changedAt,
        );

        expect(result.changed).toBe(true);
        expect(result.context?.enabled).toBe(false);
        expect(result.context?.patientReported)
          .toEqual(physicianContext.patientReported);
      } finally {
        if (original === undefined) {
          delete process.env.NODE_ENV;
        } else {
          process.env.NODE_ENV = original;
        }
      }
    },
  );
});
