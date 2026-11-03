import type { Stats } from "node:fs";
import { chmod, lstat, mkdir, open, readFile, unlink } from "node:fs/promises";
import { createServer, type IncomingMessage, type Server } from "node:http";
import { connect } from "node:net";
import { join, resolve, sep } from "node:path";
import type { Duplex } from "node:stream";

import { AgentAccountDisabledError, openDatabase } from "@chef/database";
import { projectFolderName, remoteKey, type ThreadWorkspace } from "@chef/domain";
import {
  compatibleProtocol,
  decodeRequest,
  type Push,
  type RemoteAccessCommand,
  requestPayloadLimit,
  Response,
  type Snapshot,
} from "@chef/protocol";
import { Cause, Effect, Result, Exit, Match, Option, Schema, Scope, Semaphore } from "effect";
import { initLogger, log } from "evlog";
import { WebSocketServer, type RawData, type WebSocket } from "ws";

import { activityDays, activitySince } from "./activity";
import { AgentAccountLogins } from "./agent-account-login";
import { AgentAccountError, AgentAccountManager, snapshotAgentAccount } from "./agent-accounts";
import { BotError, Bots, resolveDefaultBotId } from "./bots";
import { readWorkspaceChanges, readWorkspaceFileDiff } from "./changes";
import { CommitMessageWriter } from "./commit-message";
import { ConversationError, ConversationManager } from "./conversations";
import { CookAssistant } from "./cook-assistant";
import { DeletionGate } from "./deletion-gate";
import { DeviceRegistry, RemoteAccessError } from "./devices";
import { DraftAssistant } from "./draft-assistant";
import { EngineOptionUnsupported } from "./engines/EngineOptions";
import { EngineRegistry } from "./engines/EngineRegistry";
import { helloReply } from "./environment";
import { attempt, hasErrorCode, isSystemError, noneOnErrorCode, runPromise } from "./errors";
import { forgeItems } from "./forge-items";
import {
  type ListenerOptions,
  assertSafeAdvertisedUrl,
  normalizeHttpUrl,
  pairingNetwork,
  TcpListener,
} from "./listener";
import { inspectRepository, RepositoryError, withRepositories } from "./projects";
import { listSkills, listWorkspaceFiles } from "./prompt-context";
import {
  createPullRequest,
  mergePullRequest,
  pullRequestBranches,
  threadPullRequests,
  updatePullRequest,
} from "./pull-requests";
import {
  bootListenAddress,
  commandAllowed,
  type ConnectionAccess,
  connectionAccess,
  pushAllowed,
  RemoteGate,
  remoteAuthConfig,
} from "./remote";
import { PromptRephraser } from "./rephrase";
import { secretStoreBackend } from "./secrets";
import {
  createSkill,
  deleteSkill,
  installSkills,
  readSkillDocument,
  removeSkill,
  repositorySkillLocation,
  SkillError,
  skillCatalog,
  updateSkill,
  updateSkills,
  userSkillLocation,
} from "./skills";
import { spending } from "./spending";
import { TerminalError, TerminalManager } from "./terminals";
import { inspectThreadCheckout, repositoryBranches } from "./threads";
import { forgeStatus, listForgeRepositories, listTools, ToolError, updateHarness } from "./tools";
import { Trash, type TrashedEntry } from "./trash";
import { runWorkspaceGit } from "./workspace-git";

initLogger({ env: { service: "chef-daemon" } });

const RequestId = Schema.Struct({ id: Schema.String });

function reportError(action: string, cause: unknown): void {
  const code = Match.value(cause).pipe(
    Match.when(isSystemError, (error) => String(error.code)),
    Match.when(Match.instanceOf(Error), (error) => error.name),
    Match.orElse(() => "unknown"),
  );

  log.error({ action, error: code });
}

const lstatIfPresent = (path: string) => attempt(() => lstat(path)).pipe(noneOnErrorCode("ENOENT"));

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

const acquireLock = (path: string) =>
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

      const signalled = yield* Effect.try({
        try: () => process.kill(pid, 0),
        catch: (cause) => cause,
      }).pipe(noneOnErrorCode("ESRCH"));

      if (Option.isSome(signalled)) return Option.none();

      yield* unlinkIfUnchanged(path, lock);
    }

    return yield* Effect.fail(new Error("Daemon lock was not released"));
  });

