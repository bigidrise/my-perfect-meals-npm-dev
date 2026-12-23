import {
  isCompleteStudioMacroWrite,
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
