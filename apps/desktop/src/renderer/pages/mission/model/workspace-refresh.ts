import { desktop } from "../../../shared/api";
import { requestCache } from "../../../shared/lib/request-cache";

const freshFor = 30_000;

const refreshes = requestCache<void>();

// SAFETY: a Mission tab re-runs its effects each time it is shown, and each refresh spawns Git per workspace, so a recent or in-flight refresh is reused. Returns undefined when the last refresh is still fresh; force skips that, as the Refresh button does.
export function refreshMissionWorkspaces(
  missionId: string,
  force: boolean,
): Promise<void> | undefined {
  if (!force && refreshes.fresh(missionId, freshFor)) return undefined;

  return refreshes.read(missionId, force ? 0 : freshFor, () => desktop.refreshMission(missionId));
}

let activeMissions: ReadonlySet<string> = new Set();

// SAFETY: a finished run may have moved branches or committed, and a deleted Mission never comes back, so both drop their cached refresh; a refresh in flight keeps running and only its cache entry goes.
export function observeWorkspaceRefreshes(
  missionIds: ReadonlyArray<string>,
  active: ReadonlySet<string>,
): void {
  const known = new Set(missionIds);

  for (const missionId of activeMissions) if (!active.has(missionId)) refreshes.delete(missionId);
  for (const missionId of refreshes.keys()) if (!known.has(missionId)) refreshes.delete(missionId);

  activeMissions = active;
}

// SAFETY: the daemon may have restarted or the checkouts changed while the connection was down.
export function forgetWorkspaceRefreshes(): void {
  refreshes.clear();
}
