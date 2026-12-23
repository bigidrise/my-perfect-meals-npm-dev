/** @jest-environment jsdom */
import React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom";
import MacroBridgeButton from "@/components/biometrics/MacroBridgeButton";
import { markMealLogged, canLogMealToMacros } from "@/lib/macroLogGuard";

const mockPost = jest.fn();
const mockToast = jest.fn();

jest.mock("@/lib/api", () => ({
  post: (...args: any[]) => mockPost(...args),
}));

jest.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({ user: { id: "synthetic-user" } }),
}));

jest.mock("@/hooks/use-toast", () => ({
  useToast: () => ({ toast: mockToast }),
}));

jest.mock("@/i18n/useConsumerCopy", () => ({
  useConsumerCopy: () => ({ t: (key: string) => key }),
}));

const portion = {
  calories: 296.75,
  protein: 35.25,
  carbs: 20.33,
  fat: 8.33,
  starchyCarbs: 15,
  fibrousCarbs: 5.33,
};

const fingerprint = "bridge_35p_20c_8f_297cal";

beforeEach(() => {
  localStorage.clear();
  mockPost.mockReset().mockResolvedValue({});
  mockToast.mockClear();
});

afterEach(() => {
  cleanup();
  localStorage.clear();
});

test.each([1, 2, 4, 6])(
  "logs exactly one serving from a %i-serving recipe",
  async servings => {
    const meal = {
      calories: portion.calories * servings,
      protein: portion.protein * servings,
      carbs: portion.carbs * servings,
      fat: portion.fat * servings,
      starchyCarbs: portion.starchyCarbs * servings,
      fibrousCarbs: portion.fibrousCarbs * servings,
      servings,
    };

    render(<MacroBridgeButton meal={meal} />);
    fireEvent.click(screen.getByTestId("button-macrobridge"));

    await waitFor(() => {
      expect(mockPost).toHaveBeenCalledTimes(1);
      expect(screen.getByTestId("button-macrobridge")).toBeDisabled();
      expect(canLogMealToMacros("synthetic-user", fingerprint)).toBe(false);
    });

    const [url, payload] = mockPost.mock.calls[0];
    expect(url).toBe("/api/macros/log");
    expect(payload.kcal).toBeCloseTo(portion.calories, 8);

    for (const field of ["protein", "carbs", "fat", "starchyCarbs", "fibrousCarbs"] as const) {
      expect(payload[field]).toBeCloseTo(portion[field], 8);
    }
  }
);

test("submits unknown carbohydrate categories as null", async () => {
  render(<MacroBridgeButton meal={{
    ...portion,
    starchyCarbs: undefined,
    fibrousCarbs: undefined,
    servings: 1,
  }} />);

  fireEvent.click(screen.getByTestId("button-macrobridge"));

  await waitFor(() => expect(mockPost).toHaveBeenCalledWith(
    "/api/macros/log",
    expect.objectContaining({
      starchyCarbs: null,
      fibrousCarbs: null,
    }),
  ));
});

test("recognizes the existing rounded duplicate-log identifier", async () => {
  markMealLogged("synthetic-user", fingerprint);

  render(<MacroBridgeButton meal={{ ...portion, servings: 1 }} />);

  await waitFor(() =>
    expect(screen.getByTestId("button-macrobridge")).toBeDisabled()
  );

  fireEvent.click(screen.getByTestId("button-macrobridge"));
  expect(mockPost).not.toHaveBeenCalled();
});

test("failed submissions do not mark nutrition as logged", async () => {
  mockPost.mockRejectedValueOnce(new Error("Synthetic failure"));

  render(<MacroBridgeButton meal={{ ...portion, servings: 1 }} />);

  fireEvent.click(screen.getByTestId("button-macrobridge"));

  await waitFor(() => expect(mockToast).toHaveBeenCalledWith(
    expect.objectContaining({ variant: "destructive" }),
  ));

  expect(canLogMealToMacros("synthetic-user", fingerprint)).toBe(true);
  expect(screen.getByTestId("button-macrobridge")).not.toBeDisabled();
});
