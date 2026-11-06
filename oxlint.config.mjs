import { defineConfig } from "oxlint";
import { oxslop } from "oxslop/config";

export default defineConfig({
  jsPlugins: ["@shadcn/lint"],
  extends: [oxslop({ rules: { "no-comments": ["error", { allowJsdoc: false }] } })],
  rules: {
    "shadcn/no-restyle": [
      "error",
      {
        allow: ["layout"],
        contracts: [{ pattern: "^Input$", allow: ["layout"], deny: ["h-*", "min-h-*", "size-*"] }],
      },
    ],
    "shadcn/no-arbitrary-values": "error",
    "shadcn/no-raw-colors": "error",
    "shadcn/no-inline-styles": "error",
    "shadcn/no-unknown-classes": "error",
  },
  settings: {
    shadcn: {
      ui: "@chef/ui/components",
    },
  },
  ignorePatterns: [
    "**/out/**",
    "**/storybook-static/**",
    "**/test-results/**",
    "**/playwright-report/**",
    "packages/ui/src/components/ui/**",
    "packages/ui/src/components/agentui/**",
    "apps/desktop/src/renderer/shared/lib/sound/patches/**",
  ],
  overrides: [
    {
      files: ["apps/mobile/**"],
      rules: {
        "shadcn/no-restyle": "off",
        "shadcn/no-arbitrary-values": "off",
        "shadcn/no-raw-colors": "off",
        "shadcn/no-inline-styles": "off",
        "shadcn/no-unknown-classes": "off",
      },
    },
    {
      files: ["apps/desktop/src/renderer/**/index.ts"],
      rules: { "oxslop/no-reexport-only-modules": "off" },
    },
  ],
});
