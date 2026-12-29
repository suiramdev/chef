import {
  type ContextUsage,
  type RunUsage,
  type ToolActivity,
  type ToolOperation,
  toolPayloadLimit,
} from "@chef/domain";
import { Data, Option, Schema } from "effect";

import { EngineConnectionLost, type EngineEvent, type ToolKind } from "../engine";
import { advanceTool, type ToolUpdate } from "../tool-states";
import { messageToolName } from "./chef-tools";
import { isConnectionFailure } from "./connection-failure";

export const PiRecord = Schema.StructWithRest(Schema.Struct({ type: Schema.String }), [
  Schema.Record(Schema.String, Schema.Unknown),
]);

export type PiRecord = typeof PiRecord.Type;

const Message = Schema.Struct({
  role: Schema.String,
  provider: Schema.optional(Schema.String),
  model: Schema.optional(Schema.String),
  stopReason: Schema.optional(Schema.String),
  errorMessage: Schema.optional(Schema.String),
  usage: Schema.optional(Schema.Unknown),
});

const InputUsage = Schema.Struct({
  input: Schema.Finite,
  cacheRead: Schema.Finite,
  cacheWrite: Schema.Finite,
});

const MessageBoundary = Schema.Struct({ message: Message });

const MessageUpdate = Schema.Struct({
  assistantMessageEvent: Schema.Union([
    Schema.Struct({
      type: Schema.Literals(["text_delta", "thinking_delta"]),
      delta: Schema.String,
    }),
    Schema.Struct({
      type: Schema.Literal("toolcall_start"),
      contentIndex: Schema.Number,
      partial: Schema.Struct({ content: Schema.Array(Schema.Unknown) }),
    }),
    Schema.Struct({ type: Schema.Literal("toolcall_end"), toolCall: Schema.Unknown }),
  ]),
});

const StreamedToolCall = Schema.Struct({
  type: Schema.Literal("toolCall"),
  id: Schema.String,
  name: Schema.String,
});

const decodeStreamedToolCall = Schema.decodeUnknownOption(StreamedToolCall);

const ToolExecutionStart = Schema.Struct({
  toolCallId: Schema.String,
  toolName: Schema.String,
  args: Schema.optional(Schema.Unknown),
});

const ToolExecutionEnd = Schema.Struct({
  toolCallId: Schema.String,
  toolName: Schema.String,
  isError: Schema.Boolean,
  result: Schema.optional(Schema.Unknown),
});

const ToolResultContent = Schema.Struct({
  content: Schema.Array(Schema.Unknown),
});

type ToolResult = typeof ToolResultContent.Type;

const ToolArguments = Schema.Record(Schema.String, Schema.Unknown);

type ToolArguments = typeof ToolArguments.Type;

const TextContent = Schema.Struct({ type: Schema.Literal("text"), text: Schema.String });

const AgentSettled = Schema.Struct({ aborted: Schema.Boolean });

const CompactionEnd = Schema.Struct({
  type: Schema.Literal("compaction_end"),
  result: Schema.Struct({ summary: Schema.String }),
});

const RetryStart = Schema.Struct({
  attempt: Schema.Number,
  maxAttempts: Schema.Number,
  errorMessage: Schema.String,
});

const RetryEnd = Schema.Struct({
  success: Schema.Boolean,
  finalError: Schema.optional(Schema.String),
});

export const PiToolArguments = Schema.Struct({
  command: Schema.optional(Schema.String),
  path: Schema.optional(Schema.String),
  pattern: Schema.optional(Schema.String),
});

export type PiToolArguments = typeof PiToolArguments.Type;

export const PiSessionStats = Schema.Struct({
  sessionId: Schema.String,
  tokens: Schema.Struct({
    input: Schema.Number,
    output: Schema.Number,
    cacheRead: Schema.Number,
    cacheWrite: Schema.Number,
  }),
  cost: Schema.Number,
});

export type PiSessionStats = typeof PiSessionStats.Type;

