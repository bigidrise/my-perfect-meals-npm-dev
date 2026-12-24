import type { Config } from "jest";

const config: Config = {
  preset: "ts-jest",
  testEnvironment: "node",
  roots: [
    "<rootDir>/server/tests",
    "<rootDir>/client/src/lib/__tests__",
    "<rootDir>/client/src/hooks/__tests__",
    "<rootDir>/client/src/utils",
    "<rootDir>/tests",
  ],
  moduleFileExtensions: ["ts", "tsx", "js", "json"],
  moduleNameMapper: {
    "^@/lib/recipePackageGate$": "<rootDir>/client/src/lib/__mocks__/recipePackageGate.ts",
    "^@/lib/shoppingProductActionsGate$": "<rootDir>/client/src/lib/__mocks__/shoppingProductActionsGate.ts",
    "\\.css$": "<rootDir>/tests/fixtures/styleMock.cjs",
    "^@/lib/ingredientAnalysisTranslationGate$": "<rootDir>/client/src/lib/__mocks__/ingredientAnalysisTranslationGate.ts",
    "^@/lib/shoppingMetadataGate$": "<rootDir>/client/src/lib/__mocks__/shoppingMetadataGate.ts",
    "^@/lib/groceryCoachCatalogGate$": "<rootDir>/client/src/lib/__mocks__/groceryCoachCatalogGate.ts",
    // Sentry uses `import.meta.env` which Jest cannot parse; redirect all
    // suites to a no-op stub so they don't fail on transitive imports.
    "^@/lib/sentry$": "<rootDir>/client/src/lib/__mocks__/sentry.ts",
    "^@/(.*)$": "<rootDir>/client/src/$1",
    "^@shared/(.*)$": "<rootDir>/shared/$1",
  },
  // Database safety: no application database, and no connection at all unless a
  // listed integration file has a verified isolated test database.
  globalSetup: "<rootDir>/server/tests/databaseSafety/globalSetup.cjs",
  setupFiles: ["<rootDir>/server/tests/testEnv.setup.ts"],
  setupFilesAfterEnv: ["<rootDir>/server/tests/databaseSafety/integrationOptIn.cjs"],
  testPathIgnorePatterns: [
    "<rootDir>/node_modules/",
    "<rootDir>/server/tests/allergyOverrideCorrelationId.test.ts",
  ],
  verbose: true,
  clearMocks: true,
  // forceExit is required for integration tests that hold open a pg connection
  // pool (the pool keeps the Node process alive after test assertions complete).
  // This does not affect test correctness — it only prevents jest from hanging
  // indefinitely waiting for the pool's idle timer to fire.
  forceExit: true,
  testTimeout: 10000,
  transform: {
    "^.+\\.tsx?$": ["ts-jest", {
      useESM: true,
      // Disable type-checking during test runs — ts-jest transpiles only.
      // This avoids false-positive failures caused by @types version mismatches
      // in the manually-restored environment (tar CVE block prevents npm ci).
      diagnostics: false,
      tsconfig: {
        types: ["jest", "node"],
        jsx: "react-jsx"
      }
    }]
  },
  extensionsToTreatAsEsm: [".ts", ".tsx"],
  // uuid v9+ ships only ESM; transform it instead of skipping it.
  transformIgnorePatterns: ["/node_modules/(?!(uuid)/)"],
};
export default config;