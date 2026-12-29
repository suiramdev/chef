import nodeModule from "node:module";
import { pathToFileURL } from "node:url";

const sdk = "@usechef/plugin-sdk/daemon";
const sdkUrl = "chef-plugin-sdk:daemon";
const versionKey = "chef-load";

let hooked = false;
let loads = 0;

function provideSdk(): void {
  if (hooked) return;

  if (typeof nodeModule.registerHooks !== "function")
    throw new Error(
      `Daemon parts need Node.js 22.15 or later, and Chef runs on ${process.version}.`,
    );

  nodeModule.registerHooks({
    resolve(specifier, context, nextResolve) {
      if (specifier === sdk) return { url: sdkUrl, format: "module", shortCircuit: true };

      const found = nextResolve(specifier, context);
      const version =
        context.parentURL?.startsWith("file:") &&
        /^\.{1,2}\//.test(specifier) &&
        new URL(context.parentURL).searchParams.get(versionKey);

      if (!version) return found;
      const url = new URL(found.url);

      url.searchParams.set(versionKey, version);

      return { ...found, url: url.href };
    },
    load(url, context, nextLoad) {
      return url === sdkUrl
        ? {
            format: "module",
            shortCircuit: true,
            source: "export const definePlugin = (setup) => setup;",
          }
        : nextLoad(url, context);
    },
  });

  hooked = true;
}

export async function loadModule(file: string): Promise<{ readonly default?: unknown }> {
  provideSdk();
  const url = pathToFileURL(file);

  loads += 1;
  url.searchParams.set(versionKey, String(loads));

  return import(url.href);
}
