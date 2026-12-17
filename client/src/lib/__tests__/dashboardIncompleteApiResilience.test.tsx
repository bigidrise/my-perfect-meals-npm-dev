/**
 * @jest-environment jsdom
 */
import React from "react";
import "@testing-library/jest-dom";
import { render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import fs from "fs";
import path from "path";

const mockApiRequest = jest.fn();
jest.mock("@/lib/apiRequest", () => ({
  apiRequest: (...args: unknown[]) => mockApiRequest(...args),
}));

jest.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({
    user: { id: "user-dashboard-resilience", email: "user@example.com" },
    loading: false,
  }),
}));

jest.mock("wouter", () => ({
  useLocation: () => ["/dashboard", jest.fn()],
}));

jest.mock("@/i18n/useConsumerCopy", () => ({
  useConsumerCopy: () => ({
    t: (key: string, opts?: { defaultValue?: string }) => opts?.defaultValue ?? key,
    i18n: { resolvedLanguage: "en", language: "en" },
  }),
}));

jest.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string, opts?: { defaultValue?: string }) => opts?.defaultValue ?? key,
    i18n: { resolvedLanguage: "en", language: "en" },
  }),
}));

import { QuickStartPopover } from "@/components/QuickStartPopover";
import { composeNutritionSummary } from "@/lib/nutritionSummaryContext";
import { NutritionPersonalizationSummaryCard } from "@/components/protocol/NutritionPersonalizationSummaryCard";

function renderWithQuery(ui: React.ReactElement) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
}

describe("Dashboard incomplete API response resilience", () => {
  beforeEach(() => {
    mockApiRequest.mockReset();
  });

  test("QuickStartPopover does not crash and does not mark Phase 1 complete when academy-progression returns {}", async () => {
    mockApiRequest.mockResolvedValueOnce({});

    renderWithQuery(<QuickStartPopover />);

    await waitFor(() => {
      expect(mockApiRequest).toHaveBeenCalledWith("/api/certifications/academy-progression");
    });
    expect(screen.getByTestId("button-quick-start")).toBeInTheDocument();
    expect(screen.getByText("Recommended")).toBeInTheDocument();
  });

  test("QuickStartPopover does not grant Phase 1 completion when phase1 is null or non-boolean", async () => {
    mockApiRequest.mockResolvedValueOnce({ phase1: null });

    renderWithQuery(<QuickStartPopover />);

    await waitFor(() => {
      expect(mockApiRequest).toHaveBeenCalledWith("/api/certifications/academy-progression");
    });
    expect(screen.getByText("Recommended")).toBeInTheDocument();
  });

  test("QuickStartPopover marks Phase 1 complete only when phase1.complete === true", async () => {
    mockApiRequest.mockResolvedValueOnce({
      phase1: { complete: true, completed: 9, total: 9 },
    });

    renderWithQuery(<QuickStartPopover />);

    await waitFor(() => {
      expect(screen.queryByText("Recommended")).not.toBeInTheDocument();
    });
    expect(screen.getByTestId("button-quick-start")).toBeInTheDocument();
  });

  test("composeNutritionSummary does not crash when dynamic response lacks liveMetrics", () => {
    const baseline = {
      activeInputs: {},
      nutritionDrivers: null,
      compositeExplanation: "Baseline summary",
    } as any;

    expect(() => composeNutritionSummary(baseline, {} as any)).not.toThrow();
    const composed = composeNutritionSummary(baseline, {} as any);
    expect(composed.compositeExplanation).toBe("Baseline summary");
  });

  test("NutritionPersonalizationSummaryCard renders safe unavailable state on incomplete {} summary", () => {
    renderWithQuery(
      <NutritionPersonalizationSummaryCard
        source="provided"
        summary={{} as any}
        isLoading={false}
      />
    );

    expect(screen.getByText("No nutrition plan is available yet.")).toBeInTheDocument();
  });

  test("DashboardNew safely guards effectiveMenuBuilder?.builder?.displayName", () => {
    const source = fs.readFileSync(
      path.resolve(process.cwd(), "client/src/pages/DashboardNew.tsx"),
      "utf8",
    );
    expect(source).toContain("effectiveMenuBuilder?.builder?.displayName");
    expect(source).not.toContain("effectiveMenuBuilder?.builder.displayName");
  });
});
