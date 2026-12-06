/** @jest-environment jsdom */
jest.mock("@/lib/shoppingMetadataGate", () => ({ shoppingMetadataEnabled: true }));

jest.mock('react-dom', () => ({
  ...jest.requireActual('react-dom'),
  createPortal: (node: React.ReactNode) => node,
}));
jest.mock('wouter', () => ({ useLocation: () => ['/', jest.fn()] }));
jest.mock('framer-motion', () => ({
  motion: { div: ({ children, ...rest }: any) => {
    const React = require('react');
    return React.createElement('div', rest, children);
  } },
  AnimatePresence: ({ children }: any) => children,
}));
jest.mock('@/components/MealRefinementSheet', () => ({ __esModule: true, default: () => null }));
jest.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: jest.fn() }) }));
jest.mock('@/lib/api', () => ({ get: jest.fn(), post: jest.fn() }));
jest.mock('@/lib/queryClient', () => ({
  apiRequest: jest.fn(),
  queryClient: new (require('@tanstack/react-query').QueryClient)({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  }),
}));
const mockAddItem = jest.fn();
const mockAddItems = jest.fn();
jest.mock('@/stores/shoppingListStore', () => ({
  useShoppingListStore: (selector: any) => selector({ addItems: mockAddItems, addItem: mockAddItem }),
}));
jest.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({ user: { id: 'catalog-test-account' } }),
}));
jest.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) =>
    key === 'findProduct.addToList' ? 'Add to List' : key === 'findProduct.added' ? 'Added' : key }),
}));
jest.mock('@/components/ui/pill-button', () => ({
  PillButton: ({ children, active: _active, variant: _variant, ...props }: any) => {
    const React = require('react');
    return React.createElement('button', props, children);
  },
}));

import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { get, post } from '@/lib/api';
import { apiRequest, queryClient } from '@/lib/queryClient';
import { QueryClientProvider } from '@tanstack/react-query';
import GroceryStoreCoachSheet from '@/components/shopping/GroceryStoreCoachSheet';
import { classifyIngredient } from '@/utils/ingredientClassifier';

const productName = 'Peanut Butter & Co Smooth Operator Creamy Peanut Butter · UPC 0851087000014';
const analysis = {
  analysisMethod: 'by_name', productName, barcode: '0851087000014',
  alignmentGrade: 'A', gradeUnavailable: true, verdictLevel: 'caution',
  verdict: 'Check the current label.', overallSummary: 'Compare the current ingredients and serving size.',
  betterAlternatives: [], ingredientConsiderations: ['Check the current label.'],
  educationalFooter: 'Not a verified label scan. Check the current label.',
  extractedIngredients: [], highRiskFindings: [], scoreCards: [], outcomeCards: [],
  ingredientDecoder: [], mayNotAlignWith: [], betterFor: [], householdNotes: [],
  profileFactorsUsed: ['Low-carb diet'], whatMattersMost: [], fallbackUsed: false,
};
let savedRows: any[] = [];
const renderCoach = () => render(
  <QueryClientProvider client={queryClient}>
    <GroceryStoreCoachSheet open={true} onOpenChange={jest.fn()} />
  </QueryClientProvider>,
);

beforeEach(() => {
  localStorage.clear();
  jest.clearAllMocks();
  queryClient.clear();
  savedRows = [];
  (get as jest.Mock).mockResolvedValue({ items: [] });
  (post as jest.Mock).mockImplementation(async (path: string) => {
    if (path !== '/api/biometrics/ingredient-scan-by-name') throw new Error(`Unexpected POST ${path}`);
    return { ok: true, result: analysis };
  });
  (apiRequest as jest.Mock).mockImplementation(async (path: string, options?: { method?: string; body?: string }) => {
    if (path !== '/api/saved-groceries') throw new Error(`Unexpected request ${path}`);
    if (options?.method === 'POST') {
      const item = { id: 'saved-peanut-butter', productKey: 'upc::0851087000014', ...JSON.parse(options.body!) };
      savedRows.push(item);
      return { item, created: true };
    }
    return { items: [...savedRows] };
  });
});

const catalogProduct = {
  productKey: "fixture-peanut-butter",
  name: "Smooth Operator Creamy Peanut Butter",
  brand: "Peanut Butter & Co",
  barcode: "0851087000014",
  variant: "Creamy",
  packageSize: "16 oz",
  ingredients: "Peanuts, sugar, salt",
  serving: "2 tbsp",
  catalogDate: "2026-12-01",
  source: "Open Food Facts",
  sourceRecordId: "fixture-peanut-001",
  evidenceStatus: "needs_verification",
  recommendationStatus: "review",
  verificationMessage: "Check the current label.",
  needsProfileReview: true,
  nutrition: [
    { statement: "Protein: 7 g per serving", source: "Open Food Facts" },
  ],
  allergenInformation: [
    { statement: "Contains peanuts", source: "Open Food Facts" },
  ],
};

const catalogLabel = `${catalogProduct.brand} ${catalogProduct.name}`;

