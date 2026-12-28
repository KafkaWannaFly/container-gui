import { defineConfig } from "@playwright/test";
import { E2E_K8S } from "./env.ts";

export default defineConfig({
  testDir: ".",
  testMatch: "**/*.spec.ts",
  ...(E2E_K8S ? {} : { testIgnore: "**/06-kubernetes*.spec.ts" }),
  workers: 1,
  fullyParallel: false,
  retries: 0,
  timeout: 60_000,
  expect: {
    timeout: 15_000,
  },
  globalSetup: "./global-setup.ts",
  globalTeardown: "./global-teardown.ts",
  outputDir: "./.output/test-results",
  reporter: [["list"], ["html", { outputFolder: "./.output/playwright-report", open: "never" }]],
  use: {
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
});
