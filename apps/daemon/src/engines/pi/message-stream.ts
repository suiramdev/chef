import { Option, Schema } from "effect";

import type { EngineEvent } from "../engine";
import { messageToolName } from "./chef-tools";
import { decodeToolCallUpdate, type PiSessionEvent } from "./interface-stream";

const StreamedMessage = Schema.Struct({
  type: Schema.Literal("toolCall"),
  id: Schema.NonEmptyString,
  name: Schema.Literal(messageToolName),
  arguments: Schema.Struct({ text: Schema.String }),
});

const decodeMessage = Schema.decodeUnknownOption(StreamedMessage);

export interface MessageStream {
  readonly observe: (event: PiSessionEvent) => void;
  readonly has: (callId: string) => boolean;
  readonly reset: () => void;
}

export function messageStream(options: {
  readonly allowed: () => boolean;
  readonly emit: (event: EngineEvent) => void;
}): MessageStream {
  const drafts = new Map<string, string>();

  return {
    observe: (event) => {
      const update = Option.getOrUndefined(decodeToolCallUpdate(event))?.assistantMessageEvent;
      const call = update
        ? Option.getOrUndefined(decodeMessage(update.partial.content[update.contentIndex]))
        : undefined;

      if (!call) return;
      const draft = drafts.get(call.id);
      const text = call.arguments.text.trim();

      if (draft === undefined && !options.allowed()) return;
      if (text.length <= (draft?.length ?? 0) || !text.startsWith(draft ?? "")) return;

      drafts.set(call.id, text);
      options.emit({
        type: "message.drafted",
        callId: call.id,
        text: text.slice(draft?.length ?? 0),
      });
    },
    has: (callId) => drafts.has(callId),
    reset: () => drafts.clear(),
  };
}
