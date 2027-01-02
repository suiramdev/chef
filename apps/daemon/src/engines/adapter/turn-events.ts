import type { SessionUpdate, ToolCallContent } from "@agentclientprotocol/sdk/unstable";
import { type ContextUsage, toolPayloadLimit, type ToolActivity } from "@chef/domain";
import { Option, Predicate, Schema } from "effect";

import type { Redactor } from "../../shared/redaction";
import type { EngineEvent } from "../engine";
import { advanceTool, type ToolUpdate } from "../tool-states";
import {
  chefToolOf,
  clipped,
  type DescribedCall,
  describeCall,
  operationOf,
  toolKindOf,
} from "./tool-calls";
import { messageToolName } from "./tools/chef-tools";

const ClaudeMeta = Schema.Struct({
  claudeCode: Schema.optional(
    Schema.Struct({
      toolName: Schema.optional(Schema.String),
      parentToolUseId: Schema.optional(Schema.NullOr(Schema.String)),
    }),
  ),
});

const decodeMeta = Schema.decodeUnknownOption(ClaudeMeta);

const McpInput = Schema.Struct({
  server: Schema.String,
  tool: Schema.String,
  arguments: Schema.optional(Schema.Json),
});

const decodeJson = Schema.decodeUnknownOption(Schema.Json);

const decodeMcpInput = Schema.decodeUnknownOption(McpInput);

const hookReport = /^(?:Pre|Post)ToolUse hook blocked the tool/;
const wrappedCommand = /^\/\S*\/(?:ba|z)?sh -l?c (?:'([^']*)'|"([^"\\$`]*)")$/;

const kindNames: Readonly<Record<string, string>> = {
  execute: "Bash",
  edit: "Edit",
  read: "Read",
  search: "Grep",
  fetch: "WebFetch",
};

const contentText = (content: ReadonlyArray<ToolCallContent> | null | undefined): string =>
  (content ?? [])
    .flatMap((item) => {
      if (item.type === "content" && item.content.type === "text") return [item.content.text];
      if (item.type === "diff") return [item.path];

      return [];
    })
    .join("\n");

const serialized = (value: Schema.Json): string =>
  Predicate.isString(value) ? value : (JSON.stringify(value, null, 2) ?? "");

function unwrapped(call: DescribedCall): DescribedCall {
  const [, single, double] = wrappedCommand.exec(call.command ?? "") ?? [];
  const command = single ?? double;

  return command === undefined ? call : { ...call, command };
}

type ToolUpdates = Extract<
  SessionUpdate,
  { readonly sessionUpdate: "tool_call" | "tool_call_update" }
>;

export class TurnEvents {
  private readonly tools = new Map<string, ToolActivity>();
  private readonly names = new Map<string, string>();
  private readonly originals = new Map<string, string>();
  private textEmitted = false;
  private messageId: string | undefined;
  cursor: string | undefined;
  context: ContextUsage | undefined;
  cost: number | undefined;
  active = false;
  interrupted = false;
  progressed = false;

  constructor(
    private readonly cwd: string,
    private readonly redactor: () => Redactor | undefined,
    private readonly compacting: (active: boolean) => void = () => undefined,
  ) {}

  begin(): void {
    this.tools.clear();
    this.names.clear();
    this.originals.clear();
    this.textEmitted = false;
    this.messageId = undefined;
    this.cursor = undefined;
    this.active = true;
    this.interrupted = false;
    this.progressed = false;
  }

  rewrote(callId: string, command: string): void {
    this.originals.set(callId, command);
  }

