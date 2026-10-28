/// <reference types="bun-types" />

import { afterEach, expect, test } from "bun:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { inspectRepository } from "../src/projects";
import { execute } from "../src/tools";

const saved = {
  GLAB_CONFIG_DIR: process.env.GLAB_CONFIG_DIR,
  XDG_CONFIG_HOME: process.env.XDG_CONFIG_HOME,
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
