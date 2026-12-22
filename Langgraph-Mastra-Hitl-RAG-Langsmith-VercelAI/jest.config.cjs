module.exports = {
  testEnvironment: "node",
  extensionsToTreatAsEsm: [".ts"],
  roots: ["<rootDir>/backend/src", "<rootDir>/backend/test", "<rootDir>/ingestion/src", "<rootDir>/packages/shared/src"],
  testMatch: ["**/*.spec.ts", "**/*.e2e-spec.ts"],
  transform: {
    "^.+\\.tsx?$": ["ts-jest", { tsconfig: "<rootDir>/tsconfig.test.json", useESM: true }],
  },
};
