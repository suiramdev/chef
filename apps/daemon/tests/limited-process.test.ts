/// <reference types="bun-types" />

import { expect, test } from "bun:test";

import { gitProcess, limitedProcess } from "../src/shared/processes";

const tick = () => new Promise((resolve) => setImmediate(resolve));

function blocker() {
  const { promise, resolve } = Promise.withResolvers<void>();

  return { started: false, release: () => resolve(), promise };
}

// SAFETY: fills a pool with runs that hold their slot until released, stopping at the first run that has to wait, so the test never assumes the pool size.
async function saturate(start: (run: () => Promise<void>) => Promise<void>) {
  const runs: Array<ReturnType<typeof blocker>> = [];

  for (;;) {
    const run = blocker();
    runs.push(run);

    void start(() => {
      run.started = true;

      return run.promise;
    }).catch(() => undefined);

    await tick();

    if (!run.started) return { runs, release: () => runs.forEach((item) => item.release()) };
    if (runs.length > 64) throw new Error("The pool never filled up.");
  }
}

test("slow network calls don't hold up quick local Git reads", async () => {
  const network = Array.from({ length: 32 }, () => blocker());

  for (const run of network) void gitProcess(["fetch", "--quiet", "origin"], () => run.promise);
  const forge = await saturate((run) => limitedProcess("forge", run));

  const local = await Promise.race([
    gitProcess(["rev-parse", "--show-toplevel"], async () => "local"),
    new Promise((resolve) => setTimeout(() => resolve("blocked"), 1000)),
  ]);

  network.forEach((run) => run.release());
  forge.release();

  expect(local).toBe("local");
});

test("a cancelled call stops waiting for a Git slot and never starts", async () => {
  const pool = await saturate((run) => gitProcess(["status"], run));
  const controller = new AbortController();
  let started = false;

  const waiting = gitProcess(
    ["status"],
    async () => {
      started = true;
    },
    controller.signal,
  );

  controller.abort(new Error("cancelled"));

  await expect(waiting).rejects.toThrow("cancelled");

  pool.release();
  await tick();

  expect(started).toBe(false);
});

test("removing a worktree never waits behind a full Git pool", async () => {
  const pool = await saturate((run) => gitProcess(["status"], run));

  const removal = await Promise.race([
    gitProcess(["worktree", "remove", "--force", "/tmp/chef-worktree"], async () => "removed"),
    new Promise((resolve) => setTimeout(() => resolve("blocked"), 1000)),
  ]);

  pool.release();

  expect(removal).toBe("removed");
});
