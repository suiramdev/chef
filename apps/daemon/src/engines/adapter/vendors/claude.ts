import { createRequire } from "node:module";
import { dirname, join } from "node:path";

import { describeAgent, launchEnvironment } from "../cli-agent";
import { waitForUserSeconds } from "../hook-scripts";

const require = createRequire(import.meta.url);

const claudeHook = (hook: string) => ({
  type: "command",
  command: process.platform === "win32" ? hook : `${hook} || exit 2`,
  timeout: waitForUserSeconds,
});

const everyTool = (hook: ReturnType<typeof claudeHook>) => [{ matcher: "*", hooks: [hook] }];

const account = {
  profileVariable: "CLAUDE_CONFIG_DIR",
  credentials: ["ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "CLAUDE_CODE_OAUTH_TOKEN"],
};

export const claude = describeAgent({
  ...account,
  id: "claude",
  name: "Claude Code",
  reads: "CLAUDE.md",
  binary: "claude",
  installUrl: "https://code.claude.com/docs/en/setup",
  planLabel: "Sign in with Claude Code",
  keys: [{ variable: "ANTHROPIC_API_KEY", label: "Anthropic" }],
  history: "projects",
  gate: "hook",
  compacts: true,
  login: ["auth", "login"],
  logout: ["auth", "logout"],
  status: ["auth", "status", "--json"],
  scansEfforts: true,
  launch: (options) => ({
    command: process.execPath,
    args: [
      join(
        dirname(require.resolve("@agentclientprotocol/claude-agent-acp/package.json")),
        "dist/index.js",
      ),
    ],
    environment: {
      ...launchEnvironment(account, options),
      CLAUDE_CODE_EXECUTABLE: options.binary,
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
});
