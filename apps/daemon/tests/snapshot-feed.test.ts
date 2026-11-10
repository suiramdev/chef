/// <reference types="bun-types" />

import { expect, test } from "bun:test";

import { SnapshotFeed } from "../src/server/snapshot-feed";

function controlledFeed(interval = 0) {
  const reads: PromiseWithResolvers<number>[] = [];
  const started: PromiseWithResolvers<void>[] = [];
  const published: number[] = [];
  const read = (index: number) => (started[index] ??= Promise.withResolvers<void>());
  const feed = new SnapshotFeed<number>({
    read: () => {
      const pending = Promise.withResolvers<number>();

      read(reads.length).resolve();
      reads.push(pending);

      return pending.promise;
    },
    publish: (snapshot) => published.push(snapshot),
    interval,
  });

  return { feed, reads, published, readStarted: (index: number) => read(index).promise };
}

test("a burst of changes costs two snapshot reads, not one per change", async () => {
  const { feed, reads, published, readStarted } = controlledFeed();
  const burst = Array.from({ length: 50 }, () => feed.changed());

  expect(reads).toHaveLength(1);

  reads[0]!.resolve(1);
  await burst[0];
  await readStarted(1);
  reads[1]!.resolve(2);
  await Promise.all(burst);

  expect(published).toEqual([1, 2]);
  expect(reads).toHaveLength(2);
});

test("a change during a read waits for a snapshot read after it", async () => {
  const { feed, reads, published, readStarted } = controlledFeed();
  const first = feed.changed();
  const during = feed.changed();
  let settled = false;

  void during.then(() => {
    settled = true;
  });

  reads[0]!.resolve(1);
  await first;
  await readStarted(1);

  expect(settled).toBe(false);
  expect(published).toEqual([1]);

  reads[1]!.resolve(2);
  await during;

  expect(published).toEqual([1, 2]);
});

test("a failed read rejects its callers and the next change still publishes", async () => {
  const { feed, reads, published, readStarted } = controlledFeed();
  const failed = feed.changed();

  reads[0]!.reject(new Error("database is closed"));

  await expect(failed).rejects.toThrow("database is closed");

  const next = feed.changed();

  await readStarted(1);
  reads[1]!.resolve(2);
  await next;

  expect(published).toEqual([2]);
});

test("changes inside the interval wait for one later read, and closing lifts the wait", async () => {
  const { feed, reads, published, readStarted } = controlledFeed(3_600_000);
  const first = feed.changed();

  reads[0]!.resolve(1);
  await first;
  const throttled = [feed.changed(), feed.changed()];

  expect(reads).toHaveLength(1);

  feed.close();
  await readStarted(1);
  reads[1]!.resolve(2);
  await Promise.all(throttled);

  expect(published).toEqual([1, 2]);
  expect(reads).toHaveLength(2);
});
