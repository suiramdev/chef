import path from "node:path";
import { parseArgs } from "node:util";

import { overridableDaemon } from "@chef/plugin-sdk/bun";

export const externals = [
  "better-sqlite3",
  "node-pty",
  "@napi-rs/keyring",
  "@earendil-works/pi-coding-agent",
  "@earendil-works/pi-mcp",
  "@earendil-works/pi-ai/providers/google-ai-ultra",
  "@earendil-works/pi-ai/api/google-generative-ai.lazy",
];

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
}
