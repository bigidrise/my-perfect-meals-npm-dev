/**
 * @jest-environment jsdom
 *
 * GroceryStoreCoachSheet — Find-a-Product session persistence
 *
 * Renders the actual component to verify:
 *  1. Search terms are restored within 24 h without restoring assessments
 *  2. Expired sessions (>24 h) are discarded and the key is removed
 *  3. "New" clears the localStorage key and resets the UI to idle
 *  4. User A's product session is never shown to user B (key isolation)
 *  5. Switching accounts never writes user A's result under user B's key (owner-key guard)
 *  6. In-flight product-advisor responses for user A are discarded after an account switch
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
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
jest.mock('@/stores/shoppingListStore', () => ({
  useShoppingListStore: jest.fn(() => jest.fn()),
}));
jest.mock('@/contexts/AuthContext', () => ({
  useAuth: jest.fn(() => ({ user: { id: 'user-ps-a' } })),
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
import { render, screen, waitFor, fireEvent, act } from '@testing-library/react';
import '@testing-library/jest-dom';
import { useAuth } from '@/contexts/AuthContext';
import { get, post } from '@/lib/api';
import GroceryStoreCoachSheet from '@/components/shopping/GroceryStoreCoachSheet';

// ── Fixtures ──────────────────────────────────────────────────────────────────

const USER_A_ID = 'user-ps-a';
const USER_B_ID = 'user-ps-b';
const KEY_A = `grocery-coach-product-search:by-name:${USER_A_ID}`;
const KEY_B = `grocery-coach-product-search:by-name:${USER_B_ID}`;

const PRODUCT_ANALYSIS = {
  productName: 'Greek Yogurt', analysisMethod: 'by_name', alignmentGrade: 'B',
  overallSummary: 'Compare current yogurt labels.', verdict: 'Check the current label.',
  verdictLevel: 'caution', analysisProfile: [],
  scoreCards: Object.fromEntries(['kids', 'adults', 'diet', 'fitnessGoal'].map(key => [key, { verdict: 'neutral', reason: 'Compare current labels.' }])),
  betterAlternatives: [
    { category: 'Fage Total', whyBetter: ['Compare current protein.'], targetCriteria: 'Check label.' },
    { category: 'Chobani Plain', whyBetter: ['Compare current ingredients.'], targetCriteria: 'Check label.' },
  ],
  ingredientConsiderations: [], educationalFooter: 'Not a verified label scan.',
  extractedIngredients: [], highRiskFindings: [], outcomeCards: [], ingredientDecoder: [],
  mayNotAlignWith: [], betterFor: [], householdNotes: [], profileFactorsUsed: [],
  whatMattersMost: [], fallbackUsed: false,
};
const PRODUCT_RESULT = { ok: true, result: PRODUCT_ANALYSIS };

function makeProductSession(overrides: Partial<{ savedAt: number; query: string }> = {}) {
  return {
    query: overrides.query ?? 'high-protein yogurt',
    advice: { advice: [], profileUsed: [] },
    analysis: PRODUCT_ANALYSIS,
    savedAt: overrides.savedAt ?? Date.now(),
  };
}

function renderSheet() {
  return render(<GroceryStoreCoachSheet open={true} onOpenChange={jest.fn()} />);
}

async function switchToFindProduct() {
  const tab = await screen.findByTestId('tab-find-product');
  fireEvent.click(tab);
}

// ── Setup ─────────────────────────────────────────────────────────────────────

beforeEach(() => {
  localStorage.clear();
  jest.clearAllMocks();
  (post as jest.Mock).mockReset();
  jest.spyOn(window, 'scrollTo').mockImplementation(() => {});
  (get as jest.Mock).mockResolvedValue({ items: [] });
  (useAuth as jest.Mock).mockReturnValue({ user: { id: USER_A_ID } });
});
afterEach(() => jest.restoreAllMocks());

// ── 1. Restore within 24 h ────────────────────────────────────────────────────

describe('product-search restore within 24 h', () => {
  it('restores the search term without restoring old recommendations or requesting new ones', async () => {
    const session = makeProductSession();
    localStorage.setItem(KEY_A, JSON.stringify(session));

    renderSheet();
    await switchToFindProduct();

    expect(await screen.findByTestId('input-find-product'))
      .toHaveValue(session.query);
    expect(screen.queryByText('Fage Total')).not.toBeInTheDocument();
    expect(screen.queryByText('Chobani Plain')).not.toBeInTheDocument();
    expect(screen.queryByTestId('button-compare-another')).not.toBeInTheDocument();
    expect(post).not.toHaveBeenCalled();

    expect(JSON.parse(localStorage.getItem(KEY_A)!)).toEqual({
      query: session.query,
      savedAt: session.savedAt,
    });
  });

  it('restores a query-only session across subsequent mounts', async () => {
    const session = makeProductSession({ query: 'low-sodium crackers' });
    localStorage.setItem(KEY_A, JSON.stringify(session));

    const first = renderSheet();
    await switchToFindProduct();
    expect(await screen.findByTestId('input-find-product'))
      .toHaveValue(session.query);
    first.unmount();

    renderSheet();
    await switchToFindProduct();
    expect(await screen.findByTestId('input-find-product'))
      .toHaveValue(session.query);
    expect(screen.queryByText('Fage Total')).not.toBeInTheDocument();
    expect(post).not.toHaveBeenCalled();
  });

  it('shows recommendations only after a fresh user-initiated search', async () => {
    localStorage.setItem(KEY_A, JSON.stringify(makeProductSession()));
    (post as jest.Mock).mockResolvedValue(PRODUCT_RESULT);

    renderSheet();
    await switchToFindProduct();
    expect(await screen.findByTestId('input-find-product'))
      .toHaveValue('high-protein yogurt');

    fireEvent.click(screen.getByTestId('button-product-search'));

    expect(await screen.findByText('Fage Total')).toBeInTheDocument();
    expect(screen.getByText('Chobani Plain')).toBeInTheDocument();
    expect(screen.getByTitle('Start a new session')).toBeInTheDocument();

    expect(post).toHaveBeenCalledTimes(1);
    expect(post).toHaveBeenCalledWith(
      '/api/biometrics/ingredient-scan-by-name',
      { productName: 'high-protein yogurt' }
    );

    expect(JSON.parse(localStorage.getItem(KEY_A)!)).toEqual({
      query: 'high-protein yogurt',
      savedAt: expect.any(Number),
    });
  });
});

// ── 2. Expired session is discarded ──────────────────────────────────────────

describe('expired product-search session (>24 h)', () => {
  it('shows the idle search input instead of results when the session is older than 24 h', async () => {
    const TWENTY_FIVE_HOURS_AGO = Date.now() - 25 * 60 * 60 * 1000;
    localStorage.setItem(KEY_A, JSON.stringify(makeProductSession({ savedAt: TWENTY_FIVE_HOURS_AGO })));

    renderSheet();
    await switchToFindProduct();

    await waitFor(() => expect(screen.getByTestId('input-find-product')).toBeInTheDocument());
    expect(screen.queryByText('Greek Yogurt')).not.toBeInTheDocument();
  });

  it('removes the expired key from localStorage so it cannot be restored later', async () => {
    const TWENTY_FIVE_HOURS_AGO = Date.now() - 25 * 60 * 60 * 1000;
    localStorage.setItem(KEY_A, JSON.stringify(makeProductSession({ savedAt: TWENTY_FIVE_HOURS_AGO })));

    renderSheet();
    await switchToFindProduct();
    await waitFor(() => expect(screen.getByTestId('input-find-product')).toBeInTheDocument());

    expect(localStorage.getItem(KEY_A)).toBeNull();
  });
});

// ── 3. New clears the session ─────────────────────────────────────

describe('New resets the session', () => {
  it('returns to idle state when New is clicked', async () => {
    localStorage.setItem(KEY_A, JSON.stringify(makeProductSession()));
    renderSheet();
    await switchToFindProduct();
    (post as jest.Mock).mockResolvedValue(PRODUCT_RESULT);
    fireEvent.click(await screen.findByTestId('button-product-search'));
    await waitFor(() => expect(screen.getByTitle('Start a new session')).toBeInTheDocument());

    await act(async () => {
      fireEvent.click(screen.getByTitle('Start a new session'));
    });

    await waitFor(() => expect(screen.getByTestId('input-find-product')).toBeInTheDocument());
    expect(screen.queryByText('Greek Yogurt')).not.toBeInTheDocument();
  });

  it('removes the localStorage key when New is clicked', async () => {
    localStorage.setItem(KEY_A, JSON.stringify(makeProductSession()));
    renderSheet();
    await switchToFindProduct();
    (post as jest.Mock).mockResolvedValue(PRODUCT_RESULT);
    fireEvent.click(await screen.findByTestId('button-product-search'));
    await waitFor(() => expect(screen.getByTitle('Start a new session')).toBeInTheDocument());

    await act(async () => {
      fireEvent.click(screen.getByTitle('Start a new session'));
    });

    await waitFor(() => expect(localStorage.getItem(KEY_A)).toBeNull());
  });

  it('leaves the meal-session key intact when New is clicked', async () => {
    const mealKey = `grocery-coach-session:${USER_A_ID}`;
    localStorage.setItem(mealKey, JSON.stringify({ result: null, savedAt: Date.now() }));
    localStorage.setItem(KEY_A, JSON.stringify(makeProductSession()));

    renderSheet();
    await switchToFindProduct();
    (post as jest.Mock).mockResolvedValue(PRODUCT_RESULT);
    fireEvent.click(await screen.findByTestId('button-product-search'));
    await waitFor(() => expect(screen.getByTitle('Start a new session')).toBeInTheDocument());

    await act(async () => {
      fireEvent.click(screen.getByTitle('Start a new session'));
    });

    await waitFor(() => expect(localStorage.getItem(KEY_A)).toBeNull());
    // Meal session must be untouched by New
    expect(localStorage.getItem(mealKey)).not.toBeNull();
  });
});

// ── 4. User isolation — no cross-account restore ──────────────────────────────

describe('user account isolation', () => {
  it('does not show user A product results when rendering as user B', async () => {
    localStorage.setItem(KEY_A, JSON.stringify(makeProductSession()));

    // Render as user B — the restore effect looks up KEY_B which is empty
    (useAuth as jest.Mock).mockReturnValue({ user: { id: USER_B_ID } });
    renderSheet();
    await switchToFindProduct();

    await waitFor(() => expect(screen.getByTestId('input-find-product')).toBeInTheDocument());
    expect(screen.queryByText('Greek Yogurt')).not.toBeInTheDocument();
  });

  it('leaves user A data in localStorage intact when rendering as user B', async () => {
    localStorage.setItem(KEY_A, JSON.stringify(makeProductSession()));
    (useAuth as jest.Mock).mockReturnValue({ user: { id: USER_B_ID } });

    renderSheet();
    await switchToFindProduct();
    await waitFor(() => expect(screen.getByTestId('input-find-product')).toBeInTheDocument());

    // User A's key must not be cleared or overwritten by user B's session lifecycle
    const raw = localStorage.getItem(KEY_A);
    expect(raw).not.toBeNull();
    expect(JSON.parse(raw!).analysis.productName).toBe('Greek Yogurt');
  });
});

// ── 5. Owner-key guard — account switch must not write stale data ──────────────

describe('owner-key guard — account switch does not write stale data', () => {
  it('does not write user A product result under user B key after an account switch', async () => {
    (post as jest.Mock).mockResolvedValue(PRODUCT_RESULT);

    const { rerender } = renderSheet();
    await switchToFindProduct();

    // Perform a product search as user A
    const input = await screen.findByTestId('input-find-product');
    fireEvent.change(input, { target: { value: 'high-protein yogurt' } });
    await act(async () => {
      fireEvent.click(screen.getByTestId('button-product-search'));
    });

    // Wait for brand picks to appear — confirms user A's search landed
    await waitFor(() => expect(screen.getByText('Fage Total')).toBeInTheDocument());

    // Switch to user B — simulates account change
    (useAuth as jest.Mock).mockReturnValue({ user: { id: USER_B_ID } });
    rerender(<GroceryStoreCoachSheet open={true} onOpenChange={jest.fn()} />);

    // Flush all pending effects
    await act(async () => { await Promise.resolve(); });

    // User B must not inherit user A's search term or recommendations.
    expect(await screen.findByTestId('input-find-product')).toHaveValue('');
    expect(screen.queryByText('Fage Total')).not.toBeInTheDocument();
    expect(localStorage.getItem(KEY_B)).toBeNull();
  });
});

// ── 6. In-flight sessionGenRef guard ──────────────────────────────────────────

describe('sessionGenRef guard — in-flight response discarded on account switch', () => {
  it('does not show user A result or populate user B key when a search resolves after switching', async () => {
    // Hold the fetch so we can switch users before it resolves
    let resolveFetch!: (v: unknown) => void;
    (post as jest.Mock).mockReturnValue(new Promise((res) => { resolveFetch = res; }));

    const { rerender } = renderSheet();
    await switchToFindProduct();

    // Start a search for user A — it is now in-flight
    const input = await screen.findByTestId('input-find-product');
    fireEvent.change(input, { target: { value: 'protein bars' } });
    await act(async () => {
      fireEvent.click(screen.getByTestId('button-product-search'));
    });

    // Switch to user B before the fetch resolves
    (useAuth as jest.Mock).mockReturnValue({ user: { id: USER_B_ID } });
    rerender(<GroceryStoreCoachSheet open={true} onOpenChange={jest.fn()} />);

    // Let the in-flight fetch for user A complete
    await act(async () => {
      resolveFetch(PRODUCT_RESULT);
      await Promise.resolve();
    });

    // User B must see idle state — user A's response must have been discarded
    expect(screen.queryByText('Greek Yogurt')).not.toBeInTheDocument();
    // User B's localStorage key must remain empty
    expect(localStorage.getItem(KEY_B)).toBeNull();
  });
});

describe('same-account profile changes invalidate product assessments', () => {
  it.each([
    'mpm:conditionsUpdated',
    'mpm:dietaryUpdated',
    'mpm:therapeuticUpdated',
    'mpm:targetsUpdated',
  ])('clears freshly assessed recommendations after %s', async event => {
    localStorage.setItem(KEY_A, JSON.stringify(makeProductSession()));
    renderSheet();
    await switchToFindProduct();
    (post as jest.Mock).mockResolvedValue(PRODUCT_RESULT);
    fireEvent.click(await screen.findByTestId('button-product-search'));
    await screen.findByText('Fage Total');

    await act(async () => {
      window.dispatchEvent(new Event(event));
    });

    await waitFor(() => {
      expect(screen.getByTestId('input-find-product')).toBeInTheDocument();
      expect(screen.queryByText('Fage Total')).not.toBeInTheDocument();
      expect(screen.queryByText('Chobani Plain')).not.toBeInTheDocument();
      expect(localStorage.getItem(KEY_A)).toBeNull();
    });
  });

  it('discards an in-flight search after a same-account profile change', async () => {
    let resolveFetch!: (value: unknown) => void;
    (post as jest.Mock).mockReturnValue(
      new Promise(resolve => { resolveFetch = resolve; })
    );

    renderSheet();
    await switchToFindProduct();
    fireEvent.change(await screen.findByTestId('input-find-product'), {
      target: { value: 'Greek Yogurt' },
    });

    await act(async () => {
      fireEvent.click(screen.getByTestId('button-product-search'));
    });

    expect(post).toHaveBeenCalledWith(
      '/api/biometrics/ingredient-scan-by-name',
      expect.objectContaining({ productName: 'Greek Yogurt' })
    );

    await act(async () => {
      window.dispatchEvent(new Event('mpm:dietaryUpdated'));
      resolveFetch(PRODUCT_RESULT);
      await Promise.resolve();
    });

    expect(screen.getByTestId('input-find-product')).toBeInTheDocument();
    expect(screen.queryByText('Fage Total')).not.toBeInTheDocument();
    expect(localStorage.getItem(KEY_A)).toBeNull();
  });

  it('allows a fresh product search after profile invalidation', async () => {
    localStorage.setItem(KEY_A, JSON.stringify(makeProductSession()));
    (post as jest.Mock).mockResolvedValue(PRODUCT_RESULT);

    renderSheet();
    await switchToFindProduct();
    (post as jest.Mock).mockResolvedValue(PRODUCT_RESULT);
    fireEvent.click(await screen.findByTestId('button-product-search'));
    await screen.findByText('Fage Total');

    await act(async () => {
      window.dispatchEvent(new Event('mpm:conditionsUpdated'));
    });

    fireEvent.change(await screen.findByTestId('input-find-product'), {
      target: { value: 'Greek Yogurt' },
    });

    await act(async () => {
      fireEvent.click(screen.getByTestId('button-product-search'));
    });

    await screen.findByText('Fage Total');
    await waitFor(() => {
      expect(localStorage.getItem(KEY_A)).not.toBeNull();
    });
  });
});


describe('standalone product close/reopen lifecycle', () => {
  it('preserves completed recommendations across close and reopen', async () => {
    (post as jest.Mock).mockResolvedValue(PRODUCT_RESULT);
    const { rerender } = renderSheet();

    await switchToFindProduct();
    fireEvent.change(await screen.findByTestId('input-find-product'), {
      target: { value: 'high-protein yogurt' },
    });
    fireEvent.click(screen.getByTestId('button-product-search'));
    await screen.findByText('Fage Total');

    rerender(<GroceryStoreCoachSheet open={false} onOpenChange={jest.fn()} />);
    rerender(<GroceryStoreCoachSheet open={true} onOpenChange={jest.fn()} />);
    await switchToFindProduct();

    expect(await screen.findByText('Fage Total')).toBeInTheDocument();
    expect(screen.getByText('Chobani Plain')).toBeInTheDocument();
    expect(screen.queryByTestId('input-find-product')).not.toBeInTheDocument();
    expect(post).toHaveBeenCalledTimes(1);
    expect(JSON.parse(localStorage.getItem(KEY_A)!)).toEqual({
      query: 'high-protein yogurt',
      savedAt: expect.any(Number),
    });
  });

  it('discards a pending product response after closing and reopening', async () => {
    let finish!: (value: unknown) => void;
    (post as jest.Mock).mockReturnValueOnce(
      new Promise(resolve => { finish = resolve; })
    );

    const { rerender } = renderSheet();
    await switchToFindProduct();
    fireEvent.change(await screen.findByTestId('input-find-product'), {
      target: { value: 'Greek Yogurt' },
    });
    fireEvent.click(screen.getByTestId('button-product-search'));
    expect(post).toHaveBeenCalledTimes(1);

    rerender(<GroceryStoreCoachSheet open={false} onOpenChange={jest.fn()} />);
    rerender(<GroceryStoreCoachSheet open={true} onOpenChange={jest.fn()} />);
    await switchToFindProduct();

    await act(async () => { finish(PRODUCT_RESULT); });

    expect(await screen.findByTestId('input-find-product'))
      .toHaveValue('Greek Yogurt');
    expect(screen.queryByText('Fage Total')).not.toBeInTheDocument();
    expect(screen.queryByText('Chobani Plain')).not.toBeInTheDocument();
    expect(post).toHaveBeenCalledTimes(1);
  });

  it('allows a fresh assessment using New after reopening', async () => {
    (post as jest.Mock).mockResolvedValue(PRODUCT_RESULT);
    const { rerender } = renderSheet();

    await switchToFindProduct();
    fireEvent.change(await screen.findByTestId('input-find-product'), {
      target: { value: 'Greek Yogurt' },
    });
    fireEvent.click(screen.getByTestId('button-product-search'));
    await screen.findByText('Fage Total');

    rerender(<GroceryStoreCoachSheet open={false} onOpenChange={jest.fn()} />);
    rerender(<GroceryStoreCoachSheet open={true} onOpenChange={jest.fn()} />);
    await switchToFindProduct();

    expect(await screen.findByText('Fage Total')).toBeInTheDocument();
    expect(post).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByTitle('Start a new session'));

    expect(screen.queryByText('Fage Total')).not.toBeInTheDocument();
    expect(screen.getByTestId('input-find-product')).toHaveValue('');
    expect(localStorage.getItem(KEY_A)).toBeNull();
    expect(post).toHaveBeenCalledTimes(1);

    fireEvent.change(screen.getByTestId('input-find-product'), {
      target: { value: 'Greek Yogurt' },
    });
    fireEvent.click(screen.getByTestId('button-product-search'));

    expect(await screen.findByText('Fage Total')).toBeInTheDocument();
    expect(post).toHaveBeenCalledTimes(2);
  });

  it('does not allow an older response to overwrite a newer assessment', async () => {
    let finishOld!: (value: unknown) => void;
    const newerResult = {
      ...PRODUCT_RESULT,
      result: {
        ...PRODUCT_ANALYSIS,
        betterAlternatives: [{
          ...PRODUCT_ANALYSIS.betterAlternatives[0],
          category: 'New Yogurt Brand',
        }],
      },
    };

    (post as jest.Mock)
      .mockReturnValueOnce(new Promise(resolve => { finishOld = resolve; }))
      .mockResolvedValueOnce(newerResult);

    const { rerender } = renderSheet();
    await switchToFindProduct();
    fireEvent.change(await screen.findByTestId('input-find-product'), {
      target: { value: 'Greek Yogurt' },
    });
    fireEvent.click(screen.getByTestId('button-product-search'));
    expect(post).toHaveBeenCalledTimes(1);

    rerender(<GroceryStoreCoachSheet open={false} onOpenChange={jest.fn()} />);
    rerender(<GroceryStoreCoachSheet open={true} onOpenChange={jest.fn()} />);
    await switchToFindProduct();

    fireEvent.click(await screen.findByTestId('button-product-search'));
    await screen.findByText('New Yogurt Brand');

    await act(async () => { finishOld(PRODUCT_RESULT); });

    expect(screen.getByText('New Yogurt Brand')).toBeInTheDocument();
    expect(screen.queryByText('Fage Total')).not.toBeInTheDocument();
    expect(screen.queryByText('Chobani Plain')).not.toBeInTheDocument();
    expect(post).toHaveBeenCalledTimes(2);
  });
});
