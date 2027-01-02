import { describeAgent, launchEnvironment } from "../cli-agent";
import { chefFile, claudeReplies, settingsHook, writePrivate } from "../gate-plugin";
import { waitForUserSeconds } from "../hook-scripts";

export const qwen = describeAgent({
  id: "qwen",
  name: "Qwen Code",
  toolsHint:
    "Chef's tools, such as send_message, come from the MCP server named chef. Find them with tool_search and call them, for example mcp__chef__send_message.",
  binary: "qwen",
  installUrl: "https://qwenlm.github.io/qwen-code-docs/",
  keys: [
    { variable: "DASHSCOPE_API_KEY", label: "Alibaba Cloud" },
    { variable: "BAILIAN_CODING_PLAN_API_KEY", label: "Alibaba coding plan" },
  ],
  gate: "hook",
  replies: {
    ...claudeReplies,
    allowed: {
      hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "allow" },
    },
  },
  prepare: (options) =>
    writePrivate(chefFile(options, "settings.json"), {
      disableAllHooks: false,
      ...settingsHook(options.hook, waitForUserSeconds * 1000, {
        name: `chef-${options.gateId}`,
        onFailure: "block",
      }),
    }),
  launch: (options) => ({
    command: options.binary,
    args: ["--acp", "--approval-mode", "default"],
    environment: {
      ...launchEnvironment({ profileVariable: null, credentials: [] }, options),
      QWEN_CODE_SYSTEM_SETTINGS_PATH: chefFile(options, "settings.json"),
      QWEN_CODE_SAFE_MODE: undefined,
    },
  }),
});
