#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import { appendFileSync } from "node:fs";

const args = process.argv.slice(2);

appendFileSync(
  process.env.FAKE_GLAB_CLONE_LOG,
  `${JSON.stringify({ args, host: process.env.GITLAB_HOST ?? null })}\n`,
);

if (args[0] === "repo" && args[1] === "clone") {
  const destination = args[3];

  execFileSync("git", ["-c", "init.defaultBranch=main", "init", destination], { stdio: "ignore" });
  execFileSync("git", ["-C", destination, "remote", "add", "origin", args[2]], { stdio: "ignore" });
  process.exit(0);
}

process.exit(1);
