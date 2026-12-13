/** @jest-environment jsdom */
import { useState } from "react";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import i18n from "@/i18n";
import { useConsumerCopy } from "@/i18n/useConsumerCopy";
import { consumerEnglish, consumerSpanish } from "@/i18n/consumerJourney";
import { ProtocolProfileRenderer } from "../../components/healthProtocols/ProtocolProfileRenderer";
import { oncologyProfileSections } from "../../components/healthProtocols/oncologyProfileDefinition";
import type { ProtocolProfileValues } from "../../components/healthProtocols/protocolProfileTypes";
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
import { validateOncologyPatientReportedProfile } from "@shared/oncologyProfileValidation";

const fields = oncologyProfileSections.flatMap(
  section => [...section.fields] as readonly import("../../components/healthProtocols/protocolProfileTypes").ProtocolProfileField[],
);

const expectedFields = {
  cancerLocations: ONCOLOGY_CANCER_LOCATIONS,
  diseaseStatus: ONCOLOGY_DISEASE_STATUSES,
  treatmentStatus: ONCOLOGY_TREATMENT_STATUSES,
  treatmentModalities: ONCOLOGY_TREATMENT_MODALITIES,
  reportedSymptoms: ONCOLOGY_REPORTED_SYMPTOMS,
  nutritionConcerns: ONCOLOGY_NUTRITION_CONCERNS,
  hydrationConcerns: ONCOLOGY_HYDRATION_CONCERNS,
  immuneStatus: ONCOLOGY_IMMUNE_STATUSES,
};

const labelKeys = [...new Set([
  "Cancer Support Profile",
  ...oncologyProfileSections.map(section => section.labelKey),
  ...fields.flatMap(field => [
    field.labelKey,
    ...field.options.map(option => option.labelKey),
  ]),
])];

function Harness({
  onChange = jest.fn(),
  readOnly = false,
}: {
  onChange?: jest.Mock;
  readOnly?: boolean;
}) {
  const { t } = useConsumerCopy();
  const [values, setValues] = useState<ProtocolProfileValues>({
    cancerLocations: ["breast"],
    diseaseStatus: "active_disease",
    reportedSymptoms: ["nausea"],
  });

  return (
    <>
      <h2>{t("Cancer Support Profile")}</h2>
      <ProtocolProfileRenderer
        sections={oncologyProfileSections}
        values={values}
        readOnly={readOnly}
        translate={key => t(key)}
        onFieldChange={(id, value) => {
          onChange(id, value);
          setValues(previous => ({ ...previous, [id]: value }));
        }}
      />
    </>
  );
}

beforeEach(async () => {
  await i18n.changeLanguage("en");
});

afterEach(async () => {
  await i18n.changeLanguage("en");
});

test("seven sections expose exactly the eight canonical profile fields", () => {
  expect(oncologyProfileSections).toHaveLength(7);
  expect(fields).toHaveLength(8);
  expect(fields.map(field => field.id).sort())
    .toEqual(Object.keys(expectedFields).sort());
});

test("all canonical options are represented without duplicates", () => {
  for (const field of fields) {
    const expected = expectedFields[field.id as keyof typeof expectedFields];
    expect(field.options.map(option => option.value)).toEqual(expected);
    expect(new Set(field.options.map(option => option.value)).size)
      .toBe(field.options.length);
  }
});

test("every selectable value is accepted by the canonical validation schema", () => {
  for (const field of fields) {
    for (const option of field.options) {
      const value = field.kind === "multiple"
        ? [option.value]
        : option.value;
      expect(validateOncologyPatientReportedProfile({
        [field.id]: value,
      }).ok).toBe(true);
    }
  }
});

test("all profile labels exist in both actual localization catalogs", () => {
  for (const key of labelKeys) {
    expect(consumerEnglish[key]).toBe(key);
    expect(consumerSpanish[key]).toBeTruthy();
    expect(consumerSpanish[key]).not.toBe(key);
  }
});

test.each(["en", "es"])(
  "%s renders every section, question and option using real translations",
  async language => {
    await i18n.changeLanguage(language);
    render(<Harness />);
    const catalog = language === "es" ? consumerSpanish : consumerEnglish;

    for (const key of labelKeys) {
      expect(screen.getAllByText(catalog[key], { exact: true }).length)
        .toBeGreaterThan(0);
    }
  },
);

test("switching languages preserves selections and emits no profile changes", async () => {
  const onChange = jest.fn();
  render(<Harness onChange={onChange} />);

  const selectedValues = (language: "en" | "es") => {
    const catalog = language === "es" ? consumerSpanish : consumerEnglish;
    return fields.flatMap(field => {
      const group = screen.getByRole("group", {
        name: catalog[field.labelKey],
      });
      return field.options
        .filter(option => within(group).getByRole("button", {
          name: catalog[option.labelKey],
        }).getAttribute("aria-pressed") === "true")
        .map(option => option.value);
    }).sort();
  };

  const original = selectedValues("en");
  expect(original).toEqual(["active_disease", "breast", "nausea"]);

  await act(async () => {
    await i18n.changeLanguage("es");
  });

  expect(screen.getByRole("heading", {
    name: "Perfil de apoyo oncológico",
  })).toBeTruthy();
  expect(selectedValues("es")).toEqual(original);
  expect(onChange).not.toHaveBeenCalled();

  await act(async () => {
    await i18n.changeLanguage("en");
  });

  expect(selectedValues("en")).toEqual(original);
  expect(onChange).not.toHaveBeenCalled();
});

test("Spanish selections emit canonical values rather than translated labels", async () => {
  await i18n.changeLanguage("es");
  const onChange = jest.fn();
  render(<Harness onChange={onChange} />);

  const group = screen.getByRole("group", {
    name: consumerSpanish["Which symptoms are you currently experiencing?"],
  });

  fireEvent.click(within(group).getByRole("button", { name: "Sequedad de boca" }));
  expect(onChange).toHaveBeenCalledWith(
    "reportedSymptoms", ["nausea", "dry_mouth"],
  );
});

test("physician-controlled profiles remain read-only in Spanish", async () => {
  await i18n.changeLanguage("es");
  const onChange = jest.fn();
  render(<Harness readOnly onChange={onChange} />);

  const buttons = screen.getAllByRole("button") as HTMLButtonElement[];
  const expectedCount = fields.reduce(
    (total, field) => total + field.options.length +
      (field.kind === "multiple" && field.emptySelectionLabelKey ? 1 : 0),
    0,
  );
  expect(buttons.length).toBe(expectedCount);
  expect(buttons.length).toBeGreaterThan(0);

  for (const button of buttons) {
    expect(button.disabled).toBe(true);
    fireEvent.click(button);
  }

  expect(onChange).not.toHaveBeenCalled();
});
