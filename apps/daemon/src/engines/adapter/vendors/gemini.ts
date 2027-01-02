import { describeAgent, launchEnvironment } from "../cli-agent";
import { chefFile, writePrivate } from "../gate-plugin";

const policy = `[[rule]]
toolName = "*"
decision = "ask_user"
priority = 990

[[rule]]
toolName = "mcp_chef_*"
decision = "allow"
priority = 995
`;

export const gemini = describeAgent({
  id: "gemini",
  name: "Gemini CLI",
  reads: "neither",
  binary: "gemini",
  installUrl: "https://geminicli.com/docs/get-started/installation/",
  keys: [{ variable: "GEMINI_API_KEY", label: "Google Gemini" }],
  prepare: (options) => writePrivate(chefFile(options, "policy.toml"), policy),
  launch: (options) => ({
    command: options.binary,
    args: [
      "--acp",
      "--approval-mode",
      "default",
      "--admin-policy",
      chefFile(options, "policy.toml"),
    ],
    environment: {
      ...launchEnvironment({ profileVariable: null, credentials: [] }, options),
      GEMINI_CLI_TRUST_WORKSPACE: options.trusted ? "true" : undefined,
    },
  }),
});