const decode = {
  boundary: Schema.decodeUnknownOption(MessageBoundary),
  update: Schema.decodeUnknownOption(MessageUpdate),
  toolStart: Schema.decodeUnknownOption(ToolExecutionStart),
  toolEnd: Schema.decodeUnknownOption(ToolExecutionEnd),
  settled: Schema.decodeUnknownOption(AgentSettled),
  compacted: Schema.decodeUnknownOption(CompactionEnd),
  inputUsage: Schema.decodeUnknownOption(InputUsage),
  retryStart: Schema.decodeUnknownOption(RetryStart),
  retryEnd: Schema.decodeUnknownOption(RetryEnd),
  toolArguments: Schema.decodeUnknownOption(PiToolArguments),
  toolResult: Schema.decodeUnknownOption(ToolResultContent),
  toolInput: Schema.decodeUnknownOption(ToolArguments),
  textContent: Schema.decodeUnknownOption(TextContent),
};

const noticeLimit = 2048;

const toolKinds: Readonly<Record<string, ToolKind>> = {
  bash: "execute",
  powershell: "execute",
  read: "read",
  ls: "read",
  edit: "edit",
  write: "edit",
  grep: "search",
  find: "search",
  antigravity_command: "execute",
  antigravity_read: "read",
  antigravity_edit: "edit",
  antigravity_search: "search",
};

const commandTools: ReadonlySet<string> = new Set(["bash", "powershell", "antigravity_command"]);

const pathTools: ReadonlySet<string> = new Set([
  "read",
  "edit",
  "write",
  "ls",
  "grep",
  "find",
  "antigravity_read",
  "antigravity_edit",
  "antigravity_search",
]);

const patternTools: ReadonlySet<string> = new Set(["grep", "find", "antigravity_search"]);

function clip(text: string, limit: number): string {
  let end = Math.min(text.length, limit);

  // SAFETY: never split a surrogate pair at the bound.
  if (end < text.length && /[\uD800-\uDBFF]/.test(text.charAt(end - 1))) end--;

  return text.slice(0, end);
}

export const piToolKind = (toolName: string): ToolKind =>
  Object.hasOwn(toolKinds, toolName) ? toolKinds[toolName]! : "other";

export function piToolOperation(toolName: string, input: PiToolArguments): ToolOperation {
  const operation: { command?: string; path?: string; pattern?: string } = {};

  if (commandTools.has(toolName) && input.command !== undefined)
    operation.command = clip(input.command, 1024);

  if (pathTools.has(toolName) && input.path !== undefined) operation.path = clip(input.path, 1024);

  if (patternTools.has(toolName) && input.pattern !== undefined)
    operation.pattern = clip(input.pattern, 512);

  return operation;
}

export const piToolInput = (args: ToolArguments): string =>
  clip(JSON.stringify(args, null, 2), toolPayloadLimit);

export function piToolOutput({ content }: ToolResult): string {
  const text = content
    .flatMap((part) =>
      Option.match(decode.textContent(part), {
        onNone: () => [],
        onSome: ({ text }) => [text],
      }),
    )
    .join("\n");

  return clip(text, toolPayloadLimit);
}

export type PiTurnOutcome = Data.TaggedEnum<{
  Completed: {};
  Interrupted: {};
  Failed: { readonly error: Error };
}>;

export const PiTurnOutcome = Data.taggedEnum<PiTurnOutcome>();

export interface PiTurnState {
  readonly active: boolean;
  readonly tools: ReadonlyMap<string, ToolActivity>;
  readonly textEmitted: boolean;
  readonly separateText: boolean;
  readonly stop: Option.Option<{ readonly reason: string; readonly error?: string }>;
  readonly retryFailure: Option.Option<string>;
  readonly model: Option.Option<string>;
  readonly interrupted: boolean;
}

export interface PiMapped {
  readonly state: PiTurnState;
  readonly events: ReadonlyArray<EngineEvent>;
  readonly outcome: Option.Option<PiTurnOutcome>;
}

