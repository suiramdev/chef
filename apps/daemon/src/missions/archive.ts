import { runOperation } from "../plugins/operations";
import { RepositoryError } from "../projects/repositories";
import type { Services } from "../server/services";

export async function archiveMission(
  {
    store,
    snapshotChanged,
    pullRequestWatcher,
  }: Pick<Services, "store" | "snapshotChanged" | "pullRequestWatcher">,
  requestedId: string,
): Promise<void> {
  let archived = false;

  try {
    await runOperation(
      "mission.archive",
      { missionId: requestedId },
      async ({ missionId }) => {
        if (!(await store.setMissionArchived(missionId, true)))
          throw new RepositoryError("This Mission no longer exists.");

        archived = true;
        pullRequestWatcher.poke();
      },
      () => undefined,
    );
  } catch (cause) {
    if (archived) await snapshotChanged();

    throw cause;
  }
}
