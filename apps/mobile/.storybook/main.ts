import type { StorybookConfig } from "@storybook/react-native-web-vite";
import tailwindcss from "@tailwindcss/vite";
import { mergeConfig } from "vite";

import { nativeShims } from "../tooling/storybook-native-shims";

const config: StorybookConfig = {
  stories: ["../stories/**/*.stories.tsx"],
  addons: ["@storybook/addon-docs", "@storybook/addon-vitest"],
  framework: {
    name: "@storybook/react-native-web-vite",
    options: { pluginReactOptions: { babel: { plugins: ["react-native-worklets/plugin"] } } },
  },
  core: { disableTelemetry: true },
  viteFinal: (config) =>
    mergeConfig(config, {
      build: { commonjsOptions: { ignoreTryCatch: false, transformMixedEsModules: true } },
      css: { postcss: { plugins: [] } },
      esbuild: { minifySyntax: false },
      plugins: [nativeShims, tailwindcss()],
      resolve: {
        alias: {
          "@react-native/assets-registry/registry": "react-native-web/dist/modules/AssetRegistry",
        },
        dedupe: ["react", "react-dom"],
      },
    }),
};

export default config;
