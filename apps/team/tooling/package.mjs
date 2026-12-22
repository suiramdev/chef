import { cp, mkdir, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { packageProgram } from "../../../tooling/package-program.mjs";
import { copySqlite } from "../../../tooling/runtime-packages.mjs";

const workspaceDir = fileURLToPath(new URL("../", import.meta.url));

await packageProgram({
  program: "chef-team",
  title: "the Chef team host",
  workspaceDir,
  version: process.env.CHEF_TEAM_BUILD_VERSION,
  stage: async (root, manifest) => {
    const modulesDir = path.join(root, "node_modules");

    await mkdir(modulesDir);
    await cp(path.join(workspaceDir, "dist"), path.join(root, "dist"), { recursive: true });
    await writeFile(path.join(root, "package.json"), JSON.stringify(manifest));
    await copySqlite(modulesDir, createRequire(path.join(workspaceDir, "package.json")));
  },
  probe: 'new (require("better-sqlite3"))(":memory:").close()',
});
