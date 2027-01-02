import { spawn, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { cp } from "node:fs/promises";
import { createConnection } from "node:net";
import path from "node:path";

import { type Command, decodeResponse, type Response } from "@chef/protocol";
import { type Duration, Effect, Option, Schedule, Schema } from "effect";
import WebSocket from "ws";

export type Sent = Command | { readonly type: "hello"; readonly protocolVersion: number };

export type DaemonClient = {
  readonly pushes: ReadonlyArray<Response>;
  readonly closed: Promise<number>;
  readonly request: (command: Sent) => Effect.Effect<Response, Error>;
  readonly close: () => void;
};

export type Daemon = {
  readonly unix: () => Effect.Effect<DaemonClient, Error>;
  readonly tcp: (address: string, token: string) => Effect.Effect<DaemonClient, Error>;
  // SAFETY: a daemon still running after the grace is killed, so a hung shutdown fails its test without outliving it; true means it exited on its own.
  readonly shutDown: (grace: Duration.Input) => Effect.Effect<boolean>;
  readonly exited: Effect.Effect<void>;
};

const daemonEntry = process.argv[2]!;
const marketplace = process.env.CHEF_TEST_MARKETPLACE;

export const downloadedMarketplace = (dataDir: string) => path.join(dataDir, "marketplace-catalog");

async function addMarketplace(dataDir: string): Promise<void> {
  if (marketplace !== undefined)
    await cp(marketplace, downloadedMarketplace(dataDir), { recursive: true });
}

const decodeId = Schema.decodeUnknownOption(Schema.Struct({ id: Schema.String }));

async function stopDaemon(daemon: ChildProcess): Promise<void> {
  if (daemon.exitCode !== null || daemon.signalCode !== null) return;
  const exited = once(daemon, "exit");
  daemon.kill("SIGTERM");
  await exited;
}

async function killDaemon(daemon: ChildProcess): Promise<void> {
  if (daemon.exitCode !== null || daemon.signalCode !== null) return;
  const exited = once(daemon, "exit");
  daemon.kill("SIGKILL");
  await exited;
}

export function open(create: () => WebSocket): Promise<DaemonClient> {
  const { promise, resolve, reject } = Promise.withResolvers<DaemonClient>();
  const socket = create();
  const pushes: Array<Response> = [];
  const pending = new Map<string, PromiseWithResolvers<Response>>();
  const closed = Promise.withResolvers<number>();
  let next = 0;

  socket.on("close", (code) => {
    closed.resolve(code);

    for (const reply of pending.values())
      reply.reject(new Error("The daemon closed the connection"));

    pending.clear();
  });

  socket.on("message", (data) => {
    const message = JSON.parse(data.toString());
    const id = Option.getOrUndefined(decodeId(message))?.id;
    const response = decodeResponse(message);

    if (id === undefined) {
      pushes.push(response);

      return;
    }

    pending.get(id)?.resolve(response);
    pending.delete(id);
  });

  socket.once("open", () =>
    resolve({
      pushes,
      closed: closed.promise,
      request: (command) =>
        Effect.tryPromise({
          try: () => {
            const id = `request-${++next}`;
            const reply = Promise.withResolvers<Response>();
            pending.set(id, reply);
            socket.send(JSON.stringify({ id, command }));

            return reply.promise;
          },
          catch: (cause) => new Error(`${command.type} failed`, { cause }),
        }),
      close: () => socket.close(),
    }),
  );

  socket.once("error", reject);

  return promise;
}

const retried = <A>(daemon: ChildProcess, connect: () => Promise<A>) =>
  Effect.tryPromise({
    try: connect,
    catch: (cause) =>
      daemon.exitCode === null
        ? new Error("The daemon isn't listening yet", { cause })
        : new Error(`The daemon exited with ${daemon.exitCode}`),
  }).pipe(Effect.retry({ schedule: Schedule.spaced("100 millis"), times: 200 }));

export const withDaemon = <A, E>(
  dataDir: string,
  environment: NodeJS.ProcessEnv,
  use: (daemon: Daemon) => Effect.Effect<A, E>,
) =>
  Effect.acquireUseRelease(
    Effect.promise(async () => {
      if (environment.CHEF_MARKETPLACE_URL === undefined) await addMarketplace(dataDir);

      return spawn(process.execPath, [daemonEntry], {
        stdio: "ignore",
        env: {
          CHEF_AGENTS: "claude,codex,opencode,antigravity",
          CHEF_CLAUDE_PATH: "/nonexistent/claude",
          CHEF_CODEX_PATH: "/nonexistent/codex",
          CHEF_OPENCODE_PATH: "/nonexistent/opencode",
          CHEF_ANTIGRAVITY_PATH: "/nonexistent/agy",
          CHEF_CONNECTOR_CATALOG_URL: "http://127.0.0.1:9/catalog.json",
          CHEF_MARKETPLACE_URL: "http://127.0.0.1:9/marketplace.json",
          ...environment,
          CHEF_DATA_DIR: dataDir,
          CHEF_PROJECTS_DIR: path.join(dataDir, "projects"),
        },
      });
    }),
    (daemon) =>
      use({
        unix: () =>
          retried(daemon, () =>
            open(
              () =>
                new WebSocket("ws://localhost/", {
                  createConnection: () => createConnection(path.join(dataDir, "daemon.sock")),
                }),
            ),
          ),
        tcp: (address, token) =>
          retried(daemon, () =>
            open(
              () =>
                new WebSocket(`ws://${address}/`, {
                  headers: { Authorization: `Bearer ${token}` },
                }),
            ),
          ),
        exited: Effect.promise(async () => {
          if (daemon.exitCode === null && daemon.signalCode === null) await once(daemon, "exit");
        }),
        shutDown: (grace) =>
          Effect.promise(() => stopDaemon(daemon)).pipe(
            Effect.as(true),
            Effect.timeoutOrElse({
              duration: grace,
              orElse: () => Effect.promise(() => killDaemon(daemon)).pipe(Effect.as(false)),
            }),
          ),
      }),
    (daemon) => Effect.promise(() => stopDaemon(daemon)),
  );
