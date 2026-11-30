/** @jest-environment jsdom */
import React from "react";
import { cleanup, render, screen } from "@testing-library/react";
import "@testing-library/jest-dom";
import i18n from "@/i18n";
import { ProductNutritionalBenefitLabels } from "@/components/shopping/ProductNutritionalBenefitLabels";
import { ProductNutritionalBenefitDetails } from "@/components/shopping/ProductNutritionalBenefitDetails";
import type { ProductNutritionalBenefit } from "@shared/productNutritionalBenefits";

const provenance = (identityKey: string, sourceRecordId: string) => ({
  source: "manufacturer" as const,
  sourceRecordId,
  observedAt: "2026-01-01T00:00:00.000Z",
  identityKey,
  exactVariantMatch: true,
});

const benefit: ProductNutritionalBenefit = {
  version: "product-benefit.v1",
  productKey: "candidate-key",
  nutrient: "sodium",
  direction: "lower",
  priority: {
    subjectFingerprint: "subject",
    guidance: "Lower sodium",
    origins: [{ kind: "selected_priority", id: "sodium-priority", label: "Your selected sodium priority" }],
  },
  evidence: { factIds: ["candidate-fact"], provenance: [provenance("candidate-key", "candidate-record")] },
  comparison: {
    productKey: "reference-key",
    productName: "Reference Sauce",
    factIds: ["reference-fact"],
    provenance: [provenance("reference-key", "reference-record")],
    basis: "per_100g",
    unit: "mg",
    value: 100,
    referenceValue: 300,
  },
};

beforeEach(async () => {
  await i18n.changeLanguage("es");
});

afterEach(async () => {
  cleanup();
  await i18n.changeLanguage("en");
});

test("shows quantified, localized benefit and an attribution based only on retained origins", () => {
  render(<ProductNutritionalBenefitLabels benefits={[benefit]} productKey="candidate-key" />);
  expect(screen.getByTestId("product-nutritional-benefits")).toHaveTextContent("Menos sodio");
  expect(screen.getByTestId("product-nutritional-benefits")).toHaveTextContent("200 mg menos por 100 g");
  expect(screen.getByTestId("product-nutritional-benefits")).toHaveTextContent("66,7% menos");
  expect(screen.getByTestId("product-nutritional-benefits")).toHaveTextContent("Apoya Your selected sodium priority");
});

test("renders comparison values, source records, basis, and named reference in supporting details", () => {
  render(<ProductNutritionalBenefitDetails benefits={[benefit]} productKey="candidate-key" />);
  const details = screen.getByTestId("product-nutritional-benefit-details");
  expect(details).toHaveTextContent("100 mg por 100 g");
  expect(details).toHaveTextContent("300 mg por 100 g");
  expect(details).toHaveTextContent("Reference Sauce");
  expect(details).toHaveTextContent("candidate-record");
  expect(details).toHaveTextContent("reference-record");
  expect(details).toHaveTextContent("candidate-fact");
  expect(details).toHaveTextContent("reference-fact");
});
