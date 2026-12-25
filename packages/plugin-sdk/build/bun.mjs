import { readFile } from "node:fs/promises";
import path from "node:path";

import { rewrite } from "./analyze.mjs";
import { addresses, analyzeFile, repository } from "./sources.mjs";

const runtime = path.join(import.meta.dirname, "../src/seams.ts");

const catalog = path.join(repository, "apps/daemon/src/plugins/addresses.ts");

export const overridableDaemon = {
  name: "chef:overridable-daemon",

  setup(build) {
    build.onLoad({ filter: /[\\/]apps[\\/]daemon[\\/]src[\\/].*\.ts$/ }, async ({ path: file }) => {
      if (file === catalog)
        return {
          loader: "ts",
          contents: `export const addresses=JSON.parse(${JSON.stringify(JSON.stringify(await addresses("daemon")))});`,
        };

      const code = await readFile(file, "utf8");
      const analysis = analyzeFile(file, code);

      return {
        loader: "ts",
        contents: (analysis && rewrite(code, analysis, runtime)?.code) ?? code,
      };
    });
  },
};
