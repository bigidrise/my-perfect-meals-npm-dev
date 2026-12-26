import {
  computeMacros,
  computeMacroAdvisoryComparisons,
  type MacroComputeInput,
} from "../services/macroCalculatorEngine";

const base: MacroComputeInput = {
  sex: "female",
  kg: 86,
  cm: 175,
  age: 42,
  activity: "moderate",
  goal: "maint",
  userType: "flexible",
  bodyType: "meso",
  highWaistRisk: false,
  menopause: false,
  insulinResistance: false,
  highStress: false,
  mealsPerDay: 3,
  fibrousCarbSafetyCap_g: 120,
  cutIntensity: "none",
  cutStyle: "balanced",
  starchyCarbCap_g: null,
  allowZeroStarchyOnLowDay: false,
  strictMode: false,
};

describe("Macro advisory comparisons", () => {
  const zero = {
    calories: 0,
    protein: 0,
    carbs: 0,
    fat: 0,
    starchyCarbs: 0,
    fibrousCarbs: 0,
  };

  test("inactive conditions produce zero comparisons", () => {
    expect(computeMacroAdvisoryComparisons(base)).toEqual({
      metabolic: zero,
      waistRisk: zero,
    });
  });

  test.each([
    { menopause: true },
    { insulinResistance: true },
    { highStress: true },
    {
      menopause: true,
      insulinResistance: true,
      highStress: true,
    },
  ])("reports actual metabolic differences: %j", flags => {
    const input = { ...base, ...flags };
    const current = computeMacros(input);
    const baseline = computeMacros(base);
    const delta = computeMacroAdvisoryComparisons(
      input, current,
    ).metabolic;

    expect(delta.protein).toBe(
      current.macros.protein.g - baseline.macros.protein.g,
    );
    expect(delta.carbs).toBe(
      current.macros.carbs.g - baseline.macros.carbs.g,
    );
    expect(delta.fat).toBe(
      current.macros.fat.g - baseline.macros.fat.g,
    );
    expect(delta.calories).toBe(
      current.target - baseline.target,
    );
    expect(delta.carbs).toBe(
      delta.starchyCarbs + delta.fibrousCarbs,
    );
    expect(delta.calories).toBe(
      delta.protein * 4 + delta.carbs * 4 + delta.fat * 9,
    );
  });

  test("waist comparison preserves other active settings", () => {
    const input = {
      ...base,
      menopause: true,
      insulinResistance: true,
      highWaistRisk: true,
    };

    const current = computeMacros(input);
    const baseline = computeMacros({
      ...input,
      highWaistRisk: false,
    });

    const delta = computeMacroAdvisoryComparisons(
      input, current,
    ).waistRisk;

    expect(delta.calories).toBe(
      current.target - baseline.target,
    );
    expect(delta.carbs).toBe(
      current.macros.carbs.g - baseline.macros.carbs.g,
    );
  });
});
