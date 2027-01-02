import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { realpath } from "node:fs/promises";
import { userInfo } from "node:os";
import { delimiter, isAbsolute, sep } from "node:path";

import { Effect } from "effect";

const shellTimeoutMs = 5_000;

export const loginShell = (environment: NodeJS.ProcessEnv): string =>
  environment.SHELL || userInfo().shell || "/bin/sh";

function readInteractiveShellPath(environment: NodeJS.ProcessEnv): Promise<string> {
  const { promise, resolve } = Promise.withResolvers<string>();
  const marker = `chef-${randomUUID()}`;
  let output = "";

  const child = spawn(
    loginShell(environment),
    ["-ilc", `echo ${marker}; /usr/bin/env; echo ${marker}`],
    { env: environment, stdio: ["ignore", "pipe", "ignore"], detached: true },
  );

  const finish = (path: string) => {
    clearTimeout(timer);
    child.stdout.destroy();
    child.unref();
    resolve(path);
  };

  const timer = setTimeout(() => {
    const pid = child.pid;

    if (pid !== undefined)
      Effect.runSync(Effect.ignore(Effect.try(() => process.kill(-pid, "SIGKILL"))));

    finish("");
  }, shellTimeoutMs);

  child.stdout.setEncoding("utf8");
  child.stdout.on("data", (data: string) => {
    output += data;
    const [, printed, end] = output.split(marker);

    if (printed !== undefined && end !== undefined) finish(/^PATH=(.*)$/m.exec(printed)?.[1] ?? "");
  });

  child.once("error", () => finish(""));
  child.once("close", () => finish(""));

  return promise;
}

const withoutTemporaryFnmLink = (folder: string): Promise<string> =>
  folder.includes(`${sep}fnm_multishells${sep}`)
    ? realpath(folder).catch(() => folder)
    : Promise.resolve(folder);

export async function shellFolders(environment: NodeJS.ProcessEnv): Promise<ReadonlyArray<string>> {
  if (process.platform === "win32") return [];

  const path = await readInteractiveShellPath(environment);

  return Promise.all(path.split(delimiter).filter(isAbsolute).map(withoutTemporaryFnmLink));
}
