import { readFile } from "node:fs/promises";
import path from "node:path";

import { rewrite } from "./analyze.mjs";
import { analyzeFile, repository, sources } from "./sources.mjs";

const runtime = path.join(import.meta.dirname, "../src/seams.ts");

const catalog = "virtual:chef-seams";

const shared = "virtual:chef-shared-modules";

async function sharedModules() {
  const manifest = await readFile(path.join(repository, "packages/ui/package.json"), "utf8");

  return Object.keys(JSON.parse(manifest).exports)
    .filter((entry) => !entry.endsWith(".css"))
    .map((entry) => `@chef/ui${entry.slice(1)}`);
}

export function overridable() {
  return {
    name: "chef:overridable",
    enforce: "pre",

    resolveId(id) {
      return id === catalog || id === shared ? `\0${id}` : undefined;
    },

    async load(id) {
      if (id === `\0${shared}`)
        return `export const run=(url)=>import(/* @vite-ignore */url);export default {${(await sharedModules())
          .map((name) => `${JSON.stringify(name)}:()=>import(${JSON.stringify(name)})`)
          .join(",")}}`;

      if (id !== `\0${catalog}`) return undefined;

      const seams = Object.fromEntries(
        (await sources()).flatMap((file) =>
          file.seams.map(({ address, fingerprint }) => [address, fingerprint]),
        ),
      );

      return `export default JSON.parse(${JSON.stringify(JSON.stringify(seams))})`;
    },

    transform(code, id) {
      const [file] = id.split("?");
      const analysis = id.includes("?raw") || !path.isAbsolute(file) ? undefined : analyzeFile(file, code);

      return analysis && file.startsWith(repository) ? rewrite(code, analysis, runtime) : undefined;
    },
  };
}
