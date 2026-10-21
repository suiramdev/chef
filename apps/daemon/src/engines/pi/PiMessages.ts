import type { RunUsage, ToolActivity, ToolOperation } from "@chef/domain";
import { Data, Option, Schema } from "effect";

import type { EngineEvent, ToolKind } from "../Engine";
import { advanceTool, type ToolUpdate } from "../ToolStates";

export const PiRecord = Schema.StructWithRest(Schema.Struct({ type: Schema.String }), [
  Schema.Record(Schema.String, Schema.Unknown),
]);

export type PiRecord = typeof PiRecord.Type;

export interface PiReply {
  readonly type: "extension_ui_response";
  readonly id: string;
  readonly cancelled: true;
}

const Message = Schema.Struct({
  role: Schema.String,
  provider: Schema.optional(Schema.String),
  model: Schema.optional(Schema.String),
  stopReason: Schema.optional(Schema.String),
  errorMessage: Schema.optional(Schema.String),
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
      id: Schema.String,
      toolName: Schema.String,
    }),
  ]),
});

const ToolExecutionStart = Schema.Struct({
  toolCallId: Schema.String,
  toolName: Schema.String,
  args: Schema.optional(Schema.Unknown),
});

const ToolExecutionEnd = Schema.Struct({
  toolCallId: Schema.String,
  toolName: Schema.String,
  isError: Schema.Boolean,
});

const AgentSettled = Schema.Struct({ aborted: Schema.Boolean });

const RetryStart = Schema.Struct({
  attempt: Schema.Number,
  maxAttempts: Schema.Number,
  errorMessage: Schema.String,
});

const RetryEnd = Schema.Struct({
  success: Schema.Boolean,
  finalError: Schema.optional(Schema.String),
});

const ExtensionError = Schema.Struct({ error: Schema.optional(Schema.String) });

const ExtensionUiRequest = Schema.Struct({
  id: Schema.String,
  method: Schema.String,
  title: Schema.optional(Schema.String),
  message: Schema.optional(Schema.String),
  notifyType: Schema.optional(Schema.Literals(["info", "warning", "error"])),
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
  retryStart: Schema.decodeUnknownOption(RetryStart),
  retryEnd: Schema.decodeUnknownOption(RetryEnd),
  extensionError: Schema.decodeUnknownOption(ExtensionError),
  extensionUi: Schema.decodeUnknownOption(ExtensionUiRequest),
  toolArguments: Schema.decodeUnknownOption(PiToolArguments),
};

const dialogMethods: ReadonlySet<string> = new Set(["select", "confirm", "input", "editor"]);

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
};

const commandTools: ReadonlySet<string> = new Set(["bash", "powershell"]);
const pathTools: ReadonlySet<string> = new Set(["read", "edit", "write", "ls", "grep", "find"]);
const patternTools: ReadonlySet<string> = new Set(["grep", "find"]);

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
}

export interface PiMapped {
  readonly state: PiTurnState;
  readonly events: ReadonlyArray<EngineEvent>;
  readonly replies: ReadonlyArray<PiReply>;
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
};

export const beginPiTurn = (state: PiTurnState): PiTurnState => ({
  ...idlePiState,
  model: state.model,
  active: true,
});

export const endPiTurn = (state: PiTurnState): PiTurnState => ({ ...state, active: false });

class Step {
  readonly events: EngineEvent[] = [];
  readonly replies: PiReply[] = [];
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
            onSome: (message) => PiTurnOutcome.Failed({ error: new Error(message) }),
          }),
    );

    this.update({ active: false });
  }

  extensionUi(record: PiRecord) {
    const request = Option.getOrUndefined(decode.extensionUi(record));

    if (!request) return;

    if (dialogMethods.has(request.method)) {
      // SAFETY: Chef shows no Pi dialog (RFC 0002 §5.11); an unanswered dialog would block the extension, so it is cancelled at once. Fire-and-forget methods expect no answer, so only notify surfaces.
      this.replies.push({ type: "extension_ui_response", id: request.id, cancelled: true });
      this.notice(
        "warning",
        `A Pi extension asked "${request.title ?? request.method}". Chef cancelled it because Pi runs in auto mode without dialogs.`,
      );
    } else if (request.method === "notify" && request.message)
      this.notice(request.notifyType ?? "info", request.message);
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
    else if (update?.type === "toolcall_start")
      step.tool({ callId: update.id, toolName: update.toolName, status: "pending" });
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
    });
  },
  tool_execution_end: (step, record) => {
    const tool = Option.getOrUndefined(decode.toolEnd(record));

    if (tool)
      step.tool({
        callId: tool.toolCallId,
        toolName: tool.toolName,
        status: tool.isError ? "failed" : "completed",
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
  extension_error: (step, record) => {
    const failure = Option.getOrUndefined(decode.extensionError(record));

    if (failure)
      step.notice("warning", `A Pi extension failed: ${failure.error ?? "unknown error"}`);
  },
  agent_settled: (step, record) => {
    const settled = Option.getOrUndefined(decode.settled(record));

    if (settled) step.settle(settled.aborted);
  },
};

export function mapPiRecord(state: PiTurnState, record: PiRecord): PiMapped {
  const step = new Step(state);

  if (record.type === "extension_ui_request") step.extensionUi(record);
  else if (state.active && Object.hasOwn(handlers, record.type))
    handlers[record.type]!(step, record);

  return { state: step.state, events: step.events, replies: step.replies, outcome: step.outcome };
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
