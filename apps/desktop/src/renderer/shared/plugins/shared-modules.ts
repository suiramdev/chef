import * as sdk from "@chef/plugin-sdk/app";
import * as React from "react";
import * as ReactDOM from "react-dom";
import * as jsxDevRuntime from "react/jsx-dev-runtime";
import * as jsxRuntime from "react/jsx-runtime";

const registry = Symbol.for("chef.shared-modules");

const provided = new Map<string, object>();

const mapped = new Set<string>();

Object.defineProperty(globalThis, registry, { value: provided });

const always = new Map<string, object>([
  ["react", React],
  ["react-dom", ReactDOM],
  ["react/jsx-runtime", jsxRuntime],
  ["react/jsx-dev-runtime", jsxDevRuntime],
  ["@chef/plugin-sdk/app", sdk],
]);

const imported = /(?:\bfrom|\bimport)\s*\(?\s*["']([^"'\s]+)["']/g;

const importedNames = (code: string): ReadonlySet<string> =>
  new Set([...code.matchAll(imported)].flatMap(([, name]) => name ?? []));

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

export async function shareModules(code: string): Promise<void> {
  const { default: optional } = await import("virtual:chef-shared-modules");
  const names = [...new Set([...always.keys(), ...importedNames(code)])].filter(
    (name) => !mapped.has(name) && (always.has(name) || name in optional),
  );

  const imports = Object.fromEntries(
    await Promise.all(
      names.map(async (name) => {
        const exports = always.get(name) ?? (await optional[name]!());

        provided.set(name, exports);

        const source = moduleSource(name, exports);

        return [name, `data:text/javascript;charset=utf-8,${encodeURIComponent(source)}`];
      }),
    ),
  );

  if (names.length === 0) return;
  const script = document.createElement("script");

  script.type = "importmap";
  script.textContent = JSON.stringify({ imports });
  document.head.append(script);

  for (const name of names) mapped.add(name);
}

export function unavailableModules(code: string): ReadonlyArray<string> {
  return [...importedNames(code)].filter(
    (name) => !mapped.has(name) && !/^(?:\.{0,2}\/|[a-z-]+:)/.test(name),
  );
}
