/** @jest-environment jsdom */
import React from "react";
import { cleanup, render, screen } from "@testing-library/react";
import "@testing-library/jest-dom";
import i18n from "@/i18n";
import { ProductNutritionalBenefitLabels } from "@/components/shopping/ProductNutritionalBenefitLabels";
import { ProductNutritionalBenefitDetails } from "@/components/shopping/ProductNutritionalBenefitDetails";
import { ProductNutritionalObservations } from "@/components/shopping/ProductNutritionalObservations";
import { ProductRecommendationExplanation } from "@/components/shopping/ProductRecommendationExplanation";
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
  expect(screen.getByTestId("product-nutritional-benefits")).toHaveTextContent("Según tu orientación nutricional");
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

const observation: import("@shared/productNutritionalBenefits").ProductNutritionalObservation = {
  version: "product-observation.v1",
  productKey: benefit.productKey,
  nutrient: "sodium",
  direction: "lower",
  priority: {
    subjectFingerprint: "subject",
    guidance: "Lower sodium",
  },
  evidence: benefit.evidence,
  measurement: { basis: "per_100g", unit: "mg", value: 100.5 },
};

test("renders neutral nutritional observations in Spanish", () => {
  render(<ProductNutritionalObservations observations={[observation]} productKey="candidate-key" />);
  const details = screen.getByTestId("product-nutritional-observations");
  expect(details).toHaveTextContent("Sodio: 100,5 mg por 100 g");
  expect(details).toHaveTextContent("Relevante para tus prioridades nutricionales");
  expect(details).not.toHaveTextContent("%");
});

test("renders neutral nutritional observations in English", async () => {
  await i18n.changeLanguage("en");
  render(<ProductNutritionalObservations observations={[observation]} productKey="candidate-key" />);
  const details = screen.getByTestId("product-nutritional-observations");
  expect(details).toHaveTextContent("Sodium: 100.5 mg per 100 g");
  expect(details).toHaveTextContent("Relevant to your nutritional priorities");
});

test("explains insufficient nutritional evidence in Spanish", () => {
  render(<ProductNutritionalObservations observations={[]} productKey="candidate-key" />);
  expect(screen.getByTestId("product-nutritional-observations-unavailable")).toHaveTextContent("La información disponible del catálogo no es suficiente");
});

test("omits observations when no applicable priorities exist", () => {
  render(<ProductNutritionalObservations productKey="candidate-key" />);
  expect(screen.queryByTestId("product-nutritional-observations")).not.toBeInTheDocument();
  expect(screen.queryByTestId("product-nutritional-observations-unavailable")).not.toBeInTheDocument();
});

test("does not duplicate a valid comparative nutritional benefit", () => {
  render(<ProductNutritionalObservations observations={[observation]} benefits={[benefit]} productKey="candidate-key" />);
  expect(screen.queryByTestId("product-nutritional-observations")).not.toBeInTheDocument();
  expect(screen.queryByTestId("product-nutritional-observations-unavailable")).not.toBeInTheDocument();
});

test.each([
  "Cardiac protocol",
  "Fiber-Rich Foods",
  "Authorized professional guidance",
  "Low-carbohydrate diet",
  "Diabetes Support",
])("localizes recognized attribution: %s", (label) => {
  const priority = {
    ...benefit.priority,
    origins: [{ ...benefit.priority.origins![0], label }],
  };
  render(<>
    <ProductNutritionalBenefitLabels benefits={[{ ...benefit, priority }]} productKey="candidate-key" />
    <ProductNutritionalObservations observations={[{ ...observation, priority }]} productKey="candidate-key" />
  </>);
  const comparison = screen.getByTestId("product-nutritional-benefits");
  const neutral = screen.getByTestId("product-nutritional-observations");
  expect(comparison).toHaveTextContent("Apoya");
  expect(neutral).toHaveTextContent("Relevante para");
  expect(comparison).not.toHaveTextContent(label);
  expect(neutral).not.toHaveTextContent(label);
});

test("uses localized neutral attribution for unknown observation origins", () => {
  render(<ProductNutritionalObservations observations={[{ ...observation, priority: benefit.priority }]} productKey="candidate-key" />);
  const details = screen.getByTestId("product-nutritional-observations");
  expect(details).toHaveTextContent("Relevante para tus prioridades nutricionales");
  expect(details).not.toHaveTextContent("Your selected sodium priority");
});

