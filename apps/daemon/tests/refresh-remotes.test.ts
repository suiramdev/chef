/// <reference types="bun-types" />

import { afterEach, beforeEach, expect, test } from "bun:test";
import { chmod, copyFile, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import type { Project, Repository, RepositoryLocation } from "@chef/domain";

import { execute } from "../src/forge/cli-tools";
import { refreshRepositoryRemotes } from "../src/projects/refresh-remotes";

const fixture = fileURLToPath(new URL("./fixtures/fake-gh.mjs", import.meta.url));
const saved = { ...process.env };
const projectId = "00000000-0000-4000-8000-000000000001";
const repositoryId = "00000000-0000-4000-8000-000000000002";

let directory: string;
let checkout: string;

beforeEach(async () => {
  directory = await mkdtemp(path.join(tmpdir(), "chef-remotes-"));
  checkout = path.join(directory, "app");
  const bin = path.join(directory, "bin");

  await mkdir(bin);
  await copyFile(fixture, path.join(bin, "gh"));
  await chmod(path.join(bin, "gh"), 0o755);
  await execute("git", ["init", checkout]);

  process.env.FAKE_GH_ROUTES = path.join(directory, "routes.json");
  process.env.FAKE_GH_LOG = path.join(directory, "gh.log");
  process.env.GLAB_CONFIG_DIR = directory;
  process.env.PATH = `${bin}${path.delimiter}${saved.PATH ?? ""}`;
});

afterEach(async () => {
  process.env = { ...saved };
  await rm(directory, { recursive: true, force: true });
});

const renamed = {
  name: "app",
  full_name: "new-owner/app",
  html_url: "https://github.com/new-owner/app",
  owner: { login: "new-owner", avatar_url: "https://avatars.example.com/2?v=4" },
};

async function refresh(stored: string, origin: string, routes: Record<string, typeof renamed>) {
  await execute("git", ["-C", checkout, "remote", "add", "origin", origin]);
  await writeFile(
    path.join(directory, "routes.json"),
    JSON.stringify({ mode: "ok", routes, graphql: [] }),
  );

  const repository: Repository = {
    id: repositoryId,
    projectId,
    name: "My app",
    repositoryPath: checkout,
    remoteUrl: stored,
    provider: "github",
    owner: "old-owner",
    avatarUrl: null,
    baseBranch: null,
  };

  const project: Project = {
    id: projectId,
    name: "App",
    image: null,
    archivedAt: null,
    repositories: [repository],
  };

  const saves: RepositoryLocation[] = [];
  const updated = await refreshRepositoryRemotes(
    {
      snapshot: async () => ({ projects: [project] }),
      relocateRepository: async (_project, _repository, location) => {
        saves.push(location);

        return "relocated";
      },
    },
    new AbortController().signal,
  );

  return { updated, saves };
}

const old = "https://github.com/old-owner/app.git";
const current = "https://github.com/new-owner/app.git";

test.each([
  ["the checkout's origin was updated", current, "GET repos/new-owner/app"],
  ["the checkout still uses the old name", old, "GET repos/old-owner/app"],
])("a renamed repository is saved under its new name when %s", async (_case, origin, route) => {
  const { updated, saves } = await refresh(old, origin, { [route]: renamed });

  expect(updated).toBe(true);
  expect(saves).toMatchObject([
    {
      name: "My app",
      remoteUrl: current,
      owner: "new-owner",
      avatarUrl: "https://avatars.example.com/2",
    },
  ]);
});

test("a saved new name survives when GitHub can't be reached and origin is still the old one", async () => {
  expect(await refresh(current, old, {})).toEqual({ updated: false, saves: [] });
});
