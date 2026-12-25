import { expect, test } from "bun:test";

import { transform } from "esbuild";
import { createElement, isValidElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { analyze, rewrite } from "../build/analyze.mjs";
import { addresses } from "../build/sources.mjs";
import * as seams from "../src/seams";

declare const kitchenExports: {
  readonly menu: { dish(name: string): string; side(): string };
  readonly table: () => ReactNode;
  readonly total: (prices: ReadonlyArray<number>) => number;
  readonly Stove: new () => { warm(by: number): number };
};

async function load(code: string, base: string) {
  const output = rewrite(code, analyze(code, base), "seams");
  const { code: script } = await transform(output?.code ?? code, {
    loader: "tsx",
    format: "cjs",
    jsx: "automatic",
  });

  // SAFETY: each test only reads what the kitchen module exports.
  const module = { exports: {} as typeof kitchenExports };

  new Function("module", "exports", "require", script)(module, module.exports, (name: string) =>
    name === "seams" ? seams : require(name),
  );

  return module.exports;
}

const kitchen = `
import { memo } from "react";
const menu = { dish: (name: string) => "Dish: " + name, side() { return this.dish("rice"); } };
export function Order({ table }: { table: number }) {
  return <button onClick={() => menu.dish("soup")}>Send {table}</button>;
}
const Plate = memo(function Plate({ children }: { children?: React.ReactNode }) { return <p>{children}</p>; });
export const total = (prices: number[]) => prices.reduce((sum, price) => sum + price, 0);
export class Stove { heat = 1; warm(by: number) { return this.heat + by; } }
export async function* smoke() { yield 1; }
export const table = () => <Plate>{[1, 2].map((n) => <Order key={n} table={n} />)}</Plate>;
export { menu };
`;

test("code works the same with override points", async () => {
  const { menu, table, total, Stove } = await load(kitchen, "same:kitchen");

  expect(menu.side()).toBe("Dish: rice");
  expect(total([1, 2, 3])).toBe(6);
  expect(total.name).toBe("total");
  expect(new Stove().warm(2)).toBe(3);
  expect(renderToStaticMarkup(table())).toBe(
    "<p><button>Send 1</button><button>Send 2</button></p>",
  );
});

test("an override reaches private components, functions, methods and buttons, and can call the original", async () => {
  const { menu, table, total, Stove } = await load(kitchen, "over:kitchen");
  const original = (address: string, ...args: unknown[]) =>
    seams.seam(address).original(undefined, args);

  seams.seam("over:kitchen#Plate").on = (_self, args) => {
    const plate = original("over:kitchen#Plate", args[0]);

    return createElement("section", null, isValidElement(plate) ? plate : null);
  };

  seams.seam("over:kitchen#total").on = (_self, args) =>
    Number(original("over:kitchen#total", ...Array.from(args))) * 2;

  seams.seam("over:kitchen#menu.dish").on = () => "Closed";
  seams.seam("over:kitchen#Stove.warm").on = (self, args) =>
    Number(seams.seam("over:kitchen#Stove.warm").original(self, args)) + 10;

  seams.seam("over:kitchen#Order/button[Send]").on = (_self, args) =>
    isValidElement(args[0]) ? createElement("a", { href: "#" }, "Taken") : args[0];

  expect(total([1, 2])).toBe(6);
  expect(menu.side()).toBe("Closed");
  expect(new Stove().warm(2)).toBe(13);
  expect(renderToStaticMarkup(table())).toBe(
    '<section><p><a href="#">Taken</a><a href="#">Taken</a></p></section>',
  );
});

test("what can't be overridden is reported, and shared labels get their own address", () => {
  const { seams: found, gaps } = analyze(kitchen, "report:kitchen");

  expect(gaps.map(({ reason }) => reason)).toEqual(["smoke is a generator"]);

  const twins = analyze(
    "export function Pair() { return <><button>Go</button><button>Go</button></>; }",
    "twin",
  ).seams.filter(({ kind }) => kind === "element");

  expect(twins.map(({ address }) => address)).toEqual([
    "twin#Pair/button[Go]",
    "twin#Pair/button[Go]~2",
  ]);

  expect(twins[0]!.fingerprint).not.toBe(twins[1]!.fingerprint);
  expect(new Set(found.map(({ address }) => address)).size).toBe(found.length);
});

test("a fingerprint changes with a function's parameters, not with its body", () => {
  const fingerprint = (code: string) => analyze(code, "print").seams[0]!.fingerprint;

  expect(fingerprint("export function cook(dish: string) { return dish; }")).toBe(
    fingerprint("export function cook(dish: string) { return dish + dish; }"),
  );

  expect(fingerprint("export function cook(dish: string) {}")).not.toBe(
    fingerprint("export function cook(dish: string, table: number) {}"),
  );
});

test("each part has its own addresses, and the daemon's recovery core has none", async () => {
  const [app, daemon] = await Promise.all([addresses("app"), addresses("daemon")]);
  const daemonAddresses = Object.keys(daemon);

  expect(daemon).toHaveProperty(["daemon:threads/thread-manager#ThreadManager.start"]);
  expect(Object.keys(app).filter((address) => address.startsWith("daemon:"))).toEqual([]);
  expect(daemonAddresses.every((address) => address.startsWith("daemon:"))).toBe(true);

  for (const core of ["server/request", "server/router", "remote/", "plugins/", "shared/secrets"])
    expect(daemonAddresses.filter((address) => address.startsWith(`daemon:${core}`))).toEqual([]);
});
