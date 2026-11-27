import type { Database } from "@chef/database";
import type { MissionWorkspace } from "@chef/domain";
import { Effect } from "effect";

import { RepositoryError } from "../projects/repositories";
import { attempt, runPromise } from "../shared/errors";
import { inspectMissionCheckout } from "./worktrees";

const sameWorkspaces = (
  left: ReadonlyArray<MissionWorkspace>,
  right: ReadonlyArray<MissionWorkspace>,
) =>
  left.length === right.length &&
  left.every(
    (workspace, index) =>
      workspace.repositoryId === right[index]?.repositoryId &&
      workspace.branch === right[index]?.branch &&
      workspace.workspacePath === right[index]?.workspacePath,
  );

// SAFETY: resolves true only when the stored workspaces changed, so callers publish a snapshot only then. Refreshes of one Mission run one at a time; a request that arrives while another waits its turn joins it, since that one has not inspected anything yet.
export function missionRefresher(
  store: Pick<Database, "snapshot" | "updateMission">,
  shutdown: AbortSignal,
) {
  const missionRefreshes = new Map<string, { started: boolean; done: Promise<boolean> }>();

  const inspect = (missionId: string): Promise<boolean> =>
    runPromise(
      Effect.gen(function* () {
        const latest = (yield* attempt(() => store.snapshot())).missions.find(
          (item) => item.id === missionId,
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

        if (sameWorkspaces(latest.workspaces, workspaces)) return false;

        yield* attempt(() => store.updateMission({ ...latest, workspaces }));

        return true;
      }),
    );

  const refresh = (missionId: string): Promise<boolean> => {
    const previous = missionRefreshes.get(missionId);

    if (previous && !previous.started) return previous.done;

    const operation = { started: false, done: Promise.resolve(false) };
    operation.done = (previous?.done ?? Promise.resolve(false))
      .catch(() => false)
      .then(() => {
        operation.started = true;

        return inspect(missionId);
      })
      .finally(() => {
        if (missionRefreshes.get(missionId) === operation) missionRefreshes.delete(missionId);
      });

    missionRefreshes.set(missionId, operation);

    return operation.done;
  };

  return (missionId: string): Effect.Effect<boolean, unknown> => attempt(() => refresh(missionId));
}

export type MissionRefresher = ReturnType<typeof missionRefresher>;
