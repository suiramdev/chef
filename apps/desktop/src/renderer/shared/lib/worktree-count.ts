import type { Mission } from "@chef/domain";

export const worktreeCount = (missions: ReadonlyArray<Mission>) =>
  missions.reduce(
    (count, mission) => count + (mission.mode === "worktree" ? mission.workspaces.length : 0),
    0,
  );
