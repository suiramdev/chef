import { Effect, Schema } from "effect";

import type { AgentToolReply } from "../../../agents/request";

export const text = (value: string) => [{ type: "text" as const, text: value }];

const turnEnding = { endsTurn: true } as const;

export const endsTurn = Schema.is(Schema.Struct({ endsTurn: Schema.Literal(true) }));

export const toolReply = (reply: AgentToolReply) => ({
  content: text(reply.text),
  details: reply.endsTurn ? turnEnding : undefined,
  isError: reply.isError,
});

export const answer = (reply: Promise<AgentToolReply>) =>
  Effect.map(
    Effect.promise(() => reply),
    toolReply,
  );
