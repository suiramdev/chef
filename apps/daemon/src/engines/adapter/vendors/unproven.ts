import { describeAgent, launchEnvironment } from "../cli-agent";
import { chefFile, claudeReplies, exitReplies, settingsHook, writePrivate } from "../gate-plugin";
import { waitForUserSeconds } from "../hook-scripts";

const native = { profileVariable: null, credentials: [] };

export const cursor = describeAgent({
  id: "cursor",
  name: "Cursor",
  binary: "cursor-agent",
  installUrl: "https://cursor.com/docs/cli/installation",
  keys: [{ variable: "CURSOR_API_KEY", label: "Cursor" }],
  approvals: "best-effort",
  launch: (options) => ({
    command: options.binary,
    args: ["--trust", "acp"],
    environment: launchEnvironment(native, options),
  }),
});

export const droid = describeAgent({
  id: "droid",
  name: "Factory Droid",
  binary: "droid",
  installUrl: "https://docs.factory.ai/cli/getting-started/quickstart",
  keys: [{ variable: "FACTORY_API_KEY", label: "Factory" }],
  homeDirectory: ".factory",
  gate: "hook",
  approvals: "best-effort",
  replies: claudeReplies,
  prepare: (options) =>
    writePrivate(
      chefFile(options, "settings.json"),
      settingsHook(options.hook, waitForUserSeconds),
    ),
  launch: (options) => ({
    command: options.binary,
    args: ["exec", "--output-format", "acp", "--settings", chefFile(options, "settings.json")],
    environment: {
      ...launchEnvironment(native, options),
      DROID_DISABLE_AUTO_UPDATE: "true",
    },
  }),
});

export const qoder = describeAgent({
  id: "qoder",
  name: "Qoder",
  binary: "qodercli",
  installUrl: "https://docs.qoder.com/cli/quick-start",
  gate: "hook",
  approvals: "best-effort",
  replies: claudeReplies,
  prepare: (options) =>
    writePrivate(
      chefFile(options, "settings.json"),
      settingsHook(options.hook, waitForUserSeconds),
    ),
  launch: (options) => ({
    command: options.binary,
    args: ["--acp", "--settings", chefFile(options, "settings.json")],
    environment: launchEnvironment(native, options),
  }),
});

export const devin = describeAgent({
  id: "devin",
  name: "Devin",
  binary: "devin",
  installUrl: "https://cli.devin.ai/docs",
  homeDirectory: ".local/share/devin",
  gate: "hook",
  approvals: "best-effort",
  replies: exitReplies,
  prepare: (options) =>
    writePrivate(chefFile(options, "devin.json"), settingsHook(options.hook, waitForUserSeconds)),
  launch: (options) => ({
    command: options.binary,
    args: ["--config", chefFile(options, "devin.json"), "acp", "--process-model", "in-process"],
    environment: launchEnvironment(native, options),
  }),
});

export const amp = describeAgent({
  id: "amp",
  name: "Amp",
  binary: "amp-acp",
  installUrl: "https://github.com/tao12345666333/amp-acp",
  keys: [{ variable: "AMP_API_KEY", label: "Amp" }],
  homeDirectory: ".config/amp",
  approvals: "best-effort",
  launch: (options) => ({
    command: options.binary,
    args: [],
    environment: launchEnvironment(native, options),
  }),
});
