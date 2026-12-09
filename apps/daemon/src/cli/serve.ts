import { chmod, mkdir } from "node:fs/promises";
import { join } from "node:path";

import { Effect, Exit, Option, Scope } from "effect";

import { acquireLock } from "../server/daemon-lock";
import { serve } from "../server/serve";
import { attempt } from "../shared/errors";
import type { DaemonConfig } from "./options";

export const describeListen = (listen: DaemonConfig["listen"]): string =>
  listen ? `${listen.host}:${listen.port}` : "off (local socket only)";

export const startDaemon = (config: DaemonConfig) =>
  Effect.gen(function* () {
    process.umask(0o077);

    // SAFETY: terminals and agents inherit this environment; a dev Chef started from one of them must use its own checkout's data, not take over this daemon's socket and lock.
    delete process.env.CHEF_DATA_DIR;
    delete process.env.CHEF_PROJECTS_DIR;
    delete process.env.CHEF_DAEMON_SOCKET;
    delete process.env.CHEF_DAEMON_EXECUTABLE;

    yield* attempt(() => mkdir(config.dataDir, { recursive: true, mode: 0o700 }));
    yield* attempt(() => chmod(config.dataDir, 0o700));
    const releaseLock = yield* acquireLock(join(config.dataDir, "daemon.lock"));

    if (Option.isNone(releaseLock)) {
      console.error(
        `Another Chef daemon already uses ${config.dataDir}; not starting a second one.`,
      );

      return;
    }

    console.log(
      [
        `Chef daemon starting`,
        `  data directory:     ${config.dataDir}`,
        `  projects directory: ${config.projectsDir}`,
        `  socket:             ${config.socketPath}`,
        `  listen:             ${describeListen(config.listen)}`,
      ].join("\n"),
    );

    const scope = yield* Scope.make();
    yield* Scope.addFinalizer(scope, Effect.orDie(releaseLock.value));
    yield* serve(scope, config).pipe(
      Effect.onError((cause) => Scope.close(scope, Exit.failCause(cause))),
    );
  });
