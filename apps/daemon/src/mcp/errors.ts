import type { ErrorCode, RequestField } from "@chef/protocol";

export class McpServerError extends Error {
  constructor(
    message: string,
    readonly field?: RequestField,
    readonly code?: ErrorCode,
  ) {
    super(message);
  }
}

export const statusLimit = 1024;

export const describe = (cause: unknown) =>
  (cause instanceof Error ? cause.message : String(cause)).slice(0, statusLimit);
