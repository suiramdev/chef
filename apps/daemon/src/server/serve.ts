import { chmod } from "node:fs/promises";
import { createServer } from "node:http";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { openDatabase } from "@chef/database";
import type { Snapshot } from "@chef/protocol";
import { Effect, Exit, Scope } from "effect";
import { log } from "evlog";

import { AgentAccountLogins } from "../agents/account-logins";
import { AgentAccountManager, removeClaudeProfileDirectories } from "../agents/accounts";
import { Bots } from "../agents/bots";
import { LiveSessions } from "../agents/live-sessions";
import { builtinExtensionsDirectory, PiExtensions } from "../engines/pi/extensions";
import { PiRuntime } from "../engines/pi/runtime";
import { CommitMessageWriter } from "../generation/commit-message";
import { CookAssistant } from "../generation/cook-assistant";
import { DraftAssistant } from "../generation/draft-assistant";
import { PromptRephraser } from "../generation/rephrase";
import { McpServers } from "../mcp/servers";
import { missionDeletion } from "../missions/deletion";
import { missionRefresher } from "../missions/refresh";
import { RepositoryError } from "../projects/repositories";
import { bootListenAddress, remoteAuthConfig } from "../remote/auth-config";
import { attempt } from "../shared/errors";
import { SecretStore, secretStoreBackend } from "../shared/secrets";
import { TerminalManager } from "../terminals/terminal-manager";
import { ThreadManager } from "../threads/thread-manager";
import { openConnections } from "./connections";
import { openRemoteEndpoint } from "./remote-endpoint";
import { reportError } from "./report-error";
import { serveConnection } from "./request";
import type { Services } from "./services";
import { displayedProjectsDirectory, snapshotReader } from "./snapshot";
import { SnapshotFeed } from "./snapshot-feed";
import { recoverSocket, closeServer, listen } from "./unix-socket";

export const serve = (
  scope: Scope.Closeable,
  dataDir: string,
  socketPath: string,
  projectsDir: string,
) =>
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
    // SAFETY: conversations the stopped daemon left running go back to ready; threads.recover() resumes them in their saved engine sessions.
    yield* attempt(() => database.recoverConversations());
    // SAFETY: leftover Claude profiles are best-effort cleanup; a folder that can't be removed must not keep the daemon from starting.
    yield* attempt(() => removeClaudeProfileDirectories(dataDir)).pipe(
      Effect.catch((cause) =>
        Effect.sync(() => reportError("claude_profile_cleanup_failed", cause)),
      ),
    );

    const server = createServer();
    const connections = openConnections(server);
    const { sockets, broadcast } = connections;
    const shutdownController = new AbortController();
    const requests = new Set<Promise<void>>();
    const store = database;

    const snapshots = new SnapshotFeed({
      read: () => readSnapshot(),
      publish: (snapshot: Snapshot) => broadcast({ type: "snapshot-changed", snapshot }),
      interval: 50,
    });

    const remote = openRemoteEndpoint(store, remoteAuth, connections);
    const { registry, listener } = remote;

    const closeConnections = Effect.gen(function* () {
      for (const client of sockets.clients) client.terminate();
      if (server.listening) yield* Effect.promise(() => closeServer(server));
      yield* Effect.promise(() => listener.close());
    });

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

    const piExtensions = new PiExtensions({
      dataDirectory: dataDir,
      builtinDirectory: builtinExtensionsDirectory(dirname(fileURLToPath(import.meta.url))),
      database: store,
    });

    void piExtensions
      .checkForUpdates()
      .catch((cause: unknown) =>
        log.warn({ action: "pi_package_update_check_failed", error: String(cause) }),
      );

    const sessions = new LiveSessions();
    const refreshSessions = () =>
      void sessions
        .refresh()
        .catch((cause: unknown) => reportError("thread_sessions_refresh_failed", cause));

    const mcpServers = new McpServers({
      database: store,
      secrets,
      dataDirectory: dataDir,
      changed: () =>
        void snapshots.changed().catch((cause: unknown) => reportError("mcp_failed", cause)),
      reconfigured: refreshSessions,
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

    yield* attempt(() => bots.seed());

    const logins = new AgentAccountLogins(accounts, (login) =>
      broadcast({ type: "agent-account-login-changed", login }),
    );

    const threads = new ThreadManager(
      store,
      dataDir,
      accounts,
      {
        publish: (event, threadId) => broadcast({ type: "thread-event", threadId, event }),
        snapshotChanged: () => snapshots.changed(),
        reportError: (cause) => reportError("thread_failed", cause),
      },
      { sessions },
    );

    yield* attempt(() => threads.sweepAttachments());
    const rephraser = new PromptRephraser(store, dataDir, accounts, threads);
    const draftAssistant = new DraftAssistant(store, dataDir, accounts, threads, {
      changed: async () => broadcast({ type: "snapshot-changed", snapshot: await readSnapshot() }),
      reportError: (cause) => reportError("draft_assist_failed", cause),
    });

    const commitMessages = new CommitMessageWriter(store, dataDir, accounts);
    const cookAssistant = new CookAssistant(store, dataDir, accounts);

    const readSnapshot = snapshotReader({
      store,
      terminals,
      threads,
      draftAssistant,
      mcpServers,
      projectsDirectory: displayedProjectsDirectory(projectsDir),
    });

    const services: Services = {
      dataDir,
      projectsDir,
      store,
      shutdown: shutdownController.signal,
      accounts,
      logins,
      bots,
      threads,
      terminals,
      mcpServers,
      piExtensions,
      refreshSessions,
      rephraser,
      draftAssistant,
      commitMessages,
      cookAssistant,
      remote,
      deletion: missionDeletion(
        store,
        dataDir,
        shutdownController.signal,
        reportError,
        (missionIds) => sessions.discardMissions(missionIds),
      ),
      refreshMission: missionRefresher(store, shutdownController.signal),
      broadcast,
      snapshotChanged: () => snapshots.changed(),
      readSnapshot,
    };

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

    sockets.on("connection", (socket) => serveConnection(services, connections, requests, socket));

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

    // SAFETY: starts the conversations left ready and delivers results that never reached their creator, once the snapshot and the listeners exist.
    yield* attempt(() => threads.recover()).pipe(
      Effect.catch((cause) =>
        Effect.sync(() => reportError("conversation_recovery_failed", cause)),
      ),
    );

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
