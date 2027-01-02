import type { Schema } from "effect";

export type JsonInput =
  | string
  | number
  | boolean
  | null
  | undefined
  | readonly JsonInput[]
  | { readonly [key: string]: JsonInput };

export interface ToolContent {
  readonly type: "text";
  readonly text: string;
}

export interface ToolResult {
  readonly content: ReadonlyArray<ToolContent>;
  readonly details?: unknown;
  readonly isError?: boolean | undefined;
}

export interface ToolContext {
  readonly abort: () => void;
}

export interface ChefTool {
  readonly name: string;
  readonly label: string;
  readonly description: string;
  readonly promptSnippet?: string;
  readonly parameters: { readonly [key: string]: JsonInput };
  readonly approved?: boolean;
  readonly execute: (
    callId: string,
    params: Schema.Json,
    signal: AbortSignal,
    context: ToolContext,
  ) => Promise<ToolResult>;
}
