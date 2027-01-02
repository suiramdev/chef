import { describeAgent, launchEnvironment } from "../cli-agent";
import { chefFile, writePrivate } from "../gate-plugin";
import { waitForUserSeconds } from "../hook-scripts";

export const copilot = describeAgent({
  id: "copilot",
  name: "GitHub Copilot",
  binary: "copilot",
  installUrl: "https://docs.github.com/copilot/how-tos/copilot-cli/set-up-copilot-cli",
  keys: [{ variable: "COPILOT_GITHUB_TOKEN", label: "GitHub token" }],
  gate: "hook",
  replies: {
    allowed: { permissionDecision: "allow" },
    refused: (reason) => ({ permissionDecision: "deny", permissionDecisionReason: reason }),
  },
  prepare: (options) =>
    Promise.all([
      writePrivate(chefFile(options, "plugin", "plugin.json"), {
        name: "chef-gate",
        version: "1.0.0",
        description: "Asks Chef before each tool.",
        hooks: "hooks/hooks.json",
      }),
      writePrivate(chefFile(options, "plugin", "hooks", "hooks.json"), {
        version: 1,
        hooks: {
          preToolUse: [
            {
              type: "command",
              bash: options.hook,
              powershell: `& ${options.hook}`,
              timeoutSec: waitForUserSeconds,
            },
          ],
        },
      }),
    ]).then(() => undefined),
  launch: (options) => ({
    command: options.binary,
    args: ["--acp", "--no-auto-update", "--plugin-dir", chefFile(options, "plugin")],
    environment: {
      ...launchEnvironment({ profileVariable: null, credentials: [] }, options),
      COPILOT_ALLOW_ALL: undefined,
    },
  }),
});
