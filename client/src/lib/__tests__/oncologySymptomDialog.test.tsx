/** @jest-environment jsdom */
import { useState } from "react";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { createInstance } from "i18next";
import { I18nextProvider, initReactI18next } from "react-i18next";
import { consumerEnglish, consumerSpanish } from "@/i18n/consumerJourney";
import { oncologyProfileSections } from "../../components/healthProtocols/oncologyProfileDefinition";
import type { ProtocolProfileSectionDefinition } from "../../components/healthProtocols/protocolProfileTypes";
import {
  OncologySymptomDialog,
  OncologySymptomSummary,
} from "../../components/OncologySymptomDialog";
import {
  oncologyProfileValues,
  updateOncologyProfileField,
} from "../../components/healthProtocols/oncologyProfileState";
import type {
  OncologyPatientReportedProfile,
} from "../../../../shared/oncologyProfile";

const language = createInstance();

beforeAll(async () => {
  await language.use(initReactI18next).init({
    lng: "en",
    fallbackLng: "en",
    defaultNS: "consumerJourney",
    keySeparator: false,
    nsSeparator: false,
    interpolation: { escapeValue: false },
    resources: {
      en: { consumerJourney: consumerEnglish },
      es: { consumerJourney: consumerSpanish },
    },
  });
});

beforeEach(async () => {
  await language.changeLanguage("en");
});

function mount(readOnly = false) {
  return render(
    <I18nextProvider i18n={language}>
      <Harness readOnly={readOnly} />
    </I18nextProvider>,
  );
}

function Harness({ readOnly = false }: { readOnly?: boolean }) {
  const [open, setOpen] = useState(false);
  const [profile, setProfile] = useState<OncologyPatientReportedProfile>({
    reportedSymptoms: ["nausea"],
  });

  const values = oncologyProfileValues(profile);

  return <>
    <OncologySymptomSummary
      profileValues={values}
      onReview={() => setOpen(true)}
      readOnly={readOnly}
    />
    <OncologySymptomDialog
      open={open}
      onOpenChange={setOpen}
      profileValues={values}
      onFieldChange={(fieldId, value) => {
        if (readOnly) return;
        setProfile(current => {
          const result = updateOncologyProfileField(
            current, fieldId, value,
          );
          return result.ok ? result.profile : current;
        });
      }}
      readOnly={readOnly}
      saveHint="Save your profile to save these choices."
    />
  </>;
}

function openAssessment(readOnly = false) {
  fireEvent.click(screen.getByRole("button", {
    name: readOnly ? "View assessment" : "Review assessment",
  }));

  return screen.getByRole("dialog", {
    name: "Cancer Support Profile",
  });
}

function selected(button: HTMLElement) {
  return button.getAttribute("aria-pressed") === "true";
}

test("expanded assessment opens with all eight fields", () => {
  mount();
  expect(screen.queryByRole("dialog")).toBeNull();

  const dialog = openAssessment();

  expect(within(dialog).getAllByRole("group")).toHaveLength(8);

  for (const name of [
    "Which cancer locations have been identified?",
    "What is your current cancer status?",
    "What is your current treatment status?",
    "Which treatments are part of your cancer care?",
    "Which symptoms are you currently experiencing?",
    "Are you experiencing any of these nutrition concerns?",
    "Are you experiencing any of these hydration concerns?",
    "Has your care team told you that your immune system is weakened?",
  ]) {
    expect(within(dialog).getByRole("group", { name })).toBeTruthy();
  }

  expect(within(dialog).getByText(
    "Save your profile to save these choices.",
  )).toBeTruthy();
});

test("expanded selections remain available after closing and reopening", () => {
  mount();
  const dialog = openAssessment();

  for (const name of [
    "Breast",
    "Currently receiving treatment",
    "Chemotherapy",
    "Low appetite",
    "Unintentional weight loss",
    "Drinking less than usual",
    "Yes, my care team has informed me",
  ]) {
    fireEvent.click(within(dialog).getByRole("button", { name }));
  }

  fireEvent.click(within(dialog).getByRole("button", { name: "Done" }));
  expect(screen.queryByRole("dialog")).toBeNull();

  const reopened = openAssessment();

  for (const name of [
    "Breast",
    "Currently receiving treatment",
    "Chemotherapy",
    "Low appetite",
    "Nausea",
    "Unintentional weight loss",
    "Drinking less than usual",
    "Yes, my care team has informed me",
  ]) {
    expect(selected(within(reopened).getByRole("button", {
      name,
    }))).toBe(true);
  }
});

test.each([
  ["Which symptoms are you currently experiencing?", "Nausea"],
  ["Are you experiencing any of these nutrition concerns?", "Eating less than usual"],
  ["Are you experiencing any of these hydration concerns?", "Drinking less than usual"],
])("explicit none selection is exclusive: %s", (question, option) => {
  mount();
  const dialog = openAssessment();
  const group = within(dialog).getByRole("group", { name: question });

  const none = within(group).getByRole("button", {
    name: "None currently",
  });

  const concern = within(group).getByRole("button", {
    name: option,
  });

  expect(selected(none)).toBe(false);

  fireEvent.click(none);
  expect(selected(none)).toBe(true);
  expect(selected(concern)).toBe(false);

  fireEvent.click(concern);
  expect(selected(none)).toBe(false);
  expect(selected(concern)).toBe(true);

  fireEvent.click(none);
  expect(selected(none)).toBe(true);
  expect(selected(concern)).toBe(false);
});

