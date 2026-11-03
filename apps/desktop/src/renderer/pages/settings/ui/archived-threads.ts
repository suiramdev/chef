import type { Thread } from "@chef/domain";

import { useDesktopState } from "../../../shared/api";

export const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;

export function useBusyThreadIds(): ReadonlySet<Thread["id"]> {
  const { view } = useDesktopState();

  return new Set(
    view.status === "ready"
      ? [
          ...view.snapshot.activity.map((entry) => entry.threadId),
          ...view.snapshot.sessions.flatMap((session) =>
            session.kind === "terminal" && session.status === "running" ? [session.threadId] : [],
          ),
        ]
      : [],
  );
}
