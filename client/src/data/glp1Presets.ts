
import type { GLP1Guardrails } from "../../../shared/glp1-schema";

export type GLP1Preset = {
  id: string;
  labelKey: string;
  descriptionKey: string;
  values: GLP1Guardrails;
};

export const glp1Presets: GLP1Preset[] = [
  {
    id: "intro_titration",
    labelKey: "glp1Hub.presetIntroName",
    descriptionKey: "glp1Hub.presetIntroDescription",
    values: {
      maxMealVolumeMl: 250,
      proteinMinG: 25,
      fatMaxG: 10,
      fiberMinG: 25,
      hydrationMinMl: 2200,
      mealsPerDay: 5,
      slowDigestOnly: true,
      limitCarbonation: true,
      limitAlcohol: true,
    },
  },
  {
    id: "maintenance",
    labelKey: "glp1Hub.presetMaintenanceName",
    descriptionKey: "glp1Hub.presetMaintenanceDescription",
    values: {
      maxMealVolumeMl: 300,
      proteinMinG: 30,
      fatMaxG: 15,
      fiberMinG: 28,
      hydrationMinMl: 2000,
      mealsPerDay: 4,
      slowDigestOnly: true,
      limitCarbonation: true,
      limitAlcohol: true,
    },
  },
  {
    id: "muscle_preserve",
    labelKey: "glp1Hub.presetStrengthName",
    descriptionKey: "glp1Hub.presetStrengthDescription",
    values: {
      maxMealVolumeMl: 350,
      proteinMinG: 40,
      fatMaxG: 15,
      fiberMinG: 30,
      hydrationMinMl: 2500,
      mealsPerDay: 4,
      slowDigestOnly: true,
      limitCarbonation: true,
      limitAlcohol: false,
    },
  },
];
