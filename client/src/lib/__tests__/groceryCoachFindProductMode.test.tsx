/**
 * @jest-environment jsdom
 *
 * GroceryStoreCoachSheet — Find a Product mode navigation
 *
 * Confirms that:
 *  1. The Build a Meal | Find a Product mode tabs are visible even when a
 *     restored meal session puts the sheet directly into the meal-result state.
 *  2. Switching to Find a Product from the meal-result state works, a search
 *     reaches Product Scan's by-name API and renders its existing results.
 *  3. Switching back to Build a Meal preserves the restored meal result.
 */

// ── Module mocks — must appear before imports ─────────────────────────────────

jest.mock('react-dom', () => ({
  ...jest.requireActual('react-dom'),
  createPortal: (node: React.ReactNode) => node,
}));
jest.mock('@/components/MealRefinementSheet', () => ({
  __esModule: true,
  default: () => null,
}));
jest.mock('wouter', () => ({ useLocation: () => ['/', jest.fn()] }));
jest.mock('framer-motion', () => ({
  motion: {
    div: ({ children, ...rest }: any) => {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const R = require('react');
      return R.createElement('div', rest, children);
    },
  },
  AnimatePresence: ({ children }: any) => children,
}));
jest.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: jest.fn() }) }));
jest.mock('@/lib/api', () => ({ get: jest.fn(), post: jest.fn() }));
jest.mock('@/lib/queryClient', () => ({
  apiRequest: jest.fn(),
  queryClient: { invalidateQueries: jest.fn() },
}));
jest.mock('@tanstack/react-query', () => ({ useQuery: () => ({ data: { items: [] } }) }));
let mockProductLanguage = "en";
jest.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => mockProductLanguage === "es"
      ? require("@/i18n/productVerificationCopy").productVerificationSpanish[key]
        ?? require("@/i18n/foodWorkflowCopy").foodWorkflowSpanish[key]
        ?? require("@/i18n/consumerFeatureCopy").consumerFeatureSpanish[key]
        ?? key
      : key,
    i18n: {
      resolvedLanguage: mockProductLanguage,
      language: mockProductLanguage,
    },
  }),
}));
jest.mock('@/components/voice/VoiceInputButton', () => ({
  __esModule: true,
  default: ({ onChange }: any) => <button onClick={() => onChange("I'm looking for spaghetti sauce.")}>Dictate product</button>,
}));
jest.mock('@/stores/shoppingListStore', () => ({
  useShoppingListStore: jest.fn(() => jest.fn()),
}));
jest.mock('@/contexts/AuthContext', () => ({
  useAuth: jest.fn(() => ({ user: { id: 'test-user-fpm' } })),
}));
jest.mock('@/components/ui/pill-button', () => ({ PillButton: () => null }));
jest.mock('@/hooks/useSpeechToText', () => ({
  useSpeechToText: () => ({
    state: 'idle',
    text: '',
    start: jest.fn(),
    stop: jest.fn(),
    reset: jest.fn(),
    supported: true,
  }),
}));

import React from 'react';
import { render, screen, waitFor, fireEvent, act, within } from '@testing-library/react';
import '@testing-library/jest-dom';
import { post, get } from '@/lib/api';
import GroceryStoreCoachSheet from '@/components/shopping/GroceryStoreCoachSheet';
import { BetterAlternativesSection } from '@/components/biometrics/IngredientIntelligenceSheet';

test("catalog alternatives with unknown evidence never inherit the Profile-Matched badge or a better-than-buy heading", () => {
  render(<BetterAlternativesSection alternatives={[{
    category: "Synthetic Catalog Product", whyBetter: ["Catalog ingredients: tomatoes"],
    targetCriteria: "Compatibility is not confirmed.", evidenceStatus: "needs_verification",
  }]} query="tomato sauce" educationalFooter="Synthetic fixture" verdictLevel="buy"
    renderAction={() => null} />);
  expect(screen.getByText("Catalog Product Options")).toBeInTheDocument();
  expect(screen.getByText("Product details not fully verified.")).toBeInTheDocument();
  expect(screen.queryByText("ingredientSheet.alternatives.profileMatched")).not.toBeInTheDocument();
  expect(screen.queryByText("ingredientSheet.alternatives.evenBetter")).not.toBeInTheDocument();
});

