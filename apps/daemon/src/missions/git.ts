import { spawn } from "node:child_process";

import { Effect } from "effect";

import { gitProcess, withoutGitEnvironment } from "../shared/processes";

export function git(directory: string, args: string[], signal?: AbortSignal): Promise<string> {
  return gitProcess(args, () => run(directory, args, signal), signal);
}

function run(directory: string, args: string[], signal?: AbortSignal): Promise<string> {
  signal?.throwIfAborted();
  const { promise, resolve, reject } = Promise.withResolvers<string>();
  const child = spawn("git", ["-C", directory, ...args], {
    env: {
      ...withoutGitEnvironment(process.env),
      GIT_TERMINAL_PROMPT: "0",
    },
    stdio: ["ignore", "pipe", "ignore"],
    detached: process.platform !== "win32",
  });

  let stdout = "";
  let failure: Error | undefined;
  const stop = () => {
    const pid = child.pid;

    if (pid === undefined) return;
    Effect.runSync(
      Effect.ignore(
        Effect.try(() => process.kill(process.platform === "win32" ? pid : -pid, "SIGKILL")),
      ),
    );
  };

  const timer = setTimeout(
    () => {
      failure = new Error("Git command timed out");
      stop();
    },
    signal ? 120000 : 5000,
  );

  signal?.addEventListener("abort", stop, { once: true });
  child.stdout.on("data", (data: Buffer) => {
    stdout += data.toString();
  });

  child.once("error", (error) => {
    failure = error;
  });

  child.once("close", (code) => {
    clearTimeout(timer);
    signal?.removeEventListener("abort", stop);

    if (signal?.aborted) reject(signal.reason);
    else if (failure || code !== 0) reject(failure ?? new Error("Git command failed"));
    else resolve(stdout.replace(/\r?\n$/, ""));
  });

  return promise;
}
