/// <reference types="bun-types" />

import { afterEach, expect, test } from "bun:test";
import { execFile } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { mkdtemp, realpath, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

import { copyFiles, refusedFile, runSetupCommand } from "../src/missions/worktree-setup";
import { externalFlags } from "./node-externals";

const execute = promisify(execFile);
const directories: string[] = [];
const { signal } = new AbortController();
const onWindows = process.platform === "win32";

afterEach(async () => {
  for (const directory of directories.splice(0))
    await rm(directory, { recursive: true, force: true, maxRetries: 5 });
});

async function folders() {
  const root = await realpath(await mkdtemp(path.join(tmpdir(), "chef-worktree-setup-")));

  directories.push(root);
  const repository = path.join(root, "repository");
  const worktree = path.join(root, "worktree");

  mkdirSync(path.join(repository, ".git"), { recursive: true });
  mkdirSync(worktree);

  return { root, repository, worktree };
}

function put(directory: string, file: string, content: string) {
  mkdirSync(path.dirname(path.join(directory, file)), { recursive: true });
  writeFileSync(path.join(directory, file), content);
}

const kept = (directory: string, file: string) => readFileSync(path.join(directory, file), "utf8");

test("files and folders are copied, a missing one is reported, and nothing is replaced", async () => {
  const { repository, worktree } = await folders();

  put(repository, ".env", "KEY=1");
  put(repository, "apps/api/.env.local", "KEY=2");
  put(repository, "cache/deep/value", "from the repository");
  put(repository, "cache/kept", "from the repository");
  put(worktree, "cache/kept", "from the branch");

  const problems = await copyFiles(
    repository,
    worktree,
    [".env", "gone.txt", "./apps/api/.env.local", "cache/"],
    signal,
  );

  expect(problems).toEqual(["gone.txt wasn't copied: it doesn't exist."]);
  expect(kept(worktree, ".env")).toBe("KEY=1");
  expect(kept(worktree, "apps/api/.env.local")).toBe("KEY=2");
  expect(kept(worktree, "cache/deep/value")).toBe("from the repository");
  expect(kept(worktree, "cache/kept")).toBe("from the branch");
});

test("a path outside the repository or inside .git is refused", async () => {
  const { root, repository, worktree } = await folders();

  put(root, "secret", "outside");
  put(repository, ".git/config", "inside .git");

  const refused = [
    "../secret",
    "a/../../secret",
    path.join(root, "secret"),
    ".git/config",
    ".GIT",
    ".",
  ];

  for (const file of refused) {
    expect(await refusedFile(repository, file)).not.toBeNull();
    expect(await copyFiles(repository, worktree, [file], signal)).toHaveLength(1);
  }

  expect(await refusedFile(repository, ".env")).toBeNull();
  expect(existsSync(path.join(worktree, "secret"))).toBe(false);
});

test.skipIf(onWindows)(
  "symbolic links never lead out of the repository or the worktree",
  async () => {
    const { root, repository, worktree } = await folders();
    const outside = path.join(root, "outside");

    put(outside, "secret", "outside");
    put(repository, ".git/config", "inside .git");
    put(repository, "config/.env", "KEY=1");
    put(repository, "cache/value", "1");
    await symlink("../outside/secret", path.join(repository, "leaves"));
    await symlink(".git", path.join(repository, "enters"));
    await symlink("value", path.join(repository, "cache/stays"));
    await symlink("../../outside/secret", path.join(repository, "cache/leaves"));
    await symlink(outside, path.join(worktree, "config"));

    expect(await refusedFile(repository, "leaves")).not.toBeNull();
    expect(await refusedFile(repository, "enters/config")).not.toBeNull();

    expect(
      await copyFiles(
        repository,
        worktree,
        ["leaves", "enters/config", "config/.env", "cache"],
        signal,
      ),
    ).toHaveLength(4);

    expect(existsSync(path.join(worktree, "leaves"))).toBe(false);
    expect(existsSync(path.join(worktree, "enters"))).toBe(false);
    expect(existsSync(path.join(outside, ".env"))).toBe(false);
    expect(existsSync(path.join(worktree, "cache/leaves"))).toBe(false);
    expect(kept(worktree, "cache/stays")).toBe("1");
  },
);

const child = `
import { spawn } from "node:child_process";
import { writeFileSync } from "node:fs";
if (process.argv[2]) { writeFileSync("pid", String(process.pid)); console.log("child ready"); setInterval(() => {}, 1000); }
else { spawn(process.execPath, [process.argv[1], "child"], { stdio: "inherit" }); setInterval(() => {}, 1000); }
`;

const running = (pid: number) => {
  try {
    return process.kill(pid, 0);
  } catch {
    return false;
  }
};

async function gone(directory: string) {
  const pid = Number(kept(directory, "pid"));

  while (running(pid)) await new Promise((resolve) => setImmediate(resolve));
}

test("a command past its limit is stopped with every process it started, and reported", async () => {
  const { worktree } = await folders();

  put(worktree, "hang.mjs", child);

  const result = await runSetupCommand({
    command: "node hang.mjs",
    cwd: worktree,
    environment: process.env,
    signal,
    onOutput: () => {},
    timeoutMs: 3_000,
  });

  expect(result.problem).toStartWith("was stopped after");
  expect(result.output).toContain("child ready");

  await gone(worktree);
}, 20_000);

test("stopping the mission stops the command and every process it started", async () => {
  const { worktree } = await folders();
  const controller = new AbortController();

  put(worktree, "hang.mjs", child);

  await expect(
    runSetupCommand({
      command: "node hang.mjs",
      cwd: worktree,
      environment: process.env,
      signal: controller.signal,
      onOutput: (output) => {
        if (output.includes("child ready")) controller.abort(new Error("Run stopped by you."));
      },
    }),
  ).rejects.toThrow("Run stopped by you.");

  await gone(worktree);
}, 20_000);

test("new, existing, forked and added worktrees are set up once, before the agent's first turn", async () => {
  const directory = await realpath(await mkdtemp(path.join(tmpdir(), "chef-worktree-setup-node-")));

  directories.push(directory);
  const outfile = path.join(directory, "worktree-setup.mjs");

  await execute(process.execPath, [
    "build",
    fileURLToPath(new URL("./fixtures/worktree-setup.ts", import.meta.url)),
    "--target=node",
    "--format=esm",
    `--outfile=${outfile}`,
    ...externalFlags(),
  ]);

  await symlink(
    fileURLToPath(new URL("../../../node_modules", import.meta.url)),
    path.join(directory, "node_modules"),
    "dir",
  );

  const { stdout } = await execute("node", [outfile], { timeout: 60_000, maxBuffer: 1024 * 1024 });

  process.stdout.write(stdout);
}, 70_000);
