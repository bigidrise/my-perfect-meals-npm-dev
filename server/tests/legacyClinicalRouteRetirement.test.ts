/**
 * Protect the retirement of obsolete clinical demo endpoints.
 *
 * These legacy routers must not be mounted in any supported
 * server startup path.
 *
 * Preserve genuine diabetes and authenticated meal generation.
 */

import * as fs from "fs";
import * as path from "path";

const readServerFile = (file: string): string =>
  fs.readFileSync(path.resolve(__dirname, "..", file), "utf-8");

describe("Legacy clinical route retirement", () => {
  const startupFiles = ["index.ts", "routes.ts", "prod.ts"];

  describe.each(startupFiles)("%s", (file) => {
    it("does not import the legacy constraints router", () => {
      expect(readServerFile(file)).not.toMatch(
        /routes\/mealEngineConstraints|\bconstraintsRouter(?:Shared)?\b/
      );
    });

    it("does not import the legacy generation router", () => {
      expect(readServerFile(file)).not.toMatch(
        /routes\/generation["']|\bgenerationRouter(?:Shared)?\b/
      );
    });

    it("does not register the retired generation namespace", () => {
      expect(readServerFile(file)).not.toMatch(
        /\.use\s*\(\s*["']\/api\/generation["']/
      );
    });

    it("does not register the retired meal-engine router", () => {
      expect(readServerFile(file)).not.toMatch(
        /\.use\s*\(\s*["']\/api\/meal-engine["']/
      );
    });
  });

  it("preserves the genuine diabetes registration", () => {
    expect(readServerFile("index.ts")).toMatch(
      /app\.use\s*\(\s*["']\/api\/diabetes["']\s*,\s*diabetesRouter/
    );
  });

  it("preserves the authenticated meal-engine generation endpoint", () => {
    expect(readServerFile("routes/meal-engine.ts")).toMatch(
      /router\.post\s*\(\s*["']\/api\/meal-engine\/generate["']\s*,\s*requireAuth/
    );
  });

  it("preserves shared route registration in Production", () => {
    expect(readServerFile("prod.ts")).toMatch(
      /\bregisterRoutes\s*\(/
    );
  });
});
