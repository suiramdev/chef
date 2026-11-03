import type { Thread } from "@chef/domain";

export const worktreeCount = (threads: ReadonlyArray<Thread>) =>
  threads.reduce(
    (count, thread) => count + (thread.mode === "worktree" ? thread.workspaces.length : 0),
    0,
  );
