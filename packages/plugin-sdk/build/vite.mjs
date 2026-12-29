import path from "node:path";

import { rewrite } from "./analyze.mjs";
import { addresses, analyzeFile, repository, uiModules } from "./sources.mjs";

const runtime = path.join(import.meta.dirname, "../src/seams.ts");

const catalog = "virtual:chef-seams";

const shared = "virtual:chef-shared-modules";

export function overridable() {
  return {
    name: "chef:overridable",
    enforce: "pre",

    resolveId(id) {
      return id === catalog || id === shared ? `\0${id}` : undefined;
    },

    async load(id) {
      if (id === `\0${shared}`)
        return `export const run=(url)=>import(/* @vite-ignore */url);export default {${(await uiModules())
          .map(({ name, source }) => `${JSON.stringify(name)}:()=>import(${JSON.stringify(source)})`)
          .join(",")}}`;

      if (id !== `\0${catalog}`) return undefined;

      return `export default JSON.parse(${JSON.stringify(JSON.stringify(await addresses("app")))})`;
    },

    transform(code, id) {
      const [file] = id.split("?");
      const analysis = id.includes("?raw") || !path.isAbsolute(file) ? undefined : analyzeFile(file, code);

      return analysis && file.startsWith(repository) ? rewrite(code, analysis, runtime) : undefined;
    },
  };
}
