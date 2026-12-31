/** @jest-environment jsdom */
import React from "react";
import { cleanup, render, screen } from "@testing-library/react";
import "@testing-library/jest-dom";
import i18n from "@/i18n";
import MealReminders from "@/components/MealReminders";

const mockSave = jest.fn();
const mockStatus = { state: "idle", count: 0, session: 0 };
jest.mock("@capacitor/core", () => ({ Capacitor: { isNativePlatform: () => false } }));
jest.mock("@/services/mealReminderService", () => ({
  loadRemindersFromServer: async () => ["Meal 1", "Meal 2", "Meal 6", "Desayuno con mamá", "Meal prep"]
    .map((label, i) => ({ id: String(i), label, time: "08:00", enabled: false })),
  saveRemindersToServer: (...args: unknown[]) => mockSave(...args),
  checkWebPushPipeline: async () => ({ steps: [], ready: false }),
  getWebPushPermission: () => "default",
  checkNotificationPermission: async () => false,
  setupNotificationListeners: () => () => {},
  syncToiOS: async () => {},
  isIOSReminderDevice: () => false,
  iosMealReminderScheduler: { subscribe: () => () => {}, getStatus: () => mockStatus, captureSession: () => () => true },
  getDefaultSlots: () => [],
  MAX_SLOTS: 6,
}));
afterEach(cleanup);

test("numbered names follow the language; customer names and saved data are untouched", async () => {
  await i18n.changeLanguage("es");
  render(<MealReminders />);
  expect(await screen.findByText("Comida 1")).toBeInTheDocument();
  for (const name of ["Comida 2", "Comida 6", "Desayuno con mamá", "Meal prep"]) {
    expect(screen.getByText(name)).toBeInTheDocument();
  }
  expect(mockSave).not.toHaveBeenCalled();
});
