import { fileURLToPath } from "node:url";

import { storybookTest } from "@storybook/addon-vitest/vitest-plugin";
import { playwright } from "@vitest/browser-playwright";
import { defineConfig, mergeConfig } from "vitest/config";

import viteConfig from "./.storybook/vite.config";

export default mergeConfig(
  viteConfig,
  defineConfig({
    optimizeDeps: { entries: ["stories/**/*.stories.tsx", ".storybook/preview.tsx"] },
    test: {
      projects: [
        {
          extends: true,
          plugins: [
            storybookTest({
              configDir: fileURLToPath(new URL("./.storybook", import.meta.url)),
              storybookScript: "bun run storybook --ci",
              storybookUrl: "http://localhost:6010",
            }),
          ],
          test: {
            name: "storybook",
            isolate: false,
            browser: {
              enabled: true,
              headless: true,
              provider: playwright(),
              instances: [{ browser: "chromium" }],
            },
          },
        },
      ],
    },
  }),
);
