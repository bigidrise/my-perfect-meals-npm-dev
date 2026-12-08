import type { Config } from "jest";
import baseConfig from "./jest.config";

const config: Config = {
  ...baseConfig,
  setupFiles: [
    "<rootDir>/server/tests/allergyIsolation.setup.ts",
    ...(baseConfig.setupFiles ?? []),
  ],
  testMatch: [
    "<rootDir>/server/tests/allergyOverrideCorrelationId.test.ts",
  ],
  testPathIgnorePatterns: [
    "<rootDir>/node_modules/",
  ],
  maxWorkers: 1,
  testTimeout: 60000,
  forceExit: false,
};

export default config;
