import type { McpServer, NewSessionRequest } from "@agentclientprotocol/sdk/unstable";
import type { CustomAgentCommand } from "@chef/domain";
import type { Schema } from "effect";

import type { ReadsInstructions } from "./instructions";

export type Environment = Readonly<Record<string, string | undefined>>;

export interface AgentLaunch {
  readonly command: string;
  readonly args: readonly string[];
  readonly environment: Environment;
}

export interface AgentProfile {
  readonly directory: string | null;
  readonly variables: Readonly<Record<string, string>>;
}

export interface LaunchOptions {
  readonly binary: string;
  readonly environment: Environment;
  readonly profile: AgentProfile;
  readonly hook: string;
  readonly hooksDirectory: string;
  readonly gateway: string | null;
  readonly readOnly: boolean;
  readonly runsCommands: boolean;
  readonly trusted: boolean;
  readonly compactAt: number | null;
  readonly directory: string;
  readonly session: string;
  readonly gateId: string;
  readonly servers: readonly McpServer[];
}

export interface SessionOptions {
  readonly hook: string;
  readonly tools: readonly string[] | undefined;
  readonly untrusted: boolean;
}

export interface AgentKey {
  readonly variable: string;
  readonly label: string;
}

export interface HookReplies {
  readonly allowed: Schema.Json | null;
  readonly refused: (reason: string) => Schema.Json | null;
}

export type Approvals = "enforced" | "best-effort";

export interface CliAgent {
  readonly id: string;
  readonly name: string;
  readonly binary: string;
  readonly variable: string | undefined;
  readonly installUrl: string;
  readonly custom: CustomAgentCommand | null;
  readonly planLabel: string | null;
  readonly keys: readonly AgentKey[];
  readonly profileVariable: string | null;
  readonly credentials: readonly string[];
  readonly homeDirectory: string;
  readonly history: string | null;
  readonly gate: "hook" | "permission";
  readonly approvals: Approvals;
  readonly replies: HookReplies | null;
  readonly refusedTools: readonly string[];
  readonly scansEfforts: boolean;
  readonly serverPrefix: string;
  readonly reads: ReadsInstructions;
  readonly takesSystemPrompt: boolean;
  readonly toolsHint: string;
  readonly stopsOnRefusal: boolean;
  readonly trustsHooks: boolean;
  readonly compacts: boolean;
  readonly configuresTools: boolean;
  readonly takesServers: boolean;
  readonly login: readonly string[] | null;
  readonly logout: readonly string[] | null;
  readonly status: readonly string[] | null;
  readonly prepare: ((options: LaunchOptions) => Promise<void>) | null;
  readonly launch: (options: LaunchOptions) => AgentLaunch;
  readonly sessionMeta: (options: SessionOptions) => NewSessionRequest["_meta"];
}

const nested: ReadonlySet<string> = new Set([
  "CLAUDECODE",
  "CLAUDE_CODE_ENTRYPOINT",
  "CLAUDE_CODE_SSE_PORT",
  "CLAUDE_CODE_SESSION_ID",
  "CODEX_THREAD_ID",
  "CODEX_SANDBOX",
  "CODEX_SANDBOX_NETWORK_DISABLED",
]);

export const without = (environment: Environment, names: readonly string[]): Environment =>
  Object.fromEntries(
    Object.entries(environment).filter(([name]) => !nested.has(name) && !names.includes(name)),
  );

export const profiled = (
  agent: Pick<CliAgent, "profileVariable" | "credentials">,
  { environment, profile }: Pick<LaunchOptions, "environment" | "profile">,
): Environment =>
  profile.directory === null || agent.profileVariable === null
    ? { ...without(environment, []), ...profile.variables }
    : {
        ...without(environment, agent.credentials),
        [agent.profileVariable]: profile.directory,
        ...profile.variables,
      };

export const launchEnvironment = (
  agent: Pick<CliAgent, "profileVariable" | "credentials">,
  options: LaunchOptions,
): Environment => ({ ...profiled(agent, options), CHEF_GATEWAY: options.gateway ?? "" });

type Described = Pick<CliAgent, "id" | "name" | "binary" | "installUrl" | "launch"> &
  Partial<CliAgent>;

export const describeAgent = (agent: Described): CliAgent => ({
  variable: `CHEF_${agent.id.toUpperCase()}_PATH`,
  custom: null,
  planLabel: null,
  keys: [],
  profileVariable: null,
  credentials: [],
  homeDirectory: `.${agent.id}`,
  history: null,
  gate: "permission",
  approvals: "enforced",
  replies: null,
  refusedTools: [],
  scansEfforts: false,
  serverPrefix: "",
  reads: "both",
  takesSystemPrompt: true,
  toolsHint: "",
  stopsOnRefusal: false,
  trustsHooks: false,
  compacts: false,
  configuresTools: false,
  takesServers: true,
  login: null,
  logout: null,
  status: null,
  prepare: null,
  sessionMeta: () => ({}),
  ...agent,
});
