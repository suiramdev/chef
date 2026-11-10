import { realpath, rm, rmdir } from "node:fs/promises";
import { join, sep } from "node:path";

import type { Database } from "@chef/database";
import type { Snapshot } from "@chef/protocol";
import { Effect, Option } from "effect";

import { attempt, noneOnErrorCode } from "../shared/errors";
import { removeMissionWorktree } from "./worktrees";

export const busyMissionIds = (snapshot: Snapshot) =>
  new Set([
    ...snapshot.activity.map((entry) => entry.missionId),
    ...snapshot.sessions.flatMap((session) =>
      session.kind === "terminal" && session.status === "running" ? [session.missionId] : [],
    ),
  ]);

export function missionDeletion(
  store: Pick<Database, "deleteMissions">,
  dataDir: string,
  shutdown: AbortSignal,
) {
  const removeMissionWorktrees = (missions: ReadonlyArray<Snapshot["missions"][number]>) =>
    Effect.gen(function* () {
      const worktreesRoot = yield* attempt(() => realpath(join(dataDir, "worktrees"))).pipe(
        noneOnErrorCode("ENOENT"),
      );

      if (Option.isSome(worktreesRoot))
        for (const mission of missions)
          for (const workspace of mission.mode === "worktree" ? mission.workspaces : [])
            if (workspace.workspacePath.startsWith(worktreesRoot.value + sep))
              yield* attempt(() => removeMissionWorktree(workspace.workspacePath, shutdown));
    });

  const removeMissionData = (deleted: {
    missionIds: ReadonlyArray<string>;
    attachmentIds: ReadonlyArray<string>;
  }) =>
    Effect.gen(function* () {
      yield* Effect.forEach(
        [
          ...deleted.attachmentIds.map((attachmentId) =>
            join(dataDir, "attachments", attachmentId),
          ),
          ...deleted.missionIds.map((missionId) => join(dataDir, "conversations", missionId)),
        ],
        (directory) =>
          Effect.ignore(attempt(() => rm(directory, { recursive: true, force: true }))),
        { discard: true },
      );

      yield* Effect.forEach(
        deleted.missionIds,
        (missionId) => Effect.ignore(attempt(() => rmdir(join(dataDir, "worktrees", missionId)))),
        { discard: true },
      );
    });

  const deleteIdleArchivedMissions = (
    snapshot: Snapshot,
    include: (mission: Snapshot["missions"][number]) => boolean,
  ) =>
    Effect.gen(function* () {
      const busyMissions = busyMissionIds(snapshot);
      const missions = snapshot.missions.filter(
        (mission) =>
          mission.archivedAt !== null && !busyMissions.has(mission.id) && include(mission),
      );

      yield* removeMissionWorktrees(missions);
      yield* removeMissionData(
        yield* attempt(() =>
          store.deleteMissions(
            missions.map((mission) => mission.id),
            "archived",
          ),
        ),
      );
    });

  return { removeMissionWorktrees, removeMissionData, deleteIdleArchivedMissions };
}

export type MissionDeletion = ReturnType<typeof missionDeletion>;
