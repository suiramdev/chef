import type { Stats } from "node:fs";
import { chmod, lstat, mkdir, open, readFile, realpath, rm, rmdir, unlink } from "node:fs/promises";
import { createServer, type IncomingMessage, type Server } from "node:http";
import { connect } from "node:net";
import { join, resolve, sep } from "node:path";
import type { Duplex } from "node:stream";

import { openDatabase } from "@chef/database";
import { projectFolderName, remoteKey, type MissionWorkspace } from "@chef/domain";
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
import {
  AgentAccountError,
  AgentAccountManager,
  removeClaudeProfileDirectories,
  snapshotAgentAccount,
} from "./agent-accounts";
import { BotError, Bots, resolveDefaultBotId } from "./bots";
import { readWorkspaceChanges, readWorkspaceFileDiff } from "./changes";
import { CommitMessageWriter } from "./commit-message";
import { CookAssistant } from "./cook-assistant";
import { DeviceRegistry, RemoteAccessError } from "./devices";
import { DraftAssistant } from "./draft-assistant";
import { EngineOptionUnsupported } from "./engines/EngineOptions";
import { PiRuntime } from "./engines/pi/PiRuntime";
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
import { McpServerError, McpServers } from "./mcp-servers";
import { inspectMissionCheckout, removeMissionWorktree, repositoryBranches } from "./missions";
import { PiExtensionError, PiExtensions } from "./pi-extensions";
import { inspectRepository, RepositoryError, withRepositories } from "./projects";
import { listSkills, listWorkspaceFiles } from "./prompt-context";
import {
  createPullRequest,
  mergePullRequest,
  pullRequestBranches,
  missionPullRequests,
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
import { SecretStore, secretStoreBackend } from "./secrets";
import {
  createSkill,
  deleteSkill,
  installSkills,
  readSkillDocument,
  removeSkill,
  SkillError,
  skillLocation,
  skillCatalog,
  updateSkill,
  updateSkills,
} from "./skills";
import { SnapshotFeed } from "./snapshot-feed";
import { spending } from "./spending";
import { TerminalError, TerminalManager } from "./terminals";
import { ThreadError, ThreadManager } from "./threads";
import { forgeStatus, listForgeRepositories, listTools, ToolError } from "./tools";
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
    yield* attempt(() => database.interruptThreadRuns());
    // SAFETY: leftover Claude profiles are best-effort cleanup; a folder that can't be removed must not keep the daemon from starting.
    yield* attempt(() => removeClaudeProfileDirectories(dataDir)).pipe(
      Effect.catch((cause) =>
        Effect.sync(() => reportError("claude_profile_cleanup_failed", cause)),
      ),
    );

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
    const missionRefreshes = new Map<string, { semaphore: Semaphore.Semaphore; pending: number }>();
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

    const snapshotDelivery = new WeakMap<
      WebSocket,
      {
        sending: boolean;
        revision: number;
        pending: { revision: number; message: string } | undefined;
      }
    >();

    const snapshotDeliveryOf = (client: WebSocket) => {
      const known = snapshotDelivery.get(client);

      if (known) return known;
      const created = { sending: false, revision: 0, pending: undefined };

      snapshotDelivery.set(client, created);

      return created;
    };

    // SAFETY: only the newest snapshot matters, so a client that reads slowly keeps one snapshot in flight and the latest one waiting instead of a queue that outgrows the buffer limit and disconnects it. A waiting snapshot older than what the client already received is dropped.
    const sendSnapshot = (client: WebSocket, revision: number, message: string) => {
      const delivery = snapshotDeliveryOf(client);

      if (revision < delivery.revision) return;

      if (delivery.sending) {
        delivery.pending = { revision, message };

        return;
      }

      delivery.sending = true;
      delivery.revision = revision;
      client.send(message, () => {
        const pending = delivery.pending;

        delivery.sending = false;
        delivery.pending = undefined;

        if (pending && client.readyState === client.OPEN)
          sendSnapshot(client, pending.revision, pending.message);
      });
    };

    const broadcast = (push: Push) => {
      const message = JSON.stringify(Schema.encodeSync(Response)(push));

      for (const client of sockets.clients) {
        const connection = access.get(client);

        if (client.readyState !== client.OPEN) continue;
        if (!connection || !pushAllowed(connection, push)) continue;
        if (push.type === "snapshot-changed") sendSnapshot(client, push.snapshot.revision, message);
        else if (client.bufferedAmount > 8 * 1024 * 1024) client.terminate();
        else client.send(message);
      }
    };

    const snapshots = new SnapshotFeed({
      read: () => readSnapshot(),
      publish: (snapshot: Snapshot) => broadcast({ type: "snapshot-changed", snapshot }),
      interval: 50,
    });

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
      // SAFETY: Node hands an upgrade socket over without an error listener; a client resetting it (e.g. after a refusal) would otherwise crash the daemon.
      socket.on("error", () => socket.destroy());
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
      snapshotChanged: () => snapshots.changed(),
      reportError: (cause) => reportError("terminal_failed", cause),
    });

    const secrets = new SecretStore({
      directory: dataDir,
      backend: secretStoreBackend(process.env.CHEF_SECRET_STORE),
      hasSealedSecrets: () => store.hasSealedSecrets(),
    });

    const piExtensions = new PiExtensions({ dataDirectory: dataDir, database: store });

    const mcpServers = new McpServers({
      database: store,
      secrets,
      dataDirectory: dataDir,
      changed: () =>
        void snapshots.changed().catch((cause: unknown) => reportError("mcp_failed", cause)),
    });

    const accounts = new AgentAccountManager(
      store,
      dataDir,
      new PiRuntime({
        dataDirectory: dataDir,
        database: store,
        secrets,
        mcp: mcpServers,
        extensions: piExtensions,
      }),
    );

    const bots = new Bots(store);

    const logins = new AgentAccountLogins(accounts, (login) =>
      broadcast({ type: "agent-account-login-changed", login }),
    );

    const threads = new ThreadManager(store, dataDir, accounts, {
      publish: (event, threadId) => broadcast({ type: "thread-event", threadId, event }),
      snapshotChanged: () => snapshots.changed(),
      reportError: (cause) => reportError("thread_failed", cause),
    });

    yield* attempt(() => threads.sweepAttachments());
    const rephraser = new PromptRephraser(store, dataDir, accounts, threads);
    const draftAssistant = new DraftAssistant(store, dataDir, accounts, threads, {
      changed: async () => broadcast({ type: "snapshot-changed", snapshot: await readSnapshot() }),
      reportError: (cause) => reportError("draft_assist_failed", cause),
    });

    const commitMessages = new CommitMessageWriter(store, dataDir, accounts);
    const cookAssistant = new CookAssistant(store, dataDir, accounts);

    let snapshotRevision = 0;

    async function readSnapshot(): Promise<Snapshot> {
      // SAFETY: the revision is taken before reading, and queries share one connection, so a higher revision never holds older state. Starting from the clock keeps it rising across daemon restarts.
      const revision = (snapshotRevision = Math.max(snapshotRevision + 1, Date.now()));
      const snapshot = await store.snapshot();

      return {
        ...snapshot,
        revision,
        agentAccounts: snapshot.agentAccounts.map(snapshotAgentAccount),
        sessions: snapshot.sessions.map((session) =>
          session.kind === "terminal" ? terminals.projectSession(session) : session,
        ),
        activity: threads.activity(),
        promptQueues: threads.queues(),
        draftAssists: draftAssistant
          .assists()
          .filter((assist) => snapshot.drafts.some((draft) => draft.id === assist.draftId)),
        projectsDirectory,
        defaultBotId: resolveDefaultBotId(snapshot.defaultBotId, snapshot.bots),
        mcpServers: await mcpServers.list(),
      };
    }

    const busyMissionIds = (snapshot: Snapshot) =>
      new Set([
        ...snapshot.activity.map((entry) => entry.missionId),
        ...snapshot.sessions.flatMap((session) =>
          session.kind === "terminal" && session.status === "running" ? [session.missionId] : [],
        ),
      ]);

    const removeMissionWorktrees = (missions: ReadonlyArray<Snapshot["missions"][number]>) =>
      Effect.gen(function* () {
        const worktreesRoot = yield* attempt(() => realpath(join(dataDir, "worktrees"))).pipe(
          noneOnErrorCode("ENOENT"),
        );

        if (Option.isSome(worktreesRoot))
          for (const mission of missions)
            for (const workspace of mission.mode === "worktree" ? mission.workspaces : [])
              if (workspace.workspacePath.startsWith(worktreesRoot.value + sep))
                yield* attempt(() =>
                  removeMissionWorktree(workspace.workspacePath, shutdownController.signal),
                );
      });

    const removeMissionData = (deleted: {
      missionIds: ReadonlyArray<string>;
      attachmentIds: ReadonlyArray<string>;
    }) =>
      Effect.gen(function* () {
        yield* Effect.forEach(
          [
            ...deleted.attachmentIds.map((attachmentId) =>
              join(dataDir, "attachments", attachmentId),
            ),
            ...deleted.missionIds.map((missionId) => join(dataDir, "conversations", missionId)),
          ],
          (directory) =>
            Effect.ignore(attempt(() => rm(directory, { recursive: true, force: true }))),
          { discard: true },
        );

        yield* Effect.forEach(
          deleted.missionIds,
          (missionId) => Effect.ignore(attempt(() => rmdir(join(dataDir, "worktrees", missionId)))),
          { discard: true },
        );
      });

    const deleteIdleArchivedMissions = (
      snapshot: Snapshot,
      include: (mission: Snapshot["missions"][number]) => boolean,
    ) =>
      Effect.gen(function* () {
        const busyMissions = busyMissionIds(snapshot);
        const missions = snapshot.missions.filter(
          (mission) =>
            mission.archivedAt !== null && !busyMissions.has(mission.id) && include(mission),
        );

        yield* removeMissionWorktrees(missions);
        yield* removeMissionData(
          yield* attempt(() =>
            store.deleteMissions(
              missions.map((mission) => mission.id),
              "archived",
            ),
          ),
        );
      });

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
      Effect.promise(() => threads.close()),
    );

    yield* Scope.addFinalizer(
      scope,
      Effect.promise(() => logins.close()),
    );

    // SAFETY: finalizers run last-in first-out, so this lifts the throttle before Runs and terminals stop and wait for their last snapshots.
    yield* Scope.addFinalizer(
      scope,
      Effect.sync(() => snapshots.close()),
    );

    // SAFETY: the drain below waits on every in-flight request, and a generation request lasts until its model answers; new messages are refused first, then every generation is aborted, so the requests it waits on can settle.
    yield* Scope.addFinalizer(
      scope,
      Effect.sync(() => {
        shutdownController.abort(new RepositoryError("The local service is shutting down."));
        rephraser.close();
        const draftJobs = draftAssistant.close();
        commitMessages.close();
        cookAssistant.close();

        return draftJobs;
      }).pipe(
        Effect.flatMap((draftJobs) =>
          closeConnections.pipe(
            Effect.ensuring(Effect.promise(() => Promise.allSettled([...requests, draftJobs]))),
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
        if (socket.readyState !== socket.OPEN) return;

        if (
          response.type === "snapshot" ||
          response.type === "project-created" ||
          response.type === "draft-created" ||
          response.type === "mission-started"
        ) {
          const delivery = snapshotDeliveryOf(socket);

          delivery.revision = Math.max(delivery.revision, response.snapshot.revision);
        }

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
            command.type === "agent-account-providers" ||
            command.type === "sign-out-agent-account-provider"
          ) {
            const providers = yield* attempt(() =>
              command.type === "agent-account-providers"
                ? accounts.providers(command.agentAccountId)
                : accounts.signOutProvider(command.agentAccountId, command.providerId),
            );

            send({ id, type: "agent-account-providers", providers });

            return;
          }

          if (
            command.type === "mission-pull-requests" ||
            command.type === "create-pull-request" ||
            command.type === "update-pull-request" ||
            command.type === "merge-pull-request" ||
            command.type === "pull-request-branches"
          ) {
            const snapshot = yield* attempt(() => store.snapshot());
            const mission = snapshot.missions.find((item) => item.id === command.missionId);

            if (!mission)
              return yield* Effect.fail(new RepositoryError("This Mission no longer exists."));

            const repositories =
              snapshot.projects.find((item) => item.id === mission.projectId)?.repositories ?? [];

            if (command.type === "create-pull-request") {
              const pullRequest = yield* attempt(() =>
                createPullRequest(mission, repositories, command, shutdownController.signal),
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
                  ? updatePullRequest(mission, repositories, command, shutdownController.signal)
                  : mergePullRequest(mission, repositories, command, shutdownController.signal),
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
                pullRequestBranches(mission, repositories, command, shutdownController.signal),
              );

              send({ id, type: "pull-request-branches", branches });

              return;
            }

            const pullRequests = yield* attempt(() =>
              missionPullRequests(mission, repositories, shutdownController.signal),
            );

            send({ id, type: "mission-pull-requests", missionId: mission.id, pullRequests });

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
            const { missions } = yield* attempt(() => store.snapshot());
            const names = new Map(missions.map((mission) => [mission.id, mission.name]));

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
              repositoryBranches(repository.repositoryPath, shutdownController.signal, {
                local: command.local,
              }),
            );

            send({ id, type: "repository-branches", repositoryId: repository.id, ...listed });

            return;
          }

          if (
            command.type === "workspace-changes" ||
            command.type === "workspace-file-diff" ||
            command.type === "workspace-git"
          ) {
            const mission = (yield* attempt(() => store.snapshot())).missions.find(
              (item) => item.id === command.missionId,
            );

            const workspace = mission?.workspaces.find(
              (item) => item.repositoryId === command.repositoryId,
            );

            if (!workspace)
              return yield* Effect.fail(
                new RepositoryError("This Mission has no such Repository workspace."),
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
            const location = skillLocation(dataDir);
            const signal = shutdownController.signal;

            if (command.type === "read-skill") {
              const document = yield* attempt(() => readSkillDocument(location, command.name));
              send({ id, type: "skill-document", document });

              return;
            }

            if (command.type !== "skill-catalog")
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

            const catalog = yield* attempt(() => skillCatalog(location));

            send({ id, type: "skill-catalog", catalog });

            return;
          }

          if (
            command.type === "pi-extension-catalog" ||
            command.type === "set-pi-extension-enabled"
          ) {
            const catalog = yield* attempt(() =>
              command.type === "pi-extension-catalog"
                ? piExtensions.catalog()
                : piExtensions.setEnabled(command.path, command.enabled),
            );

            send({ id, type: "pi-extension-catalog", catalog });

            return;
          }

          if (command.type === "list-skills") {
            const skills = yield* attempt(() => listSkills(skillLocation(dataDir).directory));
            send({ id, type: "skills", skills });

            return;
          }

          if (command.type === "search-files") {
            const snapshot = yield* attempt(() => store.snapshot());
            const project = snapshot.projects.find((item) => item.id === command.projectId);

            if (!project)
              return yield* Effect.fail(new RepositoryError("This project no longer exists."));

            const mission =
              command.missionId === null
                ? null
                : snapshot.missions.find(
                    (item) => item.id === command.missionId && item.projectId === project.id,
                  );

            if (mission === undefined)
              return yield* Effect.fail(new RepositoryError("This Mission no longer exists."));

            const roots = project.repositories.map((repository) => ({
              repositoryId: repository.id,
              path:
                mission?.workspaces.find((workspace) => workspace.repositoryId === repository.id)
                  ?.workspacePath ?? repository.repositoryPath,
            }));

            const files = yield* attempt(() => listWorkspaceFiles(roots, command.query));
            send({ id, type: "files", files });

            return;
          }

          if (command.type === "agent-account-status") {
            const status = yield* attempt(() => accounts.status(command.agentAccountId));
            send({ id, type: "agent-account-status", status });

            return;
          }

          if (
            command.type === "start-agent-account-login" ||
            command.type === "answer-agent-account-login-prompt" ||
            command.type === "cancel-agent-account-login"
          ) {
            const login = yield* Match.value(command).pipe(
              Match.when({ type: "start-agent-account-login" }, ({ agentAccountId, provider }) =>
                attempt(() => logins.start(agentAccountId, provider)),
              ),
              Match.when(
                { type: "answer-agent-account-login-prompt" },
                ({ agentAccountId, promptId, value }) =>
                  attempt(async () => logins.answer(agentAccountId, promptId, value)),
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
            yield* attempt(() => draftAssistant.start(command));
            const snapshot = yield* attempt(readSnapshot);
            send({ id, type: "snapshot", snapshot });
            broadcast({ type: "snapshot-changed", snapshot });

            return;
          }

          if (command.type === "cancel-draft-improvement") {
            const changed = draftAssistant.cancel(command.requestId);
            send({ id, type: "draft-improvement-cancelled" });

            if (changed)
              broadcast({ type: "snapshot-changed", snapshot: yield* attempt(readSnapshot) });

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

          if (command.type === "list-mcp-servers") {
            send({ id, type: "mcp-servers", mcpServers: yield* attempt(() => mcpServers.list()) });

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
            const attachment = yield* attempt(() => threads.stageAttachment(command));
            send({ id, type: "attachment-staged", attachment });

            return;
          }

          if (command.type === "attachment-content") {
            const content = yield* attempt(() =>
              threads.attachmentContent(command.missionId, command.attachmentId),
            );

            send({ id, type: "attachment-content", ...content });

            return;
          }

          if (command.type === "thread") {
            const state = yield* attempt(() =>
              threads.replay(command.missionId, command.threadId, command.after),
            );

            send({ id, type: "thread-state", ...state });

            return;
          }

          if (command.type === "start-mission") {
            const mission = yield* attempt(() => threads.start(command));

            const { draftId } = command;

            if (draftId)
              yield* attempt(() => store.markDraftLaunched(draftId, mission.id)).pipe(
                Effect.ignore,
              );

            const snapshot = yield* attempt(() => readSnapshot());
            send({
              id,
              type: "mission-started",
              missionId: mission.id,
              threadId: mission.id,
              snapshot,
            });

            broadcast({ type: "snapshot-changed", snapshot });

            return;
          }

          if (command.type === "create-thread") {
            const threadId = yield* attempt(() => threads.create(command.missionId));

            send({ id, type: "thread-created", missionId: command.missionId, threadId });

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
            command.type === "respond-approval"
          ) {
            const delivery = yield* Match.value(command).pipe(
              Match.when({ type: "send-message" }, (message) =>
                attempt(() => threads.send(message)),
              ),
              Match.when({ type: "steer-queued-prompt" }, (queued) =>
                attempt(async () =>
                  threads.steerQueued(
                    await threads.target(queued.missionId, queued.threadId),
                    queued.promptId,
                  ),
                ),
              ),
              Match.when({ type: "resume-queued-prompts" }, (queue) =>
                attempt(async () =>
                  threads.resumeQueued(await threads.target(queue.missionId, queue.threadId)),
                ),
              ),
              Match.when({ type: "clear-queued-prompts" }, (queue) =>
                attempt(async () =>
                  threads.clearQueued(await threads.target(queue.missionId, queue.threadId)),
                ),
              ),
              Match.when({ type: "remove-queued-prompt" }, (queued) =>
                attempt(async () =>
                  threads.removeQueued(
                    await threads.target(queued.missionId, queued.threadId),
                    queued.promptId,
                  ),
                ),
              ),
              Match.when({ type: "move-queued-prompt" }, (queued) =>
                attempt(async () =>
                  threads.moveQueued(
                    await threads.target(queued.missionId, queued.threadId),
                    queued.promptId,
                    queued.toIndex,
                  ),
                ),
              ),
              Match.when({ type: "cancel-run" }, (run) =>
                attempt(async () =>
                  threads.cancel(await threads.target(run.missionId, run.threadId)),
                ),
              ),
              Match.when({ type: "respond-approval" }, (approval) =>
                attempt(async () =>
                  threads.respond(
                    await threads.target(approval.missionId, approval.threadId),
                    approval.approvalId,
                    approval.decision,
                    approval.answers,
                    approval.scope,
                  ),
                ),
              ),
              Match.exhaustive,
            );

            send(delivery ? { id, type: "thread-ack", delivery } : { id, type: "thread-ack" });

            return;
          }

          if (command.type === "open-terminal") {
            const session = yield* attempt(() =>
              terminals.open(command.missionId, command.cols, command.rows, command.repositoryId),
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
          let createdDraftId: string | undefined;

          if (command.type === "create-project") {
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
          } else if (command.type === "refresh-mission") {
            const mission = (yield* attempt(() => store.snapshot())).missions.find(
              (item) => item.id === command.missionId,
            );

            if (!mission)
              return yield* Effect.fail(new RepositoryError("This Mission no longer exists."));

            let refresh = missionRefreshes.get(mission.id);

            if (!refresh) {
              refresh = { semaphore: Semaphore.makeUnsafe(1), pending: 0 };
              missionRefreshes.set(mission.id, refresh);
            }

            refresh.pending += 1;
            const operation = refresh;
            yield* operation.semaphore
              .withPermits(1)(
                Effect.gen(function* () {
                  const latest = (yield* attempt(() => store.snapshot())).missions.find(
                    (item) => item.id === mission.id,
                  );

                  if (!latest)
                    return yield* Effect.fail(
                      new RepositoryError("This Mission no longer exists."),
                    );

                  const workspaces: MissionWorkspace[] = [];

                  for (const workspace of latest.workspaces) {
                    const checkout = yield* attempt(() =>
                      inspectMissionCheckout(workspace.workspacePath, shutdownController.signal),
                    );

                    if (checkout.workspacePath !== workspace.workspacePath)
                      return yield* Effect.fail(
                        new RepositoryError(
                          "This Mission checkout has moved. Restore its original path, then refresh.",
                        ),
                      );

                    workspaces.push({ repositoryId: workspace.repositoryId, ...checkout });
                  }

                  yield* attempt(() => store.updateMission({ ...latest, workspaces }));
                }),
              )
              .pipe(
                Effect.ensuring(
                  Effect.sync(() => {
                    operation.pending -= 1;

                    if (operation.pending === 0 && missionRefreshes.get(mission.id) === operation)
                      missionRefreshes.delete(mission.id);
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
          } else if (command.type === "create-mcp-server") {
            const { type: _, ...input } = command;
            yield* attempt(() => mcpServers.create(input));
          } else if (command.type === "update-mcp-server") {
            const { type: _, ...input } = command;
            yield* attempt(() => mcpServers.update(input));
          } else if (command.type === "remove-mcp-server") {
            yield* attempt(() => mcpServers.remove(command.name));
          } else if (command.type === "set-mcp-server-enabled") {
            yield* attempt(() => mcpServers.setEnabled(command.name, command.enabled));
          } else if (command.type === "check-mcp-server") {
            mcpServers.check(command.name);
          } else if (command.type === "sign-in-mcp-server") {
            yield* attempt(() => mcpServers.signIn(command.name));
          } else if (command.type === "cancel-mcp-server-sign-in") {
            mcpServers.cancelSignIn(command.name);
          } else if (command.type === "sign-out-mcp-server") {
            yield* attempt(() => mcpServers.signOut(command.name));
          } else if (command.type === "delete-project") {
            const snapshot = yield* attempt(readSnapshot);
            const project = snapshot.projects.find((item) => item.id === command.projectId);

            if (!project)
              return yield* Effect.fail(new RepositoryError("This project no longer exists."));

            const missions = snapshot.missions.filter(
              (mission) => mission.projectId === project.id,
            );

            const busyMissions = busyMissionIds(snapshot);
            const busy = new RepositoryError(
              "An agent or terminal is still running in this project. Stop it, then delete the project.",
            );

            if (missions.some((mission) => busyMissions.has(mission.id)))
              return yield* Effect.fail(busy);

            yield* removeMissionWorktrees(missions);
            const deleted = yield* attempt(() => store.deleteProject(project.id));

            if (deleted.status !== "deleted")
              return yield* Effect.fail(
                deleted.status === "busy"
                  ? busy
                  : new RepositoryError("This project no longer exists."),
              );

            yield* removeMissionData(deleted);
          } else if (command.type === "prune-archived-missions") {
            const snapshot = yield* attempt(readSnapshot);
            const cutoff = new Date(
              Date.now() - command.olderThanHours * 60 * 60_000,
            ).toISOString();

            yield* deleteIdleArchivedMissions(
              snapshot,
              (mission) => mission.archivedAt !== null && mission.archivedAt <= cutoff,
            );
          } else if (command.type === "delete-mission") {
            const snapshot = yield* attempt(readSnapshot);
            const mission = snapshot.missions.find((item) => item.id === command.missionId);

            if (!mission)
              return yield* Effect.fail(new RepositoryError("This mission no longer exists."));

            const busy = new RepositoryError(
              "An agent or terminal is still running in this mission. Stop it, then delete the mission.",
            );

            if (busyMissionIds(snapshot).has(mission.id)) return yield* Effect.fail(busy);

            yield* removeMissionWorktrees([mission]);
            const deleted = yield* attempt(() => store.deleteMissions([mission.id], "any"));

            if (deleted.missionIds.length === 0) return yield* Effect.fail(busy);

            yield* removeMissionData(deleted);
          } else if (command.type === "delete-archived-missions") {
            const snapshot = yield* attempt(readSnapshot);
            const requested = new Set<string>(command.missionIds);

            yield* deleteIdleArchivedMissions(snapshot, (mission) => requested.has(mission.id));
          } else if (command.type === "restore-archived-missions") {
            yield* attempt(() => store.restoreArchivedMissions(command.missionIds));
          } else if (command.type === "select-project") {
            yield* attempt(() => store.selectProject(command.projectId));
          } else if (command.type === "select-mission") {
            yield* attempt(() => store.selectMission(command.missionId));
          } else if (
            command.type === "rename-mission" ||
            command.type === "set-mission-archived" ||
            command.type === "set-mission-read" ||
            command.type === "set-thread-read"
          ) {
            const updated = yield* Match.value(command).pipe(
              Match.when({ type: "rename-mission" }, ({ missionId, name }) =>
                attempt(() => store.renameMission(missionId, name)),
              ),
              Match.when({ type: "set-mission-archived" }, ({ missionId, archived }) =>
                attempt(() => store.setMissionArchived(missionId, archived)),
              ),
              Match.when({ type: "set-mission-read" }, ({ missionId, read }) =>
                attempt(() => store.setMissionRead(missionId, read)),
              ),
              Match.when({ type: "set-thread-read" }, ({ missionId, threadId, read }) =>
                attempt(async () =>
                  store.setThreadRead(await threads.target(missionId, threadId), read),
                ),
              ),
              Match.exhaustive,
            );

            if (!updated)
              return yield* Effect.fail(new RepositoryError("This Mission no longer exists."));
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

            if (command.type === "delete-draft") draftAssistant.forget(command.draftId);
          } else if (command.type === "set-mission-layout") {
            yield* attempt(() => store.setMissionLayout(command.missionId, command.layout));
          } else if (command.type === "open-diff") {
            yield* attempt(() => store.openDiffSession(command.missionId, command.repositoryId));
          } else if (command.type === "select-diff-file") {
            yield* attempt(() => store.selectDiffFile(command.sessionId, command.file));
          } else if (command.type === "set-forge-host-enabled") {
            yield* attempt(() => store.setForgeHostEnabled(command.host, command.enabled));
          } else if (command.type === "set-agent-account-models") {
            yield* attempt(() => accounts.setModels(command.agentAccountId, command.models));
          } else if (command.type === "set-rephrase-settings") {
            yield* attempt(() => store.setRephraseSettings(command.settings));
          } else if (command.type === "set-thread-settings") {
            yield* attempt(() => store.setThreadSettings(command.settings));
          } else if (command.type === "set-agent-account-default") {
            yield* attempt(() =>
              accounts.setDefault(
                command.agentAccountId,
                command.model,
                command.effort,
                command.effortAuto ?? false,
              ),
            );
          } else if (command.type === "set-agent-account-title-model") {
            yield* attempt(() => accounts.setTitleModel(command.agentAccountId, command.model));
          } else if (command.type === "set-agent-account-auto-effort-ceiling") {
            yield* attempt(() =>
              accounts.setAutoEffortCeiling(command.agentAccountId, command.ceiling),
            );
          }

          const snapshot = yield* attempt(readSnapshot);
          const response: Response = createdProjectId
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
                    cause instanceof ThreadError ||
                    cause instanceof EngineOptionUnsupported ||
                    cause instanceof AgentAccountError ||
                    cause instanceof BotError ||
                    cause instanceof McpServerError ||
                    cause instanceof PiExtensionError ||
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
                    cause instanceof ThreadError ||
                    cause instanceof EngineOptionUnsupported ||
                    cause instanceof AgentAccountError ||
                    cause instanceof BotError ||
                    cause instanceof McpServerError ||
                    cause instanceof PiExtensionError ||
                    cause instanceof RemoteAccessError
                      ? cause.message
                      : "Couldn't process the request. Check the fields and try again.",
                  field:
                    cause instanceof RepositoryError ||
                    cause instanceof SkillError ||
                    cause instanceof ThreadError ||
                    cause instanceof AgentAccountError ||
                    cause instanceof BotError ||
                    cause instanceof McpServerError ||
                    cause instanceof PiExtensionError
                      ? cause.field
                      : undefined,
                  sourceIndex: cause instanceof RepositoryError ? cause.sourceIndex : undefined,
                  code:
                    cause instanceof RemoteAccessError ||
                    cause instanceof BotError ||
                    cause instanceof McpServerError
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
      // SAFETY: signal-exit (loaded by Pi's proper-lockfile) re-sends a signal once only its own listeners remain, which would kill the daemon before its finalizers stop Pi's tool processes; a lasting listener keeps the graceful shutdown in charge. A repeated signal while shutting down forces the exit, as a stuck shutdown otherwise needs SIGKILL.
      process.on(signal, () => {
        if (stopping) process.exit(process.exitCode ?? 1);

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
