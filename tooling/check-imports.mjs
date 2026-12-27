import { readdir, readFile } from "node:fs/promises";
import path from "node:path";

import ts from "typescript";

const root = path.resolve(import.meta.dirname, "..");

const workspaces = [
  "apps/desktop",
  "apps/daemon",
  "apps/e2e",
  "apps/mobile",
  "apps/website",
  "packages/avatars",
  "packages/client-runtime",
  "packages/domain",
  "packages/protocol",
  "packages/database",
  "packages/plugin-analytics",
  "packages/plugin-sdk",
  "packages/ui",
];

const uiManifest = await readFile(path.join(root, "packages/ui/package.json"), "utf8")
  .then(JSON.parse)
  .catch((error) => {
    if (error.code === "ENOENT") return { exports: {} };
    throw error;
  });

const uiExports = Object.keys(uiManifest.exports).map((entry) => `@chef/ui${entry.slice(1)}`);

const runtimeManifest = JSON.parse(
  await readFile(path.join(root, "packages/client-runtime/package.json"), "utf8"),
);

const runtimeExports = Object.keys(runtimeManifest.exports).map(
  (entry) => `@chef/client-runtime${entry.slice(1)}`,
);

const allowed = {
  "apps/desktop": [
    "@chef/avatars",
    "@chef/domain",
    "@chef/protocol",
    "@chef/plugin-sdk/app",
    "@chef/plugin-sdk/seams",
    "@chef/plugin-sdk/targets",
    ...runtimeExports,
    ...uiExports,
  ],
  "apps/daemon": [
    "@chef/domain",
    "@chef/protocol",
    "@chef/database",
    "@chef/plugin-sdk/bun",
    "@chef/plugin-sdk/daemon",
    "@chef/plugin-sdk/pi",
    "@chef/plugin-sdk/scan",
    "@chef/plugin-sdk/seams",
    "@chef/plugin-sdk/targets",
    "@chef/plugin-sdk/version",
  ],
  "apps/e2e": [],
  "apps/mobile": [
    "@chef/avatars",
    "@chef/domain",
    "@chef/protocol",
    "@chef/plugin-sdk/app",
    ...runtimeExports,
    ...uiExports,
  ],
  "apps/website": [],
  "packages/avatars": ["@chef/domain"],
  "packages/client-runtime": ["@chef/domain", "@chef/protocol"],
  "packages/domain": [],
  "packages/protocol": ["@chef/domain"],
  "packages/database": ["@chef/domain"],
  "packages/plugin-analytics": ["@chef/plugin-sdk/app", ...uiExports],
  "packages/plugin-sdk": ["@chef/domain", "@chef/protocol"],
  "packages/ui": uiExports,
};

const errors = [];

async function walk(dir) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) await walk(path.join(dir, entry.name));
    else if (/\.[cm]?[jt]sx?$/.test(entry.name)) await check(path.join(dir, entry.name));
  }
}

async function check(file) {
  const rel = path.relative(root, file).replaceAll(path.sep, "/");
  const text = await readFile(file, "utf8");
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const owner = workspaces.find((workspace) => rel.startsWith(`${workspace}/`));
  function visit(node) {
    const spec =
      (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier;

    if (spec && ts.isStringLiteral(spec)) {
      const target = spec.text;
      const destination = target.startsWith(".")
        ? path.relative(root, path.resolve(path.dirname(file), target)).replaceAll(path.sep, "/")
        : target;

      const dependency = workspaces.find((workspace) => destination.startsWith(`${workspace}/`));

      if (target.startsWith(".") && dependency && dependency !== owner)
        errors.push(`${rel}: cross-workspace relative import ${target}`);

      if (
        rel.startsWith("apps/desktop/src/renderer/") &&
        (destination.startsWith("apps/daemon/") ||
          destination.startsWith("packages/database/") ||
          target.startsWith("node:") ||
          target === "electron")
      )
        errors.push(`${rel}: renderer imports server module ${target}`);

      if (
        !rel.startsWith("apps/desktop/src/main/") &&
        rel.startsWith("apps/desktop/src/") &&
        ["connection", "links", "pairing"].some(
          (module) => target === `@chef/client-runtime/${module}`,
        )
      )
        errors.push(`${rel}: only Electron main holds server connections and tokens (${target})`);

      if (target.startsWith("@chef/") && !allowed[owner]?.includes(target))
        errors.push(`${rel}: forbidden or deep workspace import ${target}`);
    }

    ts.forEachChild(node, visit);
  }

  visit(source);
}

for (const workspace of workspaces) {
  try {
    await walk(path.join(root, workspace, "src"));
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
}

for (const entry of await readdir(root))
  if (entry.endsWith(".ts")) errors.push(`root TypeScript file: ${entry}`);

if (errors.length) {
  console.error(errors.join("\n"));
  process.exitCode = 1;
} else console.log("Workspace import boundaries OK");