function socketIsLive(path: string): Promise<boolean> {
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

const recoverSocket = (path: string) =>
  Effect.gen(function* () {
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

function listen(server: Server, path: string): Promise<void> {
  const { promise, resolve, reject } = Promise.withResolvers<void>();
  server.once("error", reject);
  server.listen(path, () => {
    server.off("error", reject);
    resolve();
  });

  return promise;
}

const refusedUpgrade = {
  401: "Unauthorized",
  403: "Forbidden",
  429: "Too Many Requests",
} as const;

function closeServer(server: Server): Promise<void> {
  const { promise, resolve, reject } = Promise.withResolvers<void>();
  server.close((error) => (error ? reject(error) : resolve()));

  return promise;
}

const serve = (scope: Scope.Closeable, dataDir: string, socketPath: string, projectsDir: string) =>
  Effect.gen(function* () {
    const remoteAuth = remoteAuthConfig(process.env);
    const bootAddress = bootListenAddress(process.env);
    yield* recoverSocket(socketPath);
    const database = yield* attempt(() => openDatabase(join(dataDir, "chef.sqlite")));
    yield* Scope.addFinalizer(
      scope,
      Effect.promise(() => database.close()),
    );

    yield* attempt(() => chmod(join(dataDir, "chef.sqlite"), 0o600));
    yield* attempt(() => database.interruptTerminalSessions());
    yield* attempt(() => database.interruptConversationRuns());
    const server = createServer();
    const sockets = new WebSocketServer({ noServer: true, maxPayload: requestPayloadLimit });
    const access = new WeakMap<WebSocket, ConnectionAccess>();

    server.on("upgrade", (request, socket, head) => {
      sockets.handleUpgrade(request, socket, head, (client) => {
        access.set(client, {
          transport: "unix",
          scopes: ["admin"],
          deviceId: null,
          pairingId: null,
          ip: null,
          client: null,
        });

        sockets.emit("connection", client, request);
      });
    });

    const tcpClients = (matches: (connection: ConnectionAccess) => boolean) =>
      [...sockets.clients].filter((client) => {
        const connection = access.get(client);

        return connection?.transport === "tcp" && matches(connection);
      });

    const shutdownController = new AbortController();
    const requests = new Set<Promise<void>>();
    const threadRefreshes = new Map<string, { semaphore: Semaphore.Semaphore; pending: number }>();
    const closeConnections = Effect.gen(function* () {
      for (const client of sockets.clients) client.terminate();
      if (server.listening) yield* Effect.promise(() => closeServer(server));
      yield* Effect.promise(() => listener.close());
    });

    const store = database;
    const home = process.env.HOME;
    const projectsDirectory =
      home && (projectsDir === home || projectsDir.startsWith(home + sep))
        ? `~${projectsDir.slice(home.length)}`
        : projectsDir;

    const broadcast = (push: Push) => {
      const message = JSON.stringify(Schema.encodeSync(Response)(push));

      for (const client of sockets.clients) {
        const connection = access.get(client);

        if (client.readyState !== client.OPEN) continue;
        if (!connection || !pushAllowed(connection, push)) continue;
        if (client.bufferedAmount > 8 * 1024 * 1024) client.terminate();
        else client.send(message);
      }
    };

    const publishDevices = () =>
      registry.devices().then(
        (devices) => broadcast({ type: "devices-changed", devices }),
        (cause: unknown) => reportError("devices_failed", cause),
      );

    const registry = new DeviceRegistry(store, {
      pairingChanged: (change) => broadcast({ type: "pairing-changed", change }),
      devicesChanged: () => void publishDevices(),
      pairingClosed: (pairingId) => closePairing(pairingId),
      deviceRevoked: (deviceId) => {
        gate.forget((identity) => identity.kind === "device" && identity.deviceId === deviceId);

        for (const client of tcpClients((connection) => connection.deviceId === deviceId))
          client.close(4401, "revoked");
      },
      connectedDevices: () =>
        new Set(
          tcpClients(() => true).flatMap((client) => {
            const deviceId = access.get(client)?.deviceId;

            return deviceId && client.readyState === client.OPEN ? [deviceId] : [];
          }),
        ),
    });

    const closePairing = (pairingId: string) => {
      gate.forget((identity) => identity.kind === "pairing" && identity.pairingId === pairingId);

      for (const client of tcpClients((connection) => connection.pairingId === pairingId))
        client.close(4401, "Pairing closed");
    };

    const gate = new RemoteGate(remoteAuth, {
      authenticate: (bearer) => registry.authenticate(bearer),
      stillValid: (identity) => registry.stillValid(identity),
    });

    const upgradeTcp = async (request: IncomingMessage, socket: Duplex, head: Buffer) => {
      const outcome = await gate.authorizeUpgrade(request).catch((cause: unknown) => {
        reportError("daemon_tcp_failed", cause);

        return { kind: "refused", status: 401, code: "token-refused" } as const;
      });

      if (outcome.kind === "refused") {
        const body = JSON.stringify({ error: outcome.code });
        log.warn({ action: "Chef daemon TCP connection refused", status: outcome.status });
        socket.end(
          `HTTP/1.1 ${outcome.status} ${refusedUpgrade[outcome.status]}\r\nConnection: close\r\nContent-Type: application/json\r\nContent-Length: ${Buffer.byteLength(body)}\r\n\r\n${body}`,
        );

        return;
      }

      if (!listener.listening || socket.destroyed) {
        socket.destroy();

        return;
      }

      sockets.handleUpgrade(request, socket, head, (client) => {
        const connection = connectionAccess(
          outcome.identity,
          request.socket.remoteAddress?.replace(/^::ffff:/, "") ?? null,
        );

        access.set(client, connection);
        sockets.emit("connection", client, request);
        const { deviceId } = connection;

        if (deviceId) {
          client.once("close", () => void publishDevices());
          void registry
            .markSeen(deviceId, connection.ip)
            .catch((cause: unknown) => reportError("device_seen_failed", cause))
            .then(publishDevices);
        }
      });
    };

    let listenerOptions: ListenerOptions = { staticToken: remoteAuth.staticToken !== null };

    if (process.env.CHEF_DAEMON_LOOPBACK_ONLY === "1")
      listenerOptions = {
        ...listenerOptions,
        interfaces: () => ({
          lo: [{ address: "127.0.0.1", family: "IPv4" as const }],
        }),
      };

    const listener = new TcpListener(
      store,
      {
        request: (request, response) =>
          void gate.handleHttp(request, response).catch((cause: unknown) => {
            reportError("daemon_tcp_failed", cause);

            if (!response.headersSent) response.writeHead(500).end();
          }),
        upgrade: (request, socket, head) => void upgradeTcp(request, socket, head),
        closeConnections: () => {
          for (const client of tcpClients(() => true)) client.terminate();
          gate.forget(() => true);
        },
        changed: () => listenerChanged(),
        reportError: (cause) => reportError("daemon_tcp_failed", cause),
      },
      listenerOptions,
    );

    const overlayDomains = (process.env.CHEF_DAEMON_OVERLAY_DOMAINS ?? "")
      .split(",")
      .map((domain) => domain.trim())
      .filter((domain) => domain !== "");

    const listenerChanged = () =>
      broadcast({ type: "remote-listener-changed", listener: listener.status() });

    const handleRemoteAccess = (
      id: string,
      command: Exclude<RemoteAccessCommand, { type: "pair-device" }>,
      connection: ConnectionAccess,
    ): Promise<Response> =>
      Match.value(command).pipe(
        Match.withReturnType<Promise<Response>>(),
        Match.when({ type: "remote-access" }, async () => ({
          id,
          type: "remote-access",
          listener: listener.status(),
          offers: registry.pendingOffers(),
          devices: await registry.devices(),
        })),
        Match.when({ type: "remote-listener" }, async () => ({
          id,
          type: "remote-listener",
          listener: listener.status(),
        })),
        Match.when({ type: "enable-remote-listener" }, async ({ host, port, publicUrl }) => {
          await listener.enable(host, port, publicUrl ?? null);
          registry.cancelAll();
          const status = listener.status();
          log.info({ action: "Chef daemon TCP listener enabled", host, port: status.port });
          listenerChanged();

          return { id, type: "remote-listener", listener: status };
        }),
        Match.when({ type: "disable-remote-listener" }, async () => {
          await listener.disable();
          registry.cancelAll();
          log.info({ action: "Chef daemon TCP listener disabled" });
          listenerChanged();

          return { id, type: "remote-listener", listener: listener.status() };
        }),
        Match.when({ type: "start-pairing" }, async ({ scopes, deviceName, ttlSeconds, url }) => {
          const advertised = listener.url();

          if (!advertised)
            throw new RemoteAccessError(
              "Turn on remote access before pairing a device.",
              "listener-disabled",
            );

          const pairingUrl = url ? normalizeHttpUrl(url, ["http:", "https:"]) : advertised;
          assertSafeAdvertisedUrl(pairingUrl, overlayDomains);

          const started = registry.startPairing(
            {
              scopes,
              deviceName: deviceName ?? null,
              ttlSeconds,
              url: pairingUrl,
              network: pairingNetwork(pairingUrl),
            },
            connection,
          );

          log.info({
            action: "Chef pairing started",
            pairingId: started.offer.id,
            scopes: started.offer.scopes.join(","),
          });

          return { id, type: "pairing-started", ...started };
        }),
        Match.when({ type: "pairing-preview" }, async () => {
          const offer = registry.pendingOffer(connection.pairingId ?? "");
          const machine = await store.machine();

          return {
            id,
            type: "pairing-preview",
            preview: {
              environmentId: machine.id,
              machine,
              url: offer.url,
              network: offer.network,
              scopes: offer.scopes,
              deviceName: offer.deviceName,
              expiresAt: offer.expiresAt,
            },
          };
        }),
        Match.when({ type: "cancel-pairing" }, async ({ pairingId }) => {
          registry.cancelPairing(pairingId);

          return { id, type: "pairing-offers", offers: registry.pendingOffers() };
        }),
        Match.when({ type: "list-devices" }, async () => ({
          id,
          type: "devices",
          devices: await registry.devices(),
        })),
        Match.when({ type: "rename-device" }, async ({ deviceId, name }) => {
          await registry.rename(deviceId, name);

          return { id, type: "devices", devices: await registry.devices() };
        }),
        Match.when({ type: "revoke-device" }, async ({ deviceId }) => {
          await registry.revoke(deviceId);
          log.info({ action: "Chef device revoked", deviceId });

          return { id, type: "devices", devices: await registry.devices() };
        }),
        Match.exhaustive,
      );

    const terminals = new TerminalManager(store, {
      publish: (event) => broadcast({ type: "terminal-event", event }),
      snapshotChanged: async () => {
        broadcast({ type: "snapshot-changed", snapshot: await readSnapshot() });
      },
      reportError: (cause) => reportError("terminal_failed", cause),
    });

    const accounts = new AgentAccountManager(
      store,
      dataDir,
      secretStoreBackend(process.env.CHEF_SECRET_STORE),
    );

    const bots = new Bots(store);

    yield* attempt(() => accounts.sealPlaintextCustomAgents()).pipe(
      Effect.tap((sealed) =>
        sealed > 0
          ? Effect.sync(() => log.info({ action: "custom_acp_agents_sealed", agents: sealed }))
          : Effect.void,
      ),
      Effect.catch((cause) =>
        Effect.sync(() => reportError("custom_acp_agents_seal_failed", cause)),
      ),
    );

    const logins = new AgentAccountLogins(
      accounts,
      (login) => broadcast({ type: "agent-account-login-changed", login }),
      async () => broadcast({ type: "snapshot-changed", snapshot: await readSnapshot() }),
    );

    const conversations = new ConversationManager(store, dataDir, accounts, {
      publish: (event, conversationId) =>
        broadcast({ type: "conversation-event", conversationId, event }),
      snapshotChanged: async () =>
        broadcast({ type: "snapshot-changed", snapshot: await readSnapshot() }),
      reportError: (cause) => reportError("conversation_failed", cause),
    });

    yield* attempt(() => conversations.sweepAttachments());
    const rephraser = new PromptRephraser(store, dataDir, accounts, conversations);
    const draftAssistant = new DraftAssistant(store, dataDir, accounts);
    const commitMessages = new CommitMessageWriter(store, dataDir, accounts);
    const cookAssistant = new CookAssistant(store, dataDir, accounts);

    async function readSnapshot(): Promise<Snapshot> {
      const snapshot = await store.snapshot();
      const customAgents = await store.customAcpAgents();

      return {
        ...snapshot,
        agentAccounts: snapshot.agentAccounts.map((account) =>
          snapshotAgentAccount(account, customAgents),
        ),
        sessions: snapshot.sessions.map((session) =>
          session.kind === "terminal" ? terminals.projectSession(session) : session,
        ),
        activity: conversations.activity(),
        promptQueues: conversations.queues(),
        projectsDirectory,
        defaultBotId: resolveDefaultBotId(snapshot.defaultBotId, snapshot.bots),
      };
    }

    const deletions = new DeletionGate();
    const trash = new Trash(
      ["worktrees", "conversations", "attachments"].map((folder) => join(dataDir, folder)),
      shutdownController.signal,
      (cause) => reportError("trash_cleanup_failed", cause),
    );

    trash.empty();

    const threadDeleting = "This thread is being deleted.";
    const stillRunning = new RepositoryError(
      "Chef couldn't stop every agent and terminal of these threads. Nothing was deleted; try again.",
    );

    const blockingLaunches = <A, E>(keys: ReadonlyArray<string>, use: Effect.Effect<A, E>) =>
      Effect.acquireUseRelease(
        attempt(() => deletions.block(keys)),
        () => use,
        (release) => Effect.sync(release),
      );

    // SAFETY: runs and terminals write into the worktrees and rows deleted next, so they stop first.
    const stopThreads = (threadIds: ReadonlyArray<string>, sessions: Snapshot["sessions"]) =>
      Effect.gen(function* () {
        const ids = new Set(threadIds);

        yield* Effect.forEach(
          [
            ...threadIds.map((threadId) => () => conversations.stop(threadId)),
            ...sessions.flatMap((session) =>
              session.kind === "terminal" &&
              session.status === "running" &&
              ids.has(session.threadId)
                ? [() => terminals.terminate(session.id)]
                : [],
            ),
          ],
          (stop) =>
            attempt(stop).pipe(
              Effect.catch((cause) => Effect.sync(() => reportError("thread_stop_failed", cause))),
            ),
          { concurrency: "unbounded", discard: true },
        ).pipe(
          Effect.timeoutOrElse({
            duration: "30 seconds",
            orElse: () => Effect.fail(stillRunning),
          }),
        );
      });

    const deleteThreads = <E>(
      threadIds: ReadonlyArray<string>,
      remove: Effect.Effect<
        { threadIds: ReadonlyArray<string>; attachmentIds: ReadonlyArray<string> },
        E
      >,
    ) =>
      blockingLaunches(
        threadIds,
        Effect.gen(function* () {
          const started = Date.now();
          yield* stopThreads(threadIds, (yield* attempt(() => store.snapshot())).sessions);
          const stopped = Date.now();
          const worktrees: Array<TrashedEntry & { threadId: string }> = [];
          const restore = (entries: ReadonlyArray<TrashedEntry>) =>
            Effect.forEach(
              entries,
              (entry) =>
                attempt(() => trash.restore(entry)).pipe(
                  Effect.catch((cause) =>
                    Effect.sync(() => reportError("worktree_restore_failed", cause)),
                  ),
                ),
              { discard: true },
            );

          const deleted = yield* Effect.gen(function* () {
            yield* Effect.forEach(
              threadIds,
              (threadId) => {
                const directory = join(dataDir, "worktrees", threadId);

                return attempt(() => trash.move(directory)).pipe(
                  Effect.mapError(
                    () =>
                      new RepositoryError(
                        `Couldn't remove the worktrees at ${directory}. Close programs using them, then try again.`,
                      ),
                  ),
                  Effect.tap((moved) =>
                    Effect.sync(() => {
                      if (moved) worktrees.push({ ...moved, threadId });
                    }),
                  ),
                  Effect.result,
                );
              },
              { concurrency: "unbounded" },
            ).pipe(
              Effect.flatMap((moves) => {
                const failed = moves.find(Result.isFailure);

                return failed ? Effect.fail(failed.failure) : Effect.void;
              }),
            );

            return yield* remove;
          }).pipe(Effect.tapError(() => restore(worktrees)));

          const removed = new Set(deleted.threadIds);
          yield* restore(worktrees.filter((entry) => !removed.has(entry.threadId)));
          const data = yield* Effect.forEach(
            [
              ...deleted.threadIds.map((threadId) => join(dataDir, "conversations", threadId)),
              ...deleted.attachmentIds.map((attachmentId) =>
                join(dataDir, "attachments", attachmentId),
              ),
            ],
            (path) =>
              attempt(() => trash.move(path)).pipe(
                Effect.catch((cause) =>
                  Effect.sync(() => {
                    reportError("thread_data_trash_failed", cause);
                  }),
                ),
              ),
            { concurrency: "unbounded" },
          );

          trash.release([
            ...worktrees.filter((entry) => removed.has(entry.threadId)),
            ...data.flatMap((entry) => (entry ? [entry] : [])),
          ]);

          log.info({
            action: "Chef threads deleted",
            threads: deleted.threadIds.length,
            stopMs: stopped - started,
            deleteMs: Date.now() - stopped,
          });
        }),
      );

    const deleteStoredThreads = (threadIds: ReadonlyArray<string>, match: "archived" | "any") =>
      deleteThreads(
        threadIds,
        attempt(() => store.deleteThreads(threadIds, match)).pipe(
          Effect.flatMap((deleted) =>
            deleted.status === "deleted" ? Effect.succeed(deleted) : Effect.fail(stillRunning),
          ),
        ),
      );

    yield* Scope.addFinalizer(scope, EngineRegistry.stopAll);

    yield* Scope.addFinalizer(
      scope,
      Effect.promise(() => terminals.close()),
    );

    yield* Scope.addFinalizer(
      scope,
      Effect.sync(() => registry.close()),
    );

    yield* Scope.addFinalizer(
      scope,
      Effect.promise(() => conversations.close()),
    );

    yield* Scope.addFinalizer(
      scope,
      Effect.sync(() => rephraser.close()),
    );

    yield* Scope.addFinalizer(
      scope,
      Effect.sync(() => draftAssistant.close()),
    );

    yield* Scope.addFinalizer(
      scope,
      Effect.sync(() => commitMessages.close()),
    );

    yield* Scope.addFinalizer(
      scope,
      Effect.sync(() => cookAssistant.close()),
    );

    yield* Scope.addFinalizer(
      scope,
      Effect.promise(() => logins.close()),
    );

    yield* Scope.addFinalizer(
      scope,
      Effect.sync(() =>
        shutdownController.abort(new RepositoryError("The local service is shutting down.")),
      ).pipe(
        Effect.andThen(
          closeConnections.pipe(
            Effect.ensuring(Effect.promise(() => Promise.allSettled(requests))),
          ),
        ),
      ),
    );

    sockets.on("connection", (socket) => {
      const connection = access.get(socket) ?? {
        transport: "tcp",
        scopes: [],
        deviceId: null,
        pairingId: null,
        ip: null,
        client: null,
      };

      const send = (response: Response) => {
        if (socket.readyState === socket.OPEN)
          socket.send(JSON.stringify(Schema.encodeSync(Response)(response)));
      };

      const handleRequest = (data: RawData, binary: boolean): Promise<void> => {
        const payload: Result.Result<unknown, unknown> = binary
          ? Result.fail(new Error("Binary messages are not supported"))
          : Result.try(() => JSON.parse(data.toString()));

        const id = Result.getSuccess(payload).pipe(
          Option.flatMap(Schema.decodeUnknownOption(RequestId)),
          Option.match({ onNone: () => "", onSome: (request) => request.id }),
        );

        const reply = Effect.gen(function* () {
          const request = decodeRequest(yield* Effect.fromResult(payload));
          const command = request.command;

          if (command.type === "hello") {
            const compatible = compatibleProtocol(command.protocolVersion);
            log.info({
              action: "Chef client said hello",
              client: command.client.kind,
              clientVersion: command.client.version,
              compatible,
            });

            if (compatible) connection.client = command.client;
            const machine = yield* attempt(() => store.machine());
            send(helloReply(id, machine, listener.listening, connection.scopes, process.env));

            return;
          }

          if (connection.transport === "tcp" && connection.client === null) {
            send({
              id,
              type: "error",
              message: "Send hello before any other command.",
              code: "hello-required",
            });

            return;
          }

          if (!commandAllowed(connection, command)) {
            send({
              id,
              type: "error",
              message: `This device isn't allowed to run ${command.type}.`,
              code: "forbidden",
            });

            return;
          }

          if (command.type === "pair-device") {
            const pairingId = connection.pairingId ?? "";
            const paired = yield* attempt(() =>
              registry.pair(pairingId, {
                deviceName: command.deviceName,
                scopes: command.scopes,
                clientKind: connection.client?.kind ?? null,
                platform: command.platform,
                ip: connection.ip,
              }),
            );

            const machine = yield* attempt(() => store.machine());
            log.info({
              action: "Chef device paired",
              deviceId: paired.device.id,
              scopes: paired.device.scopes.join(","),
            });

            send({ id, type: "device-paired", ...paired, environmentId: machine.id, machine });
            closePairing(pairingId);

            return;
          }

          if (
            command.type === "remote-access" ||
            command.type === "remote-listener" ||
            command.type === "enable-remote-listener" ||
            command.type === "disable-remote-listener" ||
            command.type === "start-pairing" ||
            command.type === "pairing-preview" ||
            command.type === "cancel-pairing" ||
            command.type === "list-devices" ||
            command.type === "rename-device" ||
            command.type === "revoke-device"
          ) {
            send(yield* attempt(() => handleRemoteAccess(id, command, connection)));

            return;
          }

          if (
            command.type === "tools" ||
            command.type === "update-harness" ||
            command.type === "agent-account-models" ||
            command.type === "forge-repositories" ||
            command.type === "forge-status"
          ) {
            const response: Response = yield* Match.value(command).pipe(
              Match.withReturnType<Effect.Effect<Response, unknown>>(),
              Match.when({ type: "tools" }, () =>
                attempt(() => listTools()).pipe(
                  Effect.map((tools) => ({ id, type: "tools", tools })),
                ),
              ),
              Match.when({ type: "update-harness" }, ({ harness }) =>
                attempt(() => updateHarness(harness)).pipe(
                  Effect.map((tools) => ({ id, type: "tools", tools })),
                ),
              ),
              Match.when({ type: "agent-account-models" }, ({ agentAccountId }) =>
                attempt(() => accounts.models(agentAccountId, shutdownController.signal)).pipe(
                  Effect.map((models) => ({ id, type: "agent-account-models", models })),
                ),
              ),
              Match.when({ type: "forge-status" }, ({ provider }) =>
                attempt(() => forgeStatus(provider)).pipe(
                  Effect.map((status) => ({ id, type: "forge-status", status })),
                ),
              ),
              Match.when({ type: "forge-repositories" }, ({ query }) =>
                attempt(() => listForgeRepositories(query)).pipe(
                  Effect.map((page) => ({ id, type: "forge-repositories", page })),
                ),
              ),
              Match.exhaustive,
            );

            send(response);

            return;
          }

          if (
            command.type === "thread-pull-requests" ||
            command.type === "create-pull-request" ||
            command.type === "update-pull-request" ||
            command.type === "merge-pull-request" ||
            command.type === "pull-request-branches"
          ) {
            const snapshot = yield* attempt(() => store.snapshot());
            const thread = snapshot.threads.find((item) => item.id === command.threadId);

            if (!thread)
              return yield* Effect.fail(new RepositoryError("This Thread no longer exists."));

            const repositories =
              snapshot.projects.find((item) => item.id === thread.projectId)?.repositories ?? [];

            if (command.type === "create-pull-request") {
              const pullRequest = yield* attempt(() =>
                createPullRequest(thread, repositories, command, shutdownController.signal),
              );

              send({
                id,
                type: "pull-request-created",
                repositoryId: command.repositoryId,
                pullRequest,
              });

              return;
            }

            if (command.type === "update-pull-request" || command.type === "merge-pull-request") {
              const pullRequest = yield* attempt(() =>
                command.type === "update-pull-request"
                  ? updatePullRequest(thread, repositories, command, shutdownController.signal)
                  : mergePullRequest(thread, repositories, command, shutdownController.signal),
              );

              send({
                id,
                type: "pull-request-updated",
                repositoryId: command.repositoryId,
                pullRequest,
              });

              return;
            }

            if (command.type === "pull-request-branches") {
              const branches = yield* attempt(() =>
                pullRequestBranches(thread, repositories, command, shutdownController.signal),
              );

              send({ id, type: "pull-request-branches", branches });

              return;
            }

            const pullRequests = yield* attempt(() =>
              threadPullRequests(thread, repositories, shutdownController.signal),
            );

            send({ id, type: "thread-pull-requests", threadId: thread.id, pullRequests });

            return;
          }

          if (command.type === "activity") {
            const since = activitySince();
            const events = yield* attempt(() => store.activityEvents(command.projectId, since));

            send({ id, type: "activity", days: activityDays(events, since) });

            return;
          }

          if (command.type === "spending") {
            const usage = yield* attempt(() => store.generationUsage());
            const { threads } = yield* attempt(() => store.snapshot());
            const names = new Map(threads.map((thread) => [thread.id, thread.name]));

            send({ id, type: "spending", spending: spending(usage, names) });

            return;
          }

          if (command.type === "forge-items") {
            const { projects } = yield* attempt(() => store.snapshot());
            const items = yield* attempt(() => forgeItems(projects));

            send({ id, type: "forge-items", forgeItems: items });

            return;
          }

          if (command.type === "repository-branches") {
            const repository = (yield* attempt(() => store.snapshot())).projects
              .find((item) => item.id === command.projectId)
              ?.repositories.find((item) => item.id === command.repositoryId);

            if (!repository)
              return yield* Effect.fail(
                new RepositoryError("This Repository no longer belongs to the Project."),
              );

            const listed = yield* attempt(() =>
              repositoryBranches(repository.repositoryPath, shutdownController.signal),
            );

            send({ id, type: "repository-branches", repositoryId: repository.id, ...listed });

            return;
          }

          if (
            command.type === "workspace-changes" ||
            command.type === "workspace-file-diff" ||
            command.type === "workspace-git"
          ) {
            const thread = (yield* attempt(() => store.snapshot())).threads.find(
              (item) => item.id === command.threadId,
            );

            const workspace = thread?.workspaces.find(
              (item) => item.repositoryId === command.repositoryId,
            );

            if (!workspace)
              return yield* Effect.fail(
                new RepositoryError("This Thread has no such Repository workspace."),
              );

            if (command.type === "workspace-changes" || command.type === "workspace-git") {
              const changes = yield* attempt(() =>
                command.type === "workspace-git"
                  ? runWorkspaceGit(workspace, command.action, shutdownController.signal)
                  : readWorkspaceChanges(workspace, shutdownController.signal),
              );

              send({ id, type: "workspace-changes", changes });
            } else {
              const diff = yield* attempt(() =>
                readWorkspaceFileDiff(
                  workspace,
                  command.path,
                  command.staged,
                  shutdownController.signal,
                ),
              );

              send({ id, type: "workspace-file-diff", diff });
            }

            return;
          }

          if (
            command.type === "skill-catalog" ||
            command.type === "read-skill" ||
            command.type === "create-skill" ||
            command.type === "update-skill" ||
            command.type === "delete-skill" ||
            command.type === "install-skill" ||
            command.type === "update-skills" ||
            command.type === "remove-skill"
          ) {
            const snapshot = yield* attempt(() => store.snapshot());
            const account = yield* attempt(() => accounts.account(command.agentAccountId));
            const signal = shutdownController.signal;

            if (command.type !== "skill-catalog") {
              const { target } = command;
              const repository =
                target.type === "repository"
                  ? snapshot.projects
                      .find((item) => item.id === target.projectId)
                      ?.repositories.find((item) => item.id === target.repositoryId)
                  : undefined;

              if (target.type === "repository" && !repository)
                return yield* Effect.fail(
                  new RepositoryError("This Repository no longer belongs to the Project."),
                );

              const location = repository
                ? repositorySkillLocation(repository.repositoryPath, account.configDirectory)
                : userSkillLocation(account.configDirectory);

              if (command.type === "read-skill") {
                const document = yield* attempt(() => readSkillDocument(location, command.name));
                send({ id, type: "skill-document", document });

                return;
              }

              yield* attempt(() =>
                Match.value(command).pipe(
                  Match.when({ type: "create-skill" }, (input) => createSkill(location, input)),
                  Match.when({ type: "update-skill" }, (input) => updateSkill(location, input)),
                  Match.when({ type: "delete-skill" }, ({ name }) => deleteSkill(location, name)),
                  Match.when({ type: "install-skill" }, ({ source }) =>
                    installSkills(location, source, signal),
                  ),
                  Match.when({ type: "update-skills" }, ({ names }) =>
                    updateSkills(location, names, signal),
                  ),
                  Match.when({ type: "remove-skill" }, ({ name }) =>
                    removeSkill(location, name, signal),
                  ),
                  Match.exhaustive,
                ),
              );
            }

            const catalog = yield* attempt(() =>
              skillCatalog({
                configDirectory: account.configDirectory,
                repositories: snapshot.projects
                  .filter((project) => project.archivedAt === null)
                  .flatMap((project) =>
                    project.repositories.map((repository) => ({
                      projectId: project.id,
                      repositoryId: repository.id,
                      path: repository.repositoryPath,
                    })),
                  ),
              }),
            );

            send({ id, type: "skill-catalog", catalog });

            return;
          }

          if (command.type === "search-files" || command.type === "list-skills") {
            const snapshot = yield* attempt(() => store.snapshot());
            const project = snapshot.projects.find((item) => item.id === command.projectId);

            if (!project)
              return yield* Effect.fail(new RepositoryError("This project no longer exists."));

            const thread =
              command.threadId === null
                ? null
                : snapshot.threads.find(
                    (item) => item.id === command.threadId && item.projectId === project.id,
                  );

            if (thread === undefined)
              return yield* Effect.fail(new RepositoryError("This Thread no longer exists."));

            const roots = project.repositories.map((repository) => ({
              repositoryId: repository.id,
              path:
                thread?.workspaces.find((workspace) => workspace.repositoryId === repository.id)
                  ?.workspacePath ?? repository.repositoryPath,
            }));

            if (command.type === "search-files") {
              const files = yield* attempt(() => listWorkspaceFiles(roots, command.query));
              send({ id, type: "files", files });

              return;
            }

            const account = yield* attempt(() => accounts.account(command.agentAccountId));
            const skills = yield* attempt(() =>
              listSkills({
                configDirectory: account.configDirectory,
                repositoryPaths: roots.map((root) => root.path),
              }),
            );

            send({ id, type: "skills", skills });

            return;
          }

          if (command.type === "agent-account-status") {
            const status = yield* attempt(() => accounts.status(command.agentAccountId));
            send({ id, type: "agent-account-status", status });

            return;
          }

          if (command.type === "agent-account-usage") {
            const usage = yield* attempt(() =>
              accounts.usage(command.agentAccountId, shutdownController.signal),
            );

            send({ id, type: "agent-account-usage", usage });

            return;
          }

          if (
            command.type === "start-agent-account-login" ||
            command.type === "start-new-agent-account-login" ||
            command.type === "submit-agent-account-login-code" ||
            command.type === "cancel-agent-account-login"
          ) {
            const login = yield* Match.value(command).pipe(
              Match.when({ type: "start-agent-account-login" }, ({ agentAccountId }) =>
                attempt(() => logins.start(agentAccountId)),
              ),
              Match.when({ type: "start-new-agent-account-login" }, ({ harnessId, name }) =>
                attempt(() => logins.startNew(harnessId, name)),
              ),
              Match.when({ type: "submit-agent-account-login-code" }, ({ agentAccountId, code }) =>
                attempt(async () => logins.submitCode(agentAccountId, code)),
              ),
              Match.when({ type: "cancel-agent-account-login" }, ({ agentAccountId }) =>
                attempt(() => logins.cancel(agentAccountId)),
              ),
              Match.exhaustive,
            );

            send({ id, type: "agent-account-login", login });

            return;
          }

          if (command.type === "rephrase-prompt") {
            const rephrased = yield* attempt(() => rephraser.rephrase(command));
            send({ id, type: "prompt-rephrased", ...rephrased });

            return;
          }

          if (command.type === "improve-draft") {
            const markdown = yield* attempt(() => draftAssistant.improve(command));
            send({ id, type: "draft-improved", markdown });

            return;
          }

          if (command.type === "cancel-draft-improvement") {
            draftAssistant.cancel(command.requestId);
            send({ id, type: "draft-improvement-cancelled" });

            return;
          }

          if (command.type === "generate-commit-message") {
            const message = yield* attempt(() => commitMessages.write(command));
            send({ id, type: "commit-message-generated", message });

            return;
          }

          if (command.type === "cancel-commit-message") {
            commitMessages.cancel(command.requestId);
            send({ id, type: "commit-message-cancelled" });

            return;
          }

          if (command.type === "cook-assistant-turn") {
            const turn = yield* attempt(() => cookAssistant.turn(command));
            send({ id, type: "cook-assistant-replied", turn });

            return;
          }

          if (command.type === "cancel-cook-assistant-turn") {
            cookAssistant.cancel(command.requestId);
            send({ id, type: "cook-assistant-turn-cancelled" });

            return;
          }

          if (command.type === "list-bots") {
            send({ id, type: "bots", bots: yield* attempt(() => bots.list()) });

            return;
          }

          if (command.type === "create-bot") {
            const { type: _, ...input } = command;
            const bot = yield* attempt(() => bots.create(input));
            send({ id, type: "bot", bot });
            broadcast({ type: "snapshot-changed", snapshot: yield* attempt(readSnapshot) });

            return;
          }

          if (command.type === "cancel-rephrase") {
            rephraser.cancel(command.rephraseId);
            send({ id, type: "rephrase-cancelled" });

            return;
          }

          if (command.type === "stage-attachment") {
            const attachment = yield* attempt(() => conversations.stageAttachment(command));
            send({ id, type: "attachment-staged", attachment });

            return;
          }

          if (command.type === "attachment-content") {
            const content = yield* attempt(() =>
              conversations.attachmentContent(command.threadId, command.attachmentId),
            );

            send({ id, type: "attachment-content", ...content });

            return;
          }

          if (command.type === "conversation") {
            const state = yield* attempt(() =>
              conversations.replay(command.threadId, command.conversationId, command.after),
            );

            send({ id, type: "conversation-state", ...state });

            return;
          }

          if (command.type === "start-conversation") {
            const thread = yield* attempt(() =>
              deletions.launch([command.projectId], "This project is being deleted.", () =>
                conversations.start(command),
              ),
            );

            const { draftId } = command;

            if (draftId)
              yield* attempt(() => store.markDraftLaunched(draftId, thread.id)).pipe(Effect.ignore);

            const snapshot = yield* attempt(() => readSnapshot());
            send({
              id,
              type: "conversation-started",
              threadId: thread.id,
              conversationId: thread.id,
              snapshot,
            });

            broadcast({ type: "snapshot-changed", snapshot });

            return;
          }

          if (command.type === "create-conversation") {
            const conversationId = yield* attempt(() => conversations.create(command.threadId));

            send({ id, type: "conversation-created", threadId: command.threadId, conversationId });

            return;
          }

          if (
            command.type === "send-message" ||
            command.type === "steer-queued-prompt" ||
            command.type === "remove-queued-prompt" ||
            command.type === "move-queued-prompt" ||
            command.type === "resume-queued-prompts" ||
            command.type === "clear-queued-prompts" ||
            command.type === "cancel-run" ||
            command.type === "rewind-thread" ||
            command.type === "respond-approval"
          ) {
            const delivery = yield* Match.value(command).pipe(
              Match.when({ type: "send-message" }, (message) =>
                attempt(() =>
                  deletions.launch([message.threadId], threadDeleting, () =>
                    conversations.send(message),
                  ),
                ),
              ),
              Match.when({ type: "steer-queued-prompt" }, (queued) =>
                attempt(async () =>
                  deletions.launch([queued.threadId], threadDeleting, async () =>
                    conversations.steerQueued(
                      await conversations.target(queued.threadId, queued.conversationId),
                      queued.promptId,
                    ),
                  ),
                ),
              ),
              Match.when({ type: "resume-queued-prompts" }, (queue) =>
                attempt(async () =>
                  deletions.launch([queue.threadId], threadDeleting, () =>
                    conversations.resumeQueued(
                      await conversations.target(queue.threadId, queue.conversationId),
                    ),
                  ),
                ),
              ),
              Match.when({ type: "clear-queued-prompts" }, (queue) =>
                attempt(async () =>
                  conversations.clearQueued(
                    await conversations.target(queue.threadId, queue.conversationId),
                  ),
                ),
              ),
              Match.when({ type: "remove-queued-prompt" }, (queued) =>
                attempt(async () =>
                  conversations.removeQueued(
                    await conversations.target(queued.threadId, queued.conversationId),
                    queued.promptId,
                  ),
                ),
              ),
              Match.when({ type: "move-queued-prompt" }, (queued) =>
                attempt(async () =>
                  conversations.moveQueued(
                    await conversations.target(queued.threadId, queued.conversationId),
                    queued.promptId,
                    queued.toIndex,
                  ),
                ),
              ),
              Match.when({ type: "cancel-run" }, (run) =>
                attempt(async () =>
                  conversations.cancel(
                    await conversations.target(run.threadId, run.conversationId),
                  ),
                ),
              ),
              Match.when({ type: "rewind-thread" }, (rewind) =>
                attempt(async () =>
                  conversations.rewind(
                    rewind.threadId,
                    await conversations.target(rewind.threadId, rewind.conversationId),
                    rewind.messageId,
                  ),
                ),
              ),
              Match.when({ type: "respond-approval" }, (approval) =>
                attempt(async () =>
                  conversations.respond(
                    await conversations.target(approval.threadId, approval.conversationId),
                    approval.approvalId,
                    approval.decision,
                    approval.answers,
                    approval.scope,
                  ),
                ),
              ),
              Match.exhaustive,
            );

            send(
              delivery
                ? { id, type: "conversation-ack", delivery }
                : { id, type: "conversation-ack" },
            );

            return;
          }

          if (command.type === "open-terminal") {
            const session = yield* attempt(() =>
              deletions.launch([command.threadId], threadDeleting, () =>
                terminals.open(command.threadId, command.cols, command.rows, command.repositoryId),
              ),
            );

            send({ id, type: "terminal-opened", session });

            return;
          }

          if (command.type === "attach-terminal") {
            const replay = yield* attempt(() =>
              terminals.attach(command.sessionId, command.after, command.through),
            );

            send({ id, type: "terminal-replay", replay });

            return;
          }

          if (
            command.type === "terminal-input" ||
            command.type === "terminal-resize" ||
            command.type === "terminate-terminal"
          ) {
            yield* attempt(async () => {
              if (command.type === "terminal-input")
                terminals.input(command.sessionId, command.data);
              else if (command.type === "terminal-resize")
                terminals.resize(command.sessionId, command.cols, command.rows);
              else await terminals.terminate(command.sessionId);
            });

            send({ id, type: "terminal-ack" });

            return;
          }

          let createdProjectId: string | undefined;
          let createdAgentAccountId: string | undefined;
          let createdDraftId: string | undefined;

          if (command.type === "create-agent-account") {
            createdAgentAccountId = yield* attempt(() =>
              accounts.create(command.harnessId, command.name),
            );
          } else if (command.type === "create-custom-acp-agent") {
            createdAgentAccountId = yield* attempt(() =>
              accounts.createCustom(command.name, command),
            );
          } else if (command.type === "update-custom-acp-agent") {
            yield* attempt(() =>
              accounts.updateCustom(command.agentAccountId, command.name, command),
            );
          } else if (command.type === "rename-agent-account") {
            yield* attempt(() => accounts.rename(command.agentAccountId, command.name));
          } else if (command.type === "set-agent-account-enabled") {
            yield* attempt(() => accounts.setEnabled(command.agentAccountId, command.enabled));
          } else if (command.type === "remove-agent-account") {
            yield* attempt(() => accounts.remove(command.agentAccountId));
            yield* attempt(() => logins.cancel(command.agentAccountId));
          } else if (command.type === "create-project") {
            const name = command.name;

            if (command.sources.length > 0)
              yield* attempt(() =>
                withRepositories(
                  command.sources,
                  join(projectsDir, projectFolderName(name)),
                  async (repositories) => {
                    createdProjectId = await store.createProject(name, repositories);
                  },
                  shutdownController.signal,
                ),
              );
            else createdProjectId = yield* attempt(() => store.createProject(name, []));
          } else if (command.type === "refresh-thread") {
            const thread = (yield* attempt(() => store.snapshot())).threads.find(
              (item) => item.id === command.threadId,
            );

            if (!thread)
              return yield* Effect.fail(new RepositoryError("This Thread no longer exists."));

            let refresh = threadRefreshes.get(thread.id);

            if (!refresh) {
              refresh = { semaphore: Semaphore.makeUnsafe(1), pending: 0 };
              threadRefreshes.set(thread.id, refresh);
            }

            refresh.pending += 1;
            const operation = refresh;
            yield* operation.semaphore
              .withPermits(1)(
                Effect.gen(function* () {
                  const latest = (yield* attempt(() => store.snapshot())).threads.find(
                    (item) => item.id === thread.id,
                  );

                  if (!latest)
                    return yield* Effect.fail(new RepositoryError("This Thread no longer exists."));

                  const workspaces: ThreadWorkspace[] = [];

                  for (const workspace of latest.workspaces) {
                    const checkout = yield* attempt(() =>
                      inspectThreadCheckout(workspace.workspacePath, shutdownController.signal),
                    );

                    if (checkout.workspacePath !== workspace.workspacePath)
                      return yield* Effect.fail(
                        new RepositoryError(
                          "This Thread checkout has moved. Restore its original path, then refresh.",
                        ),
                      );

                    workspaces.push({ repositoryId: workspace.repositoryId, ...checkout });
                  }

                  yield* attempt(() => store.updateThread({ ...latest, workspaces }));
                }),
              )
              .pipe(
                Effect.ensuring(
                  Effect.sync(() => {
                    operation.pending -= 1;

                    if (operation.pending === 0 && threadRefreshes.get(thread.id) === operation)
                      threadRefreshes.delete(thread.id);
                  }),
                ),
              );
          } else if (command.type === "rename-machine") {
            yield* attempt(() => store.renameMachine(command.name));
          } else if (command.type === "rename-project") {
            yield* attempt(() => store.renameProject(command.projectId, command.name));
          } else if (command.type === "attach-repositories") {
            const project = (yield* attempt(() => store.snapshot())).projects.find(
              (item) => item.id === command.projectId,
            );

            if (!project)
              return yield* Effect.fail(new RepositoryError("This project no longer exists."));

            yield* attempt(() =>
              withRepositories(
                command.sources,
                join(projectsDir, projectFolderName(project.name)),
                (repositories) => store.attachRepositories(command.projectId, repositories),
                shutdownController.signal,
              ),
            );
          } else if (command.type === "relocate-repository") {
            const current = (yield* attempt(() => store.snapshot())).projects
              .find((item) => item.id === command.projectId)
              ?.repositories.find((item) => item.id === command.repositoryId);

            if (!current)
              return yield* Effect.fail(
                new RepositoryError("This repository is no longer in the project."),
              );

            const inspected = yield* attempt(() => inspectRepository(command.path));
            const sameRemote =
              current.remoteUrl !== null &&
              inspected.remoteUrl !== null &&
              remoteKey(current.remoteUrl) === remoteKey(inspected.remoteUrl);

            if (current.remoteUrl && inspected.remoteUrl && !sameRemote)
              return yield* Effect.fail(
                new RepositoryError(
                  `This checkout's origin is ${inspected.remoteUrl}, not ${current.remoteUrl}. Add it as a new repository instead.`,
                  "source",
                ),
              );

            const relocated = yield* attempt(() =>
              store.relocateRepository(
                command.projectId,
                current.id,
                sameRemote
                  ? {
                      ...inspected,
                      name: current.name,
                      provider: current.provider ?? inspected.provider,
                      owner: current.owner ?? inspected.owner,
                      avatarUrl: current.avatarUrl,
                    }
                  : inspected,
              ),
            );

            if (relocated === "missing")
              return yield* Effect.fail(
                new RepositoryError("This repository is no longer in the project."),
              );

            if (relocated === "duplicate")
              return yield* Effect.fail(
                new RepositoryError(
                  "This checkout is already in the project as another repository.",
                  "source",
                ),
              );
          } else if (command.type === "set-repository-base-branch") {
            if (
              !(yield* attempt(() =>
                store.setRepositoryBaseBranch(
                  command.projectId,
                  command.repositoryId,
                  command.branch,
                ),
              ))
            )
              return yield* Effect.fail(
                new RepositoryError("This repository is no longer in the project."),
              );
          } else if (command.type === "set-project-image") {
            if (!(yield* attempt(() => store.setProjectImage(command.projectId, command.image))))
              return yield* Effect.fail(new RepositoryError("This project no longer exists."));
          } else if (command.type === "set-project-archived") {
            if (
              !(yield* attempt(() => store.setProjectArchived(command.projectId, command.archived)))
            )
              return yield* Effect.fail(new RepositoryError("This project no longer exists."));
          } else if (command.type === "update-bot") {
            const { type: _, botId, ...patch } = command;
            yield* attempt(() => bots.update(botId, patch));
          } else if (command.type === "archive-bot") {
            yield* attempt(() => bots.setArchived(command.botId, command.archived));
          } else if (command.type === "reorder-bots") {
            yield* attempt(() => bots.reorder(command.botIds));
          } else if (command.type === "set-default-bot") {
            yield* attempt(() => bots.setDefault(command.botId));
          } else if (command.type === "delete-project") {
            const { projectId } = command;
            const missing = new RepositoryError("This project no longer exists.");

            yield* blockingLaunches(
              [projectId],
              Effect.gen(function* () {
                const { projects, threads } = yield* attempt(() => store.snapshot());

                if (!projects.some((item) => item.id === projectId))
                  return yield* Effect.fail(missing);

                yield* deleteThreads(
                  threads.filter((thread) => thread.projectId === projectId).map(({ id }) => id),
                  attempt(() => store.deleteProject(projectId)).pipe(
                    Effect.flatMap((deleted) =>
                      deleted.status === "deleted"
                        ? Effect.succeed(deleted)
                        : Effect.fail(deleted.status === "busy" ? stillRunning : missing),
                    ),
                  ),
                );
              }),
            );
          } else if (command.type === "prune-archived-threads") {
            const cutoff = new Date(
              Date.now() - command.olderThanHours * 60 * 60_000,
            ).toISOString();

            yield* deleteStoredThreads(
              (yield* attempt(() => store.snapshot())).threads.flatMap((thread) =>
                thread.archivedAt !== null && thread.archivedAt <= cutoff ? [thread.id] : [],
              ),
              "archived",
            );
          } else if (command.type === "delete-thread") {
            const { threads } = yield* attempt(() => store.snapshot());

            if (!threads.some((item) => item.id === command.threadId))
              return yield* Effect.fail(new RepositoryError("This thread no longer exists."));

            yield* deleteStoredThreads([command.threadId], "any");
          } else if (command.type === "delete-archived-threads") {
            const requested = new Set<string>(command.threadIds);

            yield* deleteStoredThreads(
              (yield* attempt(() => store.snapshot())).threads.flatMap((thread) =>
                thread.archivedAt !== null && requested.has(thread.id) ? [thread.id] : [],
              ),
              "archived",
            );
          } else if (command.type === "restore-archived-threads") {
            yield* attempt(() => store.restoreArchivedThreads(command.threadIds));
          } else if (command.type === "select-project") {
            yield* attempt(() => store.selectProject(command.projectId));
          } else if (command.type === "select-thread") {
            yield* attempt(() => store.selectThread(command.threadId));
          } else if (
            command.type === "rename-thread" ||
            command.type === "set-thread-archived" ||
            command.type === "set-thread-read"
          ) {
            const updated = yield* Match.value(command).pipe(
              Match.when({ type: "rename-thread" }, ({ threadId, name }) =>
                attempt(() => store.renameThread(threadId, name)),
              ),
              Match.when({ type: "set-thread-archived" }, ({ threadId, archived }) =>
                attempt(() => store.setThreadArchived(threadId, archived)),
              ),
              Match.when({ type: "set-thread-read" }, ({ threadId, read }) =>
                attempt(() => store.setThreadRead(threadId, read)),
              ),
              Match.exhaustive,
            );

            // SAFETY: a Thread page marks itself read while a deletion stops its run; a deleted Thread has no read state.
            if (!updated && command.type !== "set-thread-read")
              return yield* Effect.fail(new RepositoryError("This Thread no longer exists."));
          } else if (command.type === "create-draft") {
            const { type: _, projectId, ...draft } = command;
            const created = yield* attempt(() => store.createDraft({ ...draft, projectId }));

            if (!created)
              return yield* Effect.fail(
                new RepositoryError("This project no longer exists or is archived.", "project"),
              );

            createdDraftId = created;
          } else if (command.type === "update-draft" || command.type === "delete-draft") {
            const updated = yield* attempt(() =>
              command.type === "update-draft"
                ? store.updateDraft(command.draftId, command)
                : store.deleteDraft(command.draftId),
            );

            if (!updated)
              return yield* Effect.fail(new RepositoryError("This draft no longer exists."));
          } else if (command.type === "set-thread-layout") {
            yield* attempt(() => store.setThreadLayout(command.threadId, command.layout));
          } else if (command.type === "open-diff") {
            yield* attempt(() => store.openDiffSession(command.threadId, command.repositoryId));
          } else if (command.type === "select-diff-file") {
            yield* attempt(() => store.selectDiffFile(command.sessionId, command.file));
          } else if (command.type === "set-forge-host-enabled") {
            yield* attempt(() => store.setForgeHostEnabled(command.host, command.enabled));
          } else if (command.type === "set-agent-account-runtime") {
            yield* attempt(() =>
              accounts.setRuntime({
                agentAccountId: command.agentAccountId,
                binaryPath: command.binaryPath?.trim() || null,
                launchArguments: command.launchArguments,
                autoCompactWindow: command.autoCompactWindow,
              }),
            );
          } else if (command.type === "set-agent-account-models") {
            yield* attempt(() => accounts.setModels(command.agentAccountId, command.models));
          } else if (command.type === "set-rephrase-settings") {
            yield* attempt(() => store.setRephraseSettings(command.settings));
          } else if (command.type === "set-conversation-settings") {
            yield* attempt(() => store.setConversationSettings(command.settings));
          } else if (command.type === "set-agent-account-default") {
            yield* attempt(() =>
              accounts.setDefault(command.agentAccountId, command.model, command.effort),
            );
          } else if (command.type === "set-agent-account-title-model") {
            yield* attempt(() => accounts.setTitleModel(command.agentAccountId, command.model));
          }

          const snapshot = yield* attempt(readSnapshot);
          const response: Response = createdAgentAccountId
            ? {
                id,
                type: "agent-account-created",
                agentAccountId: createdAgentAccountId,
                snapshot,
              }
            : createdProjectId
              ? { id, type: "project-created", snapshot, projectId: createdProjectId }
              : createdDraftId
                ? { id, type: "draft-created", snapshot, draftId: createdDraftId }
                : { id, type: "snapshot", snapshot };

          send(response);

          if (command.type !== "snapshot") broadcast({ type: "snapshot-changed", snapshot });
        });

        return runPromise(
          reply.pipe(
            Effect.catchCause((failure) =>
              Effect.sync(() => {
                const cause = Cause.squash(failure);

                if (
                  !(
                    cause instanceof RepositoryError ||
                    cause instanceof ToolError ||
                    cause instanceof SkillError ||
                    cause instanceof TerminalError ||
                    cause instanceof ConversationError ||
                    cause instanceof EngineOptionUnsupported ||
                    cause instanceof AgentAccountError ||
                    cause instanceof AgentAccountDisabledError ||
                    cause instanceof BotError ||
                    cause instanceof RemoteAccessError
                  )
                )
                  reportError("request_failed", cause);

                send({
                  id,
                  type: "error",
                  message:
                    cause instanceof RepositoryError ||
                    cause instanceof ToolError ||
                    cause instanceof SkillError ||
                    cause instanceof TerminalError ||
                    cause instanceof ConversationError ||
                    cause instanceof EngineOptionUnsupported ||
                    cause instanceof AgentAccountError ||
                    cause instanceof AgentAccountDisabledError ||
                    cause instanceof BotError ||
                    cause instanceof RemoteAccessError
                      ? cause.message
                      : "Couldn't process the request. Check the fields and try again.",
                  field:
                    cause instanceof RepositoryError ||
                    cause instanceof SkillError ||
                    cause instanceof ConversationError ||
                    cause instanceof AgentAccountError ||
                    cause instanceof AgentAccountDisabledError ||
                    cause instanceof BotError
                      ? cause.field
                      : undefined,
                  sourceIndex: cause instanceof RepositoryError ? cause.sourceIndex : undefined,
                  code:
                    cause instanceof RemoteAccessError || cause instanceof BotError
                      ? cause.code
                      : undefined,
                  details: cause instanceof RemoteAccessError ? cause.details : undefined,
                });
              }),
            ),
          ),
        );
      };

      socket.on("message", (data, binary) => {
        if (shutdownController.signal.aborted || socket.readyState !== socket.OPEN) return;
        const operation = handleRequest(data, binary);
        requests.add(operation);
        void operation.then(
          () => requests.delete(operation),
          (cause: unknown) => {
            requests.delete(operation);
            reportError("request_failed", cause);
          },
        );
      });
    });

    yield* attempt(() => listen(server, socketPath));
    yield* attempt(() => chmod(socketPath, 0o600));

    yield* attempt(() => listener.boot(bootAddress));
    const tcp = listener.status();

    if (tcp.state !== "off")
      log.info({
        action: "Chef daemon TCP listener ready",
        host: tcp.host,
        port: tcp.port,
        state: tcp.state,
        source: tcp.source,
        staticTokenScopes: remoteAuth.staticToken?.scopes.join(",") ?? "",
      });

    log.info({ action: "Chef daemon ready" });

    let stopping: Promise<void> | undefined;
    const shutdown = () => (stopping ??= Effect.runPromise(Scope.close(scope, Exit.void)));

    for (const signal of ["SIGINT", "SIGTERM"] as const) {
      process.once(signal, () => {
        void shutdown().catch((cause: unknown) => {
          reportError("daemon_shutdown_failed", cause);
          process.exitCode = 1;
        });
      });
    }

    server.on("error", (error) => {
      reportError("daemon_socket_failed", error);
      process.exitCode = 1;
      void shutdown().catch((cause: unknown) => reportError("daemon_shutdown_failed", cause));
    });
  });

const start = Effect.gen(function* () {
  process.umask(0o077);
  const home = process.env.HOME ?? process.cwd();
  const dataDir = resolve(process.env.CHEF_DATA_DIR ?? join(home, ".chef"));
  const projectsDir = resolve(process.env.CHEF_PROJECTS_DIR ?? join(home, ".chef", "projects"));

  yield* attempt(() => mkdir(dataDir, { recursive: true, mode: 0o700 }));
  yield* attempt(() => chmod(dataDir, 0o700));
  const socketPath = join(dataDir, "daemon.sock");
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
