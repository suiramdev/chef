import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";

import { describeAgent, launchEnvironment, type LaunchOptions } from "../cli-agent";
import { writePrivate } from "../gate-plugin";
import { overlayHome } from "../home-overlay";

const configName = "config.toml";

const home = ({ directory }: LaunchOptions) => join(directory, "home");

const rules = `
[[permission.rules]]
decision = "ask"
pattern = "*"
`;

export const askingConfig = (text: string): string =>
  `default_permission_mode = "manual"\n${text.replace(/^\s*default_permission_mode\s*=.*$/gm, "")}\n${rules}`;

export const kimi = describeAgent({
  id: "kimi",
  name: "Kimi Code",
  binary: "kimi",
  installUrl: "https://www.kimi.com/code/docs/en/",
  homeDirectory: ".kimi-code",
  prepare: async (options) => {
    const native =
      options.environment["KIMI_CODE_HOME"] ??
      join(options.environment["HOME"] ?? homedir(), ".kimi-code");

    const text = await readFile(join(native, configName), "utf8").catch(() => "");

    await overlayHome(native, home(options), new Set([configName]));
    await writePrivate(join(home(options), configName), askingConfig(text));
  },
  launch: (options) => ({
    command: options.binary,
    args: ["acp"],
    environment: {
      ...launchEnvironment({ profileVariable: null, credentials: [] }, options),
      KIMI_CODE_HOME: home(options),
    },
  }),
});
