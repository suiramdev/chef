import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

import { desktop, userMessage } from "../../../shared/api";

export type ShownReaction = { emoji: string; waiting: boolean; picked: boolean };

type Change = "adding" | "removing";

const noChanges: ReadonlyMap<string, Change> = new Map();

const noReactions: ReadonlyArray<string> = [];

function without(changes: ReadonlyMap<string, Change>, emoji: string) {
  const next = new Map(changes);

  next.delete(emoji);

  return next;
}

export function useMessageReactions({
  missionId,
  threadId,
  messageId,
  taken = noReactions,
  waiting = noReactions,
}: {
  missionId: string | null;
  threadId: string;
  messageId: string | null;
  taken?: ReadonlyArray<string>;
  waiting?: ReadonlyArray<string>;
}) {
  const [changes, setChanges] = useState(noChanges);
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());

  useEffect(() => {
    setChanges((current) => {
      const open = [...current].filter(
        ([emoji, change]) =>
          (change === "adding") !== (taken.includes(emoji) || waiting.includes(emoji)),
      );

      return open.length === current.size ? current : new Map(open);
    });
  }, [taken, waiting]);

  const change = useCallback(
    async (emoji: string, kind: Change) => {
      if (messageId === null) return;
      setChanges((current) => new Map(current).set(emoji, kind));
      setPicked((current) => {
        const next = new Set(current);

        if (kind === "adding") next.add(emoji);
        else next.delete(emoji);

        return next;
      });

      const target = { missionId, threadId, messageId, emoji };

      try {
        await (kind === "adding" ? desktop.reactToMessage(target) : desktop.removeReaction(target));
      } catch (failure) {
        setChanges((current) => without(current, emoji));
        toast.error(userMessage(failure));
      }
    },
    [missionId, threadId, messageId],
  );

  const reactions = useMemo(() => {
    const recorded = [...new Set([...taken, ...waiting])];
    const adding = [...changes].flatMap(([emoji, kind]) =>
      kind === "adding" && !recorded.includes(emoji) ? [emoji] : [],
    );

    return [...recorded.filter((emoji) => changes.get(emoji) !== "removing"), ...adding].map(
      (emoji): ShownReaction => ({
        emoji,
        waiting: !taken.includes(emoji) && waiting.includes(emoji),
        picked: picked.has(emoji),
      }),
    );
  }, [taken, waiting, changes, picked]);

  const pick = useCallback(
    (emoji: string) => {
      if (changes.has(emoji)) return;
      void change(
        emoji,
        reactions.some((reaction) => reaction.emoji === emoji) ? "removing" : "adding",
      );
    },
    [change, changes, reactions],
  );

  return { reactions, pick };
}
