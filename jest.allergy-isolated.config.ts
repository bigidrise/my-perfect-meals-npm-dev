import type { Config } from "jest";
import baseConfig from "./jest.config";

const config: Config = {
  ...baseConfig,
  roots: [
    "<rootDir>/server/tests",
    "<rootDir>/server/services/__tests__",
  ],
  // This suite owns its disposable cluster and verifies it by data directory, so
  // it keeps its own DATABASE_URL instead of the base sanitizing steps.
  globalSetup: undefined,
  setupFiles: ["<rootDir>/server/tests/allergyIsolation.setup.ts"],
  setupFilesAfterEnv: [],
  testMatch: [
    "<rootDir>/server/tests/allergyOverrideCorrelationId.test.ts",
    "<rootDir>/server/services/__tests__/safetyOverrideAudit.test.ts",
  ],
  testPathIgnorePatterns: [
    "<rootDir>/node_modules/",
  ],
  maxWorkers: 1,
  testTimeout: 60000,
  forceExit: false,
};

export default config;
