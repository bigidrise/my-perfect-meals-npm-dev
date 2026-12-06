import {
  resolveOncologyActivation,
} from "../../shared/oncologyActivation";

describe("Canonical oncology activation", () => {
  test("empty profile does not activate oncology", () => {
    expect(resolveOncologyActivation({})).toEqual({
      active: false,
      medicalHistoryPresent: false,
      authority: "none",
      activationSource: "none",
    });
  });

  test.each(["oncology-support", "oncology", "cancer", " Cancer "])(
    "preserves legacy activation for %s",
    condition => {
      expect(resolveOncologyActivation({
        specialtyConditions: [condition],
      })).toEqual({
        active: true,
        medicalHistoryPresent: false,
        authority: "review_required",
        activationSource: "legacy_condition",
      });
    },
  );

  test("preserves legacy scalar activation", () => {
    expect(resolveOncologyActivation({
      specialtyCondition: "oncology-support",
    }).active).toBe(true);
  });

  test("preserves legacy medical condition activation", () => {
    expect(resolveOncologyActivation({
      medicalConditions: ["cancer"],
    })).toMatchObject({
      active: true,
      medicalHistoryPresent: true,
      authority: "review_required",
    });
  });

  test("explicit self-managed activation is recognized", () => {
    expect(resolveOncologyActivation({
      oncologySupportContext: {
        enabled: true,
        source: "self",
        locked: false,
      },
    })).toEqual({
      active: true,
      medicalHistoryPresent: false,
      authority: "self",
      activationSource: "explicit_context",
    });
  });

  test("explicit deactivation preserves medical history", () => {
    expect(resolveOncologyActivation({
      oncologySupportContext: {
        enabled: false,
        source: "self",
        locked: false,
      },
      healthConditions: ["cancer", "cardiac"],
      medicalConditions: ["oncology"],
      specialtyConditions: ["oncology-support", "renal"],
      specialtyCondition: "oncology-support",
    })).toEqual({
      active: false,
      medicalHistoryPresent: true,
      authority: "self",
      activationSource: "explicit_context",
    });
  });

  test("recognizes physician ownership", () => {
    expect(resolveOncologyActivation({
      oncologySupportContext: {
        enabled: true,
        source: "physician",
        locked: true,
      },
    })).toMatchObject({
      active: true,
      authority: "physician",
    });
  });

  test("unattributed ownership requires review", () => {
    expect(resolveOncologyActivation({
      oncologySupportContext: { enabled: true },
    }).authority).toBe("review_required");
  });

  test("locked self context requires review", () => {
    expect(resolveOncologyActivation({
      oncologySupportContext: {
        enabled: true,
        source: "self",
        locked: true,
      },
    }).authority).toBe("review_required");
  });

  test("incomplete legacy context retains activation", () => {
    expect(resolveOncologyActivation({
      oncologySupportContext: {},
      specialtyConditions: ["oncology-support"],
    })).toMatchObject({
      active: true,
      authority: "review_required",
      activationSource: "legacy_condition",
    });
  });

  test("unrelated conditions do not activate oncology", () => {
    expect(resolveOncologyActivation({
      specialtyConditions: ["cardiac", "renal"],
      healthConditions: ["diabetes"],
    }).active).toBe(false);
  });

  test.each(["development", "production", "test"])(
    "activation behavior is identical in %s",
    runtime => {
      const previous = process.env.NODE_ENV;
      try {
        process.env.NODE_ENV = runtime;
        expect(resolveOncologyActivation({
          oncologySupportContext: {
            enabled: false,
            source: "self",
          },
          healthConditions: ["cancer"],
        })).toMatchObject({
          active: false,
          medicalHistoryPresent: true,
          authority: "self",
        });
      } finally {
        if (previous === undefined) {
          delete process.env.NODE_ENV;
        } else {
          process.env.NODE_ENV = previous;
        }
      }
    },
  );
});
