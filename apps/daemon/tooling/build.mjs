import { rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

import { overridableDaemon } from "@usechef/plugin-sdk/bun";

export const externals = [
  "better-sqlite3",
  "node-pty",
  "@napi-rs/keyring",
  "@earendil-works/pi-coding-agent",
  "@earendil-works/pi-mcp",
  "@earendil-works/pi-ai/providers/google-ai-ultra",
  "@earendil-works/pi-ai/api/google-generative-ai.lazy",
];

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

  const plugins = path.join(path.dirname(values.outfile), "plugins");

  await rm(plugins, { recursive: true, force: true });

  for (const name of bundledPlugins) await bundlePlugin(name, plugins);
}
