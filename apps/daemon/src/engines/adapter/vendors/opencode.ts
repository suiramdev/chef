import { type CliAgent, describeAgent, launchEnvironment, type LaunchOptions } from "../cli-agent";
import { waitForUserSeconds } from "../hook-scripts";

const tools = [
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

const commands: ReadonlySet<string> = new Set(["bash", "shell"]);

const reads: ReadonlySet<string> = new Set(["read", "glob", "grep", "list"]);

const permissions = ({
  readOnly,
  runsCommands,
}: Pick<LaunchOptions, "readOnly" | "runsCommands">) => ({
  task: "deny",
  ...Object.fromEntries(
    tools.map((tool) => [
      tool,
      (commands.has(tool) ? runsCommands : !readOnly || reads.has(tool)) ? "ask" : "deny",
    ]),
  ),
  question: "deny",
  "chef_*": "allow",
});

const policies = [
  { action: "experimental.tool.auto", effect: "deny", resource: "*" },
  { action: "experimental.tool.auto", effect: "allow", resource: "chef_*" },
];

interface Family {
  readonly prefix: string;
  readonly agents: readonly [string, ...string[]];
}

const family =
  ({ prefix, agents }: Family): CliAgent["launch"] =>
  (options) => {
    const permission = permissions(options);

    return {
      command: options.binary,
      args: ["acp"],
      environment: {
        ...launchEnvironment({ profileVariable: null, credentials: [] }, options),
        [`${prefix}_CONFIG_CONTENT`]: JSON.stringify({
          permission,
          policies,
          default_agent: agents[0],
          agent: Object.fromEntries(agents.map((name) => [name, { permission }])),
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
        [`${prefix}_PERMISSION`]: JSON.stringify(permission),
      },
    };
  };

const keys = [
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
];

export const opencode = describeAgent({
  id: "opencode",
  name: "OpenCode",
  binary: "opencode",
  installUrl: "https://opencode.ai/docs",
  keys,
  homeDirectory: ".local/share/opencode",
  scansEfforts: true,
  configuresTools: true,
  serverPrefix: "mcp_",
  launch: family({ prefix: "OPENCODE", agents: ["build", "plan", "general", "explore"] }),
});

export const kilo = describeAgent({
  id: "kilo",
  name: "Kilo Code",
  binary: "kilo",
  stopsOnRefusal: true,
  installUrl: "https://kilo.ai/docs/cli",
  keys,
  homeDirectory: ".local/share/kilo",
  configuresTools: true,
  serverPrefix: "mcp_",
  launch: family({
    prefix: "KILO",
    agents: ["code", "plan", "ask", "debug", "orchestrator", "general", "explore"],
  }),
});
