import { chmod } from "node:fs/promises";
import { createServer } from "node:http";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { openDatabase } from "@chef/database";
import { showsMenuBarItem } from "@chef/domain";
import type { Snapshot } from "@chef/protocol";
import { Effect, Exit, Option, Scope } from "effect";
import { log } from "evlog";

import { AgentAccountLogins } from "../agents/account-logins";
import { AgentAccountManager, removeClaudeProfileDirectories } from "../agents/accounts";
import { Bots } from "../agents/bots";
import { CredentialVault } from "../agents/credentials";
import { LiveSessions } from "../agents/live-sessions";
import type { DaemonConfig } from "../cli/options";
import { PiExtensions } from "../engines/pi/extensions";
import { googleClient } from "../engines/pi/google-client";
import { PiRuntime } from "../engines/pi/runtime";
import { watchWorkspace } from "../forge/pull-requests";
import { CommitMessageWriter } from "../generation/commit-message";
import { CookAssistant } from "../generation/cook-assistant";
import { DraftAssistant } from "../generation/draft-assistant";
import { PullRequestWriter } from "../generation/pull-request-text";
import { PromptRephraser } from "../generation/rephrase";
import { PromptSuggester } from "../generation/suggest-prompt";
import { ConnectorCatalog, readBundledConnectors } from "../marketplace/connectors";
import { HostedMarketplace } from "../marketplace/hosted";
import { Marketplace } from "../marketplace/marketplace";
import { McpServers } from "../mcp/servers";
import { MenuBarItem } from "../menu-bar/menu-bar";
import { menuBarStatus } from "../menu-bar/status";
import { missionDeletion } from "../missions/deletion";
import { PullRequestWatcher } from "../missions/pull-request-watcher";
import { missionRefresher } from "../missions/refresh";
import { checkCommand } from "../plugins/check-command";
import { DaemonParts } from "../plugins/daemon-parts";
import { FolderWatch } from "../plugins/folder-watch";
import { connectPi } from "../plugins/pi-host";
import { PluginChanges } from "../plugins/plugin-changes";
import { Plugins } from "../plugins/plugins";
import { KeepAwake } from "../power/keep-awake";
import { systemSleep } from "../power/system-sleep";
import { refreshRepositoryRemotes } from "../projects/refresh-remotes";
import { RepositoryError } from "../projects/repositories";
import { remoteAuthConfig } from "../remote/auth-config";
import { AiReviews } from "../reviews/ai-reviews";
import { ReadingGuides } from "../reviews/reading-guides";
import { attempt } from "../shared/errors";
import { SecretStore, secretStoreBackend } from "../shared/secrets";
import { skillLocation } from "../skills/catalog";
import { daemonHome } from "../skills/context";
import { Speech } from "../speech/speech";
import { TerminalManager } from "../terminals/terminal-manager";
import { ThreadManager } from "../threads/thread-manager";
import { openConnections } from "./connections";
import { lstatIfPresent } from "./daemon-lock";
import { openRemoteEndpoint } from "./remote-endpoint";
import { reportError } from "./report-error";
import { serveConnection } from "./request";
import type { Services } from "./services";
import { displayedProjectsDirectory, snapshotReader } from "./snapshot";
import { SnapshotFeed } from "./snapshot-feed";
import { recoverSocket, closeServer, isNamedPipe, listen } from "./unix-socket";

function watchInterval(value: string | undefined): number | undefined {
  const parsed = Number(value);

  return Number.isInteger(parsed) && parsed > 0 ? parsed : undefined;
}

const lockCheckIntervalMs = 10_000;

const serviceRestart = 1012;

export interface DaemonHost {
  readonly desktopApp: string | undefined;
  readonly desktopEntry: string | undefined;
  readonly restart: (() => void) | null;
}

