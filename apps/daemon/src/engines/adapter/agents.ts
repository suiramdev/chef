import { access, constants, realpath } from "node:fs/promises";
import { createRequire } from "node:module";
import { homedir } from "node:os";
import { delimiter, dirname, join } from "node:path";

import type { NewSessionRequest } from "@agentclientprotocol/sdk/unstable";

import { type HookScripts, runs, waitForUserSeconds } from "./hook-scripts";

const require = createRequire(import.meta.url);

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
  readonly compactAt: number | null;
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

export interface CliAgent {
  readonly id: string;
  readonly name: string;
  readonly binary: string;
  readonly variable: string | undefined;
  readonly installUrl: string;
  readonly planLabel: string | null;
  readonly keys: readonly AgentKey[];
  readonly profileVariable: string | null;
  readonly homeDirectory: string;
  readonly history: string | null;
  readonly gate: "hook" | "permission";
  readonly trustsHooks: boolean;
  readonly compacts: boolean;
  readonly configuresTools: boolean;
  readonly login: readonly string[] | null;
  readonly logout: readonly string[] | null;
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

const without = (environment: Environment, names: readonly string[]): Environment =>
  Object.fromEntries(
    Object.entries(environment).filter(([name]) => !nested.has(name) && !names.includes(name)),
  );

const claudeCredentials = ["ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "CLAUDE_CODE_OAUTH_TOKEN"];
const codexCredentials = ["OPENAI_API_KEY", "CODEX_API_KEY", "CODEX_ACCESS_TOKEN"];

const profiled = (
  { environment, profile }: Pick<LaunchOptions, "environment" | "profile">,
  variable: string,
  credentials: readonly string[],
): Environment =>
  profile.directory === null
    ? { ...without(environment, []), ...profile.variables }
    : { ...without(environment, credentials), [variable]: profile.directory, ...profile.variables };

export const profiledEnvironment = (
  agent: CliAgent,
  environment: Environment,
  profile: AgentProfile,
): Environment =>
  agent.profileVariable
    ? profiled(
        { environment, profile },
        agent.profileVariable,
        agent.id === "claude" ? claudeCredentials : codexCredentials,
      )
    : { ...without(environment, []), ...profile.variables };

const claudeHook = (hook: string) => ({
  type: "command",
  command: process.platform === "win32" ? hook : `${hook} || exit 2`,
  timeout: waitForUserSeconds,
});

const everyTool = (hook: ReturnType<typeof claudeHook>) => [{ matcher: "*", hooks: [hook] }];

const claude: CliAgent = {
  id: "claude",
  name: "Claude Code",
  binary: "claude",
  variable: "CHEF_CLAUDE_PATH",
  installUrl: "https://code.claude.com/docs/en/setup",
  planLabel: "Sign in with Claude Code",
  keys: [{ variable: "ANTHROPIC_API_KEY", label: "Anthropic" }],
  profileVariable: "CLAUDE_CONFIG_DIR",
  homeDirectory: ".claude",
  history: "projects",
  gate: "hook",
  trustsHooks: false,
  compacts: true,
  configuresTools: false,
  login: ["auth", "login"],
  logout: ["auth", "logout"],
  launch: (options) => ({
    command: process.execPath,
    args: [
      join(
        dirname(require.resolve("@agentclientprotocol/claude-agent-acp/package.json")),
        "dist/index.js",
      ),
    ],
    environment: {
      ...profiled(options, "CLAUDE_CONFIG_DIR", claudeCredentials),
      CLAUDE_CODE_EXECUTABLE: options.binary,
      CHEF_GATEWAY: options.gateway ?? "",
      MCP_TOOL_TIMEOUT: String(waitForUserSeconds * 1000),
      ...(options.compactAt === null
        ? undefined
        : { CLAUDE_CODE_AUTO_COMPACT_WINDOW: String(options.compactAt) }),
    },
  }),
  sessionMeta: ({ hook, tools, untrusted }) => ({
    claudeCode: {
      options: {
        ...(tools ? { tools: [...tools] } : undefined),
        ...(tools || untrusted ? { settingSources: ["user"] } : undefined),
        permissionMode: "default",
        settings: {
          disableAllHooks: false,
          hooks: {
            PreToolUse: everyTool(claudeHook(hook)),
            PostToolUse: everyTool(claudeHook(hook)),
          },
        },
      },
    },
  }),
};

const codexHook = (hook: string) => ({
  type: "command",
  command: hook,
  timeout: waitForUserSeconds,
  onFailure: "block",
});

const codex: CliAgent = {
  id: "codex",
  name: "Codex",
  binary: "codex",
  variable: "CHEF_CODEX_PATH",
  installUrl: "https://developers.openai.com/codex/cli",
  planLabel: "Sign in with ChatGPT",
  keys: [{ variable: "OPENAI_API_KEY", label: "OpenAI" }],
  profileVariable: "CODEX_HOME",
  homeDirectory: ".codex",
  history: "sessions",
  gate: "hook",
  trustsHooks: true,
  compacts: true,
  configuresTools: true,
  login: ["login"],
  logout: ["logout"],
  launch: (options) => ({
    command: process.execPath,
    args: [require.resolve("@agentclientprotocol/codex-acp")],
    environment: {
      ...profiled(options, "CODEX_HOME", codexCredentials),
      CODEX_PATH: options.binary,
      CHEF_GATEWAY: options.gateway ?? "",
      INITIAL_AGENT_MODE: options.readOnly ? "read-only" : "agent-full-access",
      CODEX_CONFIG: JSON.stringify({
        features: { unified_exec_tty: false },
        ...(options.compactAt === null
          ? undefined
          : { model_auto_compact_token_limit: options.compactAt }),
        hooks: {
          PreToolUse: everyTool(codexHook(options.hook)),
          PostToolUse: everyTool(codexHook(options.hook)),
        },
        ...(options.gateway === null
          ? undefined
          : {
              mcp_servers: {
                chef: {
                  url: `${options.gateway}/mcp`,
                  tool_timeout_sec: waitForUserSeconds,
                  required: true,
                },
              },
            }),
      }),
    },
  }),
  sessionMeta: () => ({}),
};

const openCodeTools = [
  "*",
  "bash",
  "shell",
  "execute",
  "read",
  "edit",
  "write",
  "patch",
  "glob",
  "grep",
  "list",
  "subagent",
  "skill",
  "webfetch",
  "websearch",
  "external_directory",
  "doom_loop",
  "todowrite",
  "lsp",
];

const openCodeCommands: ReadonlySet<string> = new Set(["bash", "shell"]);

const openCodeReads: ReadonlySet<string> = new Set(["read", "glob", "grep", "list"]);

const openCodePermission = ({
  readOnly,
  runsCommands,
}: Pick<LaunchOptions, "readOnly" | "runsCommands">) => ({
  task: "deny",
  ...Object.fromEntries(
    openCodeTools.map((tool) => [
      tool,
      (openCodeCommands.has(tool) ? runsCommands : !readOnly || openCodeReads.has(tool))
        ? "ask"
        : "deny",
    ]),
  ),
  question: "deny",
  "chef_*": "allow",
});

const openCodePolicies = [
  { action: "experimental.tool.auto", effect: "deny", resource: "*" },
  { action: "experimental.tool.auto", effect: "allow", resource: "chef_*" },
];

const opencode: CliAgent = {
  id: "opencode",
  name: "OpenCode",
  binary: "opencode",
  variable: "CHEF_OPENCODE_PATH",
  installUrl: "https://opencode.ai/docs",
  planLabel: null,
  keys: [
    { variable: "OPENROUTER_API_KEY", label: "OpenRouter" },
    { variable: "ANTHROPIC_API_KEY", label: "Anthropic" },
    { variable: "OPENAI_API_KEY", label: "OpenAI" },
    { variable: "GOOGLE_GENERATIVE_AI_API_KEY", label: "Google Gemini" },
    { variable: "XAI_API_KEY", label: "xAI" },
    { variable: "DEEPSEEK_API_KEY", label: "DeepSeek" },
    { variable: "MISTRAL_API_KEY", label: "Mistral" },
    { variable: "GROQ_API_KEY", label: "Groq" },
    { variable: "CEREBRAS_API_KEY", label: "Cerebras" },
    { variable: "MOONSHOT_API_KEY", label: "Moonshot AI" },
  ],
  profileVariable: null,
  homeDirectory: ".local/share/opencode",
  history: null,
  gate: "permission",
  trustsHooks: false,
  compacts: false,
  configuresTools: true,
  login: null,
  logout: null,
  launch: (options) => {
    const permission = openCodePermission(options);

    return {
      command: options.binary,
      args: ["acp"],
      environment: {
        ...without(options.environment, []),
        ...options.profile.variables,
        CHEF_GATEWAY: options.gateway ?? "",
        OPENCODE_CONFIG_CONTENT: JSON.stringify({
          permission,
          policies: openCodePolicies,
          default_agent: "build",
          agent: Object.fromEntries(
            ["build", "plan", "general", "explore"].map((name) => [name, { permission }]),
          ),
          ...(options.gateway === null
            ? undefined
            : {
                mcp: {
                  chef: {
                    type: "remote",
                    url: `${options.gateway}/mcp`,
                    oauth: false,
                    codemode: false,
                    timeout: waitForUserSeconds * 1000,
                  },
                },
              }),
        }),
        OPENCODE_PERMISSION: JSON.stringify(permission),
      },
    };
  },
  sessionMeta: () => ({}),
};

const antigravity: CliAgent = {
  id: "antigravity",
  name: "Antigravity",
  binary: "agy",
  variable: "CHEF_ANTIGRAVITY_PATH",
  installUrl: "https://antigravity.google/download",
  planLabel: null,
  keys: [],
  profileVariable: null,
  homeDirectory: ".gemini",
  history: null,
  gate: "hook",
  trustsHooks: false,
  compacts: false,
  configuresTools: false,
  login: null,
  logout: null,
  launch: (options) => ({
    command: options.binary,
    args: ["acp", "--add-dir", options.hooksDirectory],
    environment: {
      ...without(options.environment, []),
      ...options.profile.variables,
      CHEF_GATEWAY: options.gateway ?? "",
    },
  }),
  sessionMeta: () => ({}),
};

export const cliAgents: readonly CliAgent[] = [claude, codex, opencode, antigravity];

export const cliAgent = (id: string): CliAgent | undefined =>
  cliAgents.find((agent) => agent.id === id);

const installDirectories = (home: string): readonly string[] => [
  join(home, ".local/bin"),
  join(home, ".claude/local"),
  join(home, ".bun/bin"),
  join(home, ".opencode/bin"),
  join(home, ".npm-global/bin"),
  join(home, ".volta/bin"),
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
