import { cp, mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

import { overridableDaemon } from "@usechef/plugin-sdk/bun";

export const externals = [
  "better-sqlite3",
  "node-pty",
  "@napi-rs/keyring",
  "@agentclientprotocol/claude-agent-acp",
  "@agentclientprotocol/codex-acp",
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
    plugins: [overridableDaemon],
  });

  const menuBar = path.join(path.dirname(values.outfile), "menu-bar");

  await mkdir(menuBar, { recursive: true });

  for (const file of ["status-item.js", "chef.svg"])
    await cp(path.join(import.meta.dirname, "../src/menu-bar", file), path.join(menuBar, file));

  const plugins = path.join(path.dirname(values.outfile), "plugins");

  await rm(plugins, { recursive: true, force: true });

  for (const name of bundledPlugins) await bundlePlugin(name, plugins);
}
