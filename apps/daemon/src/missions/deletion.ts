import { join } from "node:path";

import type { Database } from "@chef/database";
import type { Snapshot } from "@chef/protocol";
import { Effect } from "effect";

import { RepositoryError } from "../projects/repositories";
import { attempt } from "../shared/errors";
import { Trash, type TrashedEntry } from "./trash";

export const busyMissionIds = (snapshot: Snapshot) =>
  new Set([
    ...snapshot.activity.map((entry) => entry.missionId),
    ...snapshot.sessions.flatMap((session) =>
      session.kind === "terminal" && session.status === "running" ? [session.missionId] : [],
    ),
  ]);

type Deleted = { missionIds: ReadonlyArray<string>; attachmentIds: ReadonlyArray<string> };

export function missionDeletion(
  store: Pick<Database, "deleteMissions">,
  dataDir: string,
  shutdown: AbortSignal,
  reportError: (action: string, cause: unknown) => void,
  closeSessions: (missionIds: ReadonlyArray<string>) => Promise<void>,
) {
  const trash = new Trash(
    ["worktrees", "conversations", "attachments"].map((folder) => join(dataDir, folder)),
    shutdown,
    (cause) => reportError("trash_cleanup_failed", cause),
  );

  trash.empty();

  const restore = (entries: ReadonlyArray<TrashedEntry>) =>
    Effect.forEach(
      entries,
      (entry) =>
        attempt(() => trash.restore(entry)).pipe(
          Effect.catch((cause) => Effect.sync(() => reportError("worktree_restore_failed", cause))),
        ),
      { discard: true },
    );

  // SAFETY: worktrees are renamed aside before the rows commit and restored if the commit keeps their Mission; the trash discards them after the reply.
  const deleteMissions = <D extends Deleted>(
    missionIds: ReadonlyArray<string>,
    commit: () => Promise<D>,
  ) =>
    Effect.gen(function* () {
      const worktrees: Array<TrashedEntry & { missionId: string }> = [];

      // SAFETY: an idle thread keeps its agent session, and its MCP server processes, open in these workspaces; they close before the workspaces move.
      yield* attempt(() => closeSessions(missionIds)).pipe(
        Effect.catch((cause) =>
          Effect.sync(() => reportError("mission_sessions_close_failed", cause)),
        ),
      );

      const deleted = yield* Effect.forEach(
        missionIds,
        (missionId) => {
          const directory = join(dataDir, "worktrees", missionId);

          return attempt(() => trash.move(directory)).pipe(
            Effect.tap((moved) =>
              Effect.sync(() => {
                if (moved) worktrees.push({ ...moved, missionId });
              }),
            ),
            Effect.mapError(
              () =>
                new RepositoryError(
                  `Couldn't remove the worktrees at ${directory}. Close programs using them, then try again.`,
                ),
            ),
          );
        },
        { concurrency: "unbounded", discard: true },
      ).pipe(
        Effect.andThen(attempt(commit)),
        Effect.tapError(() => restore(worktrees)),
      );

      const removed = new Set(deleted.missionIds);
      yield* restore(worktrees.filter((entry) => !removed.has(entry.missionId)));

      const data = yield* Effect.forEach(
        [
          ...deleted.attachmentIds.map((attachmentId) =>
            join(dataDir, "attachments", attachmentId),
          ),
          ...deleted.missionIds.map((missionId) => join(dataDir, "conversations", missionId)),
        ],
        (path) =>
          attempt(() => trash.move(path)).pipe(
            Effect.catch((cause) =>
              Effect.sync(() => {
                reportError("mission_data_trash_failed", cause);
              }),
            ),
          ),
        { concurrency: "unbounded" },
      );

      trash.release([
        ...worktrees.filter((entry) => removed.has(entry.missionId)),
        ...data.flatMap((entry) => (entry ? [entry] : [])),
      ]);

      return deleted;
    });

  const deleteIdleArchivedMissions = (
    snapshot: Snapshot,
    include: (mission: Snapshot["missions"][number]) => boolean,
  ) =>
    Effect.gen(function* () {
      const busyMissions = busyMissionIds(snapshot);
      const missionIds = snapshot.missions
        .filter(
          (mission) =>
            mission.archivedAt !== null && !busyMissions.has(mission.id) && include(mission),
        )
        .map((mission) => mission.id);

      yield* deleteMissions(missionIds, () => store.deleteMissions(missionIds, "archived"));
    });

  return { deleteMissions, deleteIdleArchivedMissions };
}

export type MissionDeletion = ReturnType<typeof missionDeletion>;
