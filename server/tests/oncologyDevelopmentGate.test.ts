import { oncologyDevelopmentReviewAllowed } from "../../shared/oncologyDevelopmentGate";
import {
  oncologySymptomPriorityEnabled,
  activeOncologySymptoms,
} from "../services/guardrails/prompt/oncologySymptomPriority";

const matrix = [false, true].flatMap(developmentRuntime =>
  [false, true].flatMap(publishedRuntime =>
    [false, true].flatMap(productionProject =>
      [false, true].map(explicitDevelopmentReview =>
        ({
          developmentRuntime,
          publishedRuntime,
          productionProject,
          explicitDevelopmentReview,
        })))));

test.each(matrix)(
  "released oncology functionality remains available across runtimes: %j",
  input => {
    expect(oncologyDevelopmentReviewAllowed(input)).toBe(true);
  },
);

test("oncology symptom personalization maintains runtime parity", () => {
  const keys = [
    "NODE_ENV",
    "REPLIT_DEPLOYMENT",
    "VITE_IS_PRODUCTION_PROJECT",
    "VITE_ONCOLOGY_DEVELOPMENT_REVIEW_ENABLED",
  ] as const;

  const original = keys.map(key => [key, process.env[key]] as const);

  try {
    for (const runtime of ["development", "production"]) {
      for (const published of [false, true]) {
        for (const productionProject of [false, true]) {
          process.env.NODE_ENV = runtime;
          process.env.VITE_IS_PRODUCTION_PROJECT =
            String(productionProject);

          delete process.env.VITE_ONCOLOGY_DEVELOPMENT_REVIEW_ENABLED;

          if (published) {
            process.env.REPLIT_DEPLOYMENT = "1";
          } else {
            delete process.env.REPLIT_DEPLOYMENT;
          }

          expect(oncologySymptomPriorityEnabled()).toBe(true);
          expect(activeOncologySymptoms(["gi_sensitivity"]))
            .toEqual(["gi_sensitivity"]);
          expect(activeOncologySymptoms([])).toEqual([]);
        }
      }
    }
  } finally {
    for (const [key, value] of original) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});
