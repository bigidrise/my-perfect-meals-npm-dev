import { addMealToMacros } from "@/lib/api";
import type { Meal } from "@/types/meal";

jest.mock("@/utils/deviceId", () => ({
  getDeviceId: () => "test-device",
}));
jest.mock("@/lib/auth", () => ({
  getAuthHeaders: () => ({}),
}));
jest.mock("@capacitor/core", () => ({
  Capacitor: { isNativePlatform: () => false },
}));
jest.mock("@/lib/resolveApiBase", () => ({
  resolveApiBase: () => "",
  apiUrl: (path: string) => path,
}));

const originalFetch = global.fetch;
const mockFetch = jest.fn();

const nutrition = {
  calories: 400,
  protein: 30,
  carbs: 40,
  fat: 13,
  starchyCarbs: 25,
  fibrousCarbs: 15,
};

const meal = {
  id: "test-meal",
  title: "Test Meal",
  ingredients: [],
  nutrition,
} as Meal;

beforeEach(() => {
  mockFetch.mockReset();
  mockFetch.mockResolvedValue({
    ok: true,
    headers: { get: () => "application/json" },
    json: async () => ({ success: true }),
  });
  global.fetch = mockFetch;
});

afterEach(() => {
  global.fetch = originalFetch;
});

const fields = ["calories", "protein", "carbs", "fat"] as const;
const invalidValues = [null, undefined, NaN, Infinity, -1];

describe("Weekly board macro logging nutrition contract", () => {
  for (const field of fields) {
    for (const value of invalidValues) {
      test(`rejects ${field}=${String(value)} before logging`, async () => {
        await expect(addMealToMacros({
          date: "2026-12-11",
          slot: "lunch",
          meal: {
            ...meal,
            nutrition: { ...nutrition, [field]: value },
          },
        })).rejects.toThrow("nutrition details");
        expect(mockFetch).not.toHaveBeenCalled();
      });
    }
  }

  test("rejects missing nutrition", async () => {
    await expect(addMealToMacros({
      date: "2026-12-11",
      slot: "lunch",
      meal: { ...meal, nutrition: undefined },
    })).rejects.toThrow("nutrition details");
    expect(mockFetch).not.toHaveBeenCalled();
  });

  test("logs complete nutrition without changing values", async () => {
    await addMealToMacros({
      date: "2026-12-11",
      slot: "lunch",
      meal,
    });
    expect(mockFetch).toHaveBeenCalledTimes(1);
    const body = JSON.parse(mockFetch.mock.calls[0][1].body);
    expect(body).toMatchObject({
      kcal: 400,
      protein: 30,
      carbs: 40,
      fat: 13,
      starchyCarbs: 25,
      fibrousCarbs: 15,
    });
  });

  test("accepts legitimate zero nutrition values", async () => {
    await addMealToMacros({
      date: "2026-12-11",
      slot: "lunch",
      meal: {
        ...meal,
        nutrition: {
          calories: 0,
          protein: 0,
          carbs: 0,
          fat: 0,
          starchyCarbs: 0,
          fibrousCarbs: 0,
        },
      },
    });
    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(JSON.parse(mockFetch.mock.calls[0][1].body))
      .toMatchObject({ kcal: 0, protein: 0, carbs: 0, fat: 0 });
  });
});