  map(update: SessionUpdate): EngineEvent[] {
    if (update.sessionUpdate === "compaction_update" && update.status)
      this.compacting(update.status === "in_progress");

    if (update.sessionUpdate === "usage_update" && update.used > 0 && update.size > 0)
      this.context = { usedTokens: update.used, contextWindow: update.size };

    if (update.sessionUpdate === "usage_update" && update.cost?.currency === "USD")
      this.cost = update.cost.amount;

    if (!this.active) return [];

    if (update.sessionUpdate === "agent_message_chunk") {
      if (update.content.type !== "text" || !update.content.text) return [];

      if (hookReport.test(update.content.text)) return [];

      const separate = this.textEmitted && update.messageId !== this.messageId;

      this.messageId = update.messageId ?? undefined;
      this.textEmitted = true;

      return [
        ...(separate ? [{ type: "message.delta" as const, text: "\n\n" }] : []),
        { type: "message.delta", text: this.hidden(update.content.text) },
      ];
    }

    if (update.sessionUpdate === "agent_thought_chunk") {
      return update.content.type === "text" && update.content.text
        ? [{ type: "reasoning.delta", text: this.hidden(update.content.text) }]
        : [];
    }

    if (update.sessionUpdate === "tool_call" || update.sessionUpdate === "tool_call_update")
      return this.tool(update);

    if (update.sessionUpdate === "notice") {
      if (hookReport.test(update.title)) return [];

      return [
        {
          type: "notice",
          level:
            update.severity === "error" || update.severity === "warning" ? update.severity : "info",
          text: clipped([update.title, update.description].filter(Boolean).join(" "), 2048),
        },
      ];
    }

    if (update.sessionUpdate === "usage_update") {
      return [
        {
          type: "context.measured",
          usage:
            update.used > 0 && update.size > 0
              ? { usedTokens: update.used, contextWindow: update.size }
              : null,
        },
      ];
    }

    if (update.sessionUpdate === "cursor_update" && update.capabilities?.fork)
      this.cursor = update.cursorId;

    return [];
  }

  private status(reported: ToolUpdates["status"], known: boolean): ToolActivity["status"] {
    if (reported === "completed" || reported === "failed") return reported;

    return known ? "running" : "pending";
  }

  private hidden(text: string): string {
    return this.redactor()?.text(text) ?? text;
  }

  private tool(update: ToolUpdates): EngineEvent[] {
    this.progressed = true;

    const mcp = Option.getOrUndefined(decodeMcpInput(update.rawInput));
    const reported =
      Option.getOrUndefined(decodeMeta(update._meta))?.claudeCode?.toolName ??
      update.name ??
      (mcp ? `mcp__${mcp.server}__${mcp.tool}` : undefined) ??
      (update.kind ? kindNames[update.kind] : undefined);

    const native = this.names.get(update.toolCallId) ?? reported ?? update.title ?? "Tool";

    if (reported !== undefined) this.names.set(update.toolCallId, native);

    if (chefToolOf(native) === messageToolName) return [];

    const original = this.originals.get(update.toolCallId);
    const input =
      original !== undefined
        ? { command: original }
        : mcp
          ? (mcp.arguments ?? {})
          : Option.getOrUndefined(decodeJson(update.rawInput));

    const call = unwrapped(describeCall(native, input, this.cwd));
    const finished = update.status === "completed" || update.status === "failed";

    if (finished && update.status === "failed" && this.interrupted) return [];

    const known = input !== undefined && input !== null && serialized(input) !== "{}";
    const output =
      contentText(update.content) ||
      (finished ? serialized(Option.getOrElse(decodeJson(update.rawOutput), () => "")) : "");

    const change: ToolUpdate = {
      callId: update.toolCallId,
      toolName: call.name,
      status: this.status(update.status, known),
      ...(known
        ? {
            operation: operationOf(call),
            input: clipped(this.hidden(serialized(input)), toolPayloadLimit),
          }
        : undefined),
      ...(finished ? { output: clipped(this.hidden(output), toolPayloadLimit) } : undefined),
    };

    const activity = advanceTool(this.tools.get(change.callId), change);

    if (!activity) return [];

    this.tools.set(activity.callId, activity);

    return [{ type: "tool.updated", activity, kind: toolKindOf(activity.toolName) }];
  }
}
