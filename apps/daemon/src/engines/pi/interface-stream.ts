import { Option, Schema } from "effect";

import type { EngineEvent } from "../engine";
import type { PiAgentSession } from "./sdk";

type PiSessionEvent = Parameters<Parameters<PiAgentSession["subscribe"]>[0]>[0];

const ToolCallUpdate = Schema.Struct({
  type: Schema.Literal("message_update"),
  assistantMessageEvent: Schema.Struct({
    type: Schema.Literals(["toolcall_start", "toolcall_delta", "toolcall_end"]),
    contentIndex: Schema.Number,
    partial: Schema.Struct({ content: Schema.Array(Schema.Unknown) }),
  }),
});

// SAFETY: Pi parses streamed tool arguments as they arrive, so `arguments` is the call's JSON so far: a string field may still be growing.
const StreamedInterface = Schema.Struct({
  type: Schema.Literal("toolCall"),
  id: Schema.NonEmptyString,
  name: Schema.String,
  arguments: Schema.optional(
    Schema.Struct({
      title: Schema.optional(Schema.String),
      program: Schema.optional(Schema.String),
    }),
  ),
});

const decodeUpdate = Schema.decodeUnknownOption(ToolCallUpdate);
const decodeInterface = Schema.decodeUnknownOption(StreamedInterface);

interface StreamedCall {
  readonly admitted: boolean;
  started: boolean;
  program: string;
}

export interface InterfaceStream {
  readonly observe: (event: PiSessionEvent) => void;
  readonly admitted: (callId: string) => boolean;
  readonly reset: () => void;
}

// SAFETY: a show_ui call streams only when `admit` reserves it a place under the reply's interface cap, so a call Chef will refuse never appears; the program only ever grows, as Pi's partial parse only appends.
export function interfaceStream(options: {
  readonly toolName: string;
  readonly admit: () => boolean;
  readonly emit: (event: EngineEvent) => void;
}): InterfaceStream {
  const calls = new Map<string, StreamedCall>();

  return {
    observe: (event) => {
      const update = Option.getOrUndefined(decodeUpdate(event))?.assistantMessageEvent;
      const call = update
        ? Option.getOrUndefined(decodeInterface(update.partial.content[update.contentIndex]))
        : undefined;

      if (!call || call.name !== options.toolName) return;

      let state = calls.get(call.id);

      if (!state) {
        state = { admitted: options.admit(), started: false, program: "" };
        calls.set(call.id, state);
      }

      const program = call.arguments?.program;

      if (!state.admitted || program === undefined) return;

      if (!state.started) {
        state.started = true;
        options.emit({ type: "interface.started", callId: call.id, title: call.arguments?.title });
      }

      if (program.length > state.program.length && program.startsWith(state.program)) {
        options.emit({
          type: "interface.delta",
          callId: call.id,
          text: program.slice(state.program.length),
        });

        state.program = program;
      }
    },
    admitted: (callId) => calls.get(callId)?.admitted ?? false,
    reset: () => calls.clear(),
  };
}