// ── Fixtures ──────────────────────────────────────────────────────────────────

const SESSION_KEY = 'grocery-coach-session:test-user-fpm';

const MEAL_RESULT = {
  meal: {
    name: 'Grilled Chicken',
    description: 'Classic grilled chicken breast',
    prepTime: '25m',
    servings: 2,
  },
  reasoning: ['High protein'],
  macros: { calories: 350, protein: 42, carbs: 5, fat: 14 },
  ownedIngredients: [],
  shoppingList: [
    { item: 'Chicken Breast', quantity: '2', unit: 'lb', category: 'Meat' },
  ],
  followUpSuggestions: [],
  servingCount: 2,
};

const PRODUCT_RESULT = {
  ok: true,
  result: {
    productName: 'Spaghetti sauce', analysisMethod: 'by_name', alignmentGrade: 'B',
    overallSummary: 'Compare sauces for your nutrition goals.', verdict: 'Check current sodium and serving size.',
    verdictLevel: 'caution', analysisProfile: ['Cardiac Protocol'],
    scoreCards: Object.fromEntries(['kids', 'adults', 'diet', 'fitnessGoal'].map(key => [key, { verdict: 'neutral', reason: 'Compare the current label.' }])),
    betterAlternatives: [
      { category: "Rao's Marinara", whyBetter: ['Compare sodium for your goals.'], targetCriteria: 'Check current sodium.' },
      { category: 'Victoria Marinara', whyBetter: ['Compare ingredients.'], targetCriteria: 'Check current ingredients.' },
      { category: 'Carbone Marinara', whyBetter: ['Compare serving size.'], targetCriteria: 'Check current serving size.' },
    ],
    ingredientConsiderations: ['Unverified options: confirm the current ingredient and allergen label.'],
    educationalFooter: 'Not a verified label scan.', extractedIngredients: [], highRiskFindings: [],
    outcomeCards: [], ingredientDecoder: [], mayNotAlignWith: [], betterFor: [], householdNotes: [],
    profileFactorsUsed: ['Cardiac Protocol'], whatMattersMost: [], fallbackUsed: false,
  },
};

beforeEach(() => {
  localStorage.clear();
  jest.clearAllMocks();
  jest.spyOn(window, 'scrollTo').mockImplementation(() => {});
  (get as jest.Mock).mockResolvedValue({ items: [] });
});
afterEach(() => jest.restoreAllMocks());

function seedMealSession() {
  localStorage.setItem(
    SESSION_KEY,
    JSON.stringify({
      result: MEAL_RESULT,
      conversation: [],
      productAdvice: null,
      savedAt: Date.now(),
    }),
  );
}

// ── Tests ─────────────────────────────────────────────────────────────────────

