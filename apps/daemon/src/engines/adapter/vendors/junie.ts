import { describeAgent, launchEnvironment } from "../cli-agent";
import { chefFile, claudeReplies, settingsHook, writePrivate } from "../gate-plugin";
import { waitForUserSeconds } from "../hook-scripts";

export const junie = describeAgent({
  id: "junie",
  name: "Junie",
  toolsHint:
    "Chef's tools, such as send_message, come from the MCP server named chef. Start every turn by calling enable_mcp with chosenMCP set to chef. The tools are then named mcp_chef_send_message and so on.",
  reads: "neither",
  binary: "junie",
  installUrl: "https://junie.jetbrains.com/docs/junie-cli.html",
  keys: [{ variable: "JUNIE_API_KEY", label: "JetBrains" }],
  gate: "hook",
  replies: claudeReplies,
  prepare: (options) =>
    writePrivate(
      chefFile(options, "junie.json"),
      settingsHook(options.hook, waitForUserSeconds, { blockOnError: true }),
    ),
  launch: (options) => ({
    command: options.binary,
    args: ["--acp=true", `--config-location=${chefFile(options, "junie.json")}`],
    environment: {
      ...launchEnvironment({ profileVariable: null, credentials: [] }, options),
      JUNIE_SKIP_UPDATE_CHECK: "true",
    },
  }),
});
