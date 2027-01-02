import { cp, mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

import { overridableDaemon } from "@usechef/plugin-sdk/bun";

export const externals = [
  "better-sqlite3",
  "node-pty",
  "@napi-rs/keyring",
  "sherpa-onnx-node",
  "@earendil-works/pi-coding-agent",
  "@earendil-works/pi-mcp",
  "@earendil-works/pi-ai/providers/google-ai-ultra",
  "@earendil-works/pi-ai/api/google-generative-ai.lazy",
];

const wasmRuntime = fileURLToPath(
  import.meta.resolve("onnxruntime-web/wasm").replace(/[^/]+$/, "ort.node.min.mjs"),
);

const transformersChanges = [
  [/\brequireFromHere\d*\("onnxruntime-node"\)/, "wasmRuntime"],
  [/const return_path = apis\.IS_NODE_ENV;/, "const return_path = false;"],
];

const transformersRuntime = {
  name: "transformers-runtime",
  setup(build) {
    build.onResolve({ filter: /^onnxruntime-(?:node|web(?:\/(?:webgpu|wasm))?)$/ }, () => ({
      path: wasmRuntime,
    }));

    build.onLoad({ filter: /\/transformers\.node\.mjs$/ }, async ({ path: file }) => {
      const source = await Bun.file(file).text();

      if (!transformersChanges.every(([found]) => found.test(source)))
        throw new Error(
          "Transformers.js changed the code Chef replaces to run without native files.",
        );

      const changed = transformersChanges.reduce(
        (code, [found, replacement]) => code.replace(found, replacement),
        source,
      );

      return {
        contents: `import * as wasmRuntime from "onnxruntime-web/wasm";\n${changed}`,
        loader: "js",
      };
    });

    build.onResolve({ filter: /^sharp$/ }, () => ({ path: "sharp", namespace: "left-out" }));
    build.onLoad({ filter: /^sharp$/, namespace: "left-out" }, () => ({
      contents: "export default {}",
      loader: "js",
    }));
  },
};

const separateTransformers = {
  name: "separate-transformers",
  setup(build) {
    build.onResolve({ filter: /^\.\/transformers-engine$/ }, () => ({
      path: "./speech-transformers.js",
      external: true,
    }));
  },
};

const bundledPlugins = ["@chef/plugin-analytics"];

async function bundlePlugin(name, directory) {
  const manifestFile = fileURLToPath(import.meta.resolve(`${name}/package.json`));
  const { type, chef } = await Bun.file(manifestFile).json();
  const root = path.join(directory, chef.id);

  await Bun.build({
    entrypoints: [path.join(path.dirname(manifestFile), "src/app.tsx")],
    target: "browser",
    outdir: path.dirname(path.join(root, chef.app)),
    naming: path.basename(chef.app),
    external: [
      "react",
      "react-dom",
      "react/jsx-runtime",
      "@usechef/plugin-sdk/app",
      "@usechef/ui/*",
    ],
    loader: { ".css": "text" },
    define: { "process.env.NODE_ENV": '"production"' },
    minify: true,
  });

  await writeFile(path.join(root, "package.json"), JSON.stringify({ name, type, chef }));
}

if (import.meta.main) {
  const { values } = parseArgs({
    options: {
      outfile: { type: "string", default: path.join(import.meta.dirname, "../dist/index.js") },
      external: { type: "string", multiple: true, default: [] },
    },
  });

  await Bun.build({
    entrypoints: [path.join(import.meta.dirname, "../src/index.ts")],
    target: "node",
    outdir: path.dirname(values.outfile),
    naming: path.basename(values.outfile),
    external: [...externals, ...values.external],
    env: "CHEF_GOOGLE_*",
    plugins: [overridableDaemon],
  });

  await Bun.build({
    entrypoints: [path.join(import.meta.dirname, "../src/speech/worker.ts")],
    target: "node",
    outdir: path.dirname(values.outfile),
    naming: "speech-worker.js",
    external: externals,
    plugins: [separateTransformers],
  });

  await Bun.build({
    entrypoints: [path.join(import.meta.dirname, "../src/speech/transformers-engine.ts")],
    target: "node",
    outdir: path.dirname(values.outfile),
    naming: "speech-transformers.js",
    plugins: [transformersRuntime],
  });

  await Bun.build({
    entrypoints: [path.join(import.meta.dirname, "../src/speech/turn-thread.ts")],
    target: "node",
    outdir: path.dirname(values.outfile),
    naming: "speech-turns.js",
  });

  await cp(
    fileURLToPath(import.meta.resolve("onnxruntime-web/ort-wasm-simd-threaded.wasm")),
    path.join(path.dirname(values.outfile), "speech-turns.wasm"),
  );

  await cp(
    fileURLToPath(import.meta.resolve("onnxruntime-web/ort-wasm-simd-threaded.mjs")),
    path.join(path.dirname(values.outfile), "speech-threads.mjs"),
  );

  const menuBar = path.join(path.dirname(values.outfile), "menu-bar");

  await mkdir(menuBar, { recursive: true });

  for (const file of ["status-item.js", "chef.svg"])
    await cp(path.join(import.meta.dirname, "../src/menu-bar", file), path.join(menuBar, file));

  const plugins = path.join(path.dirname(values.outfile), "plugins");

  await rm(plugins, { recursive: true, force: true });

  for (const name of bundledPlugins) await bundlePlugin(name, plugins);
}
