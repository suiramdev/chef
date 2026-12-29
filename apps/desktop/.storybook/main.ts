import type { StorybookConfig } from "@storybook/react-vite";

const config: StorybookConfig = {
  stories: ["../stories/**/*.stories.tsx"],
  addons: ["@storybook/addon-docs", "@storybook/addon-vitest"],
  framework: {
    name: "@storybook/react-vite",
    options: { builder: { viteConfigPath: "vite.renderer.config.ts" } },
  },
  core: { disableTelemetry: true },
  staticDirs: (dirs = [], { configType }) =>
    configType === "PRODUCTION" ? [...dirs, "../assets:/assets"] : dirs,
};

export default config;
