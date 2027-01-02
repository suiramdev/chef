import { defineConfig } from "oxfmt";
import { oxfmt } from "oxslop/oxfmt";

export default defineConfig({
  ...oxfmt({
    ignorePatterns: [
      "packages/ui/src/components/ui/**",
      ".agents/skills/fluid-functionalism/**",
      "fluid-guardrails/**",
      "apps/desktop/src/renderer/shared/lib/sound/themes/**",
      "**/out/**",
      "**/storybook-static/**",
    ],
  }),
});
