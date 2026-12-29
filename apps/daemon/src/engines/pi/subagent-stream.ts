import { subagentToolName } from "@chef/domain";
import { Option, Schema } from "effect";

import type { AgentSubagents } from "../../agents/request";
import { decodeToolCallUpdate, type PiSessionEvent } from "./interface-stream";
import { SubagentTask, subagentTask } from "./subagent-tool";

const StreamedSubagents = Schema.Struct({
  type: Schema.Literal("toolCall"),
  id: Schema.NonEmptyString,
  name: Schema.Literal(subagentToolName),
  arguments: Schema.optional(
    Schema.Struct({ tasks: Schema.optional(Schema.Array(Schema.Unknown)) }),
  ),
});

const AbandonedMessage = Schema.Struct({
  type: Schema.Literal("message_end"),
  message: Schema.Struct({ stopReason: Schema.Literals(["error", "aborted"]) }),
});

const decodeCall = Schema.decodeUnknownOption(StreamedSubagents);
const decodeTask = Schema.decodeUnknownOption(SubagentTask);
const isAbandoned = Schema.is(AbandonedMessage);

export function subagentStream(subagents: AgentSubagents): (event: PiSessionEvent) => void {
  let current: { readonly id: string; seen: number } | undefined;

  const release = () => {
    if (current) subagents.release(current.id);
  };

  return (event) => {
    if (event.type === "message_start" && event.message.role === "assistant") {
      release();
      current = undefined;
    } else if (isAbandoned(event)) release();
    else if (event.type === "tool_execution_end" && event.toolCallId === current?.id) release();

    const update = Option.getOrUndefined(decodeToolCallUpdate(event))?.assistantMessageEvent;
    const call = update
      ? Option.getOrUndefined(decodeCall(update.partial.content[update.contentIndex]))
      : undefined;

    if (!update || !call) return;

    current ??= { id: call.id, seen: 0 };

    if (current.id !== call.id) return;

    const tasks = call.arguments?.tasks ?? [];
    const final = update.type === "toolcall_end" ? tasks.length : tasks.length - 1;

    for (; current.seen < final; current.seen += 1) {
      const task = Option.map(decodeTask(tasks[current.seen]), subagentTask);

      if (Option.isSome(task) && task.value.readOnly)
        subagents.begin(call.id, current.seen, task.value);
    }
  };
}
