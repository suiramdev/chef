import { desktop } from "../../../shared/api";

const freshFor = 30_000;

type Refresh = { readAt: number | null; done: Promise<void> };

const refreshes = new Map<string, Refresh>();

// SAFETY: a Mission tab re-runs its effects each time it is shown, and each refresh spawns Git per workspace; a refresh that succeeded within freshFor is reused and one in flight is joined. Returns undefined when the last refresh is still fresh; force skips that, as the Refresh button does.
export function refreshMissionWorkspaces(
  missionId: string,
  force: boolean,
): Promise<void> | undefined {
  const current = refreshes.get(missionId);

  if (current?.readAt === null) return current.done;
  if (current && !force && Date.now() - current.readAt < freshFor) return undefined;

  const refresh: Refresh = { readAt: null, done: desktop.refreshMission(missionId) };
  refreshes.set(missionId, refresh);
  refresh.done.then(
    () => {
      refresh.readAt = Date.now();
    },
    () => {
      if (refreshes.get(missionId) === refresh) refreshes.delete(missionId);
    },
  );

  return refresh.done;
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