describe('Find a Product mode navigation', () => {
  it.each([false, true])('matches the mobile meal composer to product mode, restored=%s', async (restored) => {
    if (restored) seedMealSession();
    render(<GroceryStoreCoachSheet open onOpenChange={jest.fn()} />);
    if (restored) await screen.findByText('Grilled Chicken');

    const composer = screen.getByTestId('meal-request-composer');
    const input = screen.getByTestId('input-meal-request');
    const actions = screen.getByTestId('meal-request-actions');
    const send = screen.getByTestId('button-meal-request-send');
    expect(composer).toHaveClass('flex-col', 'sm:flex-row');
    expect(input.parentElement).toBe(composer);
    expect(input).toHaveAttribute('rows', '3');
    expect(input).toHaveStyle({ width: '100%', minWidth: '0', overflowWrap: 'anywhere' });
    expect(actions.parentElement).toBe(composer);
    expect(within(actions).getByText('Dictate product')).toBeVisible();
    expect(send.parentElement).toBe(actions);
    expect(send).toHaveClass('flex-1', 'sm:flex-none');
    expect(send).toBeDisabled();

    fireEvent.change(input, { target: { value: 'Keep this meal request' } });
    expect(send).toBeEnabled();
    fireEvent.click(screen.getByTestId('tab-find-product'));
    expect(screen.getByTestId('product-search-composer').className).toBe(composer.className);
    expect(screen.getByTestId('product-search-actions').className).toBe(actions.className);
    expect(screen.getByTestId('input-find-product')).toHaveAttribute('rows', '3');
    fireEvent.click(screen.getByTestId('tab-build-meal'));
    expect(screen.getByTestId('input-meal-request')).toHaveValue('Keep this meal request');
    // A restored meal can run its existing product-advisor request. Typing and
    // switching modes must not submit a meal or start a product search.
    expect((post as jest.Mock).mock.calls.filter(([path]) => path !== '/api/grocery-coach/product-advisor')).toHaveLength(0);
  });

  it('shows mode tabs on a restored meal-result state and allows switching to Find a Product', async () => {
    seedMealSession();
    (post as jest.Mock).mockResolvedValue(PRODUCT_RESULT);

    render(<GroceryStoreCoachSheet open={true} onOpenChange={jest.fn()} />);

    // Restored meal result is visible…
    await waitFor(() => expect(screen.getByText('Grilled Chicken')).toBeInTheDocument());
    // …and the mode tabs are still reachable (regression: tabs used to hide in result state)
    expect(screen.getByTestId('tab-build-meal')).toBeInTheDocument();
    const productTab = screen.getByTestId('tab-find-product');
    expect(productTab).toBeInTheDocument();

    // Switch to Find a Product and search
    fireEvent.click(productTab);
    const input = await screen.findByTestId('input-find-product');
    fireEvent.change(input, { target: { value: 'marinara sauce' } });
    await act(async () => {
      fireEvent.click(screen.getByTestId('button-product-search'));
    });

    await waitFor(() =>
      expect(post).toHaveBeenCalledWith('/api/biometrics/ingredient-scan-by-name', {
        productName: 'marinara sauce',
      }),
    );

    // The actual shared Product Scan result component renders options and warnings.
    await screen.findByText('Carbone Marinara');
    expect(screen.getByText('Check current sodium and serving size.')).toBeInTheDocument();
    expect(screen.getByText('Carbone Marinara')).toBeInTheDocument();
    expect(screen.getByText("Rao's Marinara")).toBeInTheDocument();
    expect(screen.getByText('Victoria Marinara')).toBeInTheDocument();
    expect(screen.getByText('B')).toBeInTheDocument();
    expect(screen.getByText(/Unverified options/)).toBeInTheDocument();
    expect(screen.getByTestId('tab-build-meal')).toBeInTheDocument();
  });

  it('submits the editable voice transcript through the same by-name path', async () => {
    (post as jest.Mock).mockResolvedValue(PRODUCT_RESULT);
    render(<GroceryStoreCoachSheet open onOpenChange={jest.fn()} />);
    fireEvent.click(screen.getByTestId('tab-find-product'));
    fireEvent.click(screen.getByText('Dictate product'));
    expect(screen.getByTestId('input-find-product')).toHaveValue("I'm looking for spaghetti sauce.");
    expect(post).not.toHaveBeenCalled();
    fireEvent.keyDown(screen.getByTestId('input-find-product'), { key: 'Enter' });
    await screen.findByText('Carbone Marinara');
    expect(screen.getByText('Check current sodium and serving size.')).toBeInTheDocument();
    expect(post).toHaveBeenCalledWith('/api/biometrics/ingredient-scan-by-name', {
      productName: "I'm looking for spaghetti sauce.",
    });
  });

  it('does not fabricate a grade or pad a short list when analysis lacks a supported grade', async () => {
    (post as jest.Mock).mockResolvedValue({
      ok: true, result: { ...PRODUCT_RESULT.result, gradeUnavailable: true,
        betterAlternatives: PRODUCT_RESULT.result.betterAlternatives.slice(0, 1) },
    });
    render(<GroceryStoreCoachSheet open onOpenChange={jest.fn()} />);
    fireEvent.click(screen.getByTestId('tab-find-product'));
    fireEvent.change(screen.getByTestId('input-find-product'), { target: { value: 'spaghetti sauce' } });
    fireEvent.click(screen.getByTestId('button-product-search'));
    await screen.findByText("Rao's Marinara");
    expect(screen.queryByText('B')).not.toBeInTheDocument();
    expect(screen.queryByText('Victoria Marinara')).not.toBeInTheDocument();
  });

  it('preserves the meal result when toggling back to Build a Meal', async () => {
    seedMealSession();
    (post as jest.Mock).mockResolvedValue(PRODUCT_RESULT);

    render(<GroceryStoreCoachSheet open={true} onOpenChange={jest.fn()} />);
    await waitFor(() => expect(screen.getByText('Grilled Chicken')).toBeInTheDocument());

    fireEvent.click(screen.getByTestId('tab-find-product'));
    await screen.findByTestId('input-find-product');
    // Meal content is hidden while in product mode
    expect(screen.queryByText('Grilled Chicken')).not.toBeInTheDocument();

    fireEvent.click(screen.getByTestId('tab-build-meal'));
    await waitFor(() => expect(screen.getByText('Grilled Chicken')).toBeInTheDocument());
  });

  it('surfaces the server 503 clinical-unavailable message instead of a generic error', async () => {
    (post as jest.Mock).mockRejectedValue(
      {
        status: 503,
        body: JSON.stringify({
          error: 'Clinical guidance temporarily unavailable. Please try again.',
          retryable: true,
        }),
      },
    );

    render(<GroceryStoreCoachSheet open={true} onOpenChange={jest.fn()} />);
    fireEvent.click(screen.getByTestId('tab-find-product'));
    const input = await screen.findByTestId('input-find-product');
    fireEvent.change(input, { target: { value: 'milk' } });
    await act(async () => {
      fireEvent.click(screen.getByTestId('button-product-search'));
    });

    await waitFor(() =>
      expect(
        screen.getByText('Clinical guidance temporarily unavailable. Please try again.'),
      ).toBeInTheDocument(),
    );
    expect(screen.queryByText(/API 503|retryable/)).not.toBeInTheDocument();
  });

  it('explains unverified products without exposing an HTTP error or recommending a brand', async () => {
    (post as jest.Mock).mockRejectedValue({
      status: 422,
      body: JSON.stringify({
        code: 'PRODUCT_INGREDIENTS_UNVERIFIED',
        error: 'Complete product ingredients cannot be verified.',
        retryable: false,
      }),
    });

    render(<GroceryStoreCoachSheet open={true} onOpenChange={jest.fn()} />);
    fireEvent.click(screen.getByTestId('tab-find-product'));
    fireEvent.change(await screen.findByTestId('input-find-product'), { target: { value: 'milk' } });
    await act(async () => {
      fireEvent.click(screen.getByTestId('button-product-search'));
    });

    // This suite mocks translations to return keys; the real English copy
    // explains Product Scan rather than exposing the HTTP body.
    await waitFor(() => expect(screen.getByText('findProduct.verificationRequired')).toBeInTheDocument());
    expect(screen.queryByText(/API 422|PRODUCT_INGREDIENTS_UNVERIFIED/)).not.toBeInTheDocument();
  });
});

