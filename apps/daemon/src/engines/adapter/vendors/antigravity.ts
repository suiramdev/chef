import { describeAgent, launchEnvironment } from "../cli-agent";

export const antigravity = describeAgent({
  id: "antigravity",
  name: "Antigravity",
  binary: "agy",
  installUrl: "https://antigravity.google/download",
  homeDirectory: ".gemini",
  gate: "hook",
  scansEfforts: true,
  launch: (options) => ({
    command: options.binary,
    args: ["acp", "--add-dir", options.hooksDirectory],
    environment: launchEnvironment({ profileVariable: null, credentials: [] }, options),
  }),
});
