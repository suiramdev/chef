import { chmod, mkdir } from "node:fs/promises";
import { join, resolve } from "node:path";

import { Effect, Exit, Option, Scope } from "effect";
import { initLogger } from "evlog";

import { acquireLock } from "./server/daemon-lock";
import { reportError } from "./server/report-error";
import { serve } from "./server/serve";
import { attempt, runPromise } from "./shared/errors";

initLogger({ env: { service: "chef-daemon" } });

const start = Effect.gen(function* () {
  process.umask(0o077);
  const home = process.env.HOME ?? process.cwd();
  const dataDir = resolve(process.env.CHEF_DATA_DIR ?? join(home, ".chef"));
  const projectsDir = resolve(process.env.CHEF_PROJECTS_DIR ?? join(home, ".chef", "projects"));

  // SAFETY: terminals and agents inherit this environment; a dev Chef started from one of them must use its own checkout's data, not take over this daemon's socket and lock.
  const socketPath = resolve(process.env.CHEF_DAEMON_SOCKET ?? join(dataDir, "daemon.sock"));

  delete process.env.CHEF_DATA_DIR;
  delete process.env.CHEF_PROJECTS_DIR;
  delete process.env.CHEF_DAEMON_SOCKET;

  yield* attempt(() => mkdir(dataDir, { recursive: true, mode: 0o700 }));
  yield* attempt(() => chmod(dataDir, 0o700));
  const releaseLock = yield* acquireLock(join(dataDir, "daemon.lock"));

  if (Option.isNone(releaseLock)) return;

  const scope = yield* Scope.make();
  yield* Scope.addFinalizer(scope, Effect.orDie(releaseLock.value));
  yield* serve(scope, dataDir, socketPath, projectsDir).pipe(
    Effect.onError((cause) => Scope.close(scope, Exit.failCause(cause))),
  );
});

runPromise(start).catch((cause: unknown) => {
  reportError("daemon_startup_failed", cause);
  process.exitCode = 1;
});