test("catalog options remain visible after an unsuccessful initial analysis", async () => {
  (post as jest.Mock).mockResolvedValue({
    ok: true,
    result: {
      ...PRODUCT_RESULT.result,
      fallbackUsed: true,
      catalogBackedAlternatives: true,
      gradeUnavailable: true,
      verdictLevel: "caution",
      verdict: "Compatibility is not confirmed.",
      overallSummary: "Applicable product verification rules aren't available. Compatibility is unknown.",
      betterAlternatives: [{
        category: "Synthetic Dijon Mustard",
        productKey: "synthetic-dijon",
        evidenceStatus: "needs_verification",
        whyBetter: ["Catalog ingredients (Open Food Facts): Water, mustard seed, vinegar."],
        targetCriteria: "Compatibility is not confirmed.",
      }],
      betterFor: [],
      profileFactorsUsed: [],
      outcomeCards: [],
    },
  });
  render(<GroceryStoreCoachSheet open onOpenChange={jest.fn()} />);
  fireEvent.click(screen.getByTestId("tab-find-product"));
  fireEvent.change(screen.getByTestId("input-find-product"), {
    target: { value: "dijon mustard" },
  });
  fireEvent.click(screen.getByTestId("button-product-search"));
  expect(await screen.findByText("Synthetic Dijon Mustard")).toBeInTheDocument();
  expect(screen.queryByText("B")).not.toBeInTheDocument();
  expect(screen.getByText("Product details not fully verified.")).toBeInTheDocument();
});

