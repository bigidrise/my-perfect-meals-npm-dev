import { claimSilentSignInRefresh } from "@/lib/silentSignInRefresh";

function setup() {
  const values = new Map<string, string>();

  return {
    previousPath: "/login",
    nextPath: "/dashboard",
    authenticated: true,
    native: false,
    runningVersion: "100",
    latestVersion: "101",
    storage: {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value),
    },
  };
}

test("new technical build refreshes once at safe sign-in", () => {
  const input = setup();

  expect(claimSilentSignInRefresh(input)).toBe(true);
  expect(claimSilentSignInRefresh(input)).toBe(false);
});

test("skips directly to the latest available build", () => {
  expect(claimSilentSignInRefresh({
    ...setup(),
    latestVersion: "115",
  })).toBe(true);
});

test.each(["100", "99", "", "invalid"])(
  "does not refresh for non-newer or invalid build %s",
  latestVersion => {
    expect(claimSilentSignInRefresh({
      ...setup(),
      latestVersion,
    })).toBe(false);
  }
);

test.each([
  "/onboarding",
  "/checkout",
  "/business/setup",
  "/join/studio",
  "/creators/craving",
  "/dashboard?invite=1"
])("does not interrupt protected workflow %s", nextPath => {
  expect(claimSilentSignInRefresh({
    ...setup(),
    nextPath,
  })).toBe(false);
});

test("does not refresh during ordinary in-app navigation", () => {
  expect(claimSilentSignInRefresh({
    ...setup(),
    previousPath: "/more",
  })).toBe(false);
});

test("does not refresh native apps or unauthenticated users", () => {
  expect(claimSilentSignInRefresh({
    ...setup(),
    native: true,
  })).toBe(false);

  expect(claimSilentSignInRefresh({
    ...setup(),
    authenticated: false,
  })).toBe(false);
});

test("storage failure cannot cause a refresh loop", () => {
  expect(claimSilentSignInRefresh({
    ...setup(),
    storage: {
      getItem: () => { throw new Error("Storage unavailable"); },
      setItem: () => {},
    },
  })).toBe(false);
});
