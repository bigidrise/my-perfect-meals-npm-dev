import { readFileSync } from "node:fs";

describe("Restaurant Assistant route access parity", () => {
  test.each([
    "server/index.ts",
    "server/routes.ts",
    "server/prod.ts",
  ])("%s enforces Pro access on every restaurant mount", (file) => {
    const source = readFileSync(file, "utf8");
    const mounts = source.match(
      /^\s*app\.use\("\/api\/restaurants",[^\n]+/gm
    ) ?? [];

    expect(mounts.length).toBeGreaterThan(0);

    for (const mount of mounts) {
      expect(mount).toMatch(
        /requireAuth,\s*requireProAccess,/
      );
      expect(mount).not.toContain("requireActiveAccess");
    }
  });
});
