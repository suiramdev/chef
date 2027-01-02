import { describeAgent, launchEnvironment } from "../cli-agent";
import { blockReplies, chefFile, settingsHook, writePrivate } from "../gate-plugin";
import { waitForUserSeconds } from "../hook-scripts";

const account = {
  profileVariable: "GROK_HOME",
  credentials: ["XAI_API_KEY"],
};

export const grok = describeAgent({
  ...account,
  id: "grok",
  name: "Grok Build",
  toolsHint:
    "Chef's tools, such as send_message, come from the MCP server named chef. Find them with search_tool and call them with use_tool, for example chef__send_message.",
  reads: "neither",
  binary: "grok",
  installUrl: "https://x.ai/cli",
  planLabel: "Sign in with Grok",
  keys: [{ variable: "XAI_API_KEY", label: "xAI" }],
  gate: "hook",
  replies: blockReplies,
  login: ["login", "--device-auth"],
  logout: ["logout"],
  prepare: (options) =>
    Promise.all([
      writePrivate(chefFile(options, "plugin", ".claude-plugin", "plugin.json"), {
        name: "chef-gate",
        version: "1.0.0",
        description: "Asks Chef before each tool.",
      }),
      writePrivate(
        chefFile(options, "plugin", "hooks", "hooks.json"),
        settingsHook(options.hook, waitForUserSeconds, { failClosed: true }),
      ),
    ]).then(() => undefined),
  launch: (options) => ({
    command: options.binary,
    args: ["agent", "--no-leader", "--plugin-dir", chefFile(options, "plugin"), "stdio"],
    environment: launchEnvironment(account, options),
  }),
  sessionMeta: () => ({ yoloMode: false }),
});
