import { isAbsolute } from "node:path";

import type {
  PermissionOption,
  RequestPermissionRequest,
  RequestPermissionResponse,
} from "@agentclientprotocol/sdk";
import type { ToolActivity, ToolOperation } from "@chef/domain";
import { Match, Option, Schema } from "effect";

import type {
  AgentApprovalAction,
  AgentApprovalDecision,
  AgentApprovalRequest,
} from "../../agents";
import type { EngineEvent } from "../Engine";
import { advanceTool, toolIdentityLimit } from "../ToolStates";

const ToolStatus = Schema.Literals(["pending", "in_progress", "completed", "failed"]);

const ToolCallFields = {
  toolCallId: Schema.String,
  title: Schema.optional(Schema.NullOr(Schema.String)),
  name: Schema.optional(Schema.NullOr(Schema.String)),
  kind: Schema.optional(Schema.NullOr(Schema.String)),
  status: Schema.optional(Schema.NullOr(ToolStatus)),
  rawInput: Schema.optional(Schema.Unknown),
  locations: Schema.optional(Schema.NullOr(Schema.Array(Schema.Struct({ path: Schema.String })))),
};

type ToolCallInfo = Schema.Struct<typeof ToolCallFields>["Type"];

const Chunk = <Kind extends string>(kind: Kind) =>
  Schema.Struct({
    sessionUpdate: Schema.Literal(kind),
    content: Schema.Struct({ type: Schema.String, text: Schema.optional(Schema.String) }),
  });

const ToolCall = <Kind extends string>(kind: Kind) =>
  Schema.Struct({ sessionUpdate: Schema.Literal(kind), ...ToolCallFields });

const SessionUpdate = Schema.Union([
  Chunk("agent_message_chunk"),
  Chunk("agent_thought_chunk"),
  ToolCall("tool_call"),
  ToolCall("tool_call_update"),
  Schema.Struct({
    sessionUpdate: Schema.Literal("usage_update"),
    cost: Schema.optional(
      Schema.NullOr(
        Schema.Struct({
          amount: Schema.Number.check(Schema.isFinite(), Schema.isGreaterThanOrEqualTo(0)),
          currency: Schema.String,
        }),
      ),
    ),
  }),
]);

export const SessionNotification = Schema.Struct({
  sessionId: Schema.String,
  update: SessionUpdate,
});

export type SessionNotification = typeof SessionNotification.Type;

const ActivityInput = Schema.Struct({
  command: Schema.optional(Schema.Unknown),
  path: Schema.optional(Schema.Unknown),
  file_path: Schema.optional(Schema.Unknown),
  pattern: Schema.optional(Schema.Unknown),
});

const decodeActivityInput = Schema.decodeUnknownOption(ActivityInput);
const decodeText = Schema.decodeUnknownOption(Schema.NonEmptyString);

const toolStatuses = {
  pending: "pending",
  in_progress: "running",
  completed: "completed",
  failed: "failed",
} as const satisfies Record<typeof ToolStatus.Type, ToolActivity["status"]>;

export interface AcpTurnState {
  readonly tools: ReadonlyMap<string, ToolActivity>;
  readonly kinds: ReadonlyMap<string, string>;
}

export const initialAcpTurnState: AcpTurnState = { tools: new Map(), kinds: new Map() };

export interface Mapped {
  readonly state: AcpTurnState;
  readonly events: ReadonlyArray<EngineEvent>;
}

function bounded(text: string, limit: number) {
  if (text.length <= limit) return text;

  const end = /[\uD800-\uDBFF]/.test(text.charAt(limit - 1)) ? limit - 1 : limit;

  return text.slice(0, end);
}

const text = (value: Option.Option<string>, limit: number) =>
  Option.getOrUndefined(Option.map(value, (field) => bounded(field, limit)));

function toolOperation(call: ToolCallInfo): ToolOperation | undefined {
  const input = Option.getOrUndefined(decodeActivityInput(call.rawInput));
  const operation: ToolOperation = Object.fromEntries(
    Object.entries({
      command: text(decodeText(input?.command), 1024),
      path: text(decodeText(call.locations?.[0]?.path ?? input?.path ?? input?.file_path), 1024),
      pattern: text(decodeText(input?.pattern), 512),
    }).filter(([, value]) => value !== undefined),
  );

  return Object.keys(operation).length ? operation : undefined;
}

