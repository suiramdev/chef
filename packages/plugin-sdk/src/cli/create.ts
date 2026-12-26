import { existsSync } from "node:fs";
import { copyFile, mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { PluginId } from "@chef/domain";
import { Schema } from "effect";

import { sdkVersion } from "../version";
import { Failure } from "./failure";
import type { Part } from "./project";

const sdkName = "@chef/plugin-sdk";
const packageRoot = new URL("../", import.meta.url);
const vendored = "chef-plugin-sdk.tgz";
const isId = Schema.is(PluginId);
const Package = Schema.fromJsonString(Schema.Struct({ name: Schema.String }));

const app = (id: string, name: string) => `import { definePlugin } from "${sdkName}/app";

export default definePlugin((chef) => {
  chef.page({
    id: "home",
    title: ${JSON.stringify(name)},
    sidebar: true,
    component() {
      const missions = chef.useSnapshot()?.missions ?? [];

      return <p className="${id}">You have {missions.length} missions.</p>;
    },
  });

  chef.styles(".${id} { margin: auto; color: var(--muted-foreground); }");
});
`;

const daemon = `import { definePlugin } from "${sdkName}/daemon";

export default definePlugin((chef) => {
  chef.method("visits", async () => {
    const visits = ((await chef.storage.get<number>("visits")) ?? 0) + 1;

    await chef.storage.set("visits", visits);

    return visits;
  });
});
`;

const tsconfig = (parts: ReadonlySet<Part>) => ({
  compilerOptions: {
    target: "ES2022",
    module: "Preserve",
    moduleResolution: "Bundler",
    lib: ["ES2024", "DOM", "DOM.Iterable"],
    jsx: "react-jsx",
    strict: true,
    skipLibCheck: true,
    noEmit: true,
    types: parts.has("daemon") ? ["node"] : [],
  },
  include: ["src"],
});

async function sdkDependency(folder: string): Promise<string> {
  const tarball = fileURLToPath(new URL(vendored, packageRoot));

  if (existsSync(tarball)) {
    await mkdir(path.join(folder, "vendor"));
    await copyFile(tarball, path.join(folder, "vendor", vendored));

    return `file:vendor/${vendored}`;
  }

  const { name } = Schema.decodeUnknownSync(Package)(
    await readFile(new URL("package.json", packageRoot), "utf8"),
  );

  return name === sdkName ? `^${sdkVersion}` : `npm:${name}@^${sdkVersion}`;
}

const titled = (id: string) =>
  id
    .split("-")
    .map((word) => `${word.charAt(0).toUpperCase()}${word.slice(1)}`)
    .join(" ");

export async function create(
  directory: string,
  parts: ReadonlySet<Part>,
  requestedName?: string,
): Promise<string> {
  const folder = path.resolve(directory);
  const id = path.basename(folder).replace(/^chef-/, "");

  if (!isId(id))
    throw new Failure(
      `The folder's name becomes the plug-in's id, so use lowercase letters, digits and "-", not ${path.basename(folder)}.`,
    );

  if (parts.size === 0) throw new Failure("A plug-in needs at least one part.");

  if (existsSync(folder) && (await readdir(folder)).length > 0)
    throw new Failure(`${folder} isn't empty.`);

  await mkdir(path.join(folder, "src"), { recursive: true });

  const name = requestedName ?? titled(id);
  const json = (value: object) => `${JSON.stringify(value, null, 2)}\n`;

  const files: Readonly<Record<string, string | undefined>> = {
    "package.json": json({
      name: `chef-${id}`,
      version: "0.1.0",
      description: "",
      keywords: ["chef-plugin"],
      files: ["dist"],
      type: "module",
      scripts: {
        build: "chef-plugin build",
        dev: "chef-plugin dev",
        check: "tsc && chef-plugin check",
        prepack: "chef-plugin build",
      },
      devDependencies: {
        [sdkName]: await sdkDependency(folder),
        "@types/node": parts.has("daemon") ? "^22.15.0" : undefined,
        "@types/react": "^19.1.10",
        typescript: "^5.9.0",
      },
      chef: {
        id,
        name,
        sdk: `^${sdkVersion}`,
        app: parts.has("app") ? "dist/app.js" : undefined,
        daemon: parts.has("daemon") ? "dist/daemon.js" : undefined,
      },
    }),
    "tsconfig.json": json(tsconfig(parts)),
    ".gitignore": "node_modules\ndist\n",
    "src/app.tsx": parts.has("app") ? app(id, name) : undefined,
    "src/daemon.ts": parts.has("daemon") ? daemon : undefined,
  };

  for (const [file, content] of Object.entries(files))
    if (content !== undefined) await writeFile(path.join(folder, file), content);

  return folder;
}