export const idlePiState: PiTurnState = {
  active: false,
  tools: new Map(),
  textEmitted: false,
  separateText: false,
  stop: Option.none(),
  retryFailure: Option.none(),
  model: Option.none(),
  interrupted: false,
};

export const beginPiTurn = (state: PiTurnState): PiTurnState => ({
  ...idlePiState,
  model: state.model,
  active: true,
});

export const endPiTurn = (state: PiTurnState): PiTurnState => ({ ...state, active: false });

// SAFETY: aborting a turn kills its running tools, and Pi reports each as an errored result; a stopped tool has no result of its own, so those errors are dropped and the tool stays unresolved for the stopped Run.
export const interruptPiTurn = (state: PiTurnState): PiTurnState => ({
  ...state,
  interrupted: true,
});

class Step {
  readonly events: EngineEvent[] = [];
  outcome: Option.Option<PiTurnOutcome> = Option.none();

  constructor(public state: PiTurnState) {}

  update(change: Partial<PiTurnState>) {
    this.state = { ...this.state, ...change };
  }

  notice(level: "info" | "warning" | "error", text: string) {
    if (this.state.active)
      this.events.push({ type: "notice", level, text: clip(text, noticeLimit) });
  }

  tool(update: ToolUpdate) {
    if (update.toolName === messageToolName) return;
    const activity = advanceTool(this.state.tools.get(update.callId), update);

    if (!activity) return;
    this.update({ tools: new Map(this.state.tools).set(activity.callId, activity) });
    this.events.push({ type: "tool.updated", activity, kind: piToolKind(activity.toolName) });
  }

  text(text: string) {
    if (!text) return;
    if (this.state.separateText) this.events.push({ type: "message.delta", text: "\n\n" });

    this.update({ textEmitted: true, separateText: false });
    this.events.push({ type: "message.delta", text });
  }

  settle(aborted: boolean) {
    const stop = Option.getOrUndefined(this.state.stop);
    const failure =
      stop?.reason === "error"
        ? Option.some(stop.error || "Pi could not complete this turn.")
        : this.state.retryFailure;

    this.outcome = Option.some(
      aborted || stop?.reason === "aborted"
        ? PiTurnOutcome.Interrupted()
        : Option.match(failure, {
            onNone: () => PiTurnOutcome.Completed(),
            onSome: (message) =>
              PiTurnOutcome.Failed({
                error: isConnectionFailure(message)
                  ? new EngineConnectionLost({ message })
                  : new Error(message),
              }),
          }),
    );

    this.update({ active: false });
  }
}

const assistantMessage = (record: PiRecord) =>
  Option.filter(
    Option.map(decode.boundary(record), ({ message }) => message),
    (message) => message.role === "assistant",
  );

