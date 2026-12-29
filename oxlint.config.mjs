import { readFileSync } from "node:fs";

import { defineConfig } from "oxlint";
import { oxslop } from "oxslop/config";

const safetyBaseline = JSON.parse(
  readFileSync(new URL("./tooling/lint/safety-comments-baseline.json", import.meta.url), "utf8"),
);

export default defineConfig({
  jsPlugins: [
    "@shadcn/lint",
    { name: "chef-safety", specifier: "./tooling/lint/safety-comments.mjs" },
    { name: "chef-stories", specifier: "./tooling/lint/story-mocks.mjs" },
  ],
  extends: [oxslop({ rules: { "no-comments": ["error", { allowJsdoc: false }] } })],
  rules: {
    "chef-safety/safety-needs-unsafe-code": ["error", { baseline: safetyBaseline }],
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
    "packages/ui/src/components/fluid/**",
    ".agents/skills/fluid-functionalism/**",
    "apps/desktop/src/renderer/shared/lib/sound/patches/**",
  ],
  overrides: [
    {
      files: ["**/*.stories.{ts,tsx,js,jsx}", "**/stories/**", "**/.storybook/**"],
      rules: { "chef-stories/no-mocks": "error" },
    },
    {
      files: [
        "packages/plugin-sdk/**",
        "apps/desktop/src/renderer/shared/plugins/**",
        "apps/daemon/src/plugins/**",
      ],
      rules: {
        "oxslop/no-in-operator": "off",
        "oxslop/no-object-parameters": "off",
        "oxslop/no-reflect-apply": "off",
        "oxslop/no-reflect-get": "off",
        "oxslop/no-runtime-typeof": "off",
        "oxslop/no-unknown-parameters": "off",
        "oxslop/no-unknown-returns": "off",
      },
    },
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
      files: ["packages/plugin-analytics/**", "packages/plugin-sdk/examples/**"],
      rules: { "shadcn/no-restyle": "off", "shadcn/no-unknown-classes": "off" },
    },
    {
      files: ["apps/desktop/src/renderer/**/index.ts"],
      rules: { "oxslop/no-reexport-only-modules": "off" },
    },
  ],
});
