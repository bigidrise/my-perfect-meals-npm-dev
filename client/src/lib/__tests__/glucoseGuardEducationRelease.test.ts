import fs from "node:fs";
import path from "node:path";

import {
  consumerEnglish,
  consumerSpanish,
} from "../../i18n/consumerJourney";

import {
  GLUCOSE_GUARD_EXPLANATION_SCRIPT,
  GLUCOSE_GUARD_EXPLANATION_SCRIPT_ES,
} from "../../components/copilot/scripts/glucoseGuardScripts";

const read = (file: string) =>
  fs.readFileSync(path.resolve(file), "utf8");

const router = read("client/src/components/Router.tsx");

const explainer = read(
  "client/src/components/GlucoseGuardExplainerModal.tsx"
);

describe("Legacy diabetes tracker retirement", () => {
  test("legacy route redirects to the real Diabetic Hub", () => {
    expect(router).toMatch(
      /path="\/diabetes-support"[\s\S]{0,150}LegacyDiabetesSupportRedirect/
    );

    expect(router).toContain(
      'setLocation("/diabetic-hub", { replace: true })'
    );
  });

  test("fake tracker is no longer imported by the router", () => {
    expect(router).not.toContain("DiabetesSupportPage");
    expect(router).not.toContain("SafeDiabetesSupport");
  });
});

describe("GlucoseGuard educational release", () => {
  test("retains three educational categories", () => {
    const labels = [
      ...explainer.matchAll(/label: "([^"]+)"/g),
    ].map(match => match[1]);

    expect(labels).toEqual([
      "Elevated Glucose",
      "In-Range Glucose",
      "Low Glucose",
    ]);
  });

  test("does not advertise unsupported fixed carbohydrate ranges", () => {
    expect(explainer).not.toContain("carbRange");
    expect(explainer).not.toContain("Under 15g carbs");
    expect(explainer).not.toContain("30–45g carbs");
  });

  test("does not promise that every meal uses the latest reading", () => {
    expect(explainer).not.toContain(
      "Your very next meal is always generated"
    );

    expect(GLUCOSE_GUARD_EXPLANATION_SCRIPT)
      .not.toContain("Every single meal");
  });

  test("preserves low-glucose treatment guidance", () => {
    expect(explainer).toContain(
      "Do not wait for a generated meal to treat low blood sugar."
    );

    expect(GLUCOSE_GUARD_EXPLANATION_SCRIPT).toContain(
      "Do not wait for a generated meal to treat low blood sugar."
    );

    expect(GLUCOSE_GUARD_EXPLANATION_SCRIPT_ES).toContain(
      "No esperes a que se genere una comida"
    );
  });

  test("selects narration according to application language", () => {
    expect(explainer).toContain('startsWith("es")');
    expect(explainer).toContain(
      "? GLUCOSE_GUARD_EXPLANATION_SCRIPT_ES"
    );
    expect(explainer).toContain(
      "ttsService.speak(narrationScript"
    );
  });

  test("provides bilingual coverage for educational display strings", () => {
    const directKeys = [
      ...explainer.matchAll(/\bt\("([^"]+)"\)/g),
    ].map(match => match[1]);

    const categoryKeys = [
      ...explainer.matchAll(
        /(?:label|range|description): "([^"]+)"/g
      ),
    ].map(match => match[1]);

    for (const key of new Set([...directKeys, ...categoryKeys])) {
      expect(consumerEnglish[key]).toBeDefined();
      expect(consumerSpanish[key]).toBeDefined();
      expect(consumerSpanish[key].trim()).not.toBe("");
    }
  });

  test("preserves practical meal and snack examples", () => {
    for (const example of [
      "Grilled salmon with vegetables",
      "Quinoa with lean protein",
      "Greek yogurt with berries",
      "Apple slices with almond butter",
      "Nuts and seeds",
      "Celery with cream cheese",
    ]) {
      expect(explainer).toContain(example);
      expect(consumerSpanish[example]).toBeDefined();
    }
  });
});
