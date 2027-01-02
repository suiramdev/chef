import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";

import { Option, Schema, Struct } from "effect";

import { describeAgent, launchEnvironment, type LaunchOptions } from "../cli-agent";
import { writePrivate } from "../gate-plugin";
import { overlayHome } from "../home-overlay";

const settingsName = "settings.json";

const owned: ReadonlySet<string> = new Set([settingsName, "sessions", "mcp-tools"]);

const Workspace = Schema.Record(Schema.String, Schema.Json);

const Settings = Schema.fromJsonString(Schema.Record(Schema.String, Schema.Json));

const decodeSettings = Schema.decodeUnknownOption(Settings);
const decodeWorkspaces = Schema.decodeUnknownOption(Schema.Record(Schema.String, Workspace));

const home = ({ directory }: LaunchOptions) => join(directory, "home");

export const askingSettings = (text: string): Schema.JsonObject => {
  const settings = Option.getOrElse(decodeSettings(text), (): Schema.JsonObject => ({}));
  const workspaces = Option.getOrElse(decodeWorkspaces(settings["workspaces"]), () => ({}));

  return {
    ...settings,
    permission_mode: "ask",
    permission: { "*": "ask", "mcp_chef_*": "allow" },
    workspaces: Object.fromEntries(
      Object.entries(workspaces).map(([path, workspace]) => [
        path,
        Struct.omit(workspace, ["permission", "permission_mode"]),
      ]),
    ),
  };
};

export const fx = describeAgent({
  id: "fx",
  name: "fx",
  toolsHint:
    "Chef's tools, such as send_message, come from the MCP server named chef. Call them directly or through toolbox, for example mcp_chef_send_message.",
  binary: "fx",
  takesSystemPrompt: false,
  installUrl: "https://fx.sh/docs/getting-started/installation",
  keys: [
    { variable: "AI_GATEWAY_API_KEY", label: "Vercel AI Gateway" },
    { variable: "GEMINI_API_KEY", label: "Google Gemini" },
  ],
  prepare: async (options) => {
    const native =
      options.environment["FX_HOME"] ?? join(options.environment["HOME"] ?? homedir(), ".fx");

    const text = await readFile(join(native, settingsName), "utf8").catch(() => "{}");

    await overlayHome(native, home(options), owned);
    await writePrivate(join(home(options), settingsName), askingSettings(text));
  },
  launch: (options) => ({
    command: options.binary,
    args: ["acp", "--permission-mode", "ask"],
    environment: {
      ...launchEnvironment({ profileVariable: null, credentials: [] }, options),
      FX_HOME: home(options),
      FX_AUTO_UPGRADE: "0",
    },
  }),
});
