import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./tests",
  testMatch: "**/*.bench.ts",
  workers: 1,
  retries: 0,
  timeout: 1_800_000,
  reporter: [["list"]],
});
