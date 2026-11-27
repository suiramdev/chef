import { realpath } from "node:fs/promises";

import type { MissionWorkspace } from "@chef/domain";
import { Effect } from "effect";

import { execute } from "../forge/cli-tools";
import { RepositoryError } from "../projects/repositories";
import { attempt, runPromise } from "../shared/errors";
import { gitProcess, withoutGitEnvironment } from "../shared/processes";

export const maxFileBytes = 2 * 1024 * 1024;
export const maxStatusBytes = 16 * 1024 * 1024;

export async function git(
  workspacePath: string,
  args: string[],
  signal: AbortSignal,
  maxBuffer = maxFileBytes,
  timeout = 5000,
): Promise<Buffer> {
  const { stdout } = await gitProcess(
    args,
    () =>
      execute(
        "git",
        ["--literal-pathspecs", "-C", workspacePath, "-c", "core.fsmonitor=false", ...args],
        {
          encoding: "buffer",
          timeout,
          maxBuffer,
          signal,
          killSignal: "SIGKILL",
          env: {
            ...withoutGitEnvironment(process.env),
            GIT_OPTIONAL_LOCKS: "0",
            GIT_TERMINAL_PROMPT: "0",
            GCM_INTERACTIVE: "never",
          },
        },
      ),
    signal,
  );

  return stdout;
}

export async function assertWorkspace(
  workspace: MissionWorkspace,
  signal: AbortSignal,
): Promise<void> {
  if ((await realpath(workspace.workspacePath)) !== workspace.workspacePath)
    throw new RepositoryError(
      "This Mission checkout has moved. Restore its original path, then refresh.",
    );

  const root = (await git(workspace.workspacePath, ["rev-parse", "--show-toplevel"], signal))
    .toString("utf8")
    .replace(/\r?\n$/, "");

  if ((await realpath(root)) !== workspace.workspacePath)
    throw new RepositoryError(
      "This Mission checkout has moved. Restore its original path, then refresh.",
    );
}

export async function gitText(
  workspacePath: string,
  args: string[],
  signal: AbortSignal,
): Promise<string> {
  return runPromise(
    attempt(() => git(workspacePath, args, signal)).pipe(
      Effect.map((output) => output.toString("utf8").trim()),
      Effect.orElseSucceed(() => ""),
    ),
  );
}
