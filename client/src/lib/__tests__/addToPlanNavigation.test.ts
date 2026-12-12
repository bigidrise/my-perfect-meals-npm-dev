import {
  resolveBuilderRouteForNamespace,
  buildPlanDestinationUrl,
} from "@/lib/activeBuilderNs";
import { invalidateBoardCacheForWeek } from "@/lib/boardStorage";

describe("Add to Plan destination routing and cache invalidation", () => {
  it.each([
    [undefined, "/weekly-meal-board"],
    ["", "/weekly-meal-board"],
    ["user", "/weekly-meal-board"],
    ["antiInflammatory", "/anti-inflammatory-menu-builder"],
    ["heartFailure", "/anti-inflammatory-menu-builder"],
    ["kidneyDisease", "/anti-inflammatory-menu-builder"],
    ["liverDisease", "/anti-inflammatory-menu-builder"],
    ["antiInflammatory:liverSupport", "/anti-inflammatory-menu-builder"],
    ["antiInflammatory:oncologySupport", "/anti-inflammatory-menu-builder"],
    ["household:member-1:generalNutrition", "/general-nutrition-builder/build"],
    ["antiInflammatory:thyroidSupport", "/anti-inflammatory-menu-builder"],
    ["diabetic", "/diabetic-menu-builder"],
    ["glp1", "/glp1-meal-builder"],
    ["generalNutrition", "/general-nutrition-builder/build"],
    ["performanceCompetition", "/performance-competition-builder"],
    ["beachBody", "/beach-body-meal-board"],
    ["household:member-1:diabetic", "/diabetic-menu-builder"],
  ])("maps boardNamespace %s to %s", (ns, expected) => {
    expect(resolveBuilderRouteForNamespace(ns)).toBe(expected);
  });

  it("builds destination URLs with valid date and slot query params", () => {
    expect(buildPlanDestinationUrl("antiInflammatory", "2026-12-10", "dinner")).toBe(
      "/anti-inflammatory-menu-builder?destinationDate=2026-12-10&destinationSlot=dinner",
    );
    expect(buildPlanDestinationUrl("user", "invalid-date", "lunch")).toBe(
      "/weekly-meal-board?destinationSlot=lunch",
    );
  });

  it("preserves household identity, destination date and slot during navigation", () => {
    expect(buildPlanDestinationUrl(
      "household:member-1:generalNutrition",
      "2026-12-10",
      "dinner"
    )).toBe(
      "/general-nutrition-builder/build?householdProfileId=member-1&destinationDate=2026-12-10&destinationSlot=dinner"
    );
  });

  it("invalidates cached weekly boards and drafts for the updated week only", () => {
    const store = new Map<string, string>([
      ["mpm.weeklyBoard:antiInflammatory:2:2026-12-07", "{}"],
      ["mpm_board_draft_u1_antiInflammatory_2026-12-07", "{}"],
      ["mpm_board_draft_u1_antiInflammatory_2026-12-07_meta", "{}"],
      ["mpm.weeklyBoard:antiInflammatory:2:2026-12-14", "{}"],
      ["unrelated_key", "keep"],
    ]);
    Object.defineProperty(globalThis, "localStorage", {
      configurable: true,
      value: {
        get length() { return store.size; },
        key: (i: number) => Array.from(store.keys())[i] ?? null,
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => { store.set(k, v); },
        removeItem: (k: string) => { store.delete(k); },
      },
    });

    invalidateBoardCacheForWeek("2026-12-07");

    expect(store.has("mpm.weeklyBoard:antiInflammatory:2:2026-12-07")).toBe(false);
    expect(store.has("mpm_board_draft_u1_antiInflammatory_2026-12-07")).toBe(false);
    expect(store.has("mpm_board_draft_u1_antiInflammatory_2026-12-07_meta")).toBe(false);
    expect(store.has("mpm.weeklyBoard:antiInflammatory:2:2026-12-14")).toBe(true);
    expect(store.get("unrelated_key")).toBe("keep");
  });
});