function mockCatalogSearch() {
  (post as jest.Mock).mockResolvedValue({
    ok: true,
    result: {
      ...analysis,
      productName: "",
      barcode: undefined,
      catalogBackedAlternatives: true,
      betterAlternatives: [{
        category: catalogLabel,
        productKey: catalogProduct.productKey,
        evidenceStatus: catalogProduct.evidenceStatus,
        whyBetter: ["Compare the current nutrition information."],
        targetCriteria: catalogProduct.verificationMessage,
        catalogProduct,
      }],
    },
  });
}

async function searchCatalog() {
  fireEvent.change(screen.getByTestId("input-find-product"), {
    target: { value: "peanut butter" },
  });
  fireEvent.click(screen.getByTestId("button-product-search"));
  await screen.findByText(catalogLabel);
}

test("catalog Add preserves exact product identity and prevents rapid duplicate additions", async () => {
  mockCatalogSearch();
  renderCoach();
  fireEvent.click(screen.getByTestId("tab-find-product"));
  await searchCatalog();

  const button = screen.getByRole("button", { name: "ingredientSheet.add" });

  await act(async () => {
    fireEvent.click(button);
    fireEvent.click(button);
  });

  expect(mockAddItem).toHaveBeenCalledTimes(1);
  expect(mockAddItems).not.toHaveBeenCalled();

  expect(mockAddItem).toHaveBeenCalledWith(expect.objectContaining({
    name: productName,
    quantity: 1,
    unit: "",
    sourceMeals: ["findProduct.tabFindProduct"],
  }));

  const selected = mockAddItem.mock.calls[0][0].ingredientMetadata.selectedProduct;

  expect(selected).toMatchObject({
    productKey: catalogProduct.productKey,
    name: catalogProduct.name,
    brand: catalogProduct.brand,
    upc: catalogProduct.barcode,
    source: {
      source: catalogProduct.source,
      sourceRecordId: catalogProduct.sourceRecordId,
    },
    assessment: {
      status: "review_required",
      unresolvedRequirements: ["current_profile_and_label_review"],
    },
  });

  expect(selected.evidence).toEqual(expect.arrayContaining([
    expect.objectContaining({
      kind: "ingredients",
      statement: catalogProduct.ingredients,
    }),
    expect.objectContaining({
      kind: "nutrition",
      statement: catalogProduct.nutrition[0].statement,
    }),
    expect.objectContaining({
      kind: "other",
      statement: catalogProduct.allergenInformation[0].statement,
    }),
  ]));

  expect(JSON.parse(selected.sourcePayloadJson)).toEqual(catalogProduct);
  expect(savedRows).toHaveLength(0);
});

test("catalog Save preserves exact evidence and recognizes the saved product after a fresh search", async () => {
  mockCatalogSearch();
  const view = renderCoach();
  fireEvent.click(screen.getByTestId("tab-find-product"));
  await searchCatalog();

  const label = `ingredientSheet.saveToGroceries: ${catalogLabel}`;
  const button = screen.getByRole("button", { name: label });

  await act(async () => {
    fireEvent.click(button);
    fireEvent.click(button);
  });

  await waitFor(() => expect(button).toHaveAttribute("aria-pressed", "true"));

  expect(savedRows).toHaveLength(1);
  expect(savedRows[0]).toMatchObject({
    productKey: "upc::0851087000014",
    productName: catalogProduct.name,
    brand: catalogProduct.brand,
    barcode: catalogProduct.barcode,
    source: "grocery-coach",
    productMeta: {
      ingredients: [catalogProduct.ingredients],
      nutrition: catalogProduct.nutrition,
      allergenInformation: catalogProduct.allergenInformation,
      catalogSource: catalogProduct.source,
      sourceRecordId: catalogProduct.sourceRecordId,
      variant: catalogProduct.variant,
      packageSize: catalogProduct.packageSize,
      evidenceStatus: "unverified",
      catalogEvidenceStatus: "needs_verification",
      verificationMessage: catalogProduct.verificationMessage,
    },
  });

  expect(mockAddItem).not.toHaveBeenCalled();
  expect(mockAddItems).not.toHaveBeenCalled();

  view.unmount();
  queryClient.clear();
  renderCoach();
  fireEvent.click(screen.getByTestId("tab-find-product"));

  expect(screen.queryByText(catalogLabel)).not.toBeInTheDocument();

  await searchCatalog();

  await waitFor(() => expect(
    screen.getByRole("button", { name: label })
  ).toHaveAttribute("aria-pressed", "true"));

  expect((apiRequest as jest.Mock).mock.calls.filter(
    ([, options]) => options?.method === "POST"
  )).toHaveLength(1);
});

test('different UPC variants remain distinct through shopping-list hydration keys', () => {
  const one = classifyIngredient('Peanut Butter & Co Smooth Operator · UPC 0851087000014');
  const two = classifyIngredient('Peanut Butter & Co Smooth Operator · UPC 0851087000311');
  expect(one.normalizedName).not.toBe(two.normalizedName);
});