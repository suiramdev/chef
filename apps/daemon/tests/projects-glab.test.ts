/// <reference types="bun-types" />

import { afterEach, expect, test } from "bun:test";
import { chmod, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { execute } from "../src/forge/cli-tools";
import { withRepositories } from "../src/projects/clone";
import { inspectRepository } from "../src/projects/repositories";

const saved = {
  GLAB_CONFIG_DIR: process.env.GLAB_CONFIG_DIR,
  XDG_CONFIG_HOME: process.env.XDG_CONFIG_HOME,
  PATH: process.env.PATH,
};

afterEach(() => {
  for (const [key, value] of Object.entries(saved)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

async function gitRepo(remote: string): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), "chef-glab-"));

  await execute("git", ["-c", "init.defaultBranch=main", "init", directory], {
    encoding: "utf8",
    timeout: 5000,
  });

  await execute("git", ["-C", directory, "remote", "add", "origin", remote], {
    encoding: "utf8",
    timeout: 5000,
  });

  return directory;
}

test("inspectRepository treats a glab host without gitlab in the name as GitLab", async () => {
  const config = await mkdtemp(join(tmpdir(), "chef-glab-config-"));
  process.env.GLAB_CONFIG_DIR = config;
  await writeFile(
    join(config, "config.yml"),
    "hosts:\n  git.acme.io:\n    token: glpat-fixture\n",
    { mode: 0o600 },
  );

  const directory = await gitRepo("git@git.acme.io:team/app.git");

  try {
    const repository = await inspectRepository(directory);

    expect(repository.provider).toBe("gitlab");
    expect(repository.owner).toBe("team");
  } finally {
    await rm(directory, { recursive: true, force: true });
    await rm(config, { recursive: true, force: true });
  }
});

test("inspectRepository strips glab subfolder from the imported owner", async () => {
  const config = await mkdtemp(join(tmpdir(), "chef-glab-config-"));
  process.env.GLAB_CONFIG_DIR = config;
  await writeFile(
    join(config, "config.yml"),
    "hosts:\n  git.company.com:\n    token: glpat-fixture\n    subfolder: gitlab\n",
    { mode: 0o600 },
  );

  const directory = await gitRepo("https://git.company.com/gitlab/grp/proj.git");

  try {
    const repository = await inspectRepository(directory);

    expect(repository.provider).toBe("gitlab");
    expect(repository.owner).toBe("grp");
  } finally {
    await rm(directory, { recursive: true, force: true });
    await rm(config, { recursive: true, force: true });
  }
});

test("inspectRepository leaves a self-host unknown without glab config", async () => {
  const config = await mkdtemp(join(tmpdir(), "chef-glab-config-"));
  process.env.GLAB_CONFIG_DIR = config;
  await writeFile(join(config, "config.yml"), "hosts: {}\n", { mode: 0o600 });

  const directory = await gitRepo("git@git.acme.io:team/app.git");

  try {
    const repository = await inspectRepository(directory);

    expect(repository.provider).toBeNull();
    expect(repository.owner).toBeNull();
  } finally {
    await rm(directory, { recursive: true, force: true });
    await rm(config, { recursive: true, force: true });
  }
});

test("withRepositories pins glab to the clone URL host for self-managed instances", async () => {
  const fixtures = dirname(fileURLToPath(import.meta.url));
  const binDirectory = await mkdtemp(join(tmpdir(), "chef-glab-bin-"));
  const projectDirectory = await mkdtemp(join(tmpdir(), "chef-glab-project-"));
  const log = join(binDirectory, "clone.log");
  const shim = join(binDirectory, "glab");

  await writeFile(
    shim,
    `#!/usr/bin/env node\nimport(${JSON.stringify(join(fixtures, "fixtures", "fake-glab-clone.mjs"))});\n`,
    { mode: 0o755 },
  );

  await chmod(shim, 0o755);

  process.env.PATH = `${binDirectory}:${saved.PATH ?? ""}`;
  process.env.FAKE_GLAB_CLONE_LOG = log;

  try {
    await withRepositories(
      [{ type: "clone", provider: "gitlab", url: "https://git.acme.io/team/app.git" }],
      projectDirectory,
      async () => {},
      new AbortController().signal,
    );

    const entries = (await readFile(log, "utf8"))
      .split("\n")
      .filter(Boolean)
      .map((line) => JSON.parse(line));

    const clone = entries.find((entry) => entry.args[0] === "repo" && entry.args[1] === "clone");

    expect(clone?.host).toBe("git.acme.io");
  } finally {
    delete process.env.FAKE_GLAB_CLONE_LOG;
    await rm(binDirectory, { recursive: true, force: true });
    await rm(projectDirectory, { recursive: true, force: true });
  }
});
