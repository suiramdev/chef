import { Effect } from "effect";

import type { AgentToolReply } from "../../agents/request";

export const text = (value: string) => [{ type: "text" as const, text: value }];

export const toolReply = (reply: AgentToolReply) => ({
  content: text(reply.text),
  details: undefined,
  isError: reply.isError,
});

export const answer = (reply: Promise<AgentToolReply>) =>
  Effect.map(
    Effect.promise(() => reply),
    toolReply,
  );
