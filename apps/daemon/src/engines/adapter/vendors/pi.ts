import { chmod } from "node:fs/promises";
import { createRequire } from "node:module";

import { Predicate } from "effect";

import { describeAgent, launchEnvironment } from "../cli-agent";
import { blockReplies, chefFile, writePrivate } from "../gate-plugin";
import { piExtension } from "../pi-extension";

const require = createRequire(import.meta.url);

const windows = process.platform === "win32";

const shim = (binary: string, extension: string) =>
  windows
    ? `@"${binary}" -e "${extension}" %*\r\n`
    : `#!/bin/sh\nexec '${binary.replaceAll("'", `'\\''`)}' -e '${extension.replaceAll("'", `'\\''`)}' "$@"\n`;

const shimName = windows ? "pi.cmd" : "pi";

export const pi = describeAgent({
  id: "pi",
  name: "Pi",
  binary: "pi",
  installUrl: "https://pi.dev",
  homeDirectory: ".pi/agent",
  gate: "hook",
  replies: blockReplies,
  configuresTools: true,
  takesServers: false,
  prepare: async (options) => {
    const extension = chefFile(options, "chef.mjs");

    await Promise.all([
      writePrivate(extension, piExtension),
      writePrivate(chefFile(options, shimName), shim(options.binary, extension)),
    ]);

    await chmod(chefFile(options, shimName), 0o700);
  },
  launch: (options) => ({
    command: process.execPath,
    args: [require.resolve("pi-acp")],
    environment: {
      ...launchEnvironment({ profileVariable: null, credentials: [] }, options),
      PI_ACP_PI_COMMAND: chefFile(options, shimName),
      CHEF_MCP_SERVERS: JSON.stringify(
        options.servers.flatMap((server) =>
          Predicate.hasProperty(server, "url") ? [{ name: server.name, url: server.url }] : [],
        ),
      ),
    },
  }),
});
