import { homedir } from "node:os";
import { join } from "node:path";

import {
  describeAgent,
  type Environment,
  launchEnvironment,
  type LaunchOptions,
} from "../cli-agent";
import { blockReplies, settingsHook, writePrivate } from "../gate-plugin";
import { overlayHome } from "../home-overlay";
import { waitForUserSeconds } from "../hook-scripts";

const root = ({ directory }: LaunchOptions) => join(directory, "goose");

const folders = (environment: Environment): Readonly<Record<string, string>> => {
  const chosen = environment["GOOSE_PATH_ROOT"];

  if (chosen)
    return {
      config: join(chosen, "config"),
      data: join(chosen, "data"),
      state: join(chosen, "state"),
    };

  const home = environment["HOME"] ?? homedir();

  if (process.platform === "win32") {
    const roaming = join(environment["APPDATA"] ?? join(home, "AppData", "Roaming"), "Block/goose");

    return {
      config: join(roaming, "config"),
      data: join(roaming, "data"),
      state: join(roaming, "data"),
    };
  }

  return {
    config: join(environment["XDG_CONFIG_HOME"] ?? join(home, ".config"), "goose"),
    data: join(environment["XDG_DATA_HOME"] ?? join(home, ".local/share"), "goose"),
    state: join(environment["XDG_STATE_HOME"] ?? join(home, ".local/state"), "goose"),
  };
};

const pluginsOf = (environment: Environment) =>
  join(environment["GOOSE_PATH_ROOT"] ?? environment["HOME"] ?? homedir(), ".agents", "plugins");

export const goose = describeAgent({
  id: "goose",
  name: "goose",
  binary: "goose",
  installUrl: "https://goose-docs.ai/docs/getting-started/installation",
  homeDirectory: ".config/goose",
  gate: "hook",
  replies: blockReplies,
  prepare: async (options) => {
    const plugins = join(root(options), ".agents", "plugins");
    const gate = `chef-${options.gateId}`;

    await Promise.all([
      ...Object.entries(folders(options.environment)).map(([name, native]) =>
        overlayHome(native, join(root(options), name), new Set()),
      ),
      overlayHome(pluginsOf(options.environment), plugins, new Set([gate])),
    ]);

    await Promise.all([
      writePrivate(join(plugins, gate, "plugin.json"), { name: gate, version: "1.0.0" }),
      writePrivate(
        join(plugins, gate, "hooks", "hooks.json"),
        settingsHook(options.hook, waitForUserSeconds, { on_failure: "block" }, false),
      ),
    ]);
  },
  launch: (options) => ({
    command: options.binary,
    args: ["acp"],
    environment: {
      ...launchEnvironment({ profileVariable: null, credentials: [] }, options),
      GOOSE_PATH_ROOT: root(options),
      GOOSE_MODE: "approve",
    },
  }),
});
