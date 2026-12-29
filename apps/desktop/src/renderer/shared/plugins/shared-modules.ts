import * as sdk from "@usechef/plugin-sdk/app";
import * as React from "react";
import * as ReactDOM from "react-dom";
import * as jsxDevRuntime from "react/jsx-dev-runtime";
import * as jsxRuntime from "react/jsx-runtime";

import { ownAttribute } from "./styles";

const registry = Symbol.for("chef.shared-modules");

const provided = new Map<string, object>();

const mapped = new Set<string>();

Object.defineProperty(globalThis, registry, { value: provided });

const always = new Map<string, object>([
  ["react", React],
  ["react-dom", ReactDOM],
  ["react/jsx-runtime", jsxRuntime],
  ["react/jsx-dev-runtime", jsxDevRuntime],
  ["@usechef/plugin-sdk/app", sdk],
]);

type CreateElement = (type: unknown, props: unknown, ...rest: ReadonlyArray<unknown>) => unknown;

const owning =
  (pluginId: string, create: CreateElement): CreateElement =>
  (type, props, ...rest) => {
    const given = typeof props === "object" && props !== null ? props : {};
    const own = typeof type === "string" || ("className" in given && given.className);

    return create(type, own ? { ...given, [ownAttribute]: pluginId } : props, ...rest);
  };

const elementMakers = new Set(["createElement", "jsx", "jsxs", "jsxDEV"]);

const ownModules = (pluginId: string): ReadonlyMap<string, object> =>
  new Map(
    ["react", "react/jsx-runtime", "react/jsx-dev-runtime"].map((name) => {
      const exports = Object.fromEntries(
        Object.entries(always.get(name)!).map(([key, value]) => [
          key,
          elementMakers.has(key) ? owning(pluginId, value) : value,
        ]),
      );

      return [name, { ...exports, default: exports }];
    }),
  );

const imported = /(?:\bfrom|\bimport)\s*\(?\s*["']([^"'\s]+)["']/g;

const importedNames = (code: string): ReadonlySet<string> =>
  new Set([...code.matchAll(imported)].flatMap(([, name]) => name ?? []));

function share(name: string, exports: object): string {
  provided.set(name, exports);

  return `data:text/javascript;charset=utf-8,${encodeURIComponent(moduleSource(name, exports))}`;
}

function moduleSource(name: string, exports: object): string {
  const names = Object.keys(exports).filter(
    (key) => key !== "default" && /^[A-Za-z_$][\w$]*$/.test(key),
  );

  return [
    `const shared = globalThis[Symbol.for("chef.shared-modules")].get(${JSON.stringify(name)});`,
    `export default "default" in shared ? shared.default : shared;`,
    ...names.map((key, index) => `const v${index} = shared.${key};`),
    `export { ${names.map((key, index) => `v${index} as ${key}`).join(", ")} };`,
  ].join("\n");
}

export async function shareModules(code: string, pluginId: string): Promise<void> {
  const { default: optional } = await import("virtual:chef-shared-modules");
  const names = [...new Set([...always.keys(), ...importedNames(code)])].filter(
    (name) => !mapped.has(name) && (always.has(name) || name in optional),
  );

  const imports = Object.fromEntries(
    await Promise.all(
      names.map(async (name) => {
        const exports = always.get(name) ?? (await optional[name]!());

        return [name, share(name, exports)];
      }),
    ),
  );

  const known = mapped.has(`${pluginId}:react`);
  const own = known
    ? {}
    : Object.fromEntries(
        [...ownModules(pluginId)].map(([name, exports]) => [
          name,
          share(`${pluginId}:${name}`, exports),
        ]),
      );

  if (names.length === 0 && known) return;
  const script = document.createElement("script");

  script.type = "importmap";
  script.textContent = JSON.stringify({
    imports,
    scopes: { [`chef-plugin://${pluginId}/`]: own },
  });

  document.head.append(script);

  mapped.add(`${pluginId}:react`);

  for (const name of names) mapped.add(name);
}

export function unavailableModules(code: string): ReadonlyArray<string> {
  return [...importedNames(code)].filter(
    (name) => !mapped.has(name) && !/^(?:\.{0,2}\/|[a-z-]+:)/.test(name),
  );
}