test("preserves original attribution in English", async () => {
  await i18n.changeLanguage("en");
  render(<ProductNutritionalBenefitLabels benefits={[benefit]} productKey="candidate-key" />);
  expect(screen.getByTestId("product-nutritional-benefits")).toHaveTextContent("Supports Your selected sodium priority");
});

test("updates both attribution displays when the language changes", async () => {
  const priority = {
    ...benefit.priority,
    origins: [{ ...benefit.priority.origins![0], label: "Authorized professional guidance" }],
  };
  await i18n.changeLanguage("en");
  render(<>
    <ProductNutritionalBenefitLabels benefits={[{ ...benefit, priority }]} productKey="candidate-key" />
    <ProductNutritionalObservations observations={[{ ...observation, priority }]} productKey="candidate-key" />
  </>);
  const comparison = screen.getByTestId("product-nutritional-benefits");
  const neutral = screen.getByTestId("product-nutritional-observations");
  expect(comparison).toHaveTextContent("Supports Authorized professional guidance");
  expect(neutral).toHaveTextContent("Relevant to Authorized professional guidance");
  const { act } = await import("@testing-library/react");
  await act(async () => { await i18n.changeLanguage("es"); });
  expect(comparison).toHaveTextContent("Apoya Orientación profesional autorizada");
  expect(neutral).toHaveTextContent("Relevante para Orientación profesional autorizada");
  await act(async () => { await i18n.changeLanguage("en"); });
  expect(comparison).toHaveTextContent("Supports Authorized professional guidance");
  expect(neutral).toHaveTextContent("Relevant to Authorized professional guidance");
});


test.each(["en", "es"])(
  "Shopping keeps neutral observations inside Product Details in %s",
  async language => {
    await i18n.changeLanguage(language);
    const { container } = render(
      <ProductRecommendationExplanation
        whyBetter={[]}
        targetCriteria="Product details not fully verified."
        observationsInDetails
        nutritionalObservations={[observation]}
        productKey="candidate-key"
      />
    );
    const details = container.querySelector("details")!;
    expect(details).not.toBeNull();
    expect(details.open).toBe(false);
    const neutral = screen.getByTestId("product-nutritional-observations");
    expect(details.contains(neutral)).toBe(true);
    expect(neutral).toHaveTextContent(
      language === "es"
        ? "Sodio: 100,5 mg por 100 g"
        : "Sodium: 100.5 mg per 100 g"
    );
    const warning = screen.getByText(
      language === "es"
        ? "Los detalles del producto no están completamente verificados."
        : "Product details not fully verified."
    );
    expect(details.contains(warning)).toBe(true);
    expect(warning.className).toContain("text-white");
  }
);

test.each(["en", "es"])(
  "Shopping preserves valid comparative benefits outside Product Details in %s",
  async language => {
    await i18n.changeLanguage(language);
    const { container } = render(<>
      <ProductNutritionalBenefitLabels
        benefits={[benefit]}
        productKey="candidate-key"
      />
      <ProductRecommendationExplanation
        whyBetter={[]}
        targetCriteria=""
        observationsInDetails
        nutritionalBenefits={[benefit]}
        nutritionalObservations={[observation]}
        productKey="candidate-key"
      />
    </>);
    const details = container.querySelector("details")!;
    const labels = screen.getByTestId("product-nutritional-benefits");
    expect(details).not.toBeNull();
    expect(details.open).toBe(false);
    expect(details.contains(labels)).toBe(false);
    expect(labels).toHaveTextContent(
      language === "es" ? "Menos sodio" : "Lower sodium"
    );
    expect(screen.queryByTestId("product-nutritional-observations"))
      .not.toBeInTheDocument();
    expect(screen.getByTestId("product-nutritional-benefit-details"))
      .toBeInTheDocument();
  }
);

test("default Coach presentation omits sodium attribution from the protein and carb summary", () => {
  const { container } = render(
    <ProductRecommendationExplanation
      whyBetter={["Catalog nutrition (usda_branded): Sodium: 100 mg per 100g"]}
      targetCriteria=""
      nutritionalObservations={[observation]}
      productKey="candidate-key"
    />
  );
  const details = container.querySelector("details")!;
  expect(details).not.toBeNull();
  expect(screen.queryByTestId("product-nutritional-observations")).not.toBeInTheDocument();
  expect(screen.queryByTestId("product-nutrient-summary")).not.toBeInTheDocument();
});
