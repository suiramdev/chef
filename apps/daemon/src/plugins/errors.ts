export class PluginError extends Error {
  override readonly name = "PluginError";
}

export const errorMessage = (cause: unknown): string =>
  cause instanceof Error ? cause.message : String(cause);
