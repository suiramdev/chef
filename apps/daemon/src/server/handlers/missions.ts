import type { Snapshot } from "@chef/protocol";
import { Effect, Match } from "effect";

import { archiveMission } from "../../missions/archive";
import { busyMissionIds } from "../../missions/deletion";
import { RepositoryError } from "../../projects/repositories";
import { attempt } from "../../shared/errors";
import { changed, commandsOf, sent, type CommandOf, type Handler } from "../exchange";
import { reportError } from "../report-error";

const types = [
  "refresh-mission",
  "prune-archived-missions",
  "delete-mission",
  "delete-archived-missions",
  "restore-archived-missions",
  "select-mission",
  "rename-mission",
  "set-mission-archived",
  "hand-off-mission",
  "set-mission-watch-pull-requests",
  "set-mission-read",
  "set-thread-read",
] as const;

export const isMissionCommand = commandsOf(types);

export const missionCommand: Handler<CommandOf<(typeof types)[number]>> = (
  services,
  { id, send },
  command,
) => {
  const {
    store,
    threads,
    terminals,
    deletion,
    refreshMission,
    readSnapshot,
    snapshotChanged,
    pullRequestWatcher,
  } = services;

  return Effect.gen(function* () {
    const { deleteMissions, deleteIdleArchivedMissions } = deletion;

    const stopMission = (snapshot: Snapshot, missionId: string) =>
      Effect.promise(() =>
        Promise.allSettled([
          ...snapshot.activity
            .filter((entry) => entry.missionId === missionId)
            .map((entry) => threads.cancel(entry.threadId)),
          ...snapshot.sessions
            .filter(
              (session) =>
                session.missionId === missionId &&
                session.kind === "terminal" &&
                session.status === "running",
            )
            .map((session) => terminals.terminate(session.id)),
        ]),
      );

    if (command.type === "refresh-mission") {
      if (yield* refreshMission(command.missionId)) yield* attempt(snapshotChanged);
      send({ id, type: "ack" });

      return sent;
    }

    // SAFETY: the last destination is read only when the app starts, so selecting a Mission publishes nothing.
    if (command.type === "select-mission") {
      yield* attempt(() => store.selectMission(command.missionId));
      send({ id, type: "ack" });

      return sent;
    }

    // SAFETY: the reply only confirms the write; the read state reaches clients in a snapshot published afterwards, and only when it changed. A failed snapshot read is logged, not returned, since the mark itself was saved.
    if (command.type === "set-mission-read" || command.type === "set-thread-read") {
      const marked = yield* attempt(async () =>
        command.type === "set-mission-read"
          ? store.setMissionRead(command.missionId, command.read)
          : store.setThreadRead(
              await threads.target(command.missionId, command.threadId),
              command.read,
            ),
      );

      if (marked === "missing")
        return yield* Effect.fail(new RepositoryError("This Mission no longer exists."));

      send({ id, type: "ack" });

      if (marked === "changed")
        void snapshotChanged().catch((cause: unknown) =>
          reportError("read_mark_publish_failed", cause),
        );

      return sent;
    }

    if (command.type === "prune-archived-missions") {
      const snapshot = yield* attempt(readSnapshot);
      const cutoff = new Date(Date.now() - command.olderThanHours * 60 * 60_000).toISOString();

      yield* deleteIdleArchivedMissions(
        snapshot,
        (mission) => mission.archivedAt !== null && mission.archivedAt <= cutoff,
      );
    } else if (command.type === "delete-mission") {
      const snapshot = yield* attempt(readSnapshot);
      const mission = snapshot.missions.find((item) => item.id === command.missionId);

      if (!mission)
        return yield* Effect.fail(new RepositoryError("This mission no longer exists."));

      let current = snapshot;

      for (let round = 0; round < 5 && busyMissionIds(current).has(mission.id); round++) {
        yield* stopMission(current, mission.id);
        current = yield* attempt(readSnapshot);
      }

      const deleted = yield* deleteMissions([mission.id], () =>
        store.deleteMissions([mission.id], "any"),
      );

      if (deleted.missionIds.length === 0)
        return yield* Effect.fail(new RepositoryError("This mission no longer exists."));
    } else if (command.type === "delete-archived-missions") {
      const snapshot = yield* attempt(readSnapshot);
      const requested = new Set<string>(command.missionIds);

      yield* deleteIdleArchivedMissions(snapshot, (mission) => requested.has(mission.id));
    } else if (command.type === "restore-archived-missions") {
      yield* attempt(() => store.restoreArchivedMissions(command.missionIds));
      pullRequestWatcher.poke();
    } else if (command.type === "hand-off-mission") {
      yield* attempt(() => threads.handOff(command));
    } else {
      const updated = yield* Match.value(command).pipe(
        Match.when({ type: "rename-mission" }, ({ missionId, name }) =>
          attempt(() => store.renameMission(missionId, name)),
        ),
        Match.when({ type: "set-mission-archived", archived: true }, ({ missionId }) =>
          attempt(() => archiveMission(services, missionId)).pipe(Effect.as(true)),
        ),
        Match.when({ type: "set-mission-archived" }, ({ missionId, archived }) =>
          attempt(() => store.setMissionArchived(missionId, archived)).pipe(
            Effect.tap(() => Effect.sync(() => pullRequestWatcher.poke())),
          ),
        ),
        Match.when({ type: "set-mission-watch-pull-requests" }, ({ missionId, watch }) =>
          attempt(() => store.setMissionWatchPullRequests(missionId, watch)).pipe(
            Effect.tap(() => Effect.sync(() => pullRequestWatcher.poke())),
          ),
        ),
        Match.exhaustive,
      );

      if (!updated)
        return yield* Effect.fail(new RepositoryError("This Mission no longer exists."));
    }

    return changed;
  });
};
