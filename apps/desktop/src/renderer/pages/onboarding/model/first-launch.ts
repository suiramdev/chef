import type { Snapshot } from "@chef/protocol";

export const isFirstLaunch = ({
  bots,
  projects,
  missions,
  threads,
}: Pick<Snapshot, "bots" | "projects" | "missions" | "threads">) =>
  bots.length + projects.length + missions.length + threads.length === 0;
