import {
  createWalkthroughStore,
  shouldOfferWalkthrough,
  walkthroughStorageKey,
} from "../walkthrough/walkthroughStorage";

function makeStorage() {
  const records = new Map<string, string>();
  return {
    getItem: (key: string) => records.get(key) ?? null,
    setItem: (key: string, value: string) => {
      records.set(key, value);
    },
  };
}

describe("Walkthrough preferences", () => {
  test("new accounts receive automatic walkthrough offers", () => {
    const store = createWalkthroughStore("member-a", makeStorage());

    expect(store.read()).toEqual({ enabled: true, pages: {} });
    expect(shouldOfferWalkthrough(store.read(), "dashboard")).toBe(true);
  });

  test("completion persists independently for each page", () => {
    const storage = makeStorage();
    const store = createWalkthroughStore("member-a", storage);

    store.markPage("dashboard", "completed");

    const reopened = createWalkthroughStore("member-a", storage);

    expect(shouldOfferWalkthrough(reopened.read(), "dashboard")).toBe(false);
    expect(shouldOfferWalkthrough(reopened.read(), "shopping-list")).toBe(true);
  });

  test("skipped walkthroughs do not reopen automatically", () => {
    const store = createWalkthroughStore("member-a", makeStorage());

    store.markPage("dashboard", "skipped");

    expect(shouldOfferWalkthrough(store.read(), "dashboard")).toBe(false);
    expect(store.read().pages.dashboard.status).toBe("skipped");
  });

  test("different accounts never share preferences", () => {
    const storage = makeStorage();
    const first = createWalkthroughStore("member-a", storage);
    const second = createWalkthroughStore("member-b", storage);

    first.markPage("dashboard", "completed");
    first.setEnabled(false);

    expect(second.read()).toEqual({ enabled: true, pages: {} });
    expect(shouldOfferWalkthrough(second.read(), "dashboard")).toBe(true);
  });

  test("turning automatic tours off preserves completed pages", () => {
    const store = createWalkthroughStore("member-a", makeStorage());

    store.markPage("dashboard", "completed");
    store.setEnabled(false);

    expect(shouldOfferWalkthrough(store.read(), "shopping-list")).toBe(false);

    store.setEnabled(true);

    expect(shouldOfferWalkthrough(store.read(), "dashboard")).toBe(false);
    expect(shouldOfferWalkthrough(store.read(), "shopping-list")).toBe(true);
  });

  test("restart supports one page or every page", () => {
    const store = createWalkthroughStore("member-a", makeStorage());

    store.markPage("dashboard", "completed");
    store.markPage("shopping-list", "skipped");

    store.resetPage("dashboard");

    expect(shouldOfferWalkthrough(store.read(), "dashboard")).toBe(true);
    expect(shouldOfferWalkthrough(store.read(), "shopping-list")).toBe(false);

    store.resetAll();

    expect(store.read().pages).toEqual({});
  });

  test("resetting page progress does not override the global switch", () => {
    const store = createWalkthroughStore("member-a", makeStorage());

    store.setEnabled(false);
    store.resetAll();

    expect(store.read().enabled).toBe(false);
  });

  test("a newer walkthrough version can be offered again", () => {
    const store = createWalkthroughStore("member-a", makeStorage());

    store.markPage("dashboard", "completed", 1);

    expect(shouldOfferWalkthrough(store.read(), "dashboard", 1)).toBe(false);
    expect(shouldOfferWalkthrough(store.read(), "dashboard", 2)).toBe(true);
  });

  test("storage failure retains choices in memory", () => {
    const storage = {
      getItem: () => { throw new Error("Unavailable"); },
      setItem: () => { throw new Error("Unavailable"); },
    };

    const store = createWalkthroughStore("member-a", storage);

    store.setEnabled(false);
    expect(store.read().enabled).toBe(false);
  });

  test("an unsupported schema is never overwritten", () => {
    const storage = makeStorage();
    const key = walkthroughStorageKey("member-a");
    const original = JSON.stringify({ schemaVersion: 99 });

    storage.setItem(key, original);

    const store = createWalkthroughStore("member-a", storage);
    store.setEnabled(false);

    expect(storage.getItem(key)).toBe(original);
    expect(store.read().enabled).toBe(false);
  });

  test("disposed stores cannot make further persistent changes", () => {
    const storage = makeStorage();
    const store = createWalkthroughStore("member-a", storage);

    store.dispose();
    store.setEnabled(false);

    expect(createWalkthroughStore("member-a", storage).read().enabled).toBe(true);
  });

  test.each(["", "guest-123", "anonymous", "anon"])(
    "rejects non-account scope %s",
    accountId => {
      expect(() => createWalkthroughStore(accountId, makeStorage())).toThrow();
    },
  );
});