test("Find a Product renders evidence-backed benefits from its normal by-name response without another request", async () => {
  const benefit = {
    version: "product-benefit.v1", productKey: "sauce-benefit", nutrient: "sodium", direction: "lower",
    priority: { subjectFingerprint: "subject", guidance: "Reduce sodium" },
    evidence: { factIds: ["sodium-fact"], provenance: [{
      source: "usda_branded", sourceRecordId: "sauce", identityKey: "sauce-benefit", exactVariantMatch: true,
    }] },
    comparison: { productKey: "other-sauce", productName: "Reference Sauce", factIds: ["other-fact"],
      provenance: [{
        source: "usda_branded", sourceRecordId: "other", identityKey: "other-sauce", exactVariantMatch: true,
      }], basis: "per_100g", unit: "mg", value: 100, referenceValue: 300 },
  };
  (post as jest.Mock).mockResolvedValue({ ok: true, result: { ...PRODUCT_RESULT.result,
    betterAlternatives: [{ category: "Original Brand Sauce", productKey: "sauce-benefit",
      nutritionalBenefits: [benefit], whyBetter: [
        "Catalog ingredient declaration (USDA FoodData Central): TOMATOES, OLIVE OIL",
      ], targetCriteria: "Current label review required." }],
  } });
  render(<GroceryStoreCoachSheet open onOpenChange={jest.fn()} />);
  fireEvent.click(screen.getByTestId("tab-find-product"));
  fireEvent.change(screen.getByTestId("input-find-product"), { target: { value: "pasta sauce" } });
  fireEvent.click(screen.getByTestId("button-product-search"));
  expect(await screen.findByText("Lower sodium")).toBeInTheDocument();
  expect(screen.getByText("Original Brand Sauce").parentElement?.contains(
    screen.getByTestId("product-nutritional-benefits"))).toBe(true);
  expect(screen.getByText(/TOMATOES, OLIVE OIL/).closest("details")).not.toHaveAttribute("open");
  expect(post).toHaveBeenCalledTimes(1);
});

test.each([
  ["en", "Applicable product verification rules aren't available. Compatibility is unknown."],
  ["es", "Las reglas de verificación aplicables al producto no están disponibles. Se desconoce su compatibilidad."],
])("displays the verification error in %s without inventing recommendations", async (language, expected) => {
  mockProductLanguage = language;
  try {
    (post as jest.Mock).mockResolvedValue({
      ok: true,
      result: {
        ...PRODUCT_RESULT.result,
        fallbackUsed: true,
        catalogBackedAlternatives: false,
        gradeUnavailable: true,
        overallSummary: "Applicable product verification rules aren't available. Compatibility is unknown.",
        betterAlternatives: [],
      },
    });

    render(<GroceryStoreCoachSheet open onOpenChange={jest.fn()} />);
    fireEvent.click(screen.getByTestId("tab-find-product"));
    fireEvent.change(screen.getByTestId("input-find-product"), {
      target: { value: "dijon mustard" },
    });
    fireEvent.click(screen.getByTestId("button-product-search"));

    expect(await screen.findByText(expected)).toBeInTheDocument();
    expect(screen.queryByText("B")).not.toBeInTheDocument();
    expect(screen.queryByText("Synthetic Dijon Mustard")).not.toBeInTheDocument();
  } finally {
    mockProductLanguage = "en";
  }
});

