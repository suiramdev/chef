import fsd from "@feature-sliced/steiger-plugin";
import { defineConfig } from "steiger";

export default defineConfig([
  ...fsd.configs.recommended,
  {
    files: [
      "./src/renderer/features/fruit-easter-egg",
      "./src/renderer/features/fruit-easter-egg/**",
    ],
    rules: { "fsd/insignificant-slice": "off" },
  },
]);
