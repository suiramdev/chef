import { join } from "node:path";

import { defaultMissionName, type MissionWorkspace, type Project } from "@chef/domain";

import type { ResolvedAgentAccount } from "../agents/accounts";
import { freeMissionBranch, projectBaseBranch, type BranchChoice } from "../missions/branches";
import { inspectMissionCheckout, withWorktree } from "../missions/worktrees";
import { ThreadError } from "./errors";
import type { LiveRun, RunHost } from "./live-run";
import { missionBranch, titleAndBranch, type BranchName } from "./title-branch";

export interface WorkspacePlan {
  readonly cwd: string;
  readonly prompt: string;
  readonly repositoryIds: readonly string[];
  readonly resumed: boolean;
  readonly branches: ReadonlyMap<string, BranchChoice>;
}

export function prepareWorkspaces(
  host: Pick<
    RunHost,
    "database" | "dataDirectory" | "generate" | "callbacks" | "emit" | "exclusively"
  >,
  run: LiveRun,
  project: Project | null,
  agent: ResolvedAgentAccount,
  plan: WorkspacePlan,
  titled: (titling: Promise<BranchName | null>) => void,
): Promise<void> {
  const { cwd, prompt, repositoryIds, branches } = plan;
  const repositories = project?.repositories ?? [];
  let titling: Promise<BranchName | null> = Promise.resolve(null);

  return host.exclusively(run.mission.id, async () => {
    const snapshot = await host.database.snapshot();
    const current = snapshot.missions.find((item) => item.id === run.mission.id);

    if (current)
      run.mission = { ...run.mission, name: current.name, workspaces: current.workspaces };

    const planned =
      repositoryIds.length > 0
        ? repositoryIds
        : run.mission.workspaces.length === 0 && !plan.resumed
          ? repositories.map((repository) => repository.id)
          : [];

    const prepared: MissionWorkspace[] = [...run.mission.workspaces];
    const newRepositories = planned.filter(
      (id) => !prepared.some((workspace) => workspace.repositoryId === id),
    );

    const generated = newRepositories.filter((id) => branches.get(id)?.kind !== "existing");

    const needsBranch = run.mission.mode === "worktree" && generated.length > 0;
    const rename = run.mission.name === defaultMissionName;
    // SAFETY: the mission's primary thread shares the mission's id and is named only by the user, since the mission name already covers it. An added thread is named from its first message only, so threads that predate naming keep their number instead of taking a name from a later message.
    const nameThread =
      run.threadId !== run.mission.id &&
      !plan.resumed &&
      !snapshot.threads.some((item) => item.id === run.threadId && item.name);

    if (rename || needsBranch || nameThread) {
      titling = titleAndBranch(host, run, agent, cwd, prompt, { rename, nameThread });
      titled(titling);
    }

    const branch = needsBranch
      ? await freeMissionBranch(
          generated.map((id) => repositories.find((item) => item.id === id)!.repositoryPath),
          missionBranch(await titling, prompt),
          run.controller.signal,
        )
      : null;

    const acquire = async (index: number): Promise<void> => {
      run.controller.signal.throwIfAborted();
      const selected = newRepositories[index];

      if (!selected) {
        run.mission = { ...run.mission, workspaces: prepared };

        await host.database.updateMission(run.mission);

        return;
      }

      const repository = repositories.find((item) => item.id === selected)!;

      if (run.mission.mode === "checkout") {
        prepared.push({
          repositoryId: repository.id,
          ...(await inspectMissionCheckout(repository.repositoryPath, run.controller.signal)),
        });

        await acquire(index + 1);
      } else {
        const choice = branches.get(repository.id);

        await withWorktree(
          repository,
          choice?.kind === "existing"
            ? { kind: "existing", branch: choice.branch }
            : {
                kind: "new",
                branch: branch!,
                base:
                  choice?.branch ?? (await projectBaseBranch(repository, run.controller.signal)),
              },
          join(host.dataDirectory, "worktrees", run.mission.id),
          async (workspace) => {
            prepared.push(workspace);
            await acquire(index + 1);
          },
          run.controller.signal,
        );
      }
    };

    await acquire(0);
  });
}

export async function workspacePaths(run: LiveRun): Promise<string[]> {
  const paths: string[] = [];

  for (const workspace of run.mission.workspaces) {
    const inspected = await inspectMissionCheckout(workspace.workspacePath, run.controller.signal);

    if (inspected.workspacePath !== workspace.workspacePath)
      throw new ThreadError(
        "A Mission workspace moved or was redirected. Restore its original path before continuing.",
      );

    paths.push(workspace.workspacePath);
  }

  return paths;
}
