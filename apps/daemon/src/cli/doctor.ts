import { execFile } from "node:child_process";
import { userInfo } from "node:os";
import { promisify } from "node:util";

import type { DaemonConfig } from "./options";
import { describeListen } from "./serve";

const execute = promisify(execFile);

type Tool = { readonly name: string; readonly required: boolean; readonly purpose: string };

const tools: ReadonlyArray<Tool> = [
  { name: "git", required: true, purpose: "repositories, worktrees and branches" },
  { name: "gh", required: true, purpose: "GitHub pull requests and issues" },
  { name: "claude", required: false, purpose: "the Claude Code bridge" },
  { name: "npx", required: false, purpose: "installing skills from the catalog" },
  { name: "glab", required: false, purpose: "GitLab merge requests" },
  { name: "tea", required: false, purpose: "Gitea pull requests" },
  { name: "fj", required: false, purpose: "Forgejo pull requests" },
];

const endpoints = ["https://api.github.com/", "https://registry.npmjs.org/"];

export const loginShell = (environment: NodeJS.ProcessEnv): string =>
  environment.SHELL || userInfo().shell || "/bin/sh";

async function locate(shell: string, name: string): Promise<string | null> {
  return execute(shell, ["-l", "-c", `command -v ${name}`], { timeout: 10_000 }).then(
    ({ stdout }) => stdout.trim().split("\n").at(-1) || null,
    () => null,
  );
}

async function reachable(url: string): Promise<string | null> {
  return fetch(url, { method: "HEAD", signal: AbortSignal.timeout(5_000) }).then(
    () => null,
    (cause: unknown) => String(cause instanceof Error ? (cause.cause ?? cause) : cause),
  );
}

export async function doctor(
  config: DaemonConfig,
  environment: NodeJS.ProcessEnv,
): Promise<number> {
  const shell = loginShell(environment);
  let failures = 0;

  console.log(`Chef daemon doctor (Node ${process.version}, ${process.platform}-${process.arch})`);
  console.log(`\nPaths`);
  console.log(`  data directory:     ${config.dataDir}`);
  console.log(`  projects directory: ${config.projectsDir}`);
  console.log(`  socket:             ${config.socketPath}`);
  console.log(`  listen:             ${describeListen(config.listen)}`);

  console.log(`\nTools found by a non-interactive login shell (${shell} -l -c)`);

  for (const [tool, path] of await Promise.all(
    tools.map(async (tool) => [tool, await locate(shell, tool.name)] as const),
  )) {
    if (path) console.log(`  ok       ${tool.name.padEnd(7)} ${path}`);
    else if (tool.required) {
      failures += 1;
      console.log(`  missing  ${tool.name.padEnd(7)} required for ${tool.purpose}`);
    } else console.log(`  absent   ${tool.name.padEnd(7)} optional, for ${tool.purpose}`);
  }

  console.log(`\nOutbound network`);

  for (const [url, error] of await Promise.all(
    endpoints.map(async (url) => [url, await reachable(url)] as const),
  )) {
    if (error) failures += 1;
    console.log(error ? `  failed   ${url} ${error}` : `  ok       ${url}`);
  }

  console.log(failures === 0 ? `\nAll checks passed.` : `\n${failures} check(s) failed.`);

  return failures === 0 ? 0 : 1;
}