test("unknown cancer location is mutually exclusive with known locations", () => {
  mount();
  const dialog = openAssessment();

  const group = within(dialog).getByRole("group", {
    name: "Which cancer locations have been identified?",
  });

  const breast = within(group).getByRole("button", { name: "Breast" });
  const unknown = within(group).getByRole("button", { name: "Not sure" });

  fireEvent.click(breast);
  expect(selected(breast)).toBe(true);

  fireEvent.click(unknown);
  expect(selected(unknown)).toBe(true);
  expect(selected(breast)).toBe(false);

  fireEvent.click(breast);
  expect(selected(breast)).toBe(true);
  expect(selected(unknown)).toBe(false);
});

test("care-team-owned assessment remains read-only", () => {
  mount(true);
  const dialog = openAssessment(true);

  for (const group of within(dialog).getAllByRole("group")) {
    for (const button of within(group).getAllByRole("button")) {
      expect((button as HTMLButtonElement).disabled).toBe(true);
    }
  }

  expect(within(dialog).getByText(/Managed by your care team/)).toBeTruthy();

  const nausea = within(dialog).getByRole("button", { name: "Nausea" });
  expect(selected(nausea)).toBe(true);

  fireEvent.click(nausea);
  expect(selected(nausea)).toBe(true);

  fireEvent.click(within(dialog).getByRole("button", { name: "Done" }));
  expect(screen.queryByRole("dialog")).toBeNull();
});

test("dialog remains bounded with a shared scrollable body", () => {
  mount();
  const dialog = openAssessment();

  expect(dialog.className).toContain("max-w-lg");
  expect(dialog.className).toContain("100dvh");
  expect(dialog.querySelector(".overflow-y-auto.min-h-0")).not.toBeNull();
});


test("every expanded assessment label has English and Spanish coverage", () => {
  const keys: string[] = [];
  const sections: readonly ProtocolProfileSectionDefinition[] =
    oncologyProfileSections;

  for (const section of sections) {
    keys.push(section.labelKey);
    if (section.descriptionKey) keys.push(section.descriptionKey);

    for (const field of section.fields) {
      keys.push(field.labelKey);
      if (field.descriptionKey) keys.push(field.descriptionKey);

      if (field.kind === "multiple" && field.emptySelectionLabelKey) {
        keys.push(field.emptySelectionLabelKey);
      }

      for (const option of field.options) {
        keys.push(option.labelKey);
      }
    }
  }

  keys.push(
    "Review your cancer support information.",
    "Assessment not yet completed",
    "{{answered}} of {{total}} assessment fields answered",
    "View assessment",
    "Review assessment",
    "Managed by your care team. Contact them to change these selections.",
    "Saved selections could not be verified.",
    "Done",
  );

  expect([...new Set(keys)].filter(key =>
    !consumerEnglish[key] || !consumerSpanish[key]
  )).toEqual([]);
});

test("language switching preserves selections and translates progress", async () => {
  mount();

  expect(screen.getByText("1 of 8 assessment fields answered")).toBeTruthy();

  const dialog = openAssessment();

  fireEvent.click(within(dialog).getByRole("button", {
    name: "Breast",
  }));

  await act(async () => {
    await language.changeLanguage("es");
  });

  const spanishDialog = screen.getByRole("dialog", {
    name: "Perfil de apoyo oncológico",
  });

  expect(selected(within(spanishDialog).getByRole("button", {
    name: "Mama",
  }))).toBe(true);

  expect(selected(within(spanishDialog).getByRole("button", {
    name: consumerSpanish["Nausea"],
  }))).toBe(true);

  for (const section of oncologyProfileSections) {
    expect(within(spanishDialog).getByRole("heading", {
      name: consumerSpanish[section.labelKey],
    })).toBeTruthy();

    for (const field of section.fields) {
      const group = within(spanishDialog).getByRole("group", {
        name: consumerSpanish[field.labelKey],
      });

      for (const option of field.options) {
        expect(within(group).getByRole("button", {
          name: consumerSpanish[option.labelKey],
        })).toBeTruthy();
      }
    }
  }

  fireEvent.click(within(spanishDialog).getByRole("button", {
    name: consumerSpanish["Done"],
  }));

  expect(screen.getByText(
    "2 de 8 campos de la evaluación respondidos",
  )).toBeTruthy();

  await act(async () => {
    await language.changeLanguage("en");
  });

  expect(screen.getByText("2 of 8 assessment fields answered")).toBeTruthy();

  const reopened = openAssessment();

  expect(selected(within(reopened).getByRole("button", {
    name: "Breast",
  }))).toBe(true);
});

test("Spanish care-team assessment remains read-only", async () => {
  await language.changeLanguage("es");
  mount(true);

  fireEvent.click(screen.getByRole("button", {
    name: "Ver evaluación",
  }));

  const dialog = screen.getByRole("dialog");

  expect(within(dialog).getByText(
    consumerSpanish["Managed by your care team. Contact them to change these selections."],
  )).toBeTruthy();

  for (const group of within(dialog).getAllByRole("group")) {
    for (const button of within(group).getAllByRole("button")) {
      expect((button as HTMLButtonElement).disabled).toBe(true);
    }
  }
});
