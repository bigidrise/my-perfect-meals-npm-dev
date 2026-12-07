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
import { build } from "esbuild";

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

  it("preserves the active authenticated meal-engine generation endpoint", () => {
    expect(readServerFile("routes/mealEngine.routes.ts")).toMatch(
      /router\.post\s*\(\s*["']\/meal-engine\/generate["']\s*,\s*requireAuth/
    );
  });

  it("preserves the active meal-engine import in Development", () => {
    expect(readServerFile("index.ts")).toContain(
      'import mealEngineRouter from "./routes/mealEngine.routes";'
    );
  });

  it("preserves the active meal-engine mount in Development", () => {
    expect(readServerFile("index.ts")).toContain(
      'app.use("/api", mealEngineRouter);'
    );
  });

  it("preserves the active meal-engine import in shared routes", () => {
    expect(readServerFile("routes.ts")).toContain(
      'const { default: mealEngineRouterShared } = await import("./routes/mealEngine.routes");'
    );
  });

  it("preserves the active meal-engine mount in shared routes", () => {
    expect(readServerFile("routes.ts")).toContain(
      'app.use("/api", mealEngineRouterShared);'
    );
  });

  it("preserves shared route registration in Production", () => {
    expect(readServerFile("prod.ts")).toMatch(
      /\bregisterRoutes\s*\(/
    );
  });
});


describe("Compiled clinical route retirement", () => {
  const root = path.resolve(__dirname, "../..");

  const requiredModules = [
    "server/routes/mealEngine.routes.ts",
    "server/middleware/requireAuth.ts",
    "server/lib/csrfProtection.ts",
    "server/middleware/requireOrgFlag.ts",
  ];

  it.each(["server/index.ts", "server/prod.ts"])(
    "excludes retired implementations from %s while preserving active security modules",
    async (entrypoint) => {
      const result = await build({
        absWorkingDir: root,
        entryPoints: [entrypoint],
        bundle: true,
        packages: "external",
        platform: "node",
        format: "esm",
        write: false,
        metafile: true,
        logLevel: "silent",
      });

      expect(result.metafile).toBeDefined();

      const inputs = Object.keys(result.metafile!.inputs);

      const retiredModules = [
        "server/routes/mealEngineConstraints.ts",
        "server/routes/generation.ts",
      ];

      const retired = inputs.filter((file) =>
        retiredModules.includes(file)
      );

      expect(retired).toEqual([]);

      for (const required of requiredModules) {
        expect(inputs).toContain(required);
      }
    },
    120000
  );
});