function trackTool(state: AcpTurnState, call: ToolCallInfo): Mapped {
  const previous = state.tools.get(call.toolCallId);
  const activity = advanceTool(previous, {
    callId: call.toolCallId,
    toolName: bounded(call.name || call.title || previous?.toolName || "tool", toolIdentityLimit),
    status: call.status ? toolStatuses[call.status] : (previous?.status ?? "pending"),
    operation: toolOperation(call),
  });

  const kinds =
    call.kind && call.toolCallId.length <= toolIdentityLimit
      ? new Map(state.kinds).set(call.toolCallId, call.kind)
      : state.kinds;

  return activity
    ? {
        state: { tools: new Map(state.tools).set(activity.callId, activity), kinds },
        events: [{ type: "tool.updated", activity }],
      }
    : { state: { ...state, kinds }, events: [] };
}

const chunk = (
  state: AcpTurnState,
  type: "message.delta" | "reasoning.delta",
  content: { readonly type: string; readonly text?: string },
): Mapped => ({
  state,
  events: content.type === "text" && content.text ? [{ type, text: content.text }] : [],
});

export const mapSessionUpdate = (
  state: AcpTurnState,
  sessionId: string,
  notification: SessionNotification,
): Mapped =>
  notification.sessionId !== sessionId
    ? { state, events: [] }
    : Match.value(notification.update).pipe(
        Match.discriminatorsExhaustive("sessionUpdate")({
          agent_message_chunk: ({ content }) => chunk(state, "message.delta", content),
          agent_thought_chunk: ({ content }) => chunk(state, "reasoning.delta", content),
          tool_call: (call) => trackTool(state, call),
          tool_call_update: (call) => trackTool(state, call),
          usage_update: ({ cost }): Mapped => ({
            state,
            events:
              cost?.currency === "USD"
                ? [
                    {
                      type: "usage.reported",
                      report: {
                        complete: false,
                        costUsd: cost.amount,
                        durationMs: null,
                        apiDurationMs: null,
                        models: [],
                      },
                      sessionId,
                    },
                  ]
                : [],
          }),
        }),
      );

function approvalAction(
  kind: string | undefined,
  call: ToolCallInfo,
): AgentApprovalAction | undefined {
  const input = Option.getOrUndefined(decodeActivityInput(call.rawInput));

  if (kind === "execute") {
    const command = Option.getOrUndefined(decodeText(input?.command));

    return command === undefined ? undefined : { kind: "command", command };
  }

  if (kind !== "edit") return undefined;

  const paths = call.locations?.length
    ? call.locations.map((location) => location.path)
    : [input?.path ?? input?.file_path];

  const path = paths.length === 1 ? Option.getOrUndefined(decodeText(paths[0])) : undefined;

  // SAFETY: a remembered file-edit rule resolves the path against the workspace; a relative path would resolve against the daemon's own cwd instead.
  return path !== undefined && isAbsolute(path) ? { kind: "file-edit", path } : undefined;
}

export function approvalRequest(
  state: AcpTurnState,
  params: RequestPermissionRequest,
  signal: AbortSignal,
): Mapped & { readonly request: AgentApprovalRequest } {
  const call = params.toolCall;
  const tracked = trackTool(state, call);
  const kind = call.kind ?? tracked.state.kinds.get(call.toolCallId);

  return {
    ...tracked,
    request: {
      toolName: tracked.state.tools.get(call.toolCallId)?.toolName ?? call.title ?? "tool",
      input: JSON.stringify(call.rawInput ?? {}),
      callId: call.toolCallId,
      action: approvalAction(kind, call),
      signal,
    },
  };
}

export const cancelledPermission: RequestPermissionResponse = { outcome: { outcome: "cancelled" } };

// SAFETY: Chef remembers standing approvals itself, so it only ever selects a one-time option; an agent offering none gets a cancellation rather than a broader grant.
export function permissionResponse(
  options: ReadonlyArray<PermissionOption>,
  decision: AgentApprovalDecision,
): RequestPermissionResponse {
  if (decision.interrupt) return cancelledPermission;

  const kind = decision.decision === "allow" ? "allow_once" : "reject_once";
  const option = options.find((item) => item.kind === kind);

  return option
    ? { outcome: { outcome: "selected", optionId: option.optionId } }
    : cancelledPermission;
}
