import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";

import { Effect, Schedule } from "effect";

import { withDaemon } from "./daemon-client";

const execute = promisify(execFile);
const dataDir = await mkdtemp(path.join(tmpdir(), "chef-menu-"));
const script = path.join(path.dirname(process.argv[2]!), "menu-bar", "status-item.js");
const environment = { ...process.env, CHEF_SECRET_STORE: "file" };

const menuBarItems = Effect.promise(async () => {
  const { stdout } = await execute("/bin/ps", ["-axo", "pid=,ppid=,command="]);

  return stdout
    .split("\n")
    .filter((line) => line.includes(script))
    .map((line) => {
      const [pid, parent] = line.trim().split(/\s+/);

      return { pid: Number(pid), parent: Number(parent) };
    });
});

const eventually = <A>(read: Effect.Effect<A>, expected: (value: A) => boolean) =>
  read.pipe(
    Effect.flatMap((value) =>
      expected(value) ? Effect.succeed(value) : Effect.fail(new Error(JSON.stringify(value))),
    ),
    Effect.retry({ schedule: Schedule.spaced("100 millis"), times: 150 }),
  );

const daemonPid = Effect.promise(async () =>
  Number(await readFile(path.join(dataDir, "daemon.lock"), "utf8")),
);

await Effect.runPromise(
  withDaemon(dataDir, environment, (daemon) =>
    Effect.gen(function* () {
      const client = yield* daemon.unix();
      const parent = yield* daemonPid;
      const [first] = yield* eventually(menuBarItems, (items) => items.length === 1);

      assert.equal(first?.parent, parent);
      process.kill(first.pid, "SIGKILL");

      yield* eventually(menuBarItems, ([item]) => item !== undefined && item.pid !== first.pid);

      yield* client.request({ type: "set-thread-settings", settings: { menuBarItem: false } });
      yield* eventually(menuBarItems, (items) => items.length === 0);

      yield* client.request({ type: "set-thread-settings", settings: { menuBarItem: true } });
      yield* eventually(menuBarItems, (items) => items.length === 1);

      client.close();
      assert.equal(yield* daemon.shutDown("15 seconds"), true);
      assert.deepEqual(yield* menuBarItems, []);
    }),
  ),
);

const seen = path.join(dataDir, "menu-bar-status");
const connected = path.join(dataDir, "client-connected");

await writeFile(
  script,
  `ObjC.import("Foundation");
globalThis.run = () => {
  const input = $.NSFileHandle.fileHandleWithStandardInput;
  const seen = ${JSON.stringify(seen)};
  const exists = (file) => $.NSFileManager.defaultManager.fileExistsAtPath(file);
  const restarted = exists(seen);
  for (;;) {
    const data = input.availableData;
    if (Number(data.length) === 0) return;
    const text = $.NSString.alloc.initWithDataEncoding(data, $.NSUTF8StringEncoding);
    if (restarted || !ObjC.unwrap(text).includes('"ready":true')) continue;
    while (!exists(${JSON.stringify(connected)})) $.NSThread.sleepForTimeInterval(0.02);
    text.writeToFileAtomicallyEncodingError(seen, true, $.NSUTF8StringEncoding, null);
    $.NSFileHandle.fileHandleWithStandardOutput.writeData(
      $("restart\\n").dataUsingEncoding($.NSUTF8StringEncoding),
    );
  }
};
`,
);

await Effect.runPromise(
  withDaemon(dataDir, environment, (daemon) =>
    Effect.gen(function* () {
      const client = yield* daemon.unix();
      const pid = yield* daemonPid;

      yield* Effect.promise(() => writeFile(connected, ""));
      assert.equal(yield* Effect.promise(() => client.closed), 1012);

      const restarted = yield* daemon.unix();

      assert.equal((yield* restarted.request({ type: "snapshot" })).type, "snapshot");
      assert.equal(yield* daemonPid, pid);
      assert.match(
        yield* Effect.promise(() => readFile(seen, "utf8")),
        /"summary":"No agents running"/,
      );

      restarted.close();
      assert.equal(yield* daemon.shutDown("15 seconds"), true);
    }),
  ),
);

await rm(dataDir, { recursive: true, force: true });
