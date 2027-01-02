import type { ThreadMessage } from "@chef/client-runtime/thread-projection";
import type { HeldMessage } from "@chef/domain";
import { useCallback, useState } from "react";

import { useSend } from "./remote";

const nonePicked: ReadonlySet<string> = new Set();

export function useReactions(
  key: string | null | undefined,
  missionId: string | null,
  threadId: string | null,
  held: ReadonlyArray<HeldMessage>,
) {
  const { send } = useSend(key);
  const [picked, setPicked] = useState(nonePicked);

  const has = useCallback(
    (message: ThreadMessage, emoji: string) =>
      message.reactions.includes(emoji) ||
      held.some(
        ({ context }) =>
          context.reaction?.messageId === message.messageId && context.reaction.emoji === emoji,
      ),
    [held],
  );

  const celebrated = useCallback(({ messageId }: ThreadMessage, emoji: string) => {
    setPicked((current) => {
      const next = new Set(current);

      next.delete(`${messageId}:${emoji}`);

      return next;
    });
  }, []);

  const react = useCallback(
    (message: ThreadMessage, emoji: string) => {
      if (threadId === null) return;
      const { messageId } = message;
      const removing = has(message, emoji);

      setPicked((current) => {
        const next = new Set(current);

        if (removing) next.delete(`${messageId}:${emoji}`);
        else next.add(`${messageId}:${emoji}`);

        return next;
      });

      void send(
        {
          type: removing ? "remove-reaction" : "react-to-message",
          missionId,
          threadId,
          messageId,
          emoji,
        },
        "thread-ack",
        { timeoutMs: 60_000 },
      ).then((reply) => {
        if (reply === null) celebrated(message, emoji);
      });
    },
    [celebrated, has, missionId, send, threadId],
  );

  return { has, react, picked, celebrated };
}
