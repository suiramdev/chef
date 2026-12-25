import type { ChefApp } from "@chef/plugin-sdk/app";
import { seam, type SeamFunction } from "@chef/plugin-sdk/seams";
import { cloneElement, createElement, type ReactElement, type ReactNode } from "react";

import { OriginalBoundary, OverrideBoundary } from "./OverrideBoundary";
import { isChefError, markChefError } from "./plugin-errors";
import { intercept } from "./press";

type Next = (self: unknown, args: ReadonlyArray<unknown>) => unknown;

type Layer = (next: Next, address: string) => Next;

type ElementChange = (element: ReactElement<object>) => ReactElement<object>;

export type OverrideStatus = "on" | "missing" | "changed";

export type Override = {
  readonly address: string;
  readonly status: OverrideStatus;
};

type Registered =
  | { readonly target: string; readonly kind: "function"; readonly layer: Layer }
  | { readonly target: string; readonly kind: "element"; readonly layer: ElementChange };

type OnFailure = (address: string, cause: unknown) => void;

export class Registrations {
  private readonly registered: Registered[] = [];
  private readonly reported = new Set<string>();

  constructor(private readonly onFailure: OnFailure) {}

  get all(): ReadonlyArray<Registered> {
    return this.registered;
  }

  private fail(address: string, cause: unknown): void {
    this.onFailure(address, cause);
  }

  private failOnce(address: string, cause: unknown): void {
    if (this.reported.has(address)) return;
    this.reported.add(address);
    this.fail(address, cause);
  }

  readonly api: Pick<ChefApp, "component" | "element" | "press" | "function"> = {
    component: (target, override) => {
      const layer: Layer = (next, address) => {
        const Next = (props: object) =>
          createElement(OriginalBoundary, null, createElement(NextComponent, props));

        // SAFETY: a component's function returns what React can render.
        const NextComponent = (props: object) => next(undefined, [props]) as ReactElement;

        return (_self, [props]) => {
          // SAFETY: React always calls a component with its props object.
          const given = props as object;

          const overriding: ReactNode = Reflect.apply(createElement, undefined, [
            override,
            { Original: Next, props: given },
          ]);

          return createElement(OverrideBoundary, {
            fallback: createElement(Next, given),
            onFailure: (cause) => this.failOnce(address, cause),
            children: overriding,
          });
        };
      };

      this.registered.push({ target, kind: "function", layer });
    },

    function: (target, override) => {
      const layer: Layer = (next, address) => (self, args) => {
        const report = (cause: unknown) => {
          if (!isChefError(cause)) this.fail(address, cause);
        };

        try {
          const result: unknown = Reflect.apply(override, undefined, [
            (...passed: ReadonlyArray<unknown>) => next(self, passed),
            ...args,
          ]);

          if (result instanceof Promise) result.catch(report);

          return result;
        } catch (cause) {
          report(cause);

          throw cause;
        }
      };

      this.registered.push({ target, kind: "function", layer });
    },

    element: (target, change) => {
      const layer: ElementChange = (rendered) => {
        try {
          // SAFETY: the author states the props of the element behind the address.
          return cloneElement(rendered, change(rendered.props as Parameters<typeof change>[0]));
        } catch (cause) {
          this.failOnce(target, cause);

          return rendered;
        }
      };

      this.registered.push({ target, kind: "element", layer });
    },

    press: (target, handler) => {
      const layer: ElementChange = (rendered) => {
        // SAFETY: a click handler is the only prop press reads, and React calls it with whatever the element passes.
        const { onClick } = rendered.props as { onClick?: SeamFunction };

        const press = { onClick: intercept(onClick, handler, (cause) => this.fail(target, cause)) };

        return cloneElement(rendered, press);
      };

      this.registered.push({ target, kind: "element", layer });
    },
  };
}

const original =
  (address: string): Next =>
  (self, args) => {
    try {
      const result = seam(address).original(self, args);

      if (result instanceof Promise) result.catch(markChefError);

      return result;
    } catch (cause) {
      markChefError(cause);

      throw cause;
    }
  };

let overridden: ReadonlyArray<string> = [];

export function applyOverrides(
  plugins: ReadonlyArray<Registrations>,
  catalog: Readonly<Record<string, string>>,
): ReadonlyArray<ReadonlyArray<Override>> {
  for (const address of overridden) seam(address).on = undefined;

  const functions = new Map<string, Layer[]>();
  const elements = new Map<string, ElementChange[]>();

  const results = plugins.map((plugin) =>
    plugin.all.map((registered): Override => {
      const { target, kind } = registered;
      const [address = target, fingerprint] = target.split("@");
      const current = Object.hasOwn(catalog, address) ? catalog[address] : undefined;
      const isElement = address.includes("/", address.indexOf("#"));

      if (current === undefined || isElement !== (kind === "element"))
        return { address, status: "missing" };

      const ambiguous = /~\d+$/.test(address) || Object.hasOwn(catalog, `${address}~2`);

      if (fingerprint === undefined ? ambiguous : fingerprint !== current)
        return { address, status: "changed" };

      if (registered.kind === "function")
        functions.set(address, [...(functions.get(address) ?? []), registered.layer]);
      else elements.set(address, [...(elements.get(address) ?? []), registered.layer]);

      return { address, status: "on" };
    }),
  );

  for (const [address, layers] of functions) {
    const run = layers.reduceRight<Next>((next, layer) => layer(next, address), original(address));

    seam(address).on = (self, args) => run(self, Array.from(args));
  }

  for (const [address, layers] of elements)
    seam(address).on = (_self, args) => {
      // SAFETY: an element's seam always passes the element itself.
      const rendered = args[0] as ReactElement<object>;

      return layers.reduceRight((shown, change) => change(shown), rendered);
    };

  overridden = [...functions.keys(), ...elements.keys()];

  return results;
}
