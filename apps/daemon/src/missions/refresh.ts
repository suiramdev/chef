import type { Database } from "@chef/database";
import type { MissionWorkspace } from "@chef/domain";
import { Effect, Semaphore } from "effect";

import { RepositoryError } from "../projects/repositories";
import { attempt } from "../shared/errors";
import { inspectMissionCheckout } from "./worktrees";

export function missionRefresher(
  store: Pick<Database, "snapshot" | "updateMission">,
  shutdown: AbortSignal,
) {
  const missionRefreshes = new Map<string, { semaphore: Semaphore.Semaphore; pending: number }>();

  return (missionId: string): Effect.Effect<void, unknown> =>
    Effect.gen(function* () {
      const mission = (yield* attempt(() => store.snapshot())).missions.find(
        (item) => item.id === missionId,
      );

      if (!mission)
        return yield* Effect.fail(new RepositoryError("This Mission no longer exists."));

      let refresh = missionRefreshes.get(mission.id);

      if (!refresh) {
        refresh = { semaphore: Semaphore.makeUnsafe(1), pending: 0 };
        missionRefreshes.set(mission.id, refresh);
      }

      refresh.pending += 1;
      const operation = refresh;
      yield* operation.semaphore
        .withPermits(1)(
          Effect.gen(function* () {
            const latest = (yield* attempt(() => store.snapshot())).missions.find(
              (item) => item.id === mission.id,
            );

            if (!latest)
              return yield* Effect.fail(new RepositoryError("This Mission no longer exists."));

            const workspaces: MissionWorkspace[] = [];

            for (const workspace of latest.workspaces) {
              const checkout = yield* attempt(() =>
                inspectMissionCheckout(workspace.workspacePath, shutdown),
              );

              if (checkout.workspacePath !== workspace.workspacePath)
                return yield* Effect.fail(
                  new RepositoryError(
                    "This Mission checkout has moved. Restore its original path, then refresh.",
                  ),
                );

              workspaces.push({ repositoryId: workspace.repositoryId, ...checkout });
            }

            yield* attempt(() => store.updateMission({ ...latest, workspaces }));
          }),
        )
        .pipe(
          Effect.ensuring(
            Effect.sync(() => {
              operation.pending -= 1;

              if (operation.pending === 0 && missionRefreshes.get(mission.id) === operation)
                missionRefreshes.delete(mission.id);
            }),
          ),
        );
    });
}

export type MissionRefresher = ReturnType<typeof missionRefresher>;
