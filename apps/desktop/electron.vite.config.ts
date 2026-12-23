import type { AddressInfo } from "node:net";
import path from "node:path";

import { defineConfig } from "electron-vite";
import type { Plugin } from "vite";

import renderer from "./vite.renderer.config";

const reportListeningPort: Plugin = {
  name: "chef:report-listening-port",
  configureServer(server) {
    server.httpServer?.once("listening", () => {
      // SAFETY: Vite's dev server listens on a TCP port, so the address is never a pipe name.
      const address = server.httpServer?.address() as AddressInfo | null | undefined;

      if (address) server.config.server.port = address.port;
    });
  },
};

export default defineConfig({
  main: {
    build: {
      externalizeDeps: false,
      outDir: "dist/main",
      rollupOptions: {
        external: ["bufferutil", "original-fs", "utf-8-validate"],
      },
    },
  },
  preload: {
    build: {
      externalizeDeps: false,
      outDir: "dist/preload",
    },
  },
  renderer: {
    ...renderer,
    plugins: [...(renderer.plugins ?? []), reportListeningPort],
    root: __dirname,
    build: {
      outDir: "dist/renderer",
      rollupOptions: {
        input: path.resolve(__dirname, "index.html"),
      },
    },
  },
});
