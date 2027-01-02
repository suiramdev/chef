import { join } from "node:path";

import { describeAgent, launchEnvironment } from "../cli-agent";
import { serverEntries, writePrivate } from "../gate-plugin";
import { waitForUserSeconds } from "../hook-scripts";

export const cline = describeAgent({
  id: "cline",
  name: "Cline",
  binary: "cline",
  installUrl: "https://docs.cline.bot/cline-cli/installation",
  keys: [{ variable: "CLINE_API_KEY", label: "Cline" }],
  configuresTools: true,
  takesServers: false,
  refusedTools: ["spawn_agent", "ux_verifier"],
  prepare: (options) =>
    writePrivate(join(options.session, "mcp.json"), {
      mcpServers: serverEntries(options, { type: "streamableHttp", timeout: waitForUserSeconds }),
    }),
  launch: (options) => ({
    command: options.binary,
    args: ["--acp"],
    environment: {
      ...launchEnvironment({ profileVariable: null, credentials: [] }, options),
      CLINE_SESSION_BACKEND_MODE: "local",
      CLINE_NO_AUTO_UPDATE: "1",
      CLINE_MCP_SETTINGS_PATH: join(options.session, "mcp.json"),
    },
  }),
});
