
export interface DiabeticPreset {
  id: string;
  nameKey: string;
  descriptionKey: string;
  guardrails: {
    fastingMin: number;
    fastingMax: number;
    postMealMax: number;
    carbLimit: number;
    fiberMin: number;
    giCap: number;
    mealFrequency: number;
  };
}

export const DIABETIC_PRESETS: DiabeticPreset[] = [
  {
    id: "standard",
    nameKey: "diabeticHub.presetStandardName",
    descriptionKey: "diabeticHub.presetStandardDescription",
    guardrails: {
      fastingMin: 80,
      fastingMax: 130,
      postMealMax: 180,
      carbLimit: 150,
      fiberMin: 25,
      giCap: 55,
      mealFrequency: 3,
    },
  },
  {
    id: "strict",
    nameKey: "diabeticHub.presetStrictName",
    descriptionKey: "diabeticHub.presetStrictDescription",
    guardrails: {
      fastingMin: 70,
      fastingMax: 100,
      postMealMax: 140,
      carbLimit: 100,
      fiberMin: 30,
      giCap: 45,
      mealFrequency: 4,
    },
  },
  {
    id: "cardiac",
    nameKey: "diabeticHub.presetCardiacName",
    descriptionKey: "diabeticHub.presetCardiacDescription",
    guardrails: {
      fastingMin: 80,
      fastingMax: 130,
      postMealMax: 180,
      carbLimit: 130,
      fiberMin: 35,
      giCap: 50,
      mealFrequency: 4,
    },
  },
  {
    id: "liberal",
    nameKey: "diabeticHub.presetLiberalName",
    descriptionKey: "diabeticHub.presetLiberalDescription",
    guardrails: {
      fastingMin: 90,
      fastingMax: 150,
      postMealMax: 200,
      carbLimit: 180,
      fiberMin: 20,
      giCap: 60,
      mealFrequency: 3,
    },
  },
];
