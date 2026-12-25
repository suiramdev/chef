const fromChef = new WeakSet<object>();

const isObject = (value: unknown): value is object => typeof value === "object" && value !== null;

export const errorMessage = (cause: unknown): string =>
  cause instanceof Error ? cause.message : String(cause);

export function markChefError(cause: unknown): void {
  if (isObject(cause)) fromChef.add(cause);
}

export const isChefError = (cause: unknown): boolean => isObject(cause) && fromChef.has(cause);
