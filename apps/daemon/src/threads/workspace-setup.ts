import { randomUUID } from "node:crypto";

import {
  type Project,
  type ToolActivity,
  toolPayloadLimit,
  worktreeSetupToolName,
} from "@chef/domain";

import {
  copyFiles,
  finishSetup,
  needsSetup,
  runSetupCommand,
  type SetupResult,
} from "../missions/worktree-setup";
import type { MissionRun, RunHost } from "./live-run";

const reportedOutputLimit = 2_000;

const joined = (...parts: ReadonlyArray<string>) =>
  parts
    .map((part) => part.trim())
    .filter(Boolean)
    .join("\n");

export async function setUpWorktrees(
  host: Pick<RunHost, "emit" | "callbacks">,
  run: MissionRun,
  project: Project | null,
  environment: Readonly<Record<string, string | undefined>>,
): Promise<string> {
  const { signal } = run.controller;
  const failures: string[] = [];

  for (const { repositoryId, workspacePath } of run.mission.workspaces) {
    const repository = project?.repositories.find((item) => item.id === repositoryId);
    const setup = repository?.worktreeSetup;

    if (!setup || !(await needsSetup(workspacePath, signal))) continue;

    const { files, command } = setup;
    const callId = randomUUID();
    const show = (status: ToolActivity["status"], output: string) =>
      host.emit(run, [
        {
          type: "tool-activity",
          callId,
          toolName: worktreeSetupToolName,
          status,
          operation: { path: workspacePath.slice(-1024), command: command ?? undefined },
          output: output.slice(-toolPayloadLimit),
        },
      ]);

    await show("running", "");
    const notCopied = joined(
      ...(await copyFiles(repository.repositoryPath, workspacePath, files, signal)),
    );

    const ran: SetupResult =
      command === null
        ? { output: "", problem: null }
        : await runSetupCommand({
            command,
            cwd: workspacePath,
            environment,
            signal,
            onOutput: (output) =>
              void show("running", joined(notCopied, output)).catch((cause: unknown) =>
                host.callbacks.reportError(cause),
              ),
          }).catch((cause: unknown) => {
            signal.throwIfAborted();
            host.callbacks.reportError(cause);

            return { output: "", problem: "couldn't be run" };
          });

    const failed = ran.problem === null ? "" : `The setup command ${ran.problem}.`;
    const ending = joined(notCopied, failed);

    await show(ending ? "failed" : "completed", joined(ran.output, ending));

    if (ending)
      failures.push(
        joined(
          `${repository.name}, in ${workspacePath}:`,
          notCopied,
          failed && `${command}\n${ran.output.slice(-reportedOutputLimit)}\n${failed}`,
        ),
      );

    await finishSetup(workspacePath, signal);
  }

  return failures.length === 0
    ? ""
    : `\n\nChef prepared new worktrees before this message, and some of it failed. Fix it if the work needs it.\n${failures.join("\n\n")}`;
}
