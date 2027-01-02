import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";

import { describeAgent, launchEnvironment, type LaunchOptions } from "../cli-agent";
import { writePrivate } from "../gate-plugin";
import { overlayHome } from "../home-overlay";
import { waitForUserSeconds } from "../hook-scripts";

const hooksName = "hooks.toml";

const home = ({ directory }: LaunchOptions) => join(directory, "vibe");

const gate = ({ gateId, hook }: LaunchOptions) => `[[hooks]]
name = "chef-${gateId}"
type = "pre_tool"
strict = true
timeout = ${waitForUserSeconds}.0
command = ${JSON.stringify(hook)}
`;

export const vibe = describeAgent({
  id: "vibe",
  name: "Mistral Vibe",
  toolsHint:
    "Chef's tools, such as send_message, come from the MCP server named chef. Call them in run_typescript, for example tools.mcp_chef.send_message({ text, final }).",
  reads: "neither",
  binary: "vibe-acp",
  installUrl: "https://docs.mistral.ai/mistral-vibe/introduction/install",
  keys: [{ variable: "MISTRAL_API_KEY", label: "Mistral" }],
  gate: "hook",
  replies: { allowed: null, refused: (reason) => ({ decision: "deny", reason }) },
  prepare: async (options) => {
    const native =
      options.environment["VIBE_HOME"] ?? join(options.environment["HOME"] ?? homedir(), ".vibe");

    const hooks = await readFile(join(native, hooksName), "utf8").catch(() => "");

    await overlayHome(native, home(options), new Set([hooksName]));
    await writePrivate(join(home(options), hooksName), `${gate(options)}\n${hooks}`);
  },
  launch: (options) => ({
    command: options.binary,
    args: [],
    environment: {
      ...launchEnvironment({ profileVariable: null, credentials: [] }, options),
      VIBE_HOME: home(options),
      VIBE_BYPASS_TOOL_PERMISSIONS: "false",
    },
  }),
});
