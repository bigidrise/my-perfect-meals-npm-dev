import fs from "node:fs";
import path from "node:path";
import {
  getOnboardingPrimaryButtonClassName,
  isOnboardingNextStepReady,
  type OnboardingStepReadinessInput,
} from "../onboardingStepValidation";
import {
  hasPersistedServerMacroTargets,
  shouldTreatMacroSetupAsExisting,
} from "../macroCalculatorCompletion";

const EMPTY_INPUT: OnboardingStepReadinessInput = {
  activeCaseStep: 1,
  firstName: "",
  lastName: "",
  medicalConditions: [],
  oncologyIntroAnswer: null,
  oncologySupportIntentChoice: null,
  dietaryStyle: "",
  customDietInput: "",
  nutritionPrioritiesLoading: false,
  nutritionPrioritiesError: null,
  goalType: "",
  flavorPreference: "",
};

describe("OnboardingV3 required-field button states & styling", () => {
  test("Step 1 (Name) disables Next until both first and last name are non-empty", () => {
    expect(isOnboardingNextStepReady({ ...EMPTY_INPUT, activeCaseStep: 1 })).toBe(false);
    expect(isOnboardingNextStepReady({ ...EMPTY_INPUT, activeCaseStep: 1, firstName: "Jane" })).toBe(false);
    expect(
      isOnboardingNextStepReady({ ...EMPTY_INPUT, activeCaseStep: 1, firstName: "Jane", lastName: "Doe" }),
    ).toBe(true);
  });

  test("Step 2 (Allergies), Step 9 (Cuisine), Step 10 (Measurement) remain intentionally optional", () => {
    expect(isOnboardingNextStepReady({ ...EMPTY_INPUT, activeCaseStep: 2 })).toBe(true);
    expect(isOnboardingNextStepReady({ ...EMPTY_INPUT, activeCaseStep: 9 })).toBe(true);
    expect(isOnboardingNextStepReady({ ...EMPTY_INPUT, activeCaseStep: 10 })).toBe(true);
  });

  test("Step 3 (Medical Conditions) disables Next until a condition OR explicit None is selected", () => {
    expect(isOnboardingNextStepReady({ ...EMPTY_INPUT, activeCaseStep: 3, medicalConditions: [] })).toBe(false);
    expect(isOnboardingNextStepReady({ ...EMPTY_INPUT, activeCaseStep: 3, medicalConditions: ["None"] })).toBe(true);
    expect(isOnboardingNextStepReady({ ...EMPTY_INPUT, activeCaseStep: 3, medicalConditions: ["Diabetes"] })).toBe(true);
  });

  test("Step 4 (Oncology) allows optional Skip when unanswered, requires path when Yes", () => {
    expect(isOnboardingNextStepReady({ ...EMPTY_INPUT, activeCaseStep: 4, oncologyIntroAnswer: null })).toBe(true);
    expect(isOnboardingNextStepReady({ ...EMPTY_INPUT, activeCaseStep: 4, oncologyIntroAnswer: "no" })).toBe(true);
    expect(
      isOnboardingNextStepReady({
        ...EMPTY_INPUT,
        activeCaseStep: 4,
        oncologyIntroAnswer: "yes",
        oncologySupportIntentChoice: null,
      }),
    ).toBe(false);
    expect(
      isOnboardingNextStepReady({
        ...EMPTY_INPUT,
        activeCaseStep: 4,
        oncologyIntroAnswer: "yes",
        oncologySupportIntentChoice: "active_treatment",
      }),
    ).toBe(true);
  });

  test("Step 5 (Dietary Style), Step 7 (Main Goal), Step 8 (Flavor Style) require valid selection", () => {
    expect(isOnboardingNextStepReady({ ...EMPTY_INPUT, activeCaseStep: 5 })).toBe(false);
    expect(isOnboardingNextStepReady({ ...EMPTY_INPUT, activeCaseStep: 5, dietaryStyle: "none" })).toBe(true);
    expect(isOnboardingNextStepReady({ ...EMPTY_INPUT, activeCaseStep: 5, dietaryStyle: "custom" })).toBe(false);
    expect(
      isOnboardingNextStepReady({
        ...EMPTY_INPUT,
        activeCaseStep: 5,
        dietaryStyle: "custom",
        customDietInput: "Pescatarian",
      }),
    ).toBe(true);

    expect(isOnboardingNextStepReady({ ...EMPTY_INPUT, activeCaseStep: 7 })).toBe(false);
    expect(isOnboardingNextStepReady({ ...EMPTY_INPUT, activeCaseStep: 7, goalType: "fat_loss" })).toBe(true);

    expect(isOnboardingNextStepReady({ ...EMPTY_INPUT, activeCaseStep: 8 })).toBe(false);
    expect(isOnboardingNextStepReady({ ...EMPTY_INPUT, activeCaseStep: 8, flavorPreference: "savory" })).toBe(true);
  });

  test("Step 6 (Nutrition Priorities) disables Next only while loading or errored", () => {
    expect(isOnboardingNextStepReady({ ...EMPTY_INPUT, activeCaseStep: 6 })).toBe(true);
    expect(
      isOnboardingNextStepReady({ ...EMPTY_INPUT, activeCaseStep: 6, nutritionPrioritiesLoading: true }),
    ).toBe(false);
    expect(
      isOnboardingNextStepReady({ ...EMPTY_INPUT, activeCaseStep: 6, nutritionPrioritiesError: new Error("err") }),
    ).toBe(false);
  });

  test("shared button styling is neutral gray when disabled and orange when enabled", () => {
    const disabledClass = getOnboardingPrimaryButtonClassName(false);
    const enabledClass = getOnboardingPrimaryButtonClassName(true);
    expect(disabledClass).toContain("bg-zinc-700");
    expect(disabledClass).not.toContain("bg-orange-500");
    expect(enabledClass).toContain("bg-orange-500");
    expect(enabledClass).not.toContain("bg-zinc-700");
  });
});

describe("MacroCalculator onboarding completion & redirect non-regression", () => {
  test("persisted server macro targets override ?from=onboarding so user is not reset to entry", () => {
    expect(hasPersistedServerMacroTargets({ dailyCalorieTarget: 1682, dailyProteinTarget: 123 })).toBe(true);
    expect(hasPersistedServerMacroTargets({ dailyCalorieTarget: null, dailyProteinTarget: null })).toBe(false);

    expect(
      shouldTreatMacroSetupAsExisting({
        hasSavedLocalSettings: true,
        isFromOnboarding: true,
        setupGuideEnabled: false,
        savedMacroSetupComplete: null,
        user: { dailyCalorieTarget: 1682, dailyProteinTarget: 123 },
      }),
    ).toBe(true);

    // Brand-new user with no saved DB targets still enters guided flow on ?from=onboarding
    expect(
      shouldTreatMacroSetupAsExisting({
        hasSavedLocalSettings: false,
        isFromOnboarding: true,
        setupGuideEnabled: false,
        savedMacroSetupComplete: null,
        user: { dailyCalorieTarget: null, dailyProteinTarget: null },
      }),
    ).toBe(false);
  });

  test("MacroCalculator save path refreshes user fresh and preserves Dev/Prod parity", () => {
    const src = fs.readFileSync(
      path.join(process.cwd(), "client/src/pages/MacroCalculator.tsx"),
      "utf8",
    );
    expect(src).toContain("await refreshUser({ fresh: true });");
    expect(src).toContain("shouldTreatMacroSetupAsExisting");
  });
});
