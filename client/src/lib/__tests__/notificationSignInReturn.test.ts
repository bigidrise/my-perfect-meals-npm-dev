import { readFileSync } from "node:fs";
import { buildAuthUrl, isReturnableDestination, resolveAuthReturnTo } from "@/lib/safeReturnTo";

it.each(["/dashboard?open=messages", "/weekly", "/weekly-meal-board", "/my-biometrics", "/pro/clients"])(
  "keeps %s through sign-in", destination => {
    expect(isReturnableDestination(destination)).toBe(true);
    const url = buildAuthUrl({ mode: "login", returnTo: destination });
    expect(resolveAuthReturnTo(url.slice(url.indexOf("?")))).toBe(destination);
  });

it.each(["/dashboard", "/dashboard?open=other", "/admin", "/pro/clients/someone", "/dashboard-x", "//evil.invalid/dashboard", "https://evil.invalid/dashboard"])(
  "does not treat %s as a notification page", destination => {
    expect(isReturnableDestination(destination)).toBe(false);
  });

it("both signed-out redirects keep the destination", () => {
  for (const file of ["client/src/contexts/AuthContext.tsx", "client/src/components/AppRouter.tsx"]) {
    expect(readFileSync(file, "utf8")).toContain("isReturnableDestination(fullTarget)");
  }
});

it("no message panel reports a translation failure as a loading failure", () => {
  for (const file of ["client/src/pages/DashboardNew.tsx", "client/src/components/pro/ProClientFolderModal.tsx"]) {
    const source = readFileSync(file, "utf8");
    expect(source).toMatch(/TranslateError\(.*translationFailed/i);
    expect(source).not.toMatch(/set(Tablet|Provider)?Error\(.*translationFailed/);
  }
});
