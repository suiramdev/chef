import { lstat, unlink } from "node:fs/promises";
import type { Server } from "node:http";
import { connect } from "node:net";

import { Effect, Option } from "effect";

import { attempt, hasErrorCode } from "../shared/errors";
import { lstatIfPresent } from "./daemon-lock";

export const isNamedPipe = (path: string): boolean => path.startsWith("\\\\.\\pipe\\");

export function socketIsLive(path: string): Promise<boolean> {
  const { promise, resolve, reject } = Promise.withResolvers<boolean>();
  const socket = connect(path);
  const finish = (error?: Error) => {
    socket.destroy();

    if (!error || hasErrorCode(error, "ECONNREFUSED") || hasErrorCode(error, "ENOENT")) {
      resolve(!error);
    } else {
      reject(error);
    }
  };

  socket.once("connect", () => finish());
  socket.once("error", finish);
  socket.setTimeout(1000, () => finish(new Error("Timed out probing daemon socket")));

  return promise;
}

export const recoverSocket = (path: string) =>
  Effect.gen(function* () {
    if (isNamedPipe(path)) return;
    const existing = yield* lstatIfPresent(path);

    if (Option.isNone(existing)) return;
    const stat = existing.value;

    if (!stat.isSocket())
      return yield* Effect.fail(new Error("Daemon socket path is not a socket"));

    if (yield* attempt(() => socketIsLive(path)))
      return yield* Effect.fail(new Error("Daemon socket is already in use"));

    const current = yield* attempt(() => lstat(path));

    if (current.dev !== stat.dev || current.ino !== stat.ino)
      return yield* Effect.fail(new Error("Daemon socket changed during startup"));

    yield* attempt(() => unlink(path));
  });

export function listen(server: Server, path: string): Promise<void> {
  const { promise, resolve, reject } = Promise.withResolvers<void>();
  server.once("error", reject);
  server.listen(path, () => {
    server.off("error", reject);
    resolve();
  });

  return promise;
}

export function closeServer(server: Server): Promise<void> {
  const { promise, resolve, reject } = Promise.withResolvers<void>();
  server.close((error) => (error ? reject(error) : resolve()));

  return promise;
}
