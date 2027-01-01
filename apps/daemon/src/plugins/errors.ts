export class PluginError extends Error {
  override readonly name = "PluginError";

  constructor(
    message: string,
    options?: ErrorOptions,
    readonly code?: "plugin-unavailable",
  ) {
    super(message, options);
  }
}

export const errorMessage = (cause: unknown): string =>
  cause instanceof Error ? cause.message : String(cause);

export class PluginPackageError extends Error {
  constructor(
    message: string,
    readonly field?: "source",
  ) {
    super(message);
  }
}
