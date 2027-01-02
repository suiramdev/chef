import { createRequire } from "node:module";

import { describeAgent, launchEnvironment } from "../cli-agent";
import { waitForUserSeconds } from "../hook-scripts";

const require = createRequire(import.meta.url);

const codexHook = (hook: string) => ({
  type: "command",
  command: hook,
  timeout: waitForUserSeconds,
  onFailure: "block",
});

const everyTool = (hook: ReturnType<typeof codexHook>) => [{ matcher: "*", hooks: [hook] }];

const account = {
  profileVariable: "CODEX_HOME",
  credentials: ["OPENAI_API_KEY", "CODEX_API_KEY", "CODEX_ACCESS_TOKEN"],
};

export const codex = describeAgent({
  ...account,
  id: "codex",
  name: "Codex",
  reads: "AGENTS.md",
  binary: "codex",
  installUrl: "https://developers.openai.com/codex/cli",
  planLabel: "Sign in with ChatGPT",
  keys: [{ variable: "OPENAI_API_KEY", label: "OpenAI" }],
  history: "sessions",
  gate: "hook",
  trustsHooks: true,
  compacts: true,
  configuresTools: true,
  login: ["login"],
  logout: ["logout"],
  status: ["login", "status"],
  scansEfforts: true,
  launch: (options) => ({
    command: process.execPath,
    args: [require.resolve("@agentclientprotocol/codex-acp")],
    environment: {
      ...launchEnvironment(account, options),
      CODEX_PATH: options.binary,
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
});
