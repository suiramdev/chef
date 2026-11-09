import { randomBytes } from "node:crypto";
import { join } from "node:path";

import type { Mission, MissionWorkspace, Project } from "@chef/domain";

import { inspectMissionCheckout, projectBaseBranch, withWorktree } from "../missions";

// SAFETY: worktrees stay held until save resolves; if save throws, every worktree and branch created here is released.
export async function acquireWorkspaces(options: {
  mission: Mission;
  project: Project;
  repositoryIds: readonly string[];
  branch: string | null;
  baseBranches: ReadonlyMap<string, string>;
  dataDirectory: string;
  signal: AbortSignal;
  save: (workspaces: MissionWorkspace[]) => Promise<void>;
}): Promise<void> {
  const { mission, project, repositoryIds, branch, baseBranches, signal } = options;
  const prepared: MissionWorkspace[] = [...mission.workspaces];

  const acquire = async (index: number): Promise<void> => {
    signal.throwIfAborted();
    const selected = repositoryIds[index];

    if (!selected) return options.save(prepared);

    const repository = project.repositories.find((item) => item.id === selected)!;

    if (mission.mode === "checkout") {
      prepared.push({
        repositoryId: repository.id,
        ...(await inspectMissionCheckout(repository.repositoryPath, signal)),
      });

      await acquire(index + 1);
    } else {
      await withWorktree(
        repository,
        branch!,
        baseBranches.get(repository.id) ?? (await projectBaseBranch(repository, signal)),
        join(options.dataDirectory, "worktrees", mission.id),
        async (workspace) => {
          prepared.push(workspace);
          await acquire(index + 1);
        },
        signal,
      );
    }
  };

  await acquire(0);
}

export function missionBranch(summary: string): string {
  const words =
    summary
      .normalize("NFKD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .match(/[a-z0-9]+/g) ?? [];

  let slug = "";

  for (const word of words.slice(0, 6)) {
    const next = slug ? `${slug}-${word}` : word;

    if (next.length > 30) break;
    slug = next;
  }

  return `chef/${slug || "mission"}-${randomBytes(2).toString("hex")}`;
}
