import { Effect, Match } from "effect";

import { busyMissionIds } from "../../missions/deletion";
import { RepositoryError } from "../../projects/repositories";
import { attempt } from "../../shared/errors";
import { changed, commandsOf, type CommandOf, type Handler } from "../exchange";

const types = [
  "refresh-mission",
  "prune-archived-missions",
  "delete-mission",
  "delete-archived-missions",
  "restore-archived-missions",
  "select-mission",
  "rename-mission",
  "set-mission-archived",
  "set-mission-read",
  "set-thread-read",
  "rename-thread",
  "set-mission-layout",
] as const;

export const isMissionCommand = commandsOf(types);

export const missionCommand: Handler<CommandOf<(typeof types)[number]>> = (
  { store, threads, deletion, refreshMission, readSnapshot },
  _exchange,
  command,
) =>
  Effect.gen(function* () {
    const { deleteMissions, deleteIdleArchivedMissions } = deletion;

    if (command.type === "refresh-mission") {
      yield* refreshMission(command.missionId);
    } else if (command.type === "prune-archived-missions") {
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

      const busy = new RepositoryError(
        "An agent or terminal is still running in this mission. Stop it, then delete the mission.",
      );

      if (busyMissionIds(snapshot).has(mission.id)) return yield* Effect.fail(busy);

      const deleted = yield* deleteMissions([mission.id], () =>
        store.deleteMissions([mission.id], "any"),
      );

      if (deleted.missionIds.length === 0) return yield* Effect.fail(busy);
    } else if (command.type === "delete-archived-missions") {
      const snapshot = yield* attempt(readSnapshot);
      const requested = new Set<string>(command.missionIds);

      yield* deleteIdleArchivedMissions(snapshot, (mission) => requested.has(mission.id));
    } else if (command.type === "restore-archived-missions") {
      yield* attempt(() => store.restoreArchivedMissions(command.missionIds));
    } else if (command.type === "select-mission") {
      yield* attempt(() => store.selectMission(command.missionId));
    } else if (
      command.type === "rename-mission" ||
      command.type === "set-mission-archived" ||
      command.type === "set-mission-read" ||
      command.type === "set-thread-read" ||
      command.type === "rename-thread"
    ) {
      const updated = yield* Match.value(command).pipe(
        Match.when({ type: "rename-mission" }, ({ missionId, name }) =>
          attempt(() => store.renameMission(missionId, name)),
        ),
        Match.when({ type: "set-mission-archived" }, ({ missionId, archived }) =>
          attempt(() => store.setMissionArchived(missionId, archived)),
        ),
        Match.when({ type: "set-mission-read" }, ({ missionId, read }) =>
          attempt(() => store.setMissionRead(missionId, read)),
        ),
        Match.when({ type: "set-thread-read" }, ({ missionId, threadId, read }) =>
          attempt(async () => store.setThreadRead(await threads.target(missionId, threadId), read)),
        ),
        Match.when({ type: "rename-thread" }, ({ missionId, threadId, name }) =>
          attempt(async () => store.renameThread(await threads.target(missionId, threadId), name)),
        ),
        Match.exhaustive,
      );

      if (!updated)
        return yield* Effect.fail(new RepositoryError("This Mission no longer exists."));
    } else {
      yield* attempt(() => store.setMissionLayout(command.missionId, command.layout));
    }

    return changed;
  });
