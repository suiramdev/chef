import { execFile, type SpawnOptions } from "node:child_process";
import { text } from "node:stream/consumers";

import spawn from "cross-spawn";

import type { Environment } from "./agents";

export interface CommandResult {
  readonly ok: boolean;
  readonly stdout: string;
}

export function startCommandLine(
  binary: string,
  args: readonly string[],
  options: Omit<SpawnOptions, "stdio">,
) {
  const child = spawn(binary, [...args], { ...options, stdio: ["pipe", "pipe", "pipe"] });
  const { stdin, stdout, stderr } = child;

  if (!stdin || !stdout || !stderr) throw new Error(`Chef couldn't start ${binary}.`);

  return { child, stdin, stdout, stderr };
}

export async function runCommandLine(
  binary: string,
  args: readonly string[],
  { environment, timeoutMs }: { readonly environment: Environment; readonly timeoutMs: number },
): Promise<CommandResult> {
  const { child, stdin, stdout, stderr } = startCommandLine(binary, args, {
    env: { ...environment },
    timeout: timeoutMs,
  });

  stdin.on("error", () => undefined);
  stdin.end();
  stderr.resume();

  const ended = new Promise<boolean>((resolve) => {
    child.once("error", () => resolve(false));
    child.once("close", (code) => resolve(code === 0));
  });

  const printed = await text(stdout).catch(() => "");

  return { ok: await ended, stdout: printed };
}

export const endProcessTree = (pid: number): void => {
  execFile("taskkill", ["/pid", String(pid), "/T", "/F"], { windowsHide: true }, () => undefined);
};
