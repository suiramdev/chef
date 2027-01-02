import { randomUUID } from "node:crypto";

import { Option, Schema } from "effect";

import type { EngineEvent } from "../engine";
import type { InterfaceCalls } from "./chef-tools";
import type { PiAgentSession } from "./sdk";

export type PiSessionEvent = Parameters<Parameters<PiAgentSession["subscribe"]>[0]>[0];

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

export const decodeToolCallUpdate = Schema.decodeUnknownOption(ToolCallUpdate);
const decodeInterface = Schema.decodeUnknownOption(StreamedInterface);

interface StreamedCall {
  readonly admitted: boolean;
  started: boolean;
  program: string;
}

export interface InterfaceStream extends InterfaceCalls {
  readonly observe: (event: PiSessionEvent) => void;
  readonly reset: () => void;
}

// SAFETY: the cap counts per turn, the agent's reply to one prompt. A show_ui call reserves its place when it starts streaming and streams only then, so one past the cap never appears; a withdrawn call frees its place. The program only ever grows, as Pi's partial parse only appends.
export function interfaceStream(options: {
  readonly toolName: string;
  readonly limit: number;
  readonly emit: (event: EngineEvent) => void;
  readonly refusal: () => string | undefined;
}): InterfaceStream {
  const calls = new Map<string, StreamedCall>();
  let reserved = 0;

  const admit = () => {
    if (reserved >= options.limit) return false;

    reserved += 1;

    return true;
  };

  const admitted = (callId: string) => calls.get(callId)?.admitted ?? false;

  return {
    refusal: options.refusal,
    observe: (event) => {
      const update = Option.getOrUndefined(decodeToolCallUpdate(event))?.assistantMessageEvent;
      const call = update
        ? Option.getOrUndefined(decodeInterface(update.partial.content[update.contentIndex]))
        : undefined;

      if (!call || call.name !== options.toolName || options.refusal()) return;

      let state = calls.get(call.id);

      if (!state) {
        state = { admitted: admit(), started: false, program: "" };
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
    show: (callId, title, program) => {
      if (!admitted(callId) && !admit()) return false;

      options.emit({ type: "interface.shown", interfaceId: randomUUID(), callId, title, program });

      return true;
    },
    withdraw: (callId) => {
      if (!admitted(callId)) return;

      reserved -= 1;
      options.emit({ type: "interface.withdrawn", callId });
    },
    reset: () => {
      reserved = 0;
      calls.clear();
    },
  };
}
