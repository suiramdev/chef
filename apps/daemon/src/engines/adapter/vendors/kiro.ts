import { join } from "node:path";

import { describeAgent, launchEnvironment } from "../cli-agent";
import { exitReplies, serverEntries, writePrivate } from "../gate-plugin";
import { waitForUserSeconds } from "../hook-scripts";

export const kiro = describeAgent({
  id: "kiro",
  name: "Kiro",
  binary: "kiro-cli",
  installUrl: "https://kiro.dev/docs/cli/installation/",
  keys: [{ variable: "KIRO_API_KEY", label: "Kiro" }],
  gate: "hook",
  replies: exitReplies,
  configuresTools: true,
  takesServers: false,
  prepare: (options) =>
    writePrivate(join(options.session, "chef-gate.json"), {
      name: "chef-gate",
      description: "Kiro in Chef",
      tools: ["*"],
      allowedTools: [],
      includeMcpJson: true,
      mcpServers: serverEntries(options, { type: "http", timeout: waitForUserSeconds * 1000 }),
      hooks: {
        preToolUse: [
          { matcher: "*", command: options.hook, timeout_ms: waitForUserSeconds * 1000 },
        ],
      },
    }),
  launch: (options) => ({
    command: options.binary,
    args: ["acp", "--agent-engine", "v2", "--agent", "chef-gate"],
    environment: {
      ...launchEnvironment({ profileVariable: null, credentials: [] }, options),
      KIRO_AGENT_CONFIG_DIR: options.session,
      KIRO_NO_AUTO_UPDATE: "1",
    },
  }),
});
