import { type Seam, seamOfComponent, seamOfElement } from "@usechef/plugin-sdk/seams";

export type InterfacePart = {
  readonly address: string;
  readonly kind: "component" | "element";
};

type Fiber = {
  readonly type: unknown;
  readonly memoizedProps: unknown;
  readonly return: Fiber | null;
};

const isObject = (value: unknown): value is object =>
  (typeof value === "object" && value !== null) || typeof value === "function";

function fiberOf(node: Element): Fiber | null {
  const key = Object.keys(node).find((name) => name.startsWith("__reactFiber$"));

  // SAFETY: React keeps the fiber that drew a DOM node under this key. Only its type, props and parent are read, and an address that isn't found is left out.
  return key ? (Reflect.get(node, key) as Fiber) : null;
}

function componentSeam(type: unknown): Seam | undefined {
  if (!isObject(type)) return undefined;

  return (
    seamOfComponent(type) ??
    ("type" in type ? componentSeam(type.type) : undefined) ??
    ("render" in type ? componentSeam(type.render) : undefined)
  );
}

export function partsAt(node: Element): ReadonlyArray<InterfacePart> {
  const parts = new Map<string, InterfacePart>();

  for (let fiber = fiberOf(node); fiber; fiber = fiber.return) {
    const element = isObject(fiber.memoizedProps) ? seamOfElement(fiber.memoizedProps) : undefined;
    const component = componentSeam(fiber.type);

    if (component && !parts.has(component.address))
      parts.set(component.address, { address: component.address, kind: "component" });

    if (element && !parts.has(element.address))
      parts.set(element.address, { address: element.address, kind: "element" });
  }

  return [...parts.values()];
}

export async function pinned(address: string): Promise<string> {
  const { default: catalog } = await import("virtual:chef-seams");
  const fingerprint = catalog[address];

  return fingerprint === undefined ? address : `${address}@${fingerprint}`;
}

export function overrideStarter({ kind }: InterfacePart, target: string): string {
  const address = JSON.stringify(target);

  return kind === "component"
    ? `chef.component(${address}, ({ Original, props }) => <Original {...props} />);`
    : `chef.press(${address}, (next) => {\n  next();\n});`;
}
