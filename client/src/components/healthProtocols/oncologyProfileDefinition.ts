import {
  ONCOLOGY_CANCER_LOCATIONS,
  ONCOLOGY_DISEASE_STATUSES,
  ONCOLOGY_TREATMENT_STATUSES,
  ONCOLOGY_TREATMENT_MODALITIES,
  ONCOLOGY_REPORTED_SYMPTOMS,
  ONCOLOGY_NUTRITION_CONCERNS,
  ONCOLOGY_HYDRATION_CONCERNS,
  ONCOLOGY_IMMUNE_STATUSES,
} from "@shared/oncologyProfile";
import type {
  ProtocolProfileSectionDefinition,
} from "./protocolProfileTypes";

function options<T extends string>(
  values: readonly T[],
  labels: Record<T, string>,
) {
  return values.map(value => ({
    value,
    labelKey: labels[value],
  }));
}

export const oncologyProfileSections = [
  {
    id: "condition",
    labelKey: "Cancer type and location",
    fields: [
      {
        id: "cancerLocations",
        kind: "multiple",
        labelKey: "Which cancer locations have been identified?",
        options: options(ONCOLOGY_CANCER_LOCATIONS, {
          breast: "Breast",
          prostate: "Prostate",
          colorectal: "Colorectal",
          lung: "Lung",
          pancreatic: "Pancreatic",
          liver: "Liver",
          stomach: "Stomach",
          esophageal: "Esophageal",
          head_neck: "Head and neck",
          blood_lymphatic: "Blood or lymphatic system",
          brain_central_nervous_system: "Brain or central nervous system",
          kidney: "Kidney",
          bladder: "Bladder",
          gynecologic: "Gynecologic",
          skin: "Skin",
          other: "Other",
          unknown: "Not sure",
        }),
      },
    ],
  },
  {
    id: "disease_status",
    labelKey: "Cancer status",
    fields: [
      {
        id: "diseaseStatus",
        kind: "single",
        labelKey: "What is your current cancer status?",
        options: options(ONCOLOGY_DISEASE_STATUSES, {
          newly_diagnosed: "Newly diagnosed",
          active_disease: "Active disease",
          remission: "In remission",
          no_evidence_of_disease: "No evidence of disease",
          unknown: "Not sure",
        }),
      },
    ],
  },
  {
    id: "treatment",
    labelKey: "Cancer treatment",
    fields: [
      {
        id: "treatmentStatus",
        kind: "single",
        labelKey: "What is your current treatment status?",
        options: options(ONCOLOGY_TREATMENT_STATUSES, {
          not_started: "Treatment not started",
          ongoing: "Currently receiving treatment",
          completed: "Treatment completed",
          paused: "Treatment paused",
          no_current_treatment: "No current treatment",
          unknown: "Not sure",
        }),
      },
      {
        id: "treatmentModalities",
        kind: "multiple",
        labelKey: "Which treatments are part of your cancer care?",
        options: options(ONCOLOGY_TREATMENT_MODALITIES, {
          chemotherapy: "Chemotherapy",
          radiation: "Radiation therapy",
          immunotherapy: "Immunotherapy",
          hormone_therapy: "Hormone therapy",
          targeted_therapy: "Targeted therapy",
          surgery: "Surgery",
          stem_cell_transplant: "Stem cell transplant",
          other: "Other",
        }),
      },
    ],
  },
  {
    id: "symptoms",
    labelKey: "Current symptoms",
    fields: [
      {
        id: "reportedSymptoms",
        kind: "multiple",
        emptySelectionLabelKey: "None currently",
        labelKey: "Which symptoms are you currently experiencing?",
        options: options(ONCOLOGY_REPORTED_SYMPTOMS, {
          low_appetite: "Low appetite",
          nausea: "Nausea",
          mouth_sensitivity: "Mouth sensitivity",
          fatigue_low_prep: "Fatigue or difficulty preparing meals",
          gi_sensitivity: "Digestive sensitivity",
          vomiting: "Vomiting",
          dry_mouth: "Dry mouth",
          mouth_sores: "Mouth sores",
          taste_changes: "Changes in taste",
          swallowing_difficulty: "Difficulty swallowing",
          diarrhea: "Diarrhea",
          constipation: "Constipation",
          early_satiety: "Feeling full quickly",
        }),
      },
    ],
  },
  {
    id: "nutrition_concerns",
    labelKey: "Nutrition concerns",
    fields: [
      {
        id: "nutritionConcerns",
        kind: "multiple",
        emptySelectionLabelKey: "None currently",
        labelKey: "Are you experiencing any of these nutrition concerns?",
        options: options(ONCOLOGY_NUTRITION_CONCERNS, {
          unintended_weight_loss: "Unintentional weight loss",
          reduced_food_intake: "Eating less than usual",
          difficulty_maintaining_weight: "Difficulty maintaining weight",
          reported_muscle_loss: "Noticeable muscle loss",
        }),
      },
    ],
  },
  {
    id: "hydration_concerns",
    labelKey: "Hydration concerns",
    fields: [
      {
        id: "hydrationConcerns",
        kind: "multiple",
        emptySelectionLabelKey: "None currently",
        labelKey: "Are you experiencing any of these hydration concerns?",
        options: options(ONCOLOGY_HYDRATION_CONCERNS, {
          reduced_fluid_intake: "Drinking less than usual",
          difficulty_retaining_fluids: "Difficulty keeping fluids down",
          reported_fluid_losses: "Increased fluid loss",
        }),
      },
    ],
  },
  {
    id: "additional",
    labelKey: "Immune system status",
    fields: [
      {
        id: "immuneStatus",
        kind: "single",
        labelKey: "Has your care team told you that your immune system is weakened?",
        options: options(ONCOLOGY_IMMUNE_STATUSES, {
          reported_immunosuppression: "Yes, my care team has informed me",
          no_reported_immunosuppression: "No reported immune suppression",
          unknown: "Not sure",
        }),
      },
    ],
  },
] as const satisfies readonly ProtocolProfileSectionDefinition[];
