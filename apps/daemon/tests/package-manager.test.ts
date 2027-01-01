/// <reference types="bun-types" />

import { afterEach, beforeEach, expect, test } from "bun:test";
import { execFile } from "node:child_process";
import { chmod, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";

import { isPinned, PackageManager, parseSource, samePackage } from "../src/plugins/package-manager";

const execute = promisify(execFile);
const soup = "https://example.invalid/kitchen/soup";
let directory: string;
let repository: string;
let manager: PackageManager;
let environment: NodeJS.ProcessEnv;

const git = (...args: string[]) => execute("git", ["-C", repository, ...args]);

async function commit(recipe: string, tag?: string) {
  await writeFile(path.join(repository, "recipe.md"), recipe);
  await git("add", ".");
  await git("commit", "--quiet", "--message", recipe);

  if (tag) await git("tag", tag);
}

beforeEach(async () => {
  directory = await realpath(await mkdtemp(path.join(tmpdir(), "chef-package-manager-")));
  repository = path.join(directory, "soup");
  environment = { ...process.env };

  const bin = path.join(directory, "bin");

  await mkdir(repository);
  await mkdir(bin);
  await mkdir(path.join(directory, "packages"));
  await writeFile(
    path.join(bin, "npm"),
    `#!/bin/sh\nprintf '%s|%s\\n' "$PWD" "$*" >> "$HOME/npm.log"\n`,
  );

  await chmod(path.join(bin, "npm"), 0o755);

  for (const name of Object.keys(process.env))
    if (name.startsWith("GIT_")) delete process.env[name];

  Object.assign(process.env, {
    HOME: directory,
    PATH: `${bin}${path.delimiter}${process.env["PATH"]}`,
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_CONFIG_GLOBAL: path.join(directory, "gitconfig"),
    GIT_AUTHOR_NAME: "Chef",
    GIT_AUTHOR_EMAIL: "chef@example.invalid",
    GIT_COMMITTER_NAME: "Chef",
    GIT_COMMITTER_EMAIL: "chef@example.invalid",
    GIT_CONFIG_COUNT: "1",
    GIT_CONFIG_KEY_0: `url.file://${repository}.insteadOf`,
    GIT_CONFIG_VALUE_0: soup,
  });

  await git("init", "--quiet", "--initial-branch=main");
  await commit("salt", "v1");
  manager = new PackageManager(path.join(directory, "packages"));
});

afterEach(async () => {
  for (const name of Object.keys(process.env))
    if (!Object.hasOwn(environment, name)) delete process.env[name];

  Object.assign(process.env, environment);
  await rm(directory, { recursive: true, force: true });
});

const recipe = async (source: string) =>
  readFile(path.join(manager.root(source) ?? "missing", "recipe.md"), "utf8");

const npmCalls = () =>
  readFile(path.join(directory, "npm.log"), "utf8").then(
    (log) => log.trim().split("\n"),
    () => [],
  );

test("A source names a folder, an npm package or a Git repository", () => {
  expect(parseSource("/home/soup")).toEqual({ type: "local", path: "/home/soup" });
  expect(parseSource("npm:@chef/soup@^1.2.0")).toEqual({
    type: "npm",
    name: "@chef/soup",
    version: "^1.2.0",
  });

  expect(parseSource("npm:soup")).toEqual({ type: "npm", name: "soup", version: undefined });

  const folder = path.join("github.com", "kitchen", "soup");

  for (const [source, url, ref] of [
    ["https://github.com/kitchen/soup", "https://github.com/kitchen/soup", undefined],
    ["git:github.com/kitchen/soup@v1", "https://github.com/kitchen/soup", "v1"],
    ["git@github.com:kitchen/soup.git@v1", "git@github.com:kitchen/soup.git", "v1"],
    ["ssh://git@github.com/kitchen/soup.git", "ssh://git@github.com/kitchen/soup.git", undefined],
  ] as const)
    expect(parseSource(source)).toEqual({ type: "git", url, folder, ref });
});

test("A source that could escape its folder or pass options to Git is refused", () => {
  for (const source of [
    "npm:../soup",
    "npm:--prefix=/",
    "https://github.com/soup",
    "git@github.com:kitchen/../../soup",
    "https://github.com/kitchen/%2e%2e%2fsoup",
    "https://github.com/kitchen/soup@--upload-pack=touch",
  ])
    expect(() => parseSource(source)).toThrow();
});

test("A version or a ref pins a package without making it another one", () => {
  for (const [source, pinned] of [
    ["npm:soup", false],
    ["npm:soup@1.0.0", true],
    [soup, false],
    [`${soup}@v1`, true],
    ["/home/soup@v1", false],
  ] as const)
    expect(isPinned(source)).toBe(pinned);

  expect(samePackage("npm:soup@1.0.0", "npm:soup")).toBe(true);
  expect(samePackage(`${soup}.git@v1`, soup)).toBe(true);
  expect(samePackage("git@github.com:kitchen/soup", "https://github.com/kitchen/soup")).toBe(true);
  expect(samePackage("npm:soup", "npm:bread")).toBe(false);
  expect(samePackage("npm:soup", "/soup")).toBe(false);
  expect(samePackage("/soup", "/soup")).toBe(true);
});

test("A local package is used in place and never deleted", async () => {
  expect(manager.root(path.join(directory, "missing"))).toBeUndefined();

  await manager.install(repository);
  await manager.update(repository);
  await manager.remove(repository);

  expect(manager.root(repository)).toBe(repository);
  expect(await recipe(repository)).toBe("salt");
  expect(await manager.updateAvailable(repository)).toBe(false);
});

test("A Git package installs, follows its repository and is removed", async () => {
  expect(manager.root(soup)).toBeUndefined();

  await manager.install(soup);

  expect(await recipe(soup)).toBe("salt");
  expect(await manager.updateAvailable(soup)).toBe(false);

  await commit("pepper");

  expect(await manager.updateAvailable(soup)).toBe(true);

  await writeFile(path.join(manager.root(soup) ?? "missing", "leftover.md"), "crumbs");
  await manager.update(soup);

  expect(await recipe(soup)).toBe("pepper");
  expect(await manager.updateAvailable(soup)).toBe(false);
  await expect(
    readFile(path.join(manager.root(soup) ?? "missing", "leftover.md")),
  ).rejects.toThrow();

  expect(await npmCalls()).toEqual([]);

  await manager.remove(soup);

  expect(manager.root(soup)).toBeUndefined();
});

test("A pinned Git package stays on its ref", async () => {
  await commit("pepper");
  await manager.install(`${soup}@v1`);

  expect(await recipe(soup)).toBe("salt");

  await manager.update(`${soup}@v1`);

  expect(await recipe(soup)).toBe("salt");
  expect(await manager.updateAvailable(`${soup}@v1`)).toBe(false);

  await manager.install(soup);

  expect(await recipe(soup)).toBe("pepper");
});

test("A Git package that can't be installed leaves nothing behind, and a failed update keeps the old one", async () => {
  await expect(manager.install(`${soup}@missing`)).rejects.toThrow();
  expect(manager.root(soup)).toBeUndefined();

  await manager.install(soup);

  await expect(manager.install(`${soup}@missing`)).rejects.toThrow();
  expect(await recipe(soup)).toBe("salt");
});

test("npm installs a package's dependencies, without scripts when they aren't wanted", async () => {
  await writeFile(path.join(repository, "package.json"), '{"name":"soup","version":"1.0.0"}');
  await git("add", ".");
  await git("commit", "--quiet", "--message=Package");

  const packages = path.join(directory, "packages");
  const options = "--legacy-peer-deps --no-audit --no-fund";

  await manager.install(soup);
  await new PackageManager(packages, { scripts: false }).install("npm:bread");
  await manager.update("npm:bread@1.0.0");

  expect(await npmCalls()).toEqual([
    `${manager.root(soup)}|install --omit=dev ${options}`,
    `${path.join(packages, "npm")}|install bread@latest --prefix ${path.join(packages, "npm")} ${options} --ignore-scripts`,
  ]);
});
