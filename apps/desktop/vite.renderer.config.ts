import path from "node:path";

import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    dedupe: ["react", "react-dom"],
    // SAFETY: an alias also applies inside dependency pre-bundling, so react-lang's development auto-mount gets the offline stub too.
    alias: {
      "@openuidev/devtools": path.resolve(__dirname, "tooling/openui-devtools-offline.mjs"),
    },
  },
  optimizeDeps: {
    include: ["use-sync-external-store/shim", "use-sync-external-store/shim/with-selector"],
  },
});
