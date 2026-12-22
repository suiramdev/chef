import { fileURLToPath } from "node:url";

import { fail, packageProgram } from "../../../tooling/package-program.mjs";
import { stageDaemonRuntime } from "./stage-runtime.mjs";

const [major, minor] = process.versions.node.split(".").map(Number);

if (major < 22 || (major === 22 && minor < 19))
  fail(`Pi needs Node 22.19 or later; this build runs Node ${process.version}.`);

await packageProgram({
  program: "chef-daemon",
  title: "the Chef daemon",
  workspaceDir: fileURLToPath(new URL("../", import.meta.url)),
  version: process.env.CHEF_DAEMON_BUILD_VERSION,
  stage: stageDaemonRuntime,
  probe: 'new (require("better-sqlite3"))(":memory:").close(); require("node-pty")',
});
