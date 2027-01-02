import { describeAgent, launchEnvironment } from "../cli-agent";
import { blockReplies, chefFile, writePrivate } from "../gate-plugin";
import { gateExtension } from "../pi-extension";

export const auggie = describeAgent({
  id: "auggie",
  name: "Augment Code",
  binary: "auggie",
  installUrl: "https://docs.augmentcode.com/cli/overview",
  keys: [{ variable: "AUGMENT_SESSION_AUTH", label: "Augment session" }],
  homeDirectory: ".augment",
  gate: "hook",
  replies: blockReplies,
  prepare: (options) => writePrivate(chefFile(options, "chef.mjs"), gateExtension),
  launch: (options) => ({
    command: options.binary,
    args: ["--acp", "--allow-indexing", "-e", chefFile(options, "chef.mjs")],
    environment: {
      ...launchEnvironment({ profileVariable: null, credentials: [] }, options),
      AUGMENT_DISABLE_AUTO_UPDATE: "1",
    },
  }),
});