const handlers: Readonly<Record<string, (step: Step, record: PiRecord) => void>> = {
  message_start: (step, record) => {
    if (Option.isSome(assistantMessage(record)))
      step.update({ separateText: step.state.textEmitted });
  },
  message_update: (step, record) => {
    const update = Option.getOrUndefined(decode.update(record))?.assistantMessageEvent;

    if (update?.type === "text_delta") step.text(update.delta);
    else if (update?.type === "thinking_delta" && update.delta)
      step.events.push({ type: "reasoning.delta", text: update.delta });
    else if (update?.type === "toolcall_start" || update?.type === "toolcall_end") {
      // SAFETY: a provider may name the call only once it ends; pending is dropped for a call already seen, so both points can announce it.
      const call = Option.getOrUndefined(
        decodeStreamedToolCall(
          update.type === "toolcall_start"
            ? update.partial.content[update.contentIndex]
            : update.toolCall,
        ),
      );

      if (call) step.tool({ callId: call.id, toolName: call.name, status: "pending" });
    }
  },
  message_end: (step, record) => {
    const message = Option.getOrUndefined(assistantMessage(record));

    if (!message?.stopReason) return;

    step.update({
      stop: Option.some({ reason: message.stopReason, error: message.errorMessage }),
      model:
        message.provider && message.model
          ? Option.some(`${message.provider}/${message.model}`)
          : step.state.model,
    });
  },
  tool_execution_start: (step, record) => {
    const tool = Option.getOrUndefined(decode.toolStart(record));

    if (!tool) return;

    step.tool({
      callId: tool.toolCallId,
      toolName: tool.toolName,
      status: "running",
      operation: Option.match(decode.toolArguments(tool.args), {
        onNone: () => ({}),
        onSome: (input) => piToolOperation(tool.toolName, input),
      }),
      input: Option.getOrUndefined(Option.map(decode.toolInput(tool.args), piToolInput)),
    });
  },
  tool_execution_end: (step, record) => {
    const tool = Option.getOrUndefined(decode.toolEnd(record));

    if (tool && !(tool.isError && step.state.interrupted))
      step.tool({
        callId: tool.toolCallId,
        toolName: tool.toolName,
        status: tool.isError ? "failed" : "completed",
        output: Option.match(decode.toolResult(tool.result), {
          onNone: () => "",
          onSome: piToolOutput,
        }),
      });
  },
  auto_retry_start: (step, record) => {
    const retry = Option.getOrUndefined(decode.retryStart(record));

    if (retry)
      step.notice(
        "info",
        `Pi is retrying after a provider error (attempt ${retry.attempt} of ${retry.maxAttempts}): ${retry.errorMessage}`,
      );
  },
  auto_retry_end: (step, record) => {
    const retry = Option.getOrUndefined(decode.retryEnd(record));

    if (retry && !retry.success)
      step.update({ retryFailure: Option.some(retry.finalError ?? "Pi gave up retrying.") });
  },
  agent_settled: (step, record) => {
    const settled = Option.getOrUndefined(decode.settled(record));

    if (settled) step.settle(settled.aborted);
  },
};

export function mapPiRecord(state: PiTurnState, record: PiRecord): PiMapped {
  const step = new Step(state);

  if (state.active && Object.hasOwn(handlers, record.type)) handlers[record.type]!(step, record);

  return { state: step.state, events: step.events, outcome: step.outcome };
}

export function piContextUsage(
  record: PiRecord,
  windowOf: (provider: string, model: string) => number | undefined,
): { readonly usage: ContextUsage | null } | undefined {
  if (Option.isSome(decode.compacted(record))) return { usage: null };
  if (record.type !== "message_end") return undefined;

  const message = Option.getOrUndefined(assistantMessage(record));

  const sent = Option.getOrUndefined(decode.inputUsage(message?.usage));

  if (!sent || !message?.provider || !message.model) return undefined;

  const usedTokens = sent.input + sent.cacheRead + sent.cacheWrite;

  if (usedTokens <= 0) return undefined;

  const contextWindow = windowOf(message.provider, message.model) ?? 0;
  const known = Number.isFinite(contextWindow) && contextWindow > 0;

  return { usage: known ? { usedTokens, contextWindow } : null };
}

const amount = (value: number) => (Number.isFinite(value) && value >= 0 ? value : null);

export function piUsage(
  stats: PiSessionStats,
  context: { readonly model: string; readonly complete: boolean; readonly durationMs: number },
): EngineEvent {
  const report: RunUsage = {
    complete: context.complete,
    costUsd: amount(stats.cost),
    durationMs: amount(context.durationMs),
    apiDurationMs: null,
    models: [
      {
        model: context.model,
        costUsd: amount(stats.cost),
        inputTokens: amount(stats.tokens.input),
        outputTokens: amount(stats.tokens.output),
        cacheReadTokens: amount(stats.tokens.cacheRead),
        cacheWriteTokens: amount(stats.tokens.cacheWrite),
      },
    ],
  };

  return { type: "usage.reported", report, sessionId: stats.sessionId, cumulative: true };
}