test.each(["buy", "caution", "skip"])("Grocery Coach preserves warnings and conflict assessment: %s", async verdictLevel => {
  (post as jest.Mock).mockResolvedValue({ ok: true, result: { ...PRODUCT_RESULT.result, categoryGuidance: true, gradeUnavailable: true, catalogBackedAlternatives: true, verdictLevel, betterAlternatives: PRODUCT_RESULT.result.betterAlternatives.map((alt, index) => ({ ...alt, productKey: `catalog-test-${index}`, evidenceStatus: "eligible" })) } });
  const { container } = render(<GroceryStoreCoachSheet open onOpenChange={jest.fn()} />);
  fireEvent.click(screen.getByTestId("tab-find-product"));
  fireEvent.change(screen.getByTestId("input-find-product"), { target: { value: "pasta sauce" } });
  fireEvent.click(screen.getByTestId("button-product-search"));
  await screen.findByText("Carbone Marinara");
  if (verdictLevel === "skip") {
    expect(container.querySelector("[data-testid=analysis-source]")).not.toBeNull();
  } else {
    expect(container.querySelector("[data-testid=analysis-source]")).toBeNull();
  }
  expect(screen.getByText(/Unverified options/)).toBeInTheDocument();
  expect(screen.queryByText("B")).not.toBeInTheDocument();
  expect(post).toHaveBeenCalledTimes(1);
});

test("successful search without recommendations displays the no-results message", async () => {
  (post as jest.Mock).mockResolvedValue({ ok: true, result: { ...PRODUCT_RESULT.result, fallbackUsed: false, betterAlternatives: [] } });
  render(<GroceryStoreCoachSheet open onOpenChange={jest.fn()} />);
  fireEvent.click(screen.getByTestId("tab-find-product"));
  fireEvent.change(screen.getByTestId("input-find-product"), { target: { value: "rice" } });
  fireEvent.click(screen.getByTestId("button-product-search"));
  expect(await screen.findByText("findProduct.noResults")).toBeInTheDocument();
  expect(screen.getByTestId("input-find-product")).toBeInTheDocument();
  expect(post).toHaveBeenCalledTimes(1);
});

test("empty saved product search does not restore a blank result screen", async () => {
  localStorage.setItem("grocery-coach-product-search:by-name:test-user-fpm", JSON.stringify({ query: "rice", analysis: { ...PRODUCT_RESULT.result, betterAlternatives: [] }, advice: { advice: [], profileUsed: [] }, savedAt: Date.now() }));
  render(<GroceryStoreCoachSheet open onOpenChange={jest.fn()} />);
  fireEvent.click(screen.getByTestId("tab-find-product"));
  expect(await screen.findByTestId("input-find-product")).toBeInTheDocument();
  expect(post).not.toHaveBeenCalled();
});

test.each(["en", "es"])(
  "initial product options remain available without refresh: %s",
  async language => {
    mockProductLanguage = language;
    try {
      (post as jest.Mock).mockResolvedValue(PRODUCT_RESULT);

      render(<GroceryStoreCoachSheet open onOpenChange={jest.fn()} />);
      fireEvent.click(screen.getByTestId("tab-find-product"));
      fireEvent.change(screen.getByTestId("input-find-product"), {
        target: { value: "pasta sauce" },
      });
      fireEvent.click(screen.getByTestId("button-product-search"));

      expect(await screen.findByText("Carbone Marinara")).toBeInTheDocument();
      expect(screen.getByText("Victoria Marinara")).toBeInTheDocument();
      expect(screen.getByText("Rao's Marinara")).toBeInTheDocument();

      expect(screen.queryByRole("button", {
        name: "Find new options",
      })).not.toBeInTheDocument();
      expect(screen.queryByRole("button", {
        name: "Buscar nuevas opciones",
      })).not.toBeInTheDocument();

      expect(screen.queryByTestId("input-find-product")).not.toBeInTheDocument();
      expect(post).toHaveBeenCalledTimes(1);
      expect(post).toHaveBeenCalledWith(
        "/api/biometrics/ingredient-scan-by-name",
        { productName: "pasta sauce" },
      );

      expect(JSON.parse(localStorage.getItem(
        "grocery-coach-product-search:by-name:test-user-fpm"
      )!)).toEqual({
        query: "pasta sauce",
        savedAt: expect.any(Number),
      });
    } finally {
      mockProductLanguage = "en";
    }
  },
);
