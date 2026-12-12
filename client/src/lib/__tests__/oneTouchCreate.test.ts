/** @jest-environment jsdom */

import {
  cachedOneTouchNamesForMeal, clearOneTouchBatch, isCachedOneTouchBatch, loadOneTouchBatch,
  requestCravingMenuMeals, requestOneTouchMeals, restoreOneTouchBatch, saveOneTouchBatch,
} from "@/lib/oneTouchCreate";
jest.mock("@/lib/oneTouchAvailability", () => ({ ONE_TOUCH_CREATE_ENABLED: true }));

describe("One-Touch client request contract", () => {
  const fingerprint = "a".repeat(43);
  const choices = {
    servings: 4,
    cuisine: { mode: "surprise" as const },
    eatingStyle: { mode: "explicit" as const, value: "vegan" },
  };
  const cravingChoices = { ...choices, cravingType: "food" as const, cravingFeel: "light" as const };
  const names = ["Lentil Skillet", "Stuffed Peppers", "Herb Flatbread"];
  afterEach(() => {
    jest.restoreAllMocks();
    localStorage.clear();
  });

  it("restores the previous choices only for the same account and completed three-card set", () => {
    saveOneTouchBatch("create_a_dish", "owner-1", choices, names, fingerprint);
    expect(isCachedOneTouchBatch("create_a_dish", names)).toBe(true);
    expect(cachedOneTouchNamesForMeal("create_a_dish", names[0])).toEqual(names);
    expect(cachedOneTouchNamesForMeal("create_a_dish", "Manual Meal")).toBeNull();
    expect(loadOneTouchBatch("create_a_dish", "owner-1", names)).toEqual({ choices, contextFingerprint: fingerprint });
    expect(loadOneTouchBatch("create_a_dish", "other-owner", names)).toBeNull();
    expect(loadOneTouchBatch("craving_creator", "owner-1", names)).toBeNull();
    expect(loadOneTouchBatch("create_a_dish", "owner-1", ["Manual Meal", ...names.slice(1)])).toBeNull();
    expect(loadOneTouchBatch("create_a_dish", "owner-1", names.slice(0, 2))).toBeNull();
    clearOneTouchBatch("create_a_dish");
    expect(isCachedOneTouchBatch("create_a_dish", names)).toBe(false);
  });

  it("keeps cards across navigation only while the authenticated authority matches", async () => {
    saveOneTouchBatch("craving_creator", "owner-1", cravingChoices, names, fingerprint);
    const fetchMock = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ contextFingerprint: fingerprint }),
    });
    Object.defineProperty(globalThis, "fetch", { configurable: true, value: fetchMock });
    expect(await restoreOneTouchBatch("craving_creator", "owner-1", names)).toEqual(cravingChoices);
    expect(await restoreOneTouchBatch("craving_creator", "owner-1", names)).toEqual(cravingChoices);
    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining("/api/one-touch-create/context-fingerprint"),
      expect.objectContaining({
        credentials: "include",
        body: JSON.stringify({ creator: "craving_creator", ...cravingChoices }),
      }),
    );
    expect(await restoreOneTouchBatch("craving_creator", "owner-2", names)).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ contextFingerprint: "b".repeat(43) }) });
    expect(await restoreOneTouchBatch("craving_creator", "owner-1", names)).toBeNull();
    fetchMock.mockResolvedValue({ ok: false, status: 401 });
    expect(await restoreOneTouchBatch("craving_creator", "owner-1", names)).toBeNull();
  });

  it("fails closed on legacy records without a fingerprint and unavailable authority", async () => {
    localStorage.setItem("oneTouch.completedBatch.create_a_dish.v1", JSON.stringify({ ownerId: "owner-1", choices, names }));
    expect(isCachedOneTouchBatch("create_a_dish", names)).toBe(true);
    expect(await restoreOneTouchBatch("create_a_dish", "owner-1", names)).toBeNull();
    saveOneTouchBatch("create_a_dish", "owner-1", choices, names, fingerprint);
    Object.defineProperty(globalThis, "fetch", {
      configurable: true,
      value: jest.fn().mockRejectedValue(new Error("offline")),
    });
    expect(await restoreOneTouchBatch("create_a_dish", "owner-1", names)).toBeNull();
  });

  it("rejects legacy complete batches and malformed craving directions instead of restoring old cards", async () => {
    localStorage.setItem("oneTouch.completedBatch.craving_creator.v1", JSON.stringify({
      ownerId: "owner-1", names, choices, contextFingerprint: fingerprint,
    }));
    expect(isCachedOneTouchBatch("craving_creator", names)).toBe(true);
    expect(cachedOneTouchNamesForMeal("craving_creator", names[0])).toEqual(names);
    expect(await restoreOneTouchBatch("craving_creator", "owner-1", names)).toBeNull();
    clearOneTouchBatch("craving_creator");
    expect(isCachedOneTouchBatch("craving_creator", names)).toBe(false);
    saveOneTouchBatch("craving_creator", "owner-1", cravingChoices, names, fingerprint);
    const key = "oneTouch.completedBatch.craving_creator.v2";
    const saved = JSON.parse(localStorage.getItem(key)!);
    localStorage.setItem(key, JSON.stringify({ ...saved, choices: { ...cravingChoices, cravingFeel: undefined } }));
    expect(loadOneTouchBatch("craving_creator", "owner-1", names)).toBeNull();
    saveOneTouchBatch("create_a_dish", "owner-1", cravingChoices, names, fingerprint);
    expect(loadOneTouchBatch("create_a_dish", "owner-1", names)).toBeNull();
  });

  it("detects an old card even when the new cache is malformed or belongs to a different batch", async () => {
    const legacy = JSON.stringify({ ownerId: "owner-1", names, choices, contextFingerprint: fingerprint });
    const oldKey = "oneTouch.completedBatch.craving_creator.v1";
    const newKey = "oneTouch.completedBatch.craving_creator.v2";
    localStorage.setItem(oldKey, legacy);
    localStorage.setItem(newKey, "{broken json");
    expect(isCachedOneTouchBatch("craving_creator", names)).toBe(true);
    expect(cachedOneTouchNamesForMeal("craving_creator", names[0])).toEqual(names);
    expect(await restoreOneTouchBatch("craving_creator", "owner-1", names)).toBeNull();
    localStorage.setItem(newKey, JSON.stringify({
      ownerId: "owner-1", names: ["Risotto", "Soup", "Curry"],
      choices: cravingChoices, contextFingerprint: fingerprint,
    }));
    expect(isCachedOneTouchBatch("craving_creator", names)).toBe(true);
    expect(cachedOneTouchNamesForMeal("craving_creator", names[0])).toEqual(names);
    saveOneTouchBatch("craving_creator", "owner-1", cravingChoices, names, fingerprint);
    expect(localStorage.getItem(oldKey)).toBeNull();
    expect(loadOneTouchBatch("craving_creator", "owner-1", names)).not.toBeNull();
  });

  it("sends request-scoped controls and requires exactly three meals", async () => {
    const fetchMock = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ meals: [{ id: "1" }, { id: "2" }, { id: "3" }], contextFingerprint: fingerprint }),
    });
    Object.defineProperty(globalThis, "fetch", { configurable: true, value: fetchMock });
    const result = await requestOneTouchMeals({
      creator: "create_a_dish",
      servings: 4,
      cuisine: { mode: "explicit", value: "chinese" },
      eatingStyle: { mode: "profile" },
    });

    expect(result.meals).toHaveLength(3);
    expect(result.contextFingerprint).toBe(fingerprint);
    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining("/api/one-touch-create"),
      expect.objectContaining({
        method: "POST",
        credentials: "include",
        body: JSON.stringify({
          creator: "create_a_dish",
          servings: 4,
          cuisine: { mode: "explicit", value: "chinese" },
          eatingStyle: { mode: "profile" },
        }),
      }),
    );
  });

  it("rejects a partial response without allowing the page to replace cards", async () => {
    const fetchMock = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ meals: [{ id: "1" }, { id: "2" }] }),
    });
    Object.defineProperty(globalThis, "fetch", { configurable: true, value: fetchMock });

    await expect(requestOneTouchMeals({
      creator: "craving_creator",
      servings: 1,
      cuisine: { mode: "surprise" },
      eatingStyle: { mode: "profile" },
    })).rejects.toThrow("three ideas");
  });

  it("requests pre-generated Craving Menu meals from /api/one-touch-create/craving-meals", async () => {
    const fetchMock = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        meals: [
          { id: "m1", name: "Berry Yogurt Bowl", imageUrl: "/public-objects/m1.png" },
          { id: "m2", name: "Crunchy Chickpea Bites", imageUrl: "/public-objects/m2.png" },
          { id: "m3", name: "Cinnamon Apple Crisp", imageUrl: "/public-objects/m3.png" },
        ],
        contextFingerprint: fingerprint,
      }),
    });
    Object.defineProperty(globalThis, "fetch", { configurable: true, value: fetchMock });

    const result = await requestCravingMenuMeals({
      creator: "craving_creator",
      ...cravingChoices,
    });

    expect(result.meals).toHaveLength(3);
    expect(result.contextFingerprint).toBe(fingerprint);
    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining("/api/one-touch-create/craving-meals"),
      expect.objectContaining({
        method: "POST",
        credentials: "include",
        body: JSON.stringify({ creator: "craving_creator", ...cravingChoices }),
      }),
    );
  });
});