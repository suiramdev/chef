import type { MouseEvent } from "react";

type PressHandler = (next: () => void, event: MouseEvent<HTMLElement>) => void | Promise<void>;

type Press = (...args: ReadonlyArray<unknown>) => unknown;

const passed = new WeakMap<Event, ReadonlySet<PressHandler>>();

const isPress = (value: unknown): value is MouseEvent<HTMLElement> =>
  typeof value === "object" &&
  value !== null &&
  "nativeEvent" in value &&
  value.nativeEvent instanceof Event;

const preventBuiltIn = (event: object) => {
  if ("preventBaseUIHandler" in event && typeof event.preventBaseUIHandler === "function")
    event.preventBaseUIHandler();
};

export function intercept(
  original: Press | undefined,
  handler: PressHandler,
  onFailure: (cause: unknown) => void,
): Press {
  return (...args) => {
    const [event] = args;

    if (!isPress(event)) {
      run(handler, () => original?.(...args), event, onFailure);

      return undefined;
    }

    const { nativeEvent, currentTarget } = event;
    const already = passed.get(nativeEvent) ?? new Set();

    if (already.has(handler)) return original?.(...args);

    event.preventDefault();
    event.stopPropagation();
    preventBuiltIn(event);

    let continued = false;

    const next = () => {
      if (continued) return;
      continued = true;

      if (!currentTarget.isConnected) {
        original?.(...args);

        return;
      }

      const init = nativeEvent instanceof globalThis.MouseEvent ? nativeEvent : undefined;
      const again = new globalThis.MouseEvent("click", {
        bubbles: true,
        cancelable: true,
        composed: true,
        view: window,
        detail: init?.detail ?? 1,
        clientX: init?.clientX ?? 0,
        clientY: init?.clientY ?? 0,
        ctrlKey: init?.ctrlKey ?? false,
        metaKey: init?.metaKey ?? false,
        shiftKey: init?.shiftKey ?? false,
        altKey: init?.altKey ?? false,
      });

      passed.set(again, new Set([...already, handler]));
      currentTarget.dispatchEvent(again);
    };

    run(handler, next, event, onFailure);

    return undefined;
  };
}

function run(
  handler: PressHandler,
  next: () => void,
  event: unknown,
  onFailure: (cause: unknown) => void,
): void {
  try {
    // SAFETY: a button that calls its handler without a click event has none to pass on; the plug-in still gets next.
    const result = handler(next, event as MouseEvent<HTMLElement>);

    if (result instanceof Promise) result.catch(onFailure);
  } catch (cause) {
    onFailure(cause);
  }
}
