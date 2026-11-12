/// <reference types="bun-types" />

import { expect, test } from "bun:test";
import { execFile } from "node:child_process";
import { access, mkdir, mkdtemp, readdir, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";

import { Trash } from "../src/missions/trash";
import { DeletionGate } from "../src/threads/deletion-gate";

const execute = promisify(execFile);

test("DeletionGate waits for launches in flight, then refuses new ones until released", async () => {
  const gate = new DeletionGate();
  const launch = Promise.withResolvers<string>();
  const launched = gate.launch(["thread"], "This thread is being deleted.", () => launch.promise);
  let blocked = false;
  const blocking = gate.block(["project", "thread"]).then((release) => {
    blocked = true;

    return release;
  });

  await expect(
    gate.launch(["project"], "This project is being deleted.", async () => "started"),
  ).rejects.toThrow("This project is being deleted.");

  await Promise.resolve();

  expect(blocked).toBe(false);

  launch.resolve("run");

  expect(await launched).toBe("run");

  const release = await blocking;

  await expect(
    gate.launch(["thread"], "This thread is being deleted.", async () => "started"),
  ).rejects.toThrow("This thread is being deleted.");

  release();

  expect(await gate.launch(["thread"], "unused", async () => "started")).toBe("started");
});

test("Trash keeps pending entries restorable, then removes committed worktrees and prunes Git", async () => {
  const directory = await realpath(await mkdtemp(path.join(tmpdir(), "chef-trash-")));

  try {
    const env = {
      ...Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith("GIT_"))),
      GIT_CONFIG_GLOBAL: "/dev/null",
      GIT_CONFIG_NOSYSTEM: "1",
    };

    const git = (...args: string[]) =>
      execute("git", ["-C", repository, ...args], { env }).then(({ stdout }) => stdout);

    const repository = path.join(directory, "repository");
    const worktrees = path.join(directory, "data", "worktrees");
    const kept = path.join(worktrees, "kept", "repository");
    const deleted = path.join(worktrees, "deleted", "repository");
    await mkdir(repository, { recursive: true });
    await git("init", "--initial-branch=main");
    await git(
      "-c",
      "user.name=Chef",
      "-c",
      "user.email=chef@example.invalid",
      "commit",
      "--allow-empty",
      "-m",
      "Initial",
    );

    await mkdir(path.dirname(kept), { recursive: true });
    await mkdir(path.dirname(deleted), { recursive: true });
    await git("worktree", "add", "-b", "kept", "--", kept);
    await git("worktree", "add", "-b", "deleted", "--", deleted);
    await mkdir(path.join(deleted, "node_modules", "package"), { recursive: true });
    await writeFile(path.join(deleted, "node_modules", "package", "index.js"), "");

    const failures: unknown[] = [];
    const trash = new Trash([worktrees], new AbortController().signal, (cause) =>
      failures.push(cause),
    );

    const restored = await trash.move(path.dirname(kept));
    const removed = await trash.move(path.dirname(deleted));

    expect(await trash.move(path.join(worktrees, "missing"))).toBeUndefined();
    expect((await readdir(path.join(worktrees, ".trash"))).sort()).toEqual(["deleted", "kept"]);

    trash.empty();
    await trash.restore(restored!);
    trash.release([removed!]);

    const trashed = path.join(worktrees, ".trash");

    for (let attempt = 0; (await readdir(trashed)).length > 0; attempt++) {
      expect(attempt).toBeLessThan(500);

      await new Promise((resolve) => setTimeout(resolve, 10));
    }

    await access(kept);

    await expect(access(path.dirname(deleted))).rejects.toThrow();
    expect(await git("worktree", "list", "--porcelain")).toContain(kept);
    expect(await git("worktree", "list", "--porcelain")).not.toContain(deleted);
    expect(await git("branch", "--list", "deleted")).not.toBe("");
    expect(failures).toEqual([]);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
