import { mkdir, writeFile } from "node:fs/promises";
import nodeModule from "node:module";
import path from "node:path";
import { pathToFileURL } from "node:url";

import { connectToChef, type PiHost, piHostKey } from "@usechef/plugin-sdk/pi";

import { PluginError } from "./errors";
import type { Plugins } from "./plugins";

const sdk = "@usechef/plugin-sdk/pi";

const source = `const { connectToChef } = globalThis[Symbol.for(${JSON.stringify(Symbol.keyFor(piHostKey))})];

export { connectToChef };
`;

type ResolveFilename = (this: unknown, request: string, ...rest: ReadonlyArray<unknown>) => string;

const inner = "_resolveFilename";

let provided: string | undefined;

function resolveSdk(): void {
  const resolve: ResolveFilename = Reflect.get(nodeModule, inner);

  const withSdk: ResolveFilename = function (request, ...rest) {
    return request === sdk && provided ? provided : resolve.call(this, request, ...rest);
  };

  Reflect.set(nodeModule, inner, withSdk);

  nodeModule.registerHooks?.({
    resolve: (specifier, context, next) =>
      specifier === sdk && provided
        ? { url: pathToFileURL(provided).href, format: "module", shortCircuit: true }
        : next(specifier, context),
  });
}

export async function connectPi(
  dataDirectory: string,
  plugins: Pick<Plugins, "call">,
): Promise<void> {
  const file = path.join(dataDirectory, "pi", "plugin-sdk.mjs");

  await mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
  await writeFile(file, source);

  const host: PiHost & { readonly connectToChef: typeof connectToChef } = {
    connectToChef,
    call: async (id, method, input) => {
      const output = await plugins
        .call({ id, method, input }, () => true)
        .catch((cause: unknown) => {
          throw cause instanceof PluginError && cause.code === "plugin-unavailable"
            ? new Error(
                `${cause.message} Don't try again: tell the user to check it in Marketplace › Plug-ins in Chef.`,
              )
            : cause;
        });

      return output ?? "null";
    },
  };

  Reflect.set(globalThis, piHostKey, host);

  if (provided === undefined) resolveSdk();
  provided = file;
}
