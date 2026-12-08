import { accessSync, constants, readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { delimiter, join } from "node:path";

import { getAgentDir } from "@earendil-works/pi-coding-agent";
import { z } from "zod";

const Config = z.object({
  provider: z.object({ pathToClaudeCodeExecutable: z.string().min(1).optional() }).optional(),
});

export class BridgeSetupError extends Error {}

export const configPath = (): string => join(getAgentDir(), "claude-bridge.json");

function readConfig(): z.infer<typeof Config> {
  const path = configPath();
  let text: string;

  try {
    text = readFileSync(path, "utf8");
  } catch {
    return {};
  }

  let parsed: unknown;

  try {
    parsed = JSON.parse(text);
  } catch {
    throw new BridgeSetupError(`${path} isn't valid JSON. Fix or delete it, then try again.`);
  }

  const config = Config.safeParse(parsed);

  if (!config.success)
    throw new BridgeSetupError(
      `${path} doesn't match what the Claude bridge reads: ${z.prettifyError(config.error)}`,
    );

  return config.data;
}

const executableNames = process.platform === "win32" ? ["claude.exe", "claude.cmd"] : ["claude"];

export function searchPath(): string[] {
  const inherited = (process.env.PATH ?? "").split(delimiter).filter(Boolean);

  if (process.env.CHEF_TOOLS_PATH_ONLY === "1") return [...new Set(inherited)];

  const home = homedir();

  return [
    ...new Set([
      ...inherited,
      join(home, ".local/bin"),
      join(home, ".claude/local"),
      join(home, ".bun/bin"),
      join(home, ".npm-global/bin"),
      "/opt/homebrew/bin",
      "/usr/local/bin",
    ]),
  ];
}

const isExecutable = (path: string): boolean => {
  try {
    accessSync(path, constants.X_OK);

    return statSync(path).isFile();
  } catch {
    return false;
  }
};

export function claudeExecutable(): string {
  const configured = readConfig().provider?.pathToClaudeCodeExecutable;

  if (configured !== undefined) {
    if (isExecutable(configured)) return configured;

    throw new BridgeSetupError(
      `Claude Code isn't at ${configured}, the path set in ${configPath()}. Fix the path or remove it, then try again.`,
    );
  }

  const found = searchPath()
    .flatMap((directory) => executableNames.map((name) => join(directory, name)))
    .find(isExecutable);

  if (found) return found;

  throw new BridgeSetupError(
    `Chef can't find Claude Code (the claude command). Install it, run claude once in a terminal to sign in, then try again. If it is installed somewhere else, set provider.pathToClaudeCodeExecutable in ${configPath()}.`,
  );
}
