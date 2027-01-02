import { access, constants, realpath } from "node:fs/promises";
import { homedir } from "node:os";
import { delimiter, dirname, isAbsolute, join } from "node:path";

import { log } from "evlog";

import { type AgentProfile, type CliAgent, type Environment, profiled } from "./cli-agent";
import { type CustomAgent, customAgent, readCustomAgents } from "./custom-agents";
import { type HookScripts, runs } from "./hook-scripts";
import { antigravity } from "./vendors/antigravity";
import { auggie } from "./vendors/auggie";
import { claude } from "./vendors/claude";
import { cline } from "./vendors/cline";
import { codex } from "./vendors/codex";
import { copilot } from "./vendors/copilot";
import { fx } from "./vendors/fx";
import { gemini } from "./vendors/gemini";
import { goose } from "./vendors/goose";
import { grok } from "./vendors/grok";
import { junie } from "./vendors/junie";
import { kimi } from "./vendors/kimi";
import { kiro } from "./vendors/kiro";
import { kilo, opencode } from "./vendors/opencode";
import { pi } from "./vendors/pi";
import { qwen } from "./vendors/qwen";
import { amp, cursor, devin, droid, qoder } from "./vendors/unproven";
import { vibe } from "./vendors/vibe";

export type {
  AgentLaunch,
  AgentProfile,
  CliAgent,
  Environment,
  LaunchOptions,
  SessionOptions,
} from "./cli-agent";

export const profiledEnvironment = (
  agent: CliAgent,
  environment: Environment,
  profile: AgentProfile,
): Environment => profiled(agent, { environment, profile });

const builtInAgents: readonly CliAgent[] = [
  claude,
  codex,
  copilot,
  cursor,
  opencode,
  antigravity,
  grok,
  pi,
  fx,
  gemini,
  kimi,
  qwen,
  goose,
  vibe,
  cline,
  kiro,
  junie,
  kilo,
  auggie,
  droid,
  devin,
  amp,
  qoder,
];

export const builtInIds: ReadonlySet<string> = new Set(builtInAgents.map(({ id }) => id));

const offered = (entry: CustomAgent, index: number, all: readonly CustomAgent[]): CliAgent[] => {
  if (!builtInIds.has(entry.id) && all.findIndex(({ id }) => id === entry.id) === index)
    return [customAgent(entry)];

  log.warn({ action: "custom_agent_skipped", agent: entry.id, reason: "This id is taken." });

  return [];
};

let customAgents: readonly CliAgent[] = [];

export const loadCustomAgents = (path: string): void => {
  customAgents = (readCustomAgents(path) ?? []).flatMap(offered);
};

export const cliAgents = (): readonly CliAgent[] => [...builtInAgents, ...customAgents];

export const cliAgent = (id: string): CliAgent | undefined =>
  cliAgents().find((agent) => agent.id === id);

const installDirectories = (home: string): readonly string[] => [
  join(home, ".local/bin"),
  join(home, ".claude/local"),
  join(home, ".bun/bin"),
  join(home, ".opencode/bin"),
  join(home, ".npm-global/bin"),
  join(home, ".volta/bin"),
  join(home, ".cargo/bin"),
  join(home, ".local/share/uv/tools/mistral-vibe/bin"),
  "/opt/homebrew/bin",
  "/usr/local/bin",
  "/home/linuxbrew/.linuxbrew/bin",
];

const extensions = process.platform === "win32" ? [".exe", ".cmd", ""] : [""];

const executable = (path: string): Promise<string | undefined> =>
  access(path, constants.X_OK).then(
    () => realpath(path),
    () => undefined,
  );

export async function findBinary(
  agent: CliAgent,
  environment: Environment,
): Promise<string | undefined> {
  const wanted = environment["CHEF_AGENTS"]?.split(",").map((id) => id.trim());

  if (wanted && !wanted.includes(agent.id)) return undefined;
  if (isAbsolute(agent.binary)) return executable(agent.binary);

  const chosen = agent.variable && environment[agent.variable];

  if (chosen) return executable(chosen);

  const path = environment["PATH"] ?? environment["Path"] ?? "";
  const directories = [
    ...path.split(delimiter).filter(Boolean),
    ...installDirectories(environment["HOME"] ?? homedir()),
  ];

  for (const directory of directories)
    for (const extension of extensions) {
      const found = await executable(join(directory, agent.binary + extension));

      if (found) return found;
    }

  return undefined;
}

export const profileDirectory = (
  agent: CliAgent,
  profile: AgentProfile,
  environment: Environment,
): string =>
  profile.directory ??
  (agent.profileVariable ? environment[agent.profileVariable] : undefined) ??
  join(environment["HOME"] ?? homedir(), agent.homeDirectory);

export const hookCommand = (scripts: HookScripts): string => runs(scripts.gate);

export const withBinaryPath = (environment: Environment, binary: string): Environment => ({
  ...environment,
  PATH: [dirname(binary), environment["PATH"]].filter(Boolean).join(delimiter),
});
