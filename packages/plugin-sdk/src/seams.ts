export type SeamFunction = (...args: ReadonlyArray<unknown>) => unknown;

export type SeamOverride = (self: unknown, args: ArrayLike<unknown>) => unknown;

export class Seam {
  fn: SeamFunction | undefined = undefined;
  on: SeamOverride | undefined = undefined;
  private passing = false;

  constructor(readonly address: string) {}

  skip(): boolean {
    const passing = this.passing;

    this.passing = false;

    return passing;
  }

  original(self: unknown, args: ArrayLike<unknown>): unknown {
    if (!this.fn) throw new Error(`${this.address} hasn't loaded yet.`);
    this.passing = true;

    try {
      return Reflect.apply(this.fn, self, args);
    } finally {
      this.passing = false;
    }
  }
}

const seams = new Map<string, Seam>();

const placed = new WeakMap<object, Seam>();

const owners = new WeakMap<object, Seam>();

export function seam(address: string, fn?: SeamFunction): Seam {
  const found = seams.get(address) ?? new Seam(address);

  seams.set(address, found);

  if (fn) {
    found.fn = fn;
    owners.set(fn, found);
  }

  return found;
}

export function wrap<Fn extends SeamFunction>(address: string, fn: Fn): Fn {
  const point = seam(address);

  function call(this: unknown, ...args: ReadonlyArray<unknown>): unknown {
    return point.on ? point.on(this, args) : Reflect.apply(fn, this, args);
  }

  point.fn = fn;
  owners.set(call, point);
  Object.defineProperties(call, {
    name: { value: address.slice(address.lastIndexOf("#") + 1), configurable: true },
    length: { value: fn.length, configurable: true },
  });

  // SAFETY: the wrapper forwards the same receiver and arguments, and returns what the function returns.
  return call as Fn;
}

export function element<Element extends { readonly props: object }>(
  point: Seam | undefined,
  rendered: Element,
): Element {
  if (!point) return rendered;

  // SAFETY: element overrides only ever return the same element with other props.
  const shown = point.on ? (point.on(undefined, [rendered]) as Element) : rendered;

  placed.set(shown.props, point);

  return shown;
}

export const seamOfElement = (props: object): Seam | undefined => placed.get(props);

export const seamOfComponent = (component: object): Seam | undefined => owners.get(component);