export const serve = (
  scope: Scope.Closeable,
  { dataDir, socketPath, projectsDir, listen: listenAddress, safeMode }: DaemonConfig,
  host: DaemonHost,
) =>
  Effect.gen(function* () {
    const remoteAuth = remoteAuthConfig(process.env);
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
    let restarting = false;

    const menuBar = new MenuBarItem({
      ...host,
      quit: () => process.kill(process.pid, "SIGTERM"),
      restart:
        host.restart &&
        (() => {
          restarting = true;

          for (const client of sockets.clients) client.close(serviceRestart);
          process.kill(process.pid, "SIGTERM");
        }),
    });

    yield* Scope.addFinalizer(
      scope,
      Effect.sync(() => menuBar.close()),
    );

    menuBar.show(showsMenuBarItem(yield* attempt(() => database.threadSettings())));

    let sharedRevision = 0;

    const connections = openConnections(server, (snapshot) => {
      if (snapshot.revision < sharedRevision) return;
      sharedRevision = snapshot.revision;
      menuBar.show(showsMenuBarItem(snapshot.threadSettings));
      menuBar.update(menuBarStatus(snapshot));
    });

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

    const credentials = new CredentialVault(store, secrets);

    const daemonParts = new DaemonParts({
      dataDirectory: dataDir,
      safeMode,
      database: store,
      secrets,
      checkArguments: checkCommand,
      snapshot: () => readSnapshot(),
      emit: (plugin, event, data) => broadcast({ type: "plugin-event", plugin, event, data }),
    });

    const pluginChanges = new PluginChanges(() => broadcast({ type: "plugins-changed" }));

    const pluginFolders = new FolderWatch(
      () =>
        void piExtensions
          .catalog()
          .catch((cause: unknown) => reportError("plugin_reload_failed", cause)),
    );

    const plugins = new Plugins(
      store,
      daemonParts,
      pluginFolders,
      join(dirname(fileURLToPath(import.meta.url)), "plugins"),
      pluginChanges,
    );

    yield* attempt(() => connectPi(dataDir, plugins)).pipe(
      Effect.catch((cause) => Effect.sync(() => reportError("plugin_pi_host_failed", cause))),
    );

    const piExtensions: PiExtensions = new PiExtensions({
      dataDirectory: dataDir,
      database: store,
      plugins,
      pluginChanges,
    });

    void piExtensions
      .checkForUpdates()
      .catch((cause: unknown) =>
        log.warn({ action: "pi_package_update_check_failed", error: String(cause) }),
      );

    const sessions = new LiveSessions({
      compactionChanged: () =>
        void snapshots
          .changed()
          .catch((cause: unknown) => reportError("compaction_state_failed", cause)),
    });

    const refreshSessions = () =>
      void sessions
        .refresh()
        .catch((cause: unknown) => reportError("thread_sessions_refresh_failed", cause));

    const bots = new Bots(store);

    const bundled = yield* attempt(() =>
      readBundledConnectors(dirname(fileURLToPath(import.meta.url))),
    ).pipe(
      Effect.catch((cause) =>
        Effect.sync(() => {
          reportError("connector_copy_failed", cause);

          return null;
        }),
      ),
    );

    const connectors: ConnectorCatalog = new ConnectorCatalog({
      database: store,
      bundled,
      follow: () => mcpServers.followCatalog(),
      changed: () =>
        void snapshots.changed().catch((cause: unknown) => reportError("connectors_failed", cause)),
      url: process.env.CHEF_CONNECTOR_CATALOG_URL || undefined,
      intervalMs: watchInterval(process.env.CHEF_CONNECTOR_CATALOG_INTERVAL_MS),
    });

    yield* attempt(() => connectors.open());

    const hosted: HostedMarketplace = new HostedMarketplace({
      directory: join(dataDir, "marketplace-catalog"),
      replace: (work) => marketplace.replaceSource(work),
      changed: () =>
        void snapshots
          .changed()
          .catch((cause: unknown) => reportError("marketplace_failed", cause)),
      url: process.env.CHEF_MARKETPLACE_URL || undefined,
      intervalMs: watchInterval(process.env.CHEF_MARKETPLACE_INTERVAL_MS),
    });

    yield* attempt(() => hosted.open());

    const marketplace: Marketplace = new Marketplace({
      database: store,
      bots,
      location: skillLocation(dataDir),
      hosted,
      connectors,
      userPicksFirstAgent: process.env.CHEF_ONBOARDING === "1",
    });

    const mcpServers: McpServers = new McpServers({
      connectors,
      focusedAgents: () => marketplace.focusedAgents(),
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
        googleClient: googleClient(
          process.env.CHEF_GOOGLE_CLIENT_ID,
          process.env.CHEF_GOOGLE_CLIENT_SECRET,
        ),
        mcp: mcpServers,
        extensions: piExtensions,
        skills: { home: daemonHome(), states: () => store.skillStates() },
        threadSettings: () => store.threadSettings(),
      }),
    );

    yield* attempt(() => marketplace.start()).pipe(
      Effect.catch((cause) => Effect.sync(() => reportError("marketplace_start_failed", cause))),
    );

    const logins = new AgentAccountLogins(accounts, (login) =>
      broadcast({ type: "agent-account-login-changed", login }),
    );

    const keepAwake = new KeepAwake({
      system: systemSleep(),
      settings: () => store.threadSettings(),
      working: () =>
        [...threads.activity(), ...threads.chatActivity()].some(
          (run) => run.status !== "awaiting-approval",
        ),
      reportError: (cause) => reportError("keep_awake_failed", cause),
    });

    yield* attempt(() => keepAwake.open());

    const threads: ThreadManager = new ThreadManager(
      store,
      dataDir,
      accounts,
      {
        publish: (event, threadId) => {
          broadcast({ type: "thread-event", threadId, event });

          if (event.type === "run-status") void keepAwake.refresh();
        },
        snapshotChanged: () => {
          void keepAwake.refresh();

          return snapshots.changed();
        },
        reportError: (cause) => reportError("thread_failed", cause),
      },
      { sessions, credentials },
    );

    yield* attempt(() => threads.sweepAttachments());
    const pullRequestWatcher = new PullRequestWatcher({
      database: store,
      source: watchWorkspace,
      wake: (missionId) => threads.wakeUp(missionId),
      snapshotChanged: () => snapshots.changed(),
      reportError: (cause) => reportError("pull_request_watch_failed", cause),
      intervalMs: watchInterval(process.env.CHEF_PULL_REQUEST_WATCH_INTERVAL_MS),
    });

    const rephraser = new PromptRephraser(store, dataDir, accounts, threads);
    const promptSuggester = new PromptSuggester(store, dataDir, accounts);
    const draftAssistant = new DraftAssistant(store, dataDir, accounts, threads, {
      changed: async () => broadcast({ type: "snapshot-changed", snapshot: await readSnapshot() }),
      reportError: (cause) => reportError("draft_assist_failed", cause),
    });

    const commitMessages = new CommitMessageWriter(store, dataDir, accounts);
    const pullRequestTexts = new PullRequestWriter(store, dataDir, accounts);
    const cookAssistant = new CookAssistant(store, dataDir, accounts);

    const speech = new Speech({
      database: store,
      secrets,
      dataDirectory: dataDir,
    });

    const aiReviews = new AiReviews(store, dataDir, accounts, {
      changed: (review) => broadcast({ type: "ai-review-changed", review }),
      reportError: (cause) => reportError("ai_review_failed", cause),
    });

    const readingGuides = new ReadingGuides(store, dataDir, accounts, {
      changed: (guide) => broadcast({ type: "reading-guide-changed", guide }),
      reportError: (cause) => reportError("reading_guide_failed", cause),
    });

    const readSnapshot = snapshotReader({
      store,
      terminals,
      threads,
      draftAssistant,
      mcpServers,
      credentials,
      connectors,
      hosted,
      keepAwake,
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
      credentials,
      piExtensions,
      plugins,
      daemonParts,
      marketplace,
      connectors,
      refreshSessions,
      rephraser,
      promptSuggester,
      draftAssistant,
      commitMessages,
      pullRequestTexts,
      cookAssistant,
      speech,
      aiReviews,
      readingGuides,
      remote,
      deletion: missionDeletion(
        store,
        dataDir,
        shutdownController.signal,
        reportError,
        (missionIds) => sessions.discardMissions(missionIds),
      ),
      refreshMission: missionRefresher(store, shutdownController.signal),
      pullRequestWatcher,
      keepAwake,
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
      Effect.sync(() => keepAwake.close()),
    );

    yield* Scope.addFinalizer(
      scope,
      Effect.promise(() => threads.close()),
    );

    yield* Scope.addFinalizer(
      scope,
      Effect.promise(() => pullRequestWatcher.close()),
    );

    yield* Scope.addFinalizer(
      scope,
      Effect.promise(() => logins.close()),
    );

    yield* Scope.addFinalizer(
      scope,
      Effect.sync(() => {
        connectors.close();
        hosted.close();
        mcpServers.close();
      }),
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
        promptSuggester.close();
        const draftJobs = draftAssistant.close();
        commitMessages.close();
        pullRequestTexts.close();
        cookAssistant.close();
        speech.close();

        pluginFolders.close();

        return Promise.all([
          draftJobs,
          daemonParts.close(),
          aiReviews.close(),
          readingGuides.close(),
        ]);
      }).pipe(
        Effect.flatMap((draftJobs) =>
          closeConnections.pipe(
            Effect.ensuring(Effect.promise(() => Promise.allSettled([...requests, draftJobs]))),
          ),
        ),
      ),
    );

    sockets.on("connection", (socket) => serveConnection(services, connections, requests, socket));

    yield* attempt(() => plugins.startDaemonParts()).pipe(
      Effect.catch((cause) => Effect.sync(() => reportError("plugin_daemon_parts_failed", cause))),
    );

    yield* attempt(() => listen(server, socketPath));

    if (!isNamedPipe(socketPath)) yield* attempt(() => chmod(socketPath, 0o600));

    yield* attempt(() => listener.boot(listenAddress));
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

    connectors.start();
    hosted.start();
    daemonParts.daemonReady();
    log.info({ action: "Chef daemon ready" });

    // SAFETY: delivers the hand-offs, held messages, answers, reports and wake-ups the stopped daemon left waiting, once the snapshot and the listeners exist.
    yield* attempt(() => threads.recover()).pipe(
      Effect.catch((cause) => Effect.sync(() => reportError("thread_recovery_failed", cause))),
    );

    yield* attempt(() => aiReviews.recover()).pipe(
      Effect.catch((cause) => Effect.sync(() => reportError("ai_review_recovery_failed", cause))),
    );

    yield* attempt(() => readingGuides.recover()).pipe(
      Effect.catch((cause) =>
        Effect.sync(() => reportError("reading_guide_recovery_failed", cause)),
      ),
    );

    pullRequestWatcher.start();

    yield* attempt(() => database.indexStoredMessages()).pipe(
      Effect.tap(() => Effect.sleep("5 millis")),
      Effect.repeat({ while: (indexed) => indexed }),
      Effect.catch((cause) => Effect.sync(() => reportError("message_indexing_failed", cause))),
      Effect.forkIn(scope),
    );

    const remotesRefresh = refreshRepositoryRemotes(store, shutdownController.signal)
      .then((updated) => (updated ? snapshots.changed() : undefined))
      .catch((cause: unknown) => reportError("repository_remotes_refresh_failed", cause));

    requests.add(remotesRefresh);
    void remotesRefresh.finally(() => requests.delete(remotesRefresh));

    let stopping: Promise<void> | undefined;
    const shutdown = () => (stopping ??= Effect.runPromise(Scope.close(scope, Exit.void)));

    for (const signal of ["SIGINT", "SIGTERM"] as const) {
      // SAFETY: signal-exit (loaded by Pi's proper-lockfile) re-sends a signal once only its own listeners remain, which would kill the daemon before its finalizers stop Pi's tool processes; a lasting listener keeps the graceful shutdown in charge. A repeated signal while shutting down forces the exit, as a stuck shutdown otherwise needs SIGKILL.
      process.on(signal, () => {
        if (stopping) process.exit(process.exitCode ?? 1);

        void shutdown()
          .then(() => {
            if (restarting) host.restart?.();
          })
          .catch((cause: unknown) => {
            reportError("daemon_shutdown_failed", cause);
            process.exitCode = 1;
          });
      });
    }

    menuBar.allowRestart();
    void snapshots.changed().catch((cause: unknown) => reportError("menu_bar_failed", cause));

    const lockWatch = setInterval(() => {
      if (stopping || sockets.clients.size > 0 || threads.activity().length > 0) return;

      void Effect.runPromise(lstatIfPresent(join(dataDir, "daemon.lock"))).then(
        (lock) => {
          if (Option.isSome(lock) || stopping || sockets.clients.size > 0) return;

          log.info({ action: "Chef daemon stopping: its data directory was cleaned up" });
          void shutdown().catch((cause: unknown) => reportError("daemon_shutdown_failed", cause));
        },
        (cause: unknown) => reportError("daemon_lock_check_failed", cause),
      );
    }, lockCheckIntervalMs);

    lockWatch.unref();

    server.on("error", (error) => {
      reportError("daemon_socket_failed", error);
      process.exitCode = 1;
      void shutdown().catch((cause: unknown) => reportError("daemon_shutdown_failed", cause));
    });
  });
