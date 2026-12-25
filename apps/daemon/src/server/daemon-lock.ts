import type { Stats } from "node:fs";
import { lstat, open, readFile, unlink } from "node:fs/promises";

import { Effect, Option } from "effect";

import { attempt, hasErrorCode, noneOnErrorCode } from "../shared/errors";

export const lstatIfPresent = (path: string) =>
  attempt(() => lstat(path)).pipe(noneOnErrorCode("ENOENT"));

const unlinkIfUnchanged = (path: string, expected: Stats) =>
  Effect.gen(function* () {
    const current = yield* lstatIfPresent(path);

    if (Option.exists(current, (stat) => stat.dev === expected.dev && stat.ino === expected.ino))
      yield* attempt(() => unlink(path));
  });

const createLock = (path: string) =>
  Effect.acquireUseRelease(
    attempt(() => open(path, "wx", 0o600)),
    (handle) =>
      attempt(() => handle.writeFile(String(process.pid))).pipe(
        Effect.andThen(attempt(() => handle.stat())),
        Effect.tapCause(() => attempt(() => unlink(path))),
      ),
    (handle) => Effect.promise(() => handle.close()),
  );

const startupGrace = 30_000;

export const acquireLock = (
  path: string,
  serving: () => Promise<boolean> = () => Promise.resolve(true),
) =>
  Effect.gen(function* () {
    for (let round = 0; round < 20; round++) {
      const created = yield* createLock(path).pipe(noneOnErrorCode("EEXIST"));

      if (Option.isSome(created)) {
        return Option.some(
          unlinkIfUnchanged(path, created.value).pipe(noneOnErrorCode("ENOENT"), Effect.asVoid),
        );
      }

      const existing = yield* lstatIfPresent(path);

      if (Option.isNone(existing)) continue;
      const lock = existing.value;

      if (!lock.isFile() || lock.isSymbolicLink())
        return yield* Effect.fail(new Error("Unsafe daemon lock file"));

      const contents = Option.getOrElse(
        yield* attempt(() => readFile(path, "utf8")).pipe(noneOnErrorCode("ENOENT")),
        () => "",
      );

      const pid = Number(contents);

      if (!contents || !Number.isSafeInteger(pid) || pid <= 0) {
        if (Date.now() - lock.mtimeMs > 2000) {
          yield* unlinkIfUnchanged(path, lock);
        } else {
          yield* Effect.sleep("150 millis");
        }

        continue;
      }

      const signalled =
        pid === process.pid
          ? Option.none()
          : yield* Effect.try({
              try: () => process.kill(pid, 0),
              catch: (cause) => cause,
            }).pipe(
              Effect.catchIf(
                (cause) => hasErrorCode(cause, "EPERM"),
                () => Effect.succeed(true as const),
              ),
              noneOnErrorCode("ESRCH"),
            );

      if (
        Option.isSome(signalled) &&
        (Date.now() - lock.mtimeMs < startupGrace || (yield* attempt(serving)))
      )
        return Option.none();

      yield* unlinkIfUnchanged(path, lock);
    }

    return yield* Effect.fail(new Error("Daemon lock was not released"));
  });
