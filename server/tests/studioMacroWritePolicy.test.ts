import {
  isCompleteStudioMacroWrite,
  isValidPersonalMacroWrite,
  macroPreferenceWrite,
} from "../services/studioMacroWritePolicy";

const valid = {
  calories: 1848,
  protein_g: 133,
  carbs_g: 194,
  fat_g: 60,
  starchyCarbs_g: 116,
  fibrousCarbs_g: 78,
};

describe("Studio macro write safeguards", () => {
  it("accepts a complete, consistent target payload", () => {
    expect(isCompleteStudioMacroWrite(valid)).toBe(true);
  });

  it.each([
    { ...valid, starchyCarbs_g: undefined },
    { ...valid, fibrousCarbs_g: null },
    { ...valid, carbs_g: 100 },
    { ...valid, fat_g: -1 },
    { ...valid, protein_g: Infinity },
    { ...valid, calories: 0 },
  ])("rejects invalid professional target writes", payload => {
    expect(isCompleteStudioMacroWrite(payload)).toBe(false);
  });

  it("preserves all independent preferences on professional saves", () => {
    expect(macroPreferenceWrite(true, {
      cutIntensity: "hard",
      cutStyle: "lowCarb",
      cycleMode: "carbCycle",
      cycleDayType: "high",
      mealsPerDay: 6,
    })).toEqual({});
  });

  it("preserves the existing personal calculator save behavior", () => {
    expect(macroPreferenceWrite(false, {
      cycleMode: "carbCycle",
      mealsPerDay: 4,
    })).toEqual({
      macroCutIntensity: "standard",
      macroCutStyle: null,
      macroCycleMode: "carbCycle",
      macroCycleDayType: null,
      macroMealsPerDay: 4,
    });
  });
});

describe("Personal macro write safeguards", () => {
  it("accepts complete consistent integer targets", () => {
    expect(isValidPersonalMacroWrite(valid)).toBe(true);
  });

  it("accepts legacy targets without either split field", () => {
    expect(isValidPersonalMacroWrite({
      ...valid,
      starchyCarbs_g: undefined,
      fibrousCarbs_g: undefined,
    })).toBe(true);
  });

  it("accepts explicit zero-starch targets", () => {
    expect(isValidPersonalMacroWrite({
      ...valid,
      starchyCarbs_g: 0,
      fibrousCarbs_g: valid.carbs_g,
    })).toBe(true);
  });

  it("accepts explicit zero-fibrous targets", () => {
    expect(isValidPersonalMacroWrite({
      ...valid,
      starchyCarbs_g: valid.carbs_g,
      fibrousCarbs_g: 0,
    })).toBe(true);
  });

  it("accepts a consistent zero-carbohydrate allocation", () => {
    expect(isValidPersonalMacroWrite({
      ...valid,
      carbs_g: 0,
      starchyCarbs_g: 0,
      fibrousCarbs_g: 0,
    })).toBe(true);
  });

  it.each([
    { ...valid, calories: 0 },
    { ...valid, calories: -1 },
    { ...valid, calories: Infinity },
    { ...valid, calories: 2147483648 },
    { ...valid, protein_g: NaN },
    { ...valid, protein_g: 133.5 },
    { ...valid, protein_g: "133" },
    { ...valid, fat_g: -1 },
    { ...valid, carbs_g: -1 },
    { ...valid, carbs_g: 100 },
    { ...valid, starchyCarbs_g: undefined },
    { ...valid, fibrousCarbs_g: null },
    { ...valid, starchyCarbs_g: -1 },
    { ...valid, fibrousCarbs_g: Infinity },
    { ...valid, starchyCarbs_g: 116.5 },
  ])("rejects invalid personal target writes", payload => {
    expect(isValidPersonalMacroWrite(payload)).toBe(false);
  });
});
